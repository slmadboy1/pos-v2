import { describe, it, expect } from 'vitest';
import {
  SYSTEM_NAME,
  SYSTEM_MONOGRAM,
  getOrgHeaderDisplay,
  formatDocumentTitle,
} from '../utils/systemBrand';

describe('RAZT system branding and dynamic organization display', () => {
  it('uses RAZT as the fixed system name and RZ monogram', () => {
    expect(SYSTEM_NAME).toBe('RAZT');
    expect(SYSTEM_MONOGRAM).toBe('RZ');
  });

  it('keeps organization name dynamic without appending OS and flags RAZT system badge', () => {
    expect(getOrgHeaderDisplay("HANIFFA'S")).toEqual({
      orgLabel: "HANIFFA'S",
      hasCustomOrg: true,
    });
    expect(getOrgHeaderDisplay('Royal Silk Mills & Textile Emporium')).toEqual({
      orgLabel: 'Royal Silk Mills & Textile Emporium',
      hasCustomOrg: true,
    });
    expect(getOrgHeaderDisplay('')).toEqual({
      orgLabel: 'RAZT',
      hasCustomOrg: false,
    });
    expect(getOrgHeaderDisplay('RAZT')).toEqual({
      orgLabel: 'RAZT',
      hasCustomOrg: false,
    });
  });

  it('formats browser document title dynamically with org name + RAZT', () => {
    expect(formatDocumentTitle("HANIFFA'S")).toBe("HANIFFA'S | RAZT");
    expect(formatDocumentTitle('Al Noor Textiles')).toBe('Al Noor Textiles | RAZT');
    expect(formatDocumentTitle('')).toBe('RAZT');
    expect(formatDocumentTitle('   ')).toBe('RAZT');
    expect(formatDocumentTitle('RAZT')).toBe('RAZT');
  });
});
