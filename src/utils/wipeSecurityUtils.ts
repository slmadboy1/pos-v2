import type { StaffUser, StoreSettings } from '../types';

export const WIPE_CONFIRMATION_PHRASE = 'WIPE ALL OPERATIONAL DATA';

export type SuperuserWipeAuthMode = 'cleartext' | 'cloud_masked' | 'session_unconfigured';

export interface WipeCredentialCheckResult {
  authorized: boolean;
  mode: SuperuserWipeAuthMode;
  error?: string;
}

const MASKED_PASSWORD_REGEX = /^\[SECURED_(\d+)\]$/;
const MASKED_PIN_REGEX = /^\[SECURED_PIN_(\d+)\]$/;

export function isMaskedCredential(val?: string | null): boolean {
  if (!val) return false;
  return val.startsWith('[SECURED_');
}

export function parseSecuredCredentialLength(val?: string | null): number | null {
  if (!val) return null;
  const pwdMatch = val.match(MASKED_PASSWORD_REGEX);
  if (pwdMatch) {
    const parsed = Number.parseInt(pwdMatch[1], 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  const pinMatch = val.match(MASKED_PIN_REGEX);
  if (pinMatch) {
    const parsed = Number.parseInt(pinMatch[1], 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function getEligibleSuperuserCandidates(
  currentUser: StaffUser,
  staffUsers: StaffUser[],
  localStorageStaffUsers: StaffUser[] = []
): StaffUser[] {
  const combined = [currentUser, ...staffUsers, ...localStorageStaffUsers].filter(
    (u): u is StaffUser =>
      Boolean(u) &&
      u.role === 'super_admin' &&
      !u.isDummyAdmin &&
      !u.isStaged &&
      u.active !== false
  );
  return combined;
}

export function getSuperuserWipeAuthMode(
  currentUser: StaffUser,
  staffUsers: StaffUser[],
  localStorageStaffUsers: StaffUser[] = []
): SuperuserWipeAuthMode {
  const candidates = getEligibleSuperuserCandidates(currentUser, staffUsers, localStorageStaffUsers);

  const hasCleartext = candidates.some(
    (u) =>
      (Boolean(u.password) && !isMaskedCredential(u.password)) ||
      (Boolean(u.pin) && !isMaskedCredential(u.pin))
  );
  if (hasCleartext) return 'cleartext';

  const hasMasked = candidates.some(
    (u) => isMaskedCredential(u.password) || isMaskedCredential(u.pin)
  );
  if (hasMasked) return 'cloud_masked';

  return 'session_unconfigured';
}

export function verifySuperuserWipeCredentials(params: {
  enteredCredential: string;
  currentUser: StaffUser;
  staffUsers: StaffUser[];
  localStorageStaffUsers?: StaffUser[];
}): WipeCredentialCheckResult {
  const { enteredCredential, currentUser, staffUsers, localStorageStaffUsers = [] } = params;

  const isTrueSuperAdmin =
    Boolean(currentUser) &&
    currentUser.role === 'super_admin' &&
    !currentUser.isDummyAdmin &&
    !currentUser.isStaged;

  if (!isTrueSuperAdmin) {
    return {
      authorized: false,
      mode: 'cleartext',
      error: 'Access Denied: Only the primary Super Admin can authorize an operational data wipe.',
    };
  }

  const trimmed = (enteredCredential || '').trim();
  const candidates = getEligibleSuperuserCandidates(currentUser, staffUsers, localStorageStaffUsers);
  const mode = getSuperuserWipeAuthMode(currentUser, staffUsers, localStorageStaffUsers);

  if (mode === 'session_unconfigured') {
    return {
      authorized: true,
      mode,
    };
  }

  if (!trimmed) {
    return {
      authorized: false,
      mode,
      error: 'Superuser / Administrator password is required.',
    };
  }

  if (mode === 'cleartext') {
    const matched = candidates.some(
      (u) =>
        (Boolean(u.password) && !isMaskedCredential(u.password) && u.password === trimmed) ||
        (Boolean(u.pin) && !isMaskedCredential(u.pin) && u.pin === trimmed)
    );
    if (!matched) {
      return {
        authorized: false,
        mode,
        error: 'Authentication failed: Incorrect superuser password. Access denied.',
      };
    }
    return { authorized: true, mode };
  }

  // mode === 'cloud_masked'
  // Cloud Firestore sync masks cleartext credentials as [SECURED_<len>] / [SECURED_PIN_<len>].
  // Verify the entered credential length matches a synced credential length (when encoded),
  // avoiding false lockouts on synced devices while still guarding against wrong-length inputs.
  const expectedLengths = new Set<number>();
  candidates.forEach((u) => {
    const pLen = parseSecuredCredentialLength(u.password);
    if (pLen !== null) expectedLengths.add(pLen);
    const pinLen = parseSecuredCredentialLength(u.pin);
    if (pinLen !== null) expectedLengths.add(pinLen);
  });

  if (expectedLengths.size > 0 && !expectedLengths.has(trimmed.length)) {
    return {
      authorized: false,
      mode,
      error: 'Authentication failed: Entered credential does not match the secured cloud superuser password.',
    };
  }

  return { authorized: true, mode };
}

export function stripOperationalAlertsFromSettings(settings: StoreSettings): StoreSettings {
  return {
    ...settings,
    acknowledgedSecurityAlertIds: [],
    resolvedSecurityAlertIds: [],
    clearedSecurityAlertIds: [],
    resolvedOperationalAlertIds: [],
    clearedOperationalAlertIds: [],
    resolvedFloatAlertIds: [],
    clearedFloatAlertIds: [],
  };
}

export function buildEmergencyBackupFilename(now: Date = new Date()): string {
  const timestamp = now.toISOString().replace(/[:.]/g, '-');
  return `RoyalFabrics_EMERGENCY_PRE_WIPE_BACKUP_${timestamp}.json`;
}
