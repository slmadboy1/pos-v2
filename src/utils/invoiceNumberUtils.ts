import { Location, StoreSettings, SaleTransaction, ReturnVoucher } from '../types';

/**
 * Extracts a clean uppercase alphanumeric branch code without punctuation.
 * E.g., 'MFS-01' -> 'MFS', 'CLW-02' -> 'CLW', 'MFS-INV-' -> 'MFS', 'MSB-03' -> 'MSB'
 */
export function extractCleanBranchCode(location?: Location | null, fallbackPrefix?: string | null): string {
  const raw = location?.code?.trim() || fallbackPrefix?.trim() || location?.name?.trim() || 'MFS';
  const parts = raw.split(/[-_ ]+/).filter(Boolean);
  const cleanParts = parts.map((p) => p.replace(/[^A-Za-z0-9]/g, '').toUpperCase()).filter(Boolean);
  const nonInvParts = cleanParts.filter((p) => p !== 'INV');
  const primary = nonInvParts[0] || cleanParts[0] || 'MFS';
  return primary.toUpperCase();
}

/**
 * Generates the next standard invoice number following the exact pattern:
 * "branchcodeyymmddxxx"
 * E.g., "MFS261110001"
 *
 * Structure:
 * - branchcode: Location alphanumeric identifier (e.g., MFS, CLW, MSB, WMO)
 * - yy: 2-digit year (e.g., 26 for 2026)
 * - mm: 2-digit month (01-12)
 * - dd: 2-digit day of the month (01-31)
 * - xxx: 3-digit daily incrementing serial number (001, 002, 003...)
 *
 * @param location Current location or branch
 * @param existingSales Array of all sales records to compute the day's sequence & guarantee uniqueness
 * @param storeSettings Store settings for numbering scope
 * @param customDate Optional date override (defaults to current date and time)
 */
export function generateStandardInvoiceNumber(
  location: Location | undefined | null,
  existingSales: SaleTransaction[] = [],
  storeSettings?: StoreSettings,
  customDate: Date = new Date()
): string {
  const yy = String(customDate.getFullYear()).slice(-2);
  const mm = String(customDate.getMonth() + 1).padStart(2, '0');
  const dd = String(customDate.getDate()).padStart(2, '0');

  const numberingScope = storeSettings?.invoiceNumberingScope || 'branch_unique';

  let branchCode = '';
  let candidateSales = existingSales;

  if (numberingScope === 'branch_unique') {
    branchCode = extractCleanBranchCode(location);
    if (location?.id) {
      candidateSales = existingSales.filter((s) => s.locationId === location.id);
    }
  } else {
    // Universal series fallback (HQ continuous sequence)
    const rawHq = (storeSettings?.invoicePrefix || 'INV').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    branchCode = rawHq || 'INV';
    candidateSales = existingSales;
  }

  // Exact standard format: branchcodeyymmddxxx
  const dayPrefix = `${branchCode}${yy}${mm}${dd}`;

  // Find all sales today matching this prefix
  const matching = candidateSales.filter(
    (s) => s.invoiceNumber && s.invoiceNumber.toUpperCase().startsWith(dayPrefix)
  );

  let serial = matching.length + 1;
  let candidateNumber = `${dayPrefix}${String(serial).padStart(3, '0')}`;

  // Ensure absolute uniqueness across all existing sales to prevent any duplicate key collision
  while (
    existingSales.some(
      (s) => s.invoiceNumber && s.invoiceNumber.toUpperCase() === candidateNumber.toUpperCase()
    )
  ) {
    serial++;
    candidateNumber = `${dayPrefix}${String(serial).padStart(3, '0')}`;
  }

  return candidateNumber;
}

/**
 * Generates the next deferred return credit voucher number following:
 * "<BRANCHCODE>RV<YY><MM><DD><XXX>"
 * E.g., "MFSRV261117001"
 */
export function generateReturnVoucherNumber(
  location: Location | undefined | null,
  existingVouchers: ReturnVoucher[] = [],
  storeSettings?: StoreSettings,
  customDate: Date = new Date()
): string {
  const yy = String(customDate.getFullYear()).slice(-2);
  const mm = String(customDate.getMonth() + 1).padStart(2, '0');
  const dd = String(customDate.getDate()).padStart(2, '0');

  const branchCode = extractCleanBranchCode(location, storeSettings?.invoicePrefix || 'MFS');
  const dayPrefix = `${branchCode}RV${yy}${mm}${dd}`;

  const matching = existingVouchers.filter(
    (v) => v.voucherNumber && v.voucherNumber.toUpperCase().startsWith(dayPrefix)
  );

  let serial = matching.length + 1;
  let candidate = `${dayPrefix}${String(serial).padStart(3, '0')}`;

  while (
    existingVouchers.some(
      (v) =>
        (v.voucherNumber && v.voucherNumber.toUpperCase() === candidate.toUpperCase()) ||
        (v.barcode && v.barcode.toUpperCase() === candidate.toUpperCase())
    )
  ) {
    serial++;
    candidate = `${dayPrefix}${String(serial).padStart(3, '0')}`;
  }

  return candidate;
}

export interface ParsedReturnVoucherNumber {
  valid: boolean;
  normalized: string;
  branchCode: string;
  yymmdd: string;
  serial: string;
  matchedLocation?: Location;
}

/**
 * Parses and recognizes a Return Credit Voucher barcode (<BRANCH>RV<YY><MM><DD><XXX>).
 */
export function parseReturnVoucherNumber(
  rawInput: string,
  locations: Location[] = []
): ParsedReturnVoucherNumber {
  const cleaned = String(rawInput || '')
    .trim()
    .replace(/^#/, '')
    .replace(/\s+/g, '')
    .toUpperCase();

  const match = cleaned.match(/^([A-Z0-9]{2,12})RV(\d{2})(\d{2})(\d{2})(\d{3,})$/);
  if (!match) {
    return {
      valid: false,
      normalized: cleaned,
      branchCode: '',
      yymmdd: '',
      serial: '',
    };
  }

  const branchCode = match[1];
  const yymmdd = `${match[2]}${match[3]}${match[4]}`;
  const serial = match[5];
  const matchedLocation = locations.find(
    (loc) => extractCleanBranchCode(loc) === branchCode
  );

  return {
    valid: true,
    normalized: cleaned,
    branchCode,
    yymmdd,
    serial,
    matchedLocation,
  };
}

