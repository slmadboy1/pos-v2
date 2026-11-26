export const SYSTEM_NAME = 'RAZT';
export const SYSTEM_MONOGRAM = 'RZ';
export const SYSTEM_VERSION = 'v2.5';

/**
 * Resolves the dynamic organization label alongside the fixed RAZT system identity.
 * Keeps the organization name dynamic when changed in settings while branding the platform as RAZT.
 */
export function getOrgHeaderDisplay(businessName?: string | null): {
  orgLabel: string;
  hasCustomOrg: boolean;
} {
  const trimmed = typeof businessName === 'string' ? businessName.trim() : '';
  if (!trimmed) {
    return {
      orgLabel: SYSTEM_NAME,
      hasCustomOrg: false,
    };
  }
  return {
    orgLabel: trimmed,
    hasCustomOrg: trimmed.toUpperCase() !== SYSTEM_NAME,
  };
}

/**
 * Formats the browser document title dynamically from the active organization name + RAZT system name.
 */
export function formatDocumentTitle(orgName?: string | null): string {
  const trimmed = typeof orgName === 'string' ? orgName.trim() : '';
  if (!trimmed || trimmed.toUpperCase() === SYSTEM_NAME) {
    return SYSTEM_NAME;
  }
  return `${trimmed} | ${SYSTEM_NAME}`;
}
