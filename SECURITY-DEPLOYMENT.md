# Production security release checklist

This project implements controls mapped to OWASP Top 10:2025, not an OWASP certification. Do not expose live student records until all checks pass.

## Operator-only enrollment

Use Node 24. Use a dedicated random 32-byte MFA encryption key (64 hex characters), separate from AUTH_SECRET. Set it locally in .env and in the deployed environment for the same database. Protect it with the hosting secret store. Losing or changing it without re-enrolling all accounts prevents enrolled users from signing in. Never commit or share the key, authenticator seeds, passwords or database URIs.

Production administrators are required to enroll in TOTP. Enrolled member accounts also require TOTP. A local database operator enrolls an existing account after verifying its identity; there is no unauthenticated web enrollment/reset endpoint. Rotate legacy passwords first if necessary.

    node --env-file=.env scripts/reset-account-password.mjs "<existing-account-email>"
    node --env-file=.env scripts/enroll-mfa.mjs "<existing-account-email>"

Only use --replace when the verified account owner needs authenticator recovery. The script invalidates older sessions. A password reset alone does not remove MFA. Existing users and assignments remain intact.

Production requires a valid HTTPS APP_BASE_URL, non-demo configuration, MongoDB URI with verified TLS, strong AUTH_SECRET and MFA_ENCRYPTION_KEY. Use a separate test database and secrets on preview. CSP enforces a per-request script nonce by default in production; CSP_MODE=report-only may be used temporarily in an isolated preview for compatibility checks, never as proof of production protection. Check browser console and all SSR hydration/route transitions before release.

## Verification gates

    node scripts/check-repository-security.mjs
    npm ci
    npm audit
    npm audit signatures
    npm test
    npm run build
    npm run typecheck

Do not force dependency upgrades or regenerate the lockfile in CI. Commit reviewed lockfile changes. Require the Security and build checks workflow before merging; configure branch protection and dependency review in GitHub. Enable secret scanning and review Git history separately. The lightweight checkout scanner does not prove that secrets are absent.

## Deployment validation

Use synthetic users and candidate data in a separate preview database. Verify direct unauthenticated access is rejected; a second employee cannot read or edit the first employee's EOD, tasks, candidate assignments or company applications; viewer cannot edit; removed/deactivated members and revoked grants fail on subsequent requests; old sessions after password changes fail; production admins without enrollment or without a valid code fail; a used code cannot issue a second session even from parallel requests. Validate actual response headers including fresh CSP nonces and HSTS. Test import limits, malicious-looking input as literal text, cache isolation and error responses.

## Operational protections

- Vercel: protect preview deployments; configure WAF/rate limits, TLS, deployment protection and approved domains.
- MongoDB Atlas: restrict network access, use a dedicated least-privilege app identity, encrypt at rest, test backups and restoration. Protect database and MFA keys separately.
- Admin Activity Logs: review recorded failures and threshold alerts. Alerts refresh while open. Export security events to an access-controlled external append-only logging service and configure off-hours notifications and incident response. Application logs are not immutable; logging failures are not equivalent to no attacks.
- Periodically re-audit dependencies, secrets, permissions and data retention. Commission authenticated application penetration testing before a public release.

A01-A10 require ongoing verification; passing CI is necessary but insufficient.
