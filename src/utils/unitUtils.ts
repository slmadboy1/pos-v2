/**
 * Unit of Measure Formatting Utilities for Textile ERP & POS
 * Handles 'pieces' / 'pcs', 'meters' / 'm', 'yards' / 'yd', 'rolls' / 'roll'
 */

export function formatUnitQuantity(
  quantity: number,
  unit?: string,
  options?: { short?: boolean; precision?: number }
): string {
  const num = typeof quantity === 'number' && !isNaN(quantity) ? quantity : 0;
  const u = (unit || 'meters').toLowerCase().trim();
  const isPiece = u === 'pieces' || u === 'piece' || u === 'pcs';
  const isYard = u === 'yards' || u === 'yard' || u === 'yd';
  const isRoll = u === 'rolls' || u === 'roll';

  const defaultPrecision = isPiece ? 0 : Number.isInteger(num) ? 0 : 1;
  const precision = options?.precision ?? defaultPrecision;
  const formattedNum = precision === 0 ? Math.round(num).toString() : num.toFixed(precision);

  if (isPiece) {
    if (options?.short) {
      return `${formattedNum} pcs`;
    }
    const count = Number(formattedNum);
    return `${formattedNum} ${count === 1 ? 'piece' : 'pieces'}`;
  }

  if (isYard) {
    if (options?.short) {
      return `${formattedNum} yd`;
    }
    const count = Number(formattedNum);
    return `${formattedNum} ${count === 1 ? 'yard' : 'yards'}`;
  }

  if (isRoll) {
    if (options?.short) {
      return `${formattedNum} roll${Number(formattedNum) === 1 ? '' : 's'}`;
    }
    const count = Number(formattedNum);
    return `${formattedNum} ${count === 1 ? 'roll' : 'rolls'}`;
  }

  // Default: meters
  if (options?.short) {
    return `${formattedNum}m`;
  }
  return `${formattedNum}m`;
}

export function getUnitNoun(unit?: string, count: number = 1): string {
  const u = (unit || 'meters').toLowerCase().trim();
  if (u === 'pieces' || u === 'piece' || u === 'pcs') {
    return count === 1 ? 'piece' : 'pieces';
  }
  if (u === 'yards' || u === 'yard' || u === 'yd') {
    return count === 1 ? 'yard' : 'yards';
  }
  if (u === 'rolls' || u === 'roll') {
    return count === 1 ? 'roll' : 'rolls';
  }
  return count === 1 ? 'meter' : 'meters';
}

export function getUnitAbbreviation(unit?: string): string {
  const u = (unit || 'meters').toLowerCase().trim();
  if (u === 'pieces' || u === 'piece' || u === 'pcs') return 'pcs';
  if (u === 'yards' || u === 'yard' || u === 'yd') return 'yd';
  if (u === 'rolls' || u === 'roll') return 'roll';
  return 'm';
}
