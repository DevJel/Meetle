# Enterprise Multi-Tenant RBAC, AWS SES SMTP & Email Platform Guide

## 1. Multi-Tenant Architecture

Every resource in MEETLE (`event_types`, `bookings`, `settings`, `projects`, `leads`, `email_messages`, `email_templates`, `email_campaigns`, `mcp_*`, `members`, `invites`, `notifications`, `email_outbox`, and `audit_logs`) is strictly isolated by **`tenant_id`**.

- **Public booking pages** remain accessible without signing in (`GET /api/bootstrap?host=<slug>`, `POST /api/bookings`). Unauthenticated responses return sanitized slot occupancy only (zero guest PII).
- **Authenticated sessions** use signed HMAC-SHA256 `Authorization: Bearer` tokens stored strictly in **JavaScript memory** (never in `localStorage` or `sessionStorage`).
- Multi-workspace users switch active tenant via the header switcher; the server validates membership before re-issuing a scoped token.

## 2. RBAC Roles

| Role | Scope |
|---|---|
| `super_admin` | All tenants, Platform Control Plane (`/platform-admin`), global config, feature flags, bindings |
| `org_admin` | Full control inside one workspace: team, roles, invites, policies, SMTP test, projects, leads, email campaigns, MCP, audit logs |
| `manager` | Manage team events, bookings, projects, leads, email campaigns, and MCP; read-only team & audit logs |
| `host` | Manage personal event types, availability, bookings, projects, leads, email campaigns, and notifications |
| `viewer` | Read-only access across bookings, schedules, projects, leads, email inbox (can mark read), and notifications |

Permissions are enforced server-side in both `server.ts` and `functions/api/[[route]].ts`.

## 3. AWS SES SMTP Setup (Transactional + Campaigns)

1. In **AWS Console → Amazon SES**:
   - Verify your sending domain (DKIM/SPF) or sender address.
   - Move out of the SES sandbox to deliver to arbitrary recipients.
2. Under **SMTP settings → Create SMTP credentials**, generate `AWS_SES_SMTP_USER` and `AWS_SES_SMTP_PASS`.
3. Configure server-side environment variables (never prefix with `VITE_`):
   ```env
   AWS_REGION=us-east-1
   AWS_SES_SMTP_HOST=email-smtp.us-east-1.amazonaws.com
   AWS_SES_SMTP_PORT=587
   AWS_SES_SMTP_USER=YOUR_SES_SMTP_USERNAME
   AWS_SES_SMTP_PASS=YOUR_SES_SMTP_PASSWORD
   AWS_SES_FROM_EMAIL=no-reply@yourdomain.com
   AWS_SES_FROM_NAME=MEETLE
   SESSION_SECRET=REPLACE_WITH_32_BYTE_RANDOM_SECRET
   EMAIL_INBOUND_SECRET=OPTIONAL_WEBHOOK_SECRET_FOR_INBOUND_MAIL
   ```
4. Verify live delivery under **Admin → Email & outbox → SMTP & Test** or **Email → Settings**.

### Note on Cloudflare Workers / Pages Functions
Workers isolates cannot open raw TCP SMTP sockets (`587`/`465`). On Cloudflare deployments, set `EMAIL_WEBHOOK_URL` (HTTPS relay such as API Gateway + Lambda SES forwarder, Resend, or Postmark) and `EMAIL_WEBHOOK_TOKEN`, or run Express (`npm run start`) on a Node.js host for direct AWS SES SMTP.

## 4. Email Platform & Campaign Blasting Controls

- **HTML Sanitization**: All composed and inbound HTML bodies pass through `sanitizeEmailHtml()` server-side (strips `<script>`, `<iframe>`, `<object>`, `<embed>`, forms, inline `on*` handlers, and unsafe URI schemes).
- **Sandboxed Preview**: Browser previews render exclusively inside `<iframe sandbox="" srcDoc={...}>` (`SafeEmailHtmlFrame.tsx`).
- **Merge Tags**: Campaigns support `{{name}}`, `{{first_name}}`, `{{email}}`, `{{company}}`, `{{workspace}}`, and `{{unsubscribe_url}}` with HTML escaping.
- **Throttling & Suppression**: Each workspace configures batch size, inter-batch delay, daily send cap, optional unsubscribe footer, AWS SES configuration set, and a suppression list honored automatically on launch.
- **Inbound Webhook (Optional)**: Configure `EMAIL_INBOUND_SECRET` and POST inbound mail payloads to `/api/email/inbound` with header `x-meetle-inbound-secret`.

## 5. Email OTP, Password Reset & Brute-Force Protection

- 6-digit OTPs generated with `crypto.getRandomValues`, hashed with SHA-256 + random salt, constant-time verified, 10-minute TTL, single-use, max 5 attempts, rate-limited (5 requests / 15 min per email).
- Raw OTP codes are redacted from the Email Outbox and Audit Log.
- Forgot Password uses non-enumerating Email OTP verification; password resets and changes emit security alert emails and audit entries.
- Failed password logins are rate-limited (`429` after 10 failures / 15 min per email+IP).
- Configure optional `PLATFORM_ADMIN_EMAIL`, `PLATFORM_ADMIN_PASSWORD`, and `PLATFORM_ADMIN_NAME` to bootstrap a `super_admin` routed automatically to `/platform-admin`.
