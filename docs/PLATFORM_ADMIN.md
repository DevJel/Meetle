# MEETLE Platform Admin Control Plane

The **Platform Admin Control Plane** is a dedicated, Super Admin–only operational console for managing users, administrators, tenant workspaces, external service bindings, global security policies, live topology health, and platform-wide audit trails.

## 1. Unified Sign-In & Automatic Routing

MEETLE uses a **single `/login` page** for all roles with no public admin route links or backend disclosures:

- Regular users (`org_admin`, `manager`, `host`, `viewer`) authenticate and are routed to `/dashboard`.
- Accounts holding the **`super_admin`** role authenticate through the exact same form (password or Email OTP) and are automatically routed to the dedicated Control Plane shell at **`/platform-admin`**.
- Non–Super Admin sessions attempting to visit `/platform-admin/*` are blocked in both the UI and every `/api/platform/*` API endpoint (`403 Forbidden`).

### Environment Variable Bootstrap

You can optionally bootstrap a dedicated Platform Admin account via server-side environment variables (never commit real secrets or prefix with `VITE_`):

```env
PLATFORM_ADMIN_EMAIL=platform-admin@yourdomain.com
PLATFORM_ADMIN_PASSWORD=REPLACE_WITH_STRONG_PASSWORD
PLATFORM_ADMIN_NAME=Platform Administrator
```

When configured, the server ensures this account exists with the `super_admin` role on startup.

## 2. Control Plane Routes

| Route | Section | Purpose |
|---|---|---|
| `/platform-admin` | Topology & Overview | Live SVG bonding topology graph connecting core services, tenants, admins, and providers with animated packet flows, KPI counters, and radial health gauges |
| `/platform-admin/users` | Users & Admins | Cross-tenant user directory, status controls (active/suspended), MFA toggle, global role promotion/demotion, and safe non-self user deletion |
| `/platform-admin/workspaces` | Workspaces | List, inspect, provision new tenant workspaces, update plan/policies (`mfaRequired`, `ssoEnforced`), and jump into any workspace dashboard |
| `/platform-admin/health` | Health & Flows | Live service health matrix, latency/error telemetry charts, and provider availability snapshot |
| `/platform-admin/bindings` | Bindings | Presence-only diagnostics (never returns secret values) and live connectivity tests for AWS SES SMTP, Webhook Relay, Microsoft Teams, Zoom, Google Meet, Webex, and storage |
| `/platform-admin/settings` | Settings | Global platform configuration enforced live across APIs and UI |
| `/platform-admin/audit` | Global Audit | Cross-tenant append-only compliance log with search filtering and formula-safe CSV export |

## 3. Global Settings & Live Feature Flags

Changes saved under **Settings** (`/platform-admin/settings`) take effect immediately on both the Express (`server.ts`) and Cloudflare Pages Functions (`functions/api/[[route]].ts`) backends:

- **Identity & Access**
  - `allowPublicSignup`: Toggle open workspace creation on `/login` (invite-only mode when off).
  - `requireGlobalMfa`: Require Email OTP 2FA for all sign-ins across every workspace.
  - `passwordMinLength`, `sessionTtlHours`, `otpExpiryMinutes`: Global security policy thresholds.
- **Maintenance Banner**
  - `maintenanceMode` & `maintenanceMessage`: Displayed cleanly on `/login` via `GET /api/bootstrap`.
- **Feature Flags (`features`)**
  - `guestInvites`: Controls `POST /api/bookings/:id/share`, `POST /api/invites/schedule`, and dashboard Invite buttons.
  - `customEmbeds`: Controls dashboard Embed buttons and embeddable scheduling actions.
  - `calendarIcs`: Controls `GET /api/bookings/:id/ics` and dashboard `.ics` export buttons.
  - `autoLinkProvisioning`: Controls automatic meeting room provisioning on `POST /api/meetings/generate`.
- **Provider Bindings (`enabledBindings`)**
  - Individually enable or disable conferencing providers (`ms_teams`, `zoom`, `google_meet`, `webex`, `jitsi`, `slack`, `discord`, `phone`, `in_person`, `custom`) globally.

## 4. Security Architecture

- **Presence-only binding inspection**: `/api/platform/config` and `/api/platform/bindings/test` report only boolean configuration flags and sanitized health messages—raw credentials never leave the server.
- **Strict self-protection**: Super Admins cannot delete their own active account through `/api/platform/users/:userId`.
- **Brute-force protection**: Password login enforces a sliding-window rate limit (10 failed attempts per email+IP per 15 minutes → `429 Too Many Requests`).
- **HTTP security headers**: Express serves `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Strict-Transport-Security` (in production), and `X-Frame-Options: SAMEORIGIN` (relaxed only for `/book?embed=1` iframe embeds).
- **Dual-runtime parity**: Every `/api/platform/*` route is implemented identically on Express and Cloudflare Pages Functions.
