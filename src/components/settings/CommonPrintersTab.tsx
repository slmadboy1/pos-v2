import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Printer,
  Barcode,
  Receipt,
  CheckCircle2,
  Radio,
  Sliders,
  Settings,
  HelpCircle,
  Play,
  Save,
  Cpu,
  Zap,
  Tag,
  FileText,
  Sparkles,
} from 'lucide-react';
import { PrinterModel, StoreSettings, HardwareConfig } from '../../types';
import { printHtmlDocument } from '../../utils/printReceipt';
import {
  pairUsbPrinter,
  pairSerialPrinter,
  triggerCashDrawerKick,
  isWebUsbSupported,
  isWebSerialSupported,
  DEFAULT_HARDWARE_CONFIG,
} from '../../utils/hardwareBridge';
import { Usb, RefreshCw } from 'lucide-react';

interface CommonPrintersTabProps {
  formSettings: StoreSettings;
  setFormSettings: React.Dispatch<React.SetStateAction<StoreSettings>>;
  onSave: () => void;
  triggerSuccess: (msg: string) => void;
}

export const CommonPrintersTab: React.FC<CommonPrintersTabProps> = ({
  formSettings,
  setFormSettings,
  onSave,
  triggerSuccess,
}) => {
  const { commonPrinters, selectedReceiptPrinter, selectedBarcodePrinter, updateStoreSettings } = useApp();
  const [testingPrinterId, setTestingPrinterId] = useState<string | null>(null);
  const [hardwareNotice, setHardwareNotice] = useState<string | null>(null);
  const [isPairingUsb, setIsPairingUsb] = useState(false);
  const [isPairingSerial, setIsPairingSerial] = useState(false);
  const [isTestingDrawer, setIsTestingDrawer] = useState(false);
  const [connectedHwName, setConnectedHwName] = useState<string | null>(null);

  const hwConfig: HardwareConfig = formSettings.hardwareConfig || DEFAULT_HARDWARE_CONFIG;

  const updateHwConfig = (patch: Partial<HardwareConfig>) => {
    const nextHw: HardwareConfig = {
      ...hwConfig,
      ...patch,
    };
    const next = {
      ...formSettings,
      hardwareConfig: nextHw,
    };
    setFormSettings(next);
    updateStoreSettings(next);
  };

  const handlePairUsb = async () => {
    setIsPairingUsb(true);
    setHardwareNotice(null);
    try {
      const res = await pairUsbPrinter();
      if (res.success) {
        setConnectedHwName(res.deviceName || 'Direct USB Thermal Printer');
        updateHwConfig({ printerInterface: 'webusb', directEscPosEnabled: true });
        triggerSuccess(`USB Printer Linked: ${res.deviceName}`);
      } else {
        setHardwareNotice(res.error || 'Failed to link USB printer');
      }
    } finally {
      setIsPairingUsb(false);
    }
  };

  const handlePairSerial = async () => {
    setIsPairingSerial(true);
    setHardwareNotice(null);
    try {
      const res = await pairSerialPrinter();
      if (res.success) {
        setConnectedHwName(res.portName || 'Serial COM Port');
        updateHwConfig({ printerInterface: 'webserial', directEscPosEnabled: true });
        triggerSuccess(`Serial Port Linked: ${res.portName}`);
      } else {
        setHardwareNotice(res.error || 'Failed to open serial port');
      }
    } finally {
      setIsPairingSerial(false);
    }
  };

  const handleTestDrawer = async () => {
    setIsTestingDrawer(true);
    setHardwareNotice(null);
    try {
      const res = await triggerCashDrawerKick(hwConfig);
      if (res.success) {
        triggerSuccess(res.message);
      } else {
        setHardwareNotice(res.message || res.error || 'Cash drawer did not respond.');
      }
    } finally {
      setIsTestingDrawer(false);
    }
  };

  const handleSelectReceiptPrinter = (printerId: string) => {
    const next = {
      ...formSettings,
      selectedReceiptPrinterId: printerId,
    };
    setFormSettings(next);
    updateStoreSettings(next);
    triggerSuccess('Selected default receipt printer updated and saved.');
  };

  const handleSelectBarcodePrinter = (printerId: string) => {
    const next = {
      ...formSettings,
      selectedBarcodePrinterId: printerId,
    };
    setFormSettings(next);
    updateStoreSettings(next);
    triggerSuccess('Selected default barcode printer updated and saved.');
  };

  const handleRunCalibrationTest = (printer: PrinterModel) => {
    setTestingPrinterId(printer.id);

    const isThermalReceipt = printer.category === 'receipt_thermal';
    const testTime = new Date().toLocaleString();
    const testContent = isThermalReceipt
      ? `
        <!DOCTYPE html>
        <html>
        <head>
          <title>Printer Calibration Test - ${printer.name}</title>
          <style>
            @page {
              size: ${printer.paperWidthMm <= 58 ? '58mm auto' : '80mm auto'};
              margin: 0;
            }
            body {
              font-family: 'Courier New', Courier, monospace;
              width: ${printer.paperWidthMm <= 58 ? '54mm' : '72mm'};
              margin: 0 auto;
              padding: 8px 4px;
              color: #000;
              font-size: 11px;
              line-height: 1.3;
            }
            .center { text-align: center; }
            .bold { font-weight: bold; }
            .divider { border-top: 1px dashed #000; margin: 6px 0; }
            .double-divider { border-top: 2px solid #000; margin: 6px 0; }
            .row { display: flex; justify-content: space-between; }
            .barcode-box {
              border: 1px solid #000;
              padding: 6px;
              margin: 8px 0;
              text-align: center;
              font-size: 9px;
            }
          </style>
        </head>
        <body>
          <div class="center bold" style="font-size: 13px;">=== HARDWARE TEST ===</div>
          <div class="center bold">${printer.name}</div>
          <div class="center" style="font-size: 10px;">PROTOCOL: ${printer.emulation} | DPI: ${printer.dpi}</div>
          <div class="divider"></div>
          
          <div class="row"><span>BRAND:</span><span>${printer.brand}</span></div>
          <div class="row"><span>PAPER WIDTH:</span><span>${printer.paperWidthMm}mm</span></div>
          <div class="row"><span>TIMESTAMP:</span><span>${testTime}</span></div>
          <div class="row"><span>STATUS:</span><span class="bold">ONLINE / OK</span></div>
          
          <div class="divider"></div>
          <div class="center bold">CHARACTER PITCH TEST</div>
          <div>1234567890123456789012345678901234567890</div>
          <div>ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmn</div>
          <div class="divider"></div>

          <div class="barcode-box">
            <div style="letter-spacing: 2px; font-weight: bold; font-size: 11px;">|||||||||||||||||||||||||||||||</div>
            <div>TEST-ROLL-ALIGNMENT-OK</div>
          </div>

          <div class="center" style="font-size: 10px; margin-top: 8px;">
            ROYAL SILK MILLS OS<br/>
            RECEIPT PRINTER CALIBRATION SUCCESS
          </div>
          <div class="double-divider"></div>
          <div style="height: 30px;"></div>
        </body>
        </html>
      `
      : `
        <!DOCTYPE html>
        <html>
        <head>
          <title>Barcode Calibration Test - ${printer.name}</title>
          <style>
            @page {
              size: 50mm 30mm;
              margin: 0;
            }
            body {
              font-family: Arial, sans-serif;
              margin: 0;
              padding: 4px;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              font-size: 10px;
              color: #000;
            }
            .bold { font-weight: bold; }
            .barcode-lines {
              letter-spacing: 1px;
              font-size: 16px;
              font-weight: 900;
              margin: 2px 0;
              font-family: 'Courier New', monospace;
            }
          </style>
        </head>
        <body>
          <div class="bold" style="font-size: 9px; text-transform: uppercase;">ROYAL SILK MILLS</div>
          <div style="font-size: 8px; color: #333;">CALIBRATION TAG</div>
          <div class="barcode-lines">|||||||||||||||||||||||</div>
          <div class="bold" style="font-size: 9px; font-family: monospace;">TEST-BARCODE-99</div>
          <div style="font-size: 8px;">${printer.name} (${printer.dpi} DPI)</div>
        </body>
        </html>
      `;

    printHtmlDocument(testContent, `Calibration_${printer.id}`);
    triggerSuccess(`Calibration test dispatched to ${printer.name}`);
    setTimeout(() => {
      setTestingPrinterId(null);
    }, 600);
  };

  const activeReceiptId = formSettings.selectedReceiptPrinterId || 'epson_tmt88';
  const activeBarcodeId = formSettings.selectedBarcodePrinterId || 'zebra_zd220';

  return (
    <div className="space-y-6">
      {/* HEADER BANNER */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-5 rounded-xl border border-indigo-900/60 shadow-xs text-white">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Printer className="w-5 h-5 text-indigo-400" />
              <h2 className="text-base font-bold tracking-tight">Common Hardware Printers Configuration</h2>
              <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-[10px] font-mono uppercase">
                ESC/POS &bull; TSPL &bull; ZPL &bull; GDI
              </span>
            </div>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Standardized support for industry-leading thermal receipt printers (Epson, Star, Xprinter) and direct thermal barcode label printers (Zebra, TSC, Desktop sheets). All print dialogs cleanly calibrate to paper margins and DPI.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              onSave();
              triggerSuccess('Printer settings saved successfully.');
            }}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Active Printers</span>
          </button>
        </div>
      </div>

      {/* ACTIVE HARDWARE STATUS CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Receipt Printer Card */}
        <div className="bg-white p-4 rounded-xl border-2 border-indigo-200 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-indigo-100 flex items-center justify-center text-indigo-600">
                <Receipt className="w-4 h-4" />
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Active POS Receipt Printer
                </span>
                <h4 className="font-bold text-slate-900 text-sm">
                  {commonPrinters.find((p) => p.id === activeReceiptId)?.name || 'Standard POS'}
                </h4>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-mono text-[10px] font-bold">
              {commonPrinters.find((p) => p.id === activeReceiptId)?.paperWidthMm || 80}mm
            </span>
          </div>

          <div className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-200/80 space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-500">Emulation / Protocol:</span>
              <span className="font-mono font-semibold text-slate-800">
                {commonPrinters.find((p) => p.id === activeReceiptId)?.emulation}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Interface:</span>
              <span className="font-mono font-semibold text-slate-800">
                {commonPrinters.find((p) => p.id === activeReceiptId)?.connectionTypes.join(', ')}
              </span>
            </div>
          </div>
        </div>

        {/* Barcode Printer Card */}
        <div className="bg-white p-4 rounded-xl border-2 border-amber-200 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center text-amber-600">
                <Barcode className="w-4 h-4" />
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Active Barcode Tag Printer
                </span>
                <h4 className="font-bold text-slate-900 text-sm">
                  {commonPrinters.find((p) => p.id === activeBarcodeId)?.name || 'Standard Barcode'}
                </h4>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-mono text-[10px] font-bold">
              {commonPrinters.find((p) => p.id === activeBarcodeId)?.paperWidthMm || 50}x{commonPrinters.find((p) => p.id === activeBarcodeId)?.paperHeightMm || 25}mm
            </span>
          </div>

          <div className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-200/80 space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-500">Resolution:</span>
              <span className="font-mono font-semibold text-slate-800">
                {commonPrinters.find((p) => p.id === activeBarcodeId)?.dpi} DPI
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Supported Media:</span>
              <span className="font-mono font-semibold text-slate-800">Direct Thermal / Wax Ribbon</span>
            </div>
          </div>
        </div>
      </div>

      {/* DIRECT ESC/POS HARDWARE & AUTOMATED CASH DRAWER CONSOLE */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                Direct ESC/POS Hardware & Automated Cash Drawer Kick
              </h3>
              <p className="text-xs text-slate-500">
                Direct raw hardware communication via WebUSB or WebSerial to bypass print dialog delays and pop cash drawer automatically.
              </p>
            </div>
          </div>
          {connectedHwName && (
            <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold border border-emerald-300 flex items-center gap-1.5 self-start sm:self-auto">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>{connectedHwName}</span>
            </span>
          )}
        </div>

        {hardwareNotice && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-center justify-between">
            <span>{hardwareNotice}</span>
            <button onClick={() => setHardwareNotice(null)} className="font-bold text-amber-700 hover:text-amber-900 cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {/* Pairing Actions & Drawer Test Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Pair WebUSB */}
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 font-bold text-xs text-slate-900">
                <Usb className="w-3.5 h-3.5 text-indigo-600" />
                <span>WebUSB Direct Connection</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Direct USB connection for Epson, Star, Xprinter, and TVS thermal receipt printers.
              </p>
            </div>
            <button
              type="button"
              onClick={handlePairUsb}
              disabled={isPairingUsb}
              className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Usb className="w-3.5 h-3.5" />
              <span>{isPairingUsb ? 'Pairing USB...' : 'Pair USB Printer'}</span>
            </button>
          </div>

          {/* Pair WebSerial */}
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 font-bold text-xs text-slate-900">
                <Radio className="w-3.5 h-3.5 text-indigo-600" />
                <span>WebSerial COM Port</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                RS-232 serial or virtual COM port printers (9600 / 38400 / 115200 baud).
              </p>
            </div>
            <button
              type="button"
              onClick={handlePairSerial}
              disabled={isPairingSerial}
              className="w-full py-2 px-3 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{isPairingSerial ? 'Opening COM...' : 'Pair Serial Port'}</span>
            </button>
          </div>

          {/* Drawer Kick Test */}
          <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 font-bold text-xs text-emerald-900">
                <Zap className="w-3.5 h-3.5 text-emerald-600" />
                <span>Cash Drawer Solenoid Kick</span>
              </div>
              <p className="text-[11px] text-emerald-800/80 mt-1">
                Triggers ESC/POS pulse (0x1B 0x70) to test drawer kick without ringing a bill.
              </p>
            </div>
            <button
              type="button"
              onClick={handleTestDrawer}
              disabled={isTestingDrawer}
              className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isTestingDrawer ? 'Pulsing Solenoid...' : 'Test Cash Drawer Kick'}</span>
            </button>
          </div>
        </div>

        {/* Configuration Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100 text-xs">
          <div className="flex items-center justify-between p-3 rounded-lg border border-slate-200">
            <div>
              <span className="font-bold text-slate-800 block">Auto-Kick Drawer on Cash Checkout</span>
              <span className="text-[11px] text-slate-500">Automatically open cash drawer when cash or split cash is tendered</span>
            </div>
            <input
              type="checkbox"
              checked={hwConfig.autoDrawerKickOnCash !== false}
              onChange={(e) => updateHwConfig({ autoDrawerKickOnCash: e.target.checked })}
              className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-lg border border-slate-200">
            <div>
              <span className="font-bold text-slate-800 block">Drawer Kick Solenoid Pin</span>
              <span className="text-[11px] text-slate-500">Pin 2 (Standard ESC/POS 0x00) or Pin 5 (Secondary 0x01)</span>
            </div>
            <select
              value={hwConfig.drawerKickPin || 'pin2'}
              onChange={(e) => updateHwConfig({ drawerKickPin: e.target.value as 'pin2' | 'pin5' })}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
            >
              <option value="pin2">Pin 2 (Drawer 1 / Standard)</option>
              <option value="pin5">Pin 5 (Drawer 2 / Alternate)</option>
            </select>
          </div>
        </div>
      </div>

      {/* COMMON PRINTERS CATALOG GRID */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
            <Cpu className="w-4 h-4 text-indigo-600" />
            <span>Preset Hardware Models Catalog</span>
          </h3>
          <span className="text-xs text-slate-500">
            Click &ldquo;Set as Default&rdquo; or run a real calibration test.
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {commonPrinters.map((printer) => {
            const isSelectedReceipt = activeReceiptId === printer.id;
            const isSelectedBarcode = activeBarcodeId === printer.id;
            const isTesting = testingPrinterId === printer.id;

            return (
              <div
                key={printer.id}
                className={`bg-white rounded-xl border p-4 shadow-xs flex flex-col justify-between transition-all ${
                  isSelectedReceipt
                    ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                    : isSelectedBarcode
                    ? 'border-amber-500 ring-2 ring-amber-500/20'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      {printer.brand}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded ${
                        printer.category === 'receipt_thermal'
                          ? 'bg-indigo-50 text-indigo-700'
                          : printer.category === 'barcode_label'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {printer.category.replace('_', ' ')}
                    </span>
                  </div>

                  <div>
                    <h4 className="font-bold text-slate-900 text-sm leading-snug">{printer.name}</h4>
                    <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                      {printer.recommendedFor}
                    </p>
                  </div>

                  {/* Specifications Badge Pill */}
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] bg-slate-50 p-2 rounded-lg border border-slate-100 font-mono">
                    <div>
                      <span className="text-slate-400 block text-[9px] uppercase">Width</span>
                      <span className="font-semibold text-slate-800">{printer.paperWidthMm}mm</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[9px] uppercase">DPI</span>
                      <span className="font-semibold text-slate-800">{printer.dpi} DPI</span>
                    </div>
                    <div className="col-span-2 pt-1 border-t border-slate-200/60">
                      <span className="text-slate-400 block text-[9px] uppercase">Ports</span>
                      <span className="font-semibold text-slate-700 truncate block">
                        {printer.connectionTypes.join(' • ')}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card Actions */}
                <div className="pt-4 mt-3 border-t border-slate-100 space-y-2">
                  <div className="flex items-center gap-2">
                    {printer.category === 'receipt_thermal' || printer.category === 'laser_sheet' ? (
                      <button
                        type="button"
                        onClick={() => handleSelectReceiptPrinter(printer.id)}
                        className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                          isSelectedReceipt
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        }`}
                      >
                        {isSelectedReceipt ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Active Receipt</span>
                          </>
                        ) : (
                          <span>Use for Receipts</span>
                        )}
                      </button>
                    ) : null}

                    {printer.category === 'barcode_label' || printer.category === 'laser_sheet' ? (
                      <button
                        type="button"
                        onClick={() => handleSelectBarcodePrinter(printer.id)}
                        className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                          isSelectedBarcode
                            ? 'bg-amber-600 text-white shadow-xs'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        }`}
                      >
                        {isSelectedBarcode ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Active Barcode</span>
                          </>
                        ) : (
                          <span>Use for Barcodes</span>
                        )}
                      </button>
                    ) : null}
                  </div>

                  {/* Test Calibration Print */}
                  <button
                    type="button"
                    onClick={() => handleRunCalibrationTest(printer)}
                    disabled={isTesting}
                    className="w-full py-1 px-2 rounded-md bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold border border-slate-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Play className="w-3 h-3 text-indigo-600" />
                    <span>{isTesting ? 'Sending to Hardware...' : 'Print Real Calibration Test'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* HARDWARE RELIABILITY TIPS */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-600 space-y-2">
        <div className="font-bold text-slate-900 flex items-center gap-1.5 text-xs uppercase tracking-wide">
          <HelpCircle className="w-4 h-4 text-indigo-600" />
          <span>Receipt & Barcode Printing Reliability Guide</span>
        </div>
        <ul className="list-disc pl-5 space-y-1 text-[11px] text-slate-600">
          <li>
            <strong>100% Offline & Browser-Independent:</strong> All receipts and tags use standard system print drivers and raw HTML/CSS media queries (<code className="font-mono">@page</code>, <code className="font-mono">size: 80mm</code>). You do not need third-party proprietary browser plugins.
          </li>
          <li>
            <strong>Auto-Cutter Control:</strong> For Epson and Star Micronics printers, ensure your Windows/macOS printer driver has <em>&ldquo;Cut paper after document&rdquo;</em> enabled in Advanced Printing Defaults.
          </li>
          <li>
            <strong>Continuous Roll Alignment:</strong> If barcode tags drift across rolls on Zebra/TSC printers, press and hold the Feed button on the printer for 4 seconds to recalibrate the gap sensor.
          </li>
        </ul>
      </div>
    </div>
  );
};
