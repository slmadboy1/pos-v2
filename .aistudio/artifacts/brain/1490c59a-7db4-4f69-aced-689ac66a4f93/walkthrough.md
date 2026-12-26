# Security Summary

This pass addresses ten security boundaries across authentication, database transport, data exposure, and abuse controls while preserving the existing double-entry GL, stock ledger, AVCO costing, idempotency, and ACID transaction flows:

1. **Immediate Session Revocation & Live Authorization Re-Resolution**
   - Every authoritative MySQL and Firestore operation re-resolves the active staff record from the database (`staff_users` / `staffUsers`) by `staffId`.
   - Disabled accounts (`ACCOUNT_INVALID_OR_DEACTIVATED`), live role downgrades, and branch reassignments take effect immediately rather than trusting 24-hour signed cookie claims.
   - Added `sessionVersion` to staff records and signed tokens; any password, PIN, role, branch, or active-status change (or explicit reset) bumps `sessionVersion` and rejects older tokens (`401 SESSION_REVOKED`).

2. **Elimination of Broad Table Reads & Addition of Scoped Queries**
   - Generic `/api/db/mysql/fetch-table` reads of sensitive financial, ledger, inventory-movement, customer PII, vendor, audit, and staff tables are disabled (`403 BROAD_TABLE_READ_DISABLED`).
   - Replaced client table dumps with role-checked, branch-scoped, field-restricted, date-bounded, paginated `/api/erp/query/*` endpoints (`sales`, `ledger`, `cash-treasury`, `customers`, `suppliers`, `audit-events`, `stock`, `staff`).

3. **Server-Owned Production MySQL Configuration & Strict TLS**
   - Production clients cannot pass custom `host`, `port`, `username`, `password`, `database`, or `sslMode` overrides (`403 CLIENT_MYSQL_CONFIG_FORBIDDEN`), selecting only the active provider while the server loads credentials from environment/secrets. An explicit `ERP_SELF_HOSTED_DB_CONFIG=true` mode restricts custom endpoints solely to verified Super Admins.
   - Production MySQL TLS connections enforce certificate verification (`rejectUnauthorized: true`) with `MYSQL_SSL_CA` / `MYSQL_SSL_CA_PATH` support.

4. **DNS-Resolved SSRF Protection & IP-Pinned Connections**
   - All DNS records returned for MySQL destinations are checked against loopback, RFC1918, link-local / cloud metadata (`169.254.169.254`), multicast, CGNAT, ULA/private IPv6 (`fc00::/7`, `fe80::/10`, `::1`), and IPv4-mapped IPv6 ranges (`SSRF_DNS_PRIVATE_IP`).
   - Connections open directly against the validated pinned IP while preserving TLS SNI and hostname certificate identity checks against DNS rebinding.

5. **Versioned Server-Controlled Migrations, Sealed Bootstrap & Shared Rate Limiting**
   - Arbitrary browser-supplied SQL on `/api/db/mysql/migrate-now` is rejected (`403 ARBITRARY_MIGRATION_SQL_FORBIDDEN`) in favor of idempotent server-defined versions tracked in `schema_migrations`.
   - Initial administrator setup requires both `ERP_BOOTSTRAP_ENABLED=true` and `ERP_BOOTSTRAP_SECRET` on an uninitialized database, then writes a permanent seal (`erp_bootstrap_state` / `systemSecurity/bootstrapState`) so an empty `staff_users` table can never re-open bootstrap.
   - Rate limiting supports shared Redis (`REDIS_URL`) via atomic Lua scripts and ignores `X-Forwarded-For` unless `TRUST_PROXY` is explicitly configured.

## Remaining Attack Surface & Deployment Assumptions
- Server host compromise or exposure of `SESSION_SECRET`, `ERP_BOOTSTRAP_SECRET`, `MYSQL_*` credentials, or Firebase Admin IAM permissions bypasses application-layer checks.
- Client-side JavaScript compromise (XSS or unlocked unattended POS browser) allows actions under the signed-in terminal operator's permissions until logout or `sessionVersion` revocation.
- Horizontal deployments require `REDIS_URL` (and optionally `RATE_LIMIT_REQUIRE_REDIS=true`) for shared cross-instance rate limiting.

## PoC Verification

All checks verified automatically by executing the full Vitest suite including `src/__tests__/securityHardeningV9.test.ts` (HTTP Express harness backed by `AcidSqlCluster` and `AcidFirestoreCluster`, plus mocked DNS lookup and mock Redis RESP executor):

- **Disabled user & live role/branch change enforcement**: Verified an unexpired token issued to a `store_manager` is rejected immediately (`403 ACCOUNT_INVALID_OR_DEACTIVATED`) after `active = 0`, immediately blocked (`403 OVERRIDE_REQUIRED` / `RBAC_FORBIDDEN`) after role demotion to `cashier`, and immediately blocked (`403 BRANCH_SCOPE_DENIED`) after `assignedLocationId` reassignment.
- **Session version revocation (`sessionVersion`)**: Verified `upsertMySqlStaffWithCredentials` and `upsertFirestoreStaffWithCredentials` increment `sessionVersion` on security updates and reject prior tokens with `401 SESSION_REVOKED`.
- **Broad read removal & scoped query checks**: Verified `403 BROAD_TABLE_READ_DISABLED` on generic table reads even for `super_admin`, while `/api/erp/query/*` strips cost/margin fields and PII emails/notes for cashiers and masks bank account numbers.
- **Server-owned config, strict TLS & SSRF pinning**: Verified `403 CLIENT_MYSQL_CONFIG_FORBIDDEN` on client DB overrides in `NODE_ENV=production`, forced `rejectUnauthorized: true` ignoring disable flags, rejection of DNS results resolving to private/IMDS IPs, and pinned IP sockets with original hostname TLS SNI.
- **Sealed bootstrap, server migrations & Redis rate limits**: Verified one-time bootstrap remains locked after permanent seal even with zero `staff_users` rows, versioned `schema_migrations` track idempotently, and Redis Lua rate limiting returns `429 RATE_LIMIT_EXCEEDED` while ignoring untrusted `X-Forwarded-For` headers.
