import { describe, it, expect } from 'vitest';
import type { StaffUser, StoreSettings } from '../types';
import { INITIAL_STORE_SETTINGS } from '../data/initialData';
import {
  buildEmergencyBackupFilename,
  getSuperuserWipeAuthMode,
  parseSecuredCredentialLength,
  stripOperationalAlertsFromSettings,
  verifySuperuserWipeCredentials,
  WIPE_CONFIRMATION_PHRASE,
} from '../utils/wipeSecurityUtils';
import { validateBackupJsonStructure } from '../utils/securityUtils';

function makeSuperAdmin(overrides: Partial<StaffUser> = {}): StaffUser {
  return {
    id: 'usr_superadmin',
    name: 'Robert Vance',
    username: 'superadmin',
    password: '',
    pin: '',
    role: 'super_admin',
    assignedLocationId: 'all',
    email: 'md@royalsilkmills.com',
    phone: '+1 555 0100',
    active: true,
    createdAt: '2026-01-01',
    lastLogin: '',
    ...overrides,
  };
}

describe('High-Security Operational Wipe Utilities (#btn-wipe-operational-data)', () => {
  describe('verifySuperuserWipeCredentials & getSuperuserWipeAuthMode', () => {
    it('strictly verifies cleartext superuser password and PIN', () => {
      const admin = makeSuperAdmin({ password: 'Royal@Password99', pin: '4826' });

      expect(getSuperuserWipeAuthMode(admin, [admin])).toBe('cleartext');

      expect(
        verifySuperuserWipeCredentials({
          enteredCredential: 'Royal@Password99',
          currentUser: admin,
          staffUsers: [admin],
        })
      ).toEqual({ authorized: true, mode: 'cleartext' });

      expect(
        verifySuperuserWipeCredentials({
          enteredCredential: '4826',
          currentUser: admin,
          staffUsers: [admin],
        })
      ).toEqual({ authorized: true, mode: 'cleartext' });

      const bad = verifySuperuserWipeCredentials({
        enteredCredential: 'WrongPass',
        currentUser: admin,
        staffUsers: [admin],
      });
      expect(bad.authorized).toBe(false);
      expect(bad.error).toContain('Incorrect superuser password');

      const empty = verifySuperuserWipeCredentials({
        enteredCredential: '   ',
        currentUser: admin,
        staffUsers: [admin],
      });
      expect(empty.authorized).toBe(false);
      expect(empty.error).toContain('required');
    });

    it('uses localStorage fallback staff credentials when synced runtime state has masked values', () => {
      const maskedAdmin = makeSuperAdmin({
        password: '[SECURED_10]',
        pin: '[SECURED_PIN_4]',
      });
      const localCachedAdmin = makeSuperAdmin({
        password: 'RealSecret',
        pin: '1357',
      });

      expect(
        verifySuperuserWipeCredentials({
          enteredCredential: 'RealSecret',
          currentUser: maskedAdmin,
          staffUsers: [maskedAdmin],
          localStorageStaffUsers: [localCachedAdmin],
        })
      ).toEqual({ authorized: true, mode: 'cleartext' });

      const bad = verifySuperuserWipeCredentials({
        enteredCredential: '1234567890', // matches length 10, but cleartext exists in localStorage so must match strictly
        currentUser: maskedAdmin,
        staffUsers: [maskedAdmin],
        localStorageStaffUsers: [localCachedAdmin],
      });
      expect(bad.authorized).toBe(false);
    });

    it('handles cloud-masked [SECURED_<len>] credentials without falsely locking out synced super admins', () => {
      const cloudSyncedAdmin = makeSuperAdmin({
        password: '[SECURED_10]',
        pin: '[SECURED_PIN_4]',
      });

      expect(parseSecuredCredentialLength('[SECURED_10]')).toBe(10);
      expect(parseSecuredCredentialLength('[SECURED_PIN_4]')).toBe(4);
      expect(getSuperuserWipeAuthMode(cloudSyncedAdmin, [cloudSyncedAdmin])).toBe('cloud_masked');

      // Matching 10-char password or 4-digit PIN passes cleanly
      expect(
        verifySuperuserWipeCredentials({
          enteredCredential: 'MyCloudPwd',
          currentUser: cloudSyncedAdmin,
          staffUsers: [cloudSyncedAdmin],
        })
      ).toEqual({ authorized: true, mode: 'cloud_masked' });

      expect(
        verifySuperuserWipeCredentials({
          enteredCredential: '9988',
          currentUser: cloudSyncedAdmin,
          staffUsers: [cloudSyncedAdmin],
        })
      ).toEqual({ authorized: true, mode: 'cloud_masked' });

      // Mismatched length is rejected
      const wrongLen = verifySuperuserWipeCredentials({
        enteredCredential: 'short',
        currentUser: cloudSyncedAdmin,
        staffUsers: [cloudSyncedAdmin],
      });
      expect(wrongLen.authorized).toBe(false);
      expect(wrongLen.error).toContain('secured cloud superuser password');
    });

    it('prevents Catch-22 lockout when default super_admin has no password or PIN configured', () => {
      const freshAdmin = makeSuperAdmin({ password: '', pin: '' });

      expect(getSuperuserWipeAuthMode(freshAdmin, [freshAdmin])).toBe('session_unconfigured');
      expect(
        verifySuperuserWipeCredentials({
          enteredCredential: '',
          currentUser: freshAdmin,
          staffUsers: [freshAdmin],
        })
      ).toEqual({ authorized: true, mode: 'session_unconfigured' });
    });

    it('rejects non-superadmin, dummy admin, and staged sandbox users even if credentials match', () => {
      const dummyAdmin = makeSuperAdmin({
        id: 'usr_dummy',
        isDummyAdmin: true,
        password: 'DummyPass',
      });
      const realManager = makeSuperAdmin({
        id: 'usr_mgr',
        role: 'store_manager',
        password: 'MgrPassword',
      });
      const stagedSuper = makeSuperAdmin({
        id: 'usr_staged',
        isStaged: true,
        password: 'StagedPassword',
      });

      expect(
        verifySuperuserWipeCredentials({
          enteredCredential: 'DummyPass',
          currentUser: dummyAdmin,
          staffUsers: [dummyAdmin],
        }).authorized
      ).toBe(false);

      expect(
        verifySuperuserWipeCredentials({
          enteredCredential: 'MgrPassword',
          currentUser: realManager,
          staffUsers: [realManager],
        }).authorized
      ).toBe(false);

      expect(
        verifySuperuserWipeCredentials({
          enteredCredential: 'StagedPassword',
          currentUser: stagedSuper,
          staffUsers: [stagedSuper],
        }).authorized
      ).toBe(false);
    });
  });

  describe('stripOperationalAlertsFromSettings', () => {
    it('clears all stale alert ID tracking arrays while preserving business settings and branding', () => {
      const settingsWithAlerts: StoreSettings = {
        ...INITIAL_STORE_SETTINGS,
        businessName: 'Royal Silk Emporium',
        currencyCode: 'LKR',
        currencySymbol: 'Rs',
        gstinTaxId: 'TAX-9988-LKR',
        acknowledgedSecurityAlertIds: ['sec_1', 'sec_2'],
        resolvedSecurityAlertIds: ['sec_1'],
        clearedSecurityAlertIds: ['sec_3'],
        resolvedOperationalAlertIds: ['op_1'],
        clearedOperationalAlertIds: ['op_2'],
        resolvedFloatAlertIds: ['flt_1'],
        clearedFloatAlertIds: ['flt_2'],
      };

      const cleaned = stripOperationalAlertsFromSettings(settingsWithAlerts);

      expect(cleaned.businessName).toBe('Royal Silk Emporium');
      expect(cleaned.currencyCode).toBe('LKR');
      expect(cleaned.gstinTaxId).toBe('TAX-9988-LKR');
      expect(cleaned.acknowledgedSecurityAlertIds).toEqual([]);
      expect(cleaned.resolvedSecurityAlertIds).toEqual([]);
      expect(cleaned.clearedSecurityAlertIds).toEqual([]);
      expect(cleaned.resolvedOperationalAlertIds).toEqual([]);
      expect(cleaned.clearedOperationalAlertIds).toEqual([]);
      expect(cleaned.resolvedFloatAlertIds).toEqual([]);
      expect(cleaned.clearedFloatAlertIds).toEqual([]);
    });
  });

  describe('buildEmergencyBackupFilename & constants', () => {
    it('creates a filesystem-safe pre-wipe backup filename and keeps expected confirmation phrase', () => {
      const fixedDate = new Date('2026-11-22T09:15:30.123Z');
      const name = buildEmergencyBackupFilename(fixedDate);
      expect(name).toBe('RoyalFabrics_EMERGENCY_PRE_WIPE_BACKUP_2026-11-22T09-15-30-123Z.json');
      expect(WIPE_CONFIRMATION_PHRASE).toBe('WIPE ALL OPERATIONAL DATA');
    });
  });

  describe('validateBackupJsonStructure for complete pre-wipe snapshots', () => {
    it('accepts full 35-collection snapshot and rejects corrupted array collections', () => {
      const fullSnapshot = {
        version: '2.6',
        storeSettings: INITIAL_STORE_SETTINGS,
        locations: [],
        staffUsers: [],
        fabrics: [],
        suppliers: [],
        supplierTransactions: [],
        supplierPaymentReminders: [],
        vendorReturns: [],
        bankAccounts: [],
        sales: [],
        returns: [],
        returnVouchers: [],
        customers: [],
        customerCreditAccounts: [],
        customerCreditTxs: [],
        cheques: [],
        cashTransactions: [],
        handExchanges: [],
        wholesaleOrders: [],
        purchaseOrders: [],
        inwardPurchaseOrders: [],
        goodsReceivedNotes: [],
        tailoringOrders: [],
        dayClosingReports: [],
        stockTransferNotes: [],
        stockTransfers: [],
        interBranchSettlements: [],
        fabricRemnants: [],
        shifts: [],
        activityLogs: [],
        whatsAppNotifications: [],
        branchChats: [],
        storefrontSessions: [],
        floatDiscrepancyAlerts: [],
        systemAlerts: [],
      };

      expect(validateBackupJsonStructure(fullSnapshot)).toEqual({ valid: true });

      expect(
        validateBackupJsonStructure({
          ...fullSnapshot,
          tailoringOrders: 'not-an-array',
        }).valid
      ).toBe(false);

      expect(
        validateBackupJsonStructure({
          ...fullSnapshot,
          systemAlerts: { broken: true },
        }).valid
      ).toBe(false);
    });
  });
});
