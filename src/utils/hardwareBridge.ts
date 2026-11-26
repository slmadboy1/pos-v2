/**
 * Direct ESC/POS Hardware Bridge & Automated Cash Drawer Kick Engine
 * Supports WebUSB (navigator.usb) and WebSerial (navigator.serial)
 * with graceful fallback to standard browser preview.
 */

import { HardwareConfig } from '../types';

// Global active hardware handles during session
let activeUsbDevice: any = null;
let activeSerialPort: any = null;

export const DEFAULT_HARDWARE_CONFIG: HardwareConfig = {
  directEscPosEnabled: true,
  autoDrawerKickOnCash: true,
  drawerKickPin: 'pin2',
  printerInterface: 'browser',
  paperWidth: '80mm',
  cutPaperAfterPrint: true,
  soundBuzzerOnPrint: false,
};

/**
 * Checks if WebUSB API is supported in the current browser environment
 */
export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in navigator;
}

/**
 * Checks if WebSerial API is supported in the current browser environment
 */
export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

/**
 * Generates raw ESC/POS byte sequence to pulse/kick the cash drawer solenoid
 * ESC p m t1 t2
 * m = 0 (pin 2), m = 1 (pin 5)
 * t1 = pulse ON time (e.g. 25 * 2ms = 50ms)
 * t2 = pulse OFF time (e.g. 250 * 2ms = 500ms)
 */
export function getCashDrawerKickBytes(pin: 'pin2' | 'pin5' = 'pin2'): Uint8Array {
  const pinCode = pin === 'pin5' ? 0x01 : 0x00;
  return new Uint8Array([
    0x1b, 0x40, // ESC @ (Initialize printer)
    0x1b, 0x70, pinCode, 0x19, 0xfa, // ESC p m t1 t2
  ]);
}

/**
 * Generates paper cut bytes
 * GS V A n (Cut paper with feed)
 */
export function getPaperCutBytes(): Uint8Array {
  return new Uint8Array([
    0x0a, 0x0a, 0x0a, 0x0a, // 4 line feeds
    0x1d, 0x56, 0x41, 0x03, // GS V 65 3 (Partial cut with feed)
  ]);
}

/**
 * Connect to a USB Thermal Printer via WebUSB
 */
export async function pairUsbPrinter(): Promise<{ success: boolean; deviceName?: string; error?: string }> {
  if (!isWebUsbSupported()) {
    return { success: false, error: 'WebUSB API is not supported in this browser. Please use Chrome or Edge.' };
  }

  try {
    const nav = navigator as any;
    // Common POS printer USB filters
    const device = await nav.usb.requestDevice({
      filters: [
        { classCode: 7 }, // Printers class
        { vendorId: 0x04b8 }, // Epson
        { vendorId: 0x0519 }, // Star Micronics
        { vendorId: 0x0dd4 }, // Custom
        { vendorId: 0x1fc9 }, // NXP / Bixolon
        { vendorId: 0x0416 }, // Winbond / Xprinter
        { vendorId: 0x20d1 }, // BestPartner / POS
        { vendorId: 0x1504 }, // Citizen
        { vendorId: 0x0fe6 }, // TVS Electronics
      ],
    });

    await device.open();
    if (device.configuration === null) {
      await device.selectConfiguration(1);
    }
    await device.claimInterface(0);

    activeUsbDevice = device;
    const name = device.productName || device.manufacturerName || 'Direct USB POS Printer';
    return { success: true, deviceName: name };
  } catch (err: any) {
    if (err.name === 'NotFoundError') {
      return { success: false, error: 'No printer was selected in the USB device dialog.' };
    }
    return { success: false, error: err.message || 'Failed to connect to USB printer.' };
  }
}

/**
 * Connect to a Serial Thermal Printer via WebSerial (RS-232 / USB Virtual COM)
 */
export async function pairSerialPrinter(baudRate: number = 9600): Promise<{ success: boolean; portName?: string; error?: string }> {
  if (!isWebSerialSupported()) {
    return { success: false, error: 'WebSerial API is not supported in this browser. Please use Chrome or Edge.' };
  }

  try {
    const nav = navigator as any;
    const port = await nav.serial.requestPort();
    await port.open({ baudRate });
    activeSerialPort = port;
    return { success: true, portName: `COM Port (${baudRate} baud)` };
  } catch (err: any) {
    if (err.name === 'NotFoundError') {
      return { success: false, error: 'No serial COM port was selected.' };
    }
    return { success: false, error: err.message || 'Failed to open serial port.' };
  }
}

/**
 * Sends raw bytes to the connected printer (USB or Serial)
 */
export async function sendRawBytesToPrinter(bytes: Uint8Array): Promise<{ success: boolean; transport: 'usb' | 'serial' | 'fallback'; error?: string }> {
  // 1. Try USB if open
  if (activeUsbDevice && activeUsbDevice.opened) {
    try {
      // Find OUT endpoint on interface 0
      const iface = activeUsbDevice.configuration.interfaces[0];
      const endpoint = iface.alternate.endpoints.find((e: any) => e.direction === 'out');
      const endpointNumber = endpoint ? endpoint.endpointNumber : 1;
      await activeUsbDevice.transferOut(endpointNumber, bytes);
      return { success: true, transport: 'usb' };
    } catch (usbErr: any) {
      console.warn('USB transfer failed:', usbErr);
      activeUsbDevice = null;
    }
  }

  // 2. Try Serial if open
  if (activeSerialPort && activeSerialPort.writable) {
    try {
      const writer = activeSerialPort.writable.getWriter();
      await writer.write(bytes);
      writer.releaseLock();
      return { success: true, transport: 'serial' };
    } catch (serialErr: any) {
      console.warn('Serial transfer failed:', serialErr);
      activeSerialPort = null;
    }
  }

  return { success: false, transport: 'fallback', error: 'No hardware interface currently open' };
}

/**
 * Triggers the automated cash drawer kick solenoid pulse via paired USB/Serial ESC/POS printer
 */
export async function triggerCashDrawerKick(
  hardwareConfig?: HardwareConfig
): Promise<{ success: boolean; message: string; simulated?: boolean; connected?: boolean; error?: string }> {
  const pin = hardwareConfig?.drawerKickPin || 'pin2';
  const kickBytes = getCashDrawerKickBytes(pin);

  const res = await sendRawBytesToPrinter(kickBytes);
  if (res.success) {
    return {
      success: true,
      connected: true,
      simulated: false,
      message: `Cash drawer kicked successfully via ${res.transport.toUpperCase()}!`,
    };
  }

  const requiresDirectHardware =
    Boolean(hardwareConfig?.directEscPosEnabled) &&
    hardwareConfig?.printerInterface &&
    hardwareConfig.printerInterface !== 'browser';

  if (requiresDirectHardware) {
    return {
      success: false,
      connected: false,
      simulated: false,
      error: res.error || 'No paired USB or Serial printer port is currently open.',
      message: `Hardware Cash Drawer Kick failed (${res.error || 'Printer not connected'}). Re-pair your ${hardwareConfig.printerInterface.toUpperCase()} printer in Settings.`,
    };
  }

  // Audio cue when running in Browser Print Preview mode without direct hardware pairing
  playDrawerChirpAudio();
  return {
    success: false,
    connected: false,
    simulated: true,
    error: res.error,
    message: 'No USB/Serial ESC/POS printer paired — played browser audio cue only.',
  };
}

/**
 * Dispatches raw ZPL II / TSPL2 thermal label script bytes to paired USB or Serial barcode printer
 */
export async function sendRawLabelPrinterCommand(
  commandScript: string
): Promise<{ success: boolean; transport?: 'usb' | 'serial'; error?: string; message: string }> {
  if (!commandScript.trim()) {
    return { success: false, error: 'Empty label command payload', message: 'Cannot send empty barcode script.' };
  }
  const encoder = new TextEncoder();
  const bytes = encoder.encode(commandScript);
  const res = await sendRawBytesToPrinter(bytes);
  if (res.success && (res.transport === 'usb' || res.transport === 'serial')) {
    return {
      success: true,
      transport: res.transport,
      message: `Raw ZPL/TSPL label job transmitted over ${res.transport.toUpperCase()} (${bytes.length} bytes).`,
    };
  }
  return {
    success: false,
    error: res.error || 'No USB/Serial barcode printer paired',
    message: `Direct label printer not connected (${res.error || 'Open Common Printers & pair WebUSB/WebSerial device first'}).`,
  };
}

/**
 * Audio cue for simulated cash drawer pulse
 */
function playDrawerChirpAudio() {
  try {
    if (typeof window !== 'undefined' && 'AudioContext' in window) {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(800, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1400, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.13);
    }
  } catch {}
}

/**
 * Generates raw ESC/POS receipt data for direct hardware thermal printers
 */
export function buildRawEscPosReceipt(params: {
  storeName: string;
  tagline?: string;
  address?: string;
  phone?: string;
  gstin?: string;
  billNumber: string;
  dateStr: string;
  cashierName?: string;
  counterName?: string;
  customerName?: string;
  items: Array<{ name: string; meters: number; rate: number; lineTotal: number }>;
  subtotal: number;
  taxAmount: number;
  totalSaved: number;
  grandTotal: number;
  paidAmount: number;
  changeAmount: number;
  paymentMethod: string;
  paperWidth?: '80mm' | '58mm';
  kickDrawer?: boolean;
}): Uint8Array {
  const is58mm = params.paperWidth === '58mm';
  const lineWidth = is58mm ? 32 : 42;
  const divider = '-'.repeat(lineWidth);

  const parts: number[] = [];
  const appendText = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      parts.push(str.charCodeAt(i) & 0xff);
    }
  };
  const appendBytes = (bytes: number[]) => {
    parts.push(...bytes);
  };

  // 1. Initialize
  appendBytes([0x1b, 0x40]); // ESC @

  // 2. Pulse drawer if requested
  if (params.kickDrawer) {
    appendBytes([0x1b, 0x70, 0x00, 0x19, 0xfa]);
  }

  // 3. Header Center Aligned & Double Weight
  appendBytes([0x1b, 0x61, 0x01]); // Align Center
  appendBytes([0x1b, 0x45, 0x01]); // Bold ON
  appendBytes([0x1d, 0x21, 0x11]); // Double width & height
  appendText(`${params.storeName}\n`);
  appendBytes([0x1d, 0x21, 0x00]); // Normal size
  appendBytes([0x1b, 0x45, 0x00]); // Bold OFF

  if (params.tagline) appendText(`${params.tagline}\n`);
  if (params.address) appendText(`${params.address}\n`);
  if (params.phone) appendText(`Ph: ${params.phone}\n`);
  if (params.gstin) appendText(`GSTIN: ${params.gstin}\n`);

  appendText(`${divider}\n`);
  appendBytes([0x1b, 0x61, 0x00]); // Align Left

  // Bill metadata
  appendText(`Bill No: ${params.billNumber}\n`);
  appendText(`Date: ${params.dateStr}\n`);
  if (params.counterName || params.cashierName) {
    appendText(`Counter: ${params.counterName || 'POS'} | Cashier: ${params.cashierName || 'Staff'}\n`);
  }
  if (params.customerName) {
    appendText(`Customer: ${params.customerName}\n`);
  }
  appendText(`${divider}\n`);

  // Items table
  appendBytes([0x1b, 0x45, 0x01]); // Bold ON
  if (is58mm) {
    appendText(`ITEM          QTY   RATE  TOTAL\n`);
  } else {
    appendText(`ITEM DESCRIPTION       QTY   RATE   TOTAL\n`);
  }
  appendBytes([0x1b, 0x45, 0x00]); // Bold OFF
  appendText(`${divider}\n`);

  params.items.forEach((item) => {
    const nameTruncated = item.name.substring(0, is58mm ? 12 : 20).padEnd(is58mm ? 12 : 20);
    const qtyStr = `${item.meters.toFixed(1)}m`.padStart(6);
    const rateStr = `${Math.round(item.rate)}`.padStart(6);
    const totalStr = `${Math.round(item.lineTotal)}`.padStart(is58mm ? 7 : 8);
    appendText(`${nameTruncated} ${qtyStr} ${rateStr} ${totalStr}\n`);
  });

  appendText(`${divider}\n`);

  // Totals
  appendBytes([0x1b, 0x61, 0x02]); // Align Right
  appendText(`Subtotal: ${params.subtotal.toFixed(2)}\n`);
  if (params.taxAmount > 0) appendText(`GST Tax: ${params.taxAmount.toFixed(2)}\n`);
  if (params.totalSaved > 0) appendText(`Total Savings: -${params.totalSaved.toFixed(2)}\n`);

  appendBytes([0x1b, 0x45, 0x01]); // Bold ON
  appendBytes([0x1d, 0x21, 0x01]); // Double height
  appendText(`NET PAYABLE: ${params.grandTotal.toFixed(2)}\n`);
  appendBytes([0x1d, 0x21, 0x00]); // Normal
  appendBytes([0x1b, 0x45, 0x00]); // Bold OFF

  appendText(`Paid via ${params.paymentMethod}: ${params.paidAmount.toFixed(2)}\n`);
  if (params.changeAmount > 0) {
    appendText(`Change Refunded: ${params.changeAmount.toFixed(2)}\n`);
  }

  // Footer Center
  appendBytes([0x1b, 0x61, 0x01]); // Align Center
  appendText(`${divider}\n`);
  appendText(`THANK YOU! VISIT AGAIN\n`);
  appendText(`Goods once sold can be exchanged\n`);
  appendText(`within 7 days with original invoice\n`);

  // Feed & Cut
  appendBytes([0x0a, 0x0a, 0x0a, 0x0a]);
  appendBytes([0x1d, 0x56, 0x41, 0x03]); // GS V 65 3

  return new Uint8Array(parts);
}
