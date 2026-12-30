# MEETLE API Reference

All endpoints are served with route parity by:

- **Express (`server.ts`)** during local development and Node.js hosting
- **Cloudflare Pages Functions (`functions/api/[[route]].ts`)** on Cloudflare Pages

Base path: `/api`

---

## Core & Health

### `GET /api/health`
Minimal liveness response without disclosing runtime internals or provider configuration:

```json
{ "status": "ok" }
```

### `GET /api/bootstrap`
Fetches initial state in a single request:
`{ eventTypes, bookings, settingsPayload, liveProviders, storageMode, platformSettings, setupRequired, unreadNotifications }`.

Unauthenticated callers receive sanitized slot occupancy (no guest PII) and public `platformSettings`.

---

## Authentication & Password Self-Service

| Method | Route | Auth | Description |
|---|---|---|---|
| `GET` | `/api/auth/status` | Public | Returns `{ setupRequired, allowPublicSignup }` |
| `POST` | `/api/auth/setup` | Public (first run) | Bootstraps initial workspace & owner account |
| `POST` | `/api/auth/login` | Public | Password sign-in (rate-limited: 10 failures / 15 min per email+IP → `429`). Returns `defaultRoute` (`/platform-admin` for `super_admin`, `/dashboard` otherwise) |
| `POST` | `/api/auth/otp/request` | Public | Sends a 6-digit Email OTP challenge |
| `POST` | `/api/auth/otp/verify` | Public | Verifies Email OTP challenge and issues Bearer session token |
| `POST` | `/api/auth/register` | Public / Invite | Creates account (respects `allowPublicSignup` unless invited) |
| `POST` | `/api/auth/password/reset/request` | Public | Non-enumerating Email OTP password reset request |
| `POST` | `/api/auth/password/reset/confirm` | Public | Verifies reset OTP, applies password policy, clears login rate limits, logs audit event, and sends security alert email |
| `POST` | `/api/auth/password/change` | Bearer | Verifies current password, updates hash, logs audit event, and sends security alert email |
| `GET` | `/api/auth/me` | Bearer | Returns active user, tenant, role, and memberships |
| `POST` | `/api/auth/switch-tenant` | Bearer | Re-issues a scoped token for another accessible workspace |
| `PATCH` | `/api/auth/mfa` | Bearer | Toggle Email OTP 2FA for the signed-in user |
| `PATCH` | `/api/auth/profile` | Bearer | Update user name, title, avatar, handle, tagline, and bio |
| `POST` | `/api/auth/logout` | Bearer | Invalidates the active session token |

---

## Event Types, Bookings & Settings

| Method | Route | Auth | Description |
|---|---|---|---|
| `GET` | `/api/event-types` | Bearer | List workspace event types |
| `POST` | `/api/event-types` | Bearer (`event_types:write_own`) | Create event type |
| `PUT` / `PATCH` | `/api/event-types/:id` | Bearer (`event_types:write_own`) | Update event type |
| `DELETE` | `/api/event-types/:id` | Bearer (`event_types:write_own`) | Delete event type |
| `GET` | `/api/bookings` | Bearer | List bookings sorted chronologically |
| `POST` | `/api/bookings` | Public | Create booking and auto-provision meeting link |
| `PATCH` / `PUT` | `/api/bookings/:id` | Bearer | Reschedule or switch platform (regenerates link if platform changes) |
| `DELETE` | `/api/bookings/:id` | Bearer | Cancel / delete booking |
| `GET` | `/api/bookings/:id/ics` | Bearer | Download RFC 5545 `.ics` invite (respects `features.calendarIcs`) |
| `POST` | `/api/bookings/:id/share` | Bearer | Send branded booking share email (respects `features.guestInvites`) |
| `POST` | `/api/invites/schedule` | Bearer | Send scheduling link invitation email (respects `features.guestInvites`) |
| `GET` | `/api/settings` | Bearer | Fetch host profile, providers, rules, hours, blocked dates, timezone |
| `PUT` | `/api/settings` | Bearer (`settings:manage`) | Update settings payload |
| `POST` | `/api/meetings/generate` | Public / Bearer | Generate meeting link for any `PlatformId` (enforces `enabledBindings`) |

---

## Projects (Kanban, Timeline, Calendar, Analytics)

| Method | Route | Auth | Description |
|---|---|---|---|
| `GET` | `/api/projects` | Bearer | Fetch workspace boards, columns, cards, labels, and activity |
| `POST` | `/api/projects/boards` | Bearer (non-viewer) | Create project board with custom theme color and columns |
| `PATCH` | `/api/projects/boards/:boardId` | Bearer (non-viewer) | Update board title, theme/column colors, labels, or settings |
| `DELETE` | `/api/projects/boards/:boardId` | Bearer (non-viewer) | Delete board |
| `POST` | `/api/projects/cards` | Bearer (non-viewer) | Create task card (supports priority, due date, labels, checklists, linked lead) |
| `POST` | `/api/projects/cards/move` | Bearer (non-viewer) | Drag-and-drop move card across columns or reorder position |
| `POST` | `/api/projects/cards/:cardId/comments` | Bearer (non-viewer) | Append comment to card activity feed |
| `PATCH` | `/api/projects/cards/:cardId` | Bearer (non-viewer) | Update card details, color, checklist, assignee, or linked lead |
| `DELETE` | `/api/projects/cards/:cardId` | Bearer (non-viewer) | Delete card |

---

## Leads CRM

| Method | Route | Auth | Description |
|---|---|---|---|
| `GET` | `/api/leads` | Bearer | List CRM leads, stage colors, and activities |
| `PATCH` | `/api/leads/stage-colors` | Bearer (non-viewer) | Update customizable stage colors |
| `POST` | `/api/leads` | Bearer (non-viewer) | Create lead |
| `POST` | `/api/leads/import-from-bookings` | Bearer (non-viewer) | Import unique booking guests into Leads CRM |
| `POST` | `/api/leads/:leadId/activities` | Bearer (non-viewer) | Log call, email, meeting, or note activity |
| `PATCH` | `/api/leads/:leadId` | Bearer (non-viewer) | Update lead stage, value, follow-up date, or linked project board |
| `DELETE` | `/api/leads/:leadId` | Bearer (non-viewer) | Delete lead |

---

## Email Platform & AWS SES Campaign Blasting

| Method | Route | Auth | Description |
|---|---|---|---|
| `POST` | `/api/email/inbound` | `x-meetle-inbound-secret` header | Optional inbound email webhook (returns `503` if `EMAIL_INBOUND_SECRET` is unset; constant-time secret verification) |
| `GET` | `/api/email/overview` | Bearer | Fetch messages, templates, campaigns, settings, SMTP status, folder counts, and lead/booking audience counts |
| `POST` | `/api/email/messages` | Bearer (non-viewer) | Send or schedule a sanitized HTML/plain-text email |
| `PATCH` | `/api/email/messages/:id` | Bearer (`read` allowed for viewer; others non-viewer) | Update read/starred state, folder, labels, subject, body, or schedule time |
| `POST` | `/api/email/messages/:id/retry` | Bearer (non-viewer) | Retry queued or failed message delivery |
| `DELETE` | `/api/email/messages/:id` | Bearer (non-viewer) | Delete email message |
| `POST` | `/api/email/templates` | Bearer (non-viewer) | Create reusable HTML template |
| `PATCH` | `/api/email/templates/:id` | Bearer (non-viewer) | Update template |
| `DELETE` | `/api/email/templates/:id` | Bearer (non-viewer) | Delete template |
| `POST` | `/api/email/campaigns` | Bearer (non-viewer) | Create draft or scheduled email blast targeting `manual`, `leads_all`, `leads_stage`, or `bookings` audiences |
| `PATCH` | `/api/email/campaigns/:id` | Bearer (non-viewer) | Edit campaign, audience, schedule, batch size, delay, or pause status |
| `POST` | `/api/email/campaigns/:id/send` | Bearer (non-viewer) | Launch campaign blast (honors suppression list and daily send cap) |
| `POST` | `/api/email/campaigns/:id/test` | Bearer (non-viewer) | Send `[TEST]` preview email with merge tags applied |
| `DELETE` | `/api/email/campaigns/:id` | Bearer (non-viewer) | Delete campaign |
| `PATCH` | `/api/email/settings` | Bearer (non-viewer) | Update sender name, Reply-To, HTML signature, unsubscribe footer, batch size/delay, daily cap, SES config set, and suppression list |
| `POST` | `/api/email/settings/test-smtp` | Bearer (non-viewer) | Dispatch diagnostic SMTP/relay test email |

*Note:* Express (`server.ts`) also runs a 30-second background scheduler for due scheduled messages and campaigns. On Cloudflare Workers, delivery uses `EMAIL_WEBHOOK_URL` (HTTPS relay) when configured, falling back to preview outbox mode otherwise.

---

## AI Assistant & MCP Integration Hub

| Method | Route | Auth | Description |
|---|---|---|---|
| `GET` | `/api/ai/status` | Bearer | Returns `{ configured, model, mcpEnabled, enabledToolCount }` |
| `POST` | `/api/ai/chat` | Bearer | Workspace-aware Gemini assistant (`gemini-helium`) grounded in enabled read-only MCP tools |
| `POST` | `/api/mcp` | Bearer session or `mtl_mcp_*` token | JSON-RPC 2.0 MCP server endpoint (`initialize`, `tools/list`, `tools/call`) |
| `GET` | `/api/mcp/config` | Bearer | Fetch MCP tool toggles, issued token metadata (never plaintext), external servers, and request log |
| `PATCH` | `/api/mcp/config` | Bearer (non-viewer) | Enable/disable MCP server, write access, rate limits, and individual tools |
| `POST` | `/api/mcp/tokens` | Bearer (non-viewer) | Generate scoped MCP API token (SHA-256 hashed at rest; plaintext returned once) |
| `DELETE` | `/api/mcp/tokens/:tokenId` | Bearer (non-viewer) | Revoke MCP token |
| `POST` | `/api/mcp/test` | Bearer | Run diagnostic `tools/list` or invoke a specific MCP tool |
| `POST` | `/api/mcp/servers` | Bearer (non-viewer) | Register external public `http(s)` MCP server (blocks loopback/private/link-local hosts) |
| `PATCH` | `/api/mcp/servers/:serverId` | Bearer (non-viewer) | Toggle or edit external MCP server |
| `DELETE` | `/api/mcp/servers/:serverId` | Bearer (non-viewer) | Delete external MCP server |

---

## Tenant Admin Console

| Method | Route | Permission | Description |
|---|---|---|---|
| `GET` | `/api/admin/team` | `members:read` | List active members and pending invites |
| `POST` | `/api/admin/invites` | `members:invite` | Email workspace invitation |
| `DELETE` | `/api/admin/invites/:id` | `members:invite` | Revoke pending invitation |
| `PATCH` | `/api/admin/members/:membershipId` | `members:manage_roles` | Update member role |
| `DELETE` | `/api/admin/members/:membershipId` | `members:remove` | Remove member |
| `GET` | `/api/admin/tenants` | Bearer | List accessible workspaces |
| `POST` | `/api/admin/tenants` | `tenants:create` | Create new workspace |
| `PATCH` | `/api/admin/tenants/current` | `tenants:manage` | Update workspace name, MFA, or SSO policy |
| `GET` | `/api/admin/notifications` | Bearer | List workspace notifications & unread count |
| `PATCH` | `/api/admin/notifications/:id/read` | Bearer | Mark single notification read |
| `POST` | `/api/admin/notifications/read-all` | Bearer | Mark all workspace notifications read |
| `GET` | `/api/admin/email-outbox` | `smtp:manage` | Inspect SMTP status and transactional outbox |
| `GET` | `/api/admin/email-templates` | `smtp:manage` | List branded HTML transactional template previews |
| `POST` | `/api/admin/email/test` | `notifications:send_test` | Send transactional SMTP test email |
| `GET` | `/api/admin/audit-logs` | `audit:read` | Fetch workspace compliance audit log |

---

## Platform Admin Control Plane (`super_admin` only)

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/platform/overview` | Full snapshot: topology graph, KPIs, users, workspaces, health, bindings, config, and global audit trail |
| `GET` | `/api/platform/activity` | Live telemetry stream sample |
| `PATCH` | `/api/platform/users/:userId` | Update user status, profile, or MFA flag |
| `PATCH` | `/api/platform/users/:userId/role` | Promote or change a user's role |
| `DELETE` | `/api/platform/users/:userId` | Delete a non-self user account |
| `POST` | `/api/platform/tenants` | Provision a new tenant workspace |
| `PATCH` | `/api/platform/tenants/:tenantId` | Update tenant plan, MFA, SSO, or metadata |
| `GET` | `/api/platform/config` | Fetch global settings, feature flags, and `enabledBindings` (no secrets exposed) |
| `PUT` | `/api/platform/config` | Persist global settings, feature flags, and `enabledBindings` |
| `POST` | `/api/platform/bindings/test` | Test presence/connectivity for a binding |

---

## Live Video Provider Setup

- **Microsoft Teams (Microsoft Graph API)**: `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_ORGANIZER_USER_ID`
- **Zoom (Server-to-Server OAuth)**: `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`
- **Google Meet (Google Calendar API)**: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, optional `GOOGLE_CALENDAR_ID`
- **Cisco Webex**: `WEBEX_BOT_TOKEN`

When provider secrets are absent (or an upstream call fails), MEETLE falls back automatically to **Instant Link Mode**.
