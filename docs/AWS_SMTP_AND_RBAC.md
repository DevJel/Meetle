# Enterprise Multi-Tenant RBAC & AWS SES SMTP Email OTP Guide

## 1. Multi-Tenant Architecture

Every resource in MEETLE (`event_types`, `bookings`, `settings`, `members`, `invites`, `notifications`, `email_outbox`, and `audit_logs`) is strictly isolated by **`tenant_id`**.

- **Public booking pages** remain accessible without signing in (`GET /api/bootstrap?host=<slug>`, `POST /api/bookings`). When unauthenticated, booking responses only include sanitized slot occupancy (no guest PII).
- **Authenticated users** hold a signed HMAC-SHA256 `Authorization: Bearer` token strictly in **JavaScript memory** (never stored in `localStorage` or `sessionStorage`).
- Users belonging to multiple workspaces can switch active tenant seamlessly via the header switcher; the server verifies membership and re-issues a tenant-scoped token.

## 2. RBAC Roles

| Role | Scope |
|---|---|
| `super_admin` | All tenants, create workspaces, SMTP/outbox, team & roles, audit logs |
| `org_admin` | Single tenant full control, invite/remove members, assign non-super-admin roles, policies, SMTP test, audit logs |
| `manager` | Manage team event types and all bookings, read-only members & audit logs |
| `host` | Manage own event types, availability, bookings, and notifications |
| `viewer` | Read-only view of bookings, event schedules, and notifications |

All permissions are checked server-side in both `server.ts` and `functions/api/[[route]].ts` using the shared matrix in `src/lib/rbac.ts`.

## 3. AWS SES SMTP Setup (Email OTP & Notifications)

1. In the **AWS Console → Amazon SES**:
   - Verify your sending domain (DKIM/SPF) or sender email address.
   - If your account is in the SES sandbox, move it out of sandbox mode to send OTPs to arbitrary guest emails.
2. Go to **SMTP settings → Create SMTP credentials** to generate `AWS_SES_SMTP_USER` and `AWS_SES_SMTP_PASS`.
3. Add these server-side environment variables (never expose with `VITE_`):
   ```env
   AWS_REGION=us-east-1
   AWS_SES_SMTP_HOST=email-smtp.us-east-1.amazonaws.com
   AWS_SES_SMTP_PORT=587
   AWS_SES_SMTP_USER=YOUR_SES_SMTP_USERNAME
   AWS_SES_SMTP_PASS=YOUR_SES_SMTP_PASSWORD
   AWS_SES_FROM_EMAIL=no-reply@yourdomain.com
   AWS_SES_FROM_NAME=MEETLE
   SESSION_SECRET=REPLACE_WITH_32_BYTE_RANDOM_SECRET
   ```
4. Sign in as **Super Admin** or **Org Admin**, open **Admin → AWS SES SMTP**, and click **Send test email** to verify live delivery.

### Note on Cloudflare Workers / Pages Functions
Cloudflare Workers run in an isolate without raw TCP SMTP sockets. For production Cloudflare deployments:
- Set `EMAIL_WEBHOOK_URL` (HTTPS endpoint, such as an AWS API Gateway + Lambda SES forwarder, Resend, or Postmark) and `EMAIL_WEBHOOK_TOKEN`, **or** run the Express server (`npm run start`) on a Node.js host where `nodemailer` connects directly to AWS SES SMTP port `587`/`465`.

## 4. Email OTP Security Details

- 6-digit codes generated with `crypto.getRandomValues`
- Hashed with SHA-256 + per-challenge 16-byte random salt before storage
- Constant-time comparison on verification
- 10-minute expiration, single-use, max 5 failed attempts per challenge
- Rate-limited to max 5 OTP requests per email per 15-minute window
- Raw OTP codes are redacted from the Email Outbox and Audit Log
- In non-production preview mode when AWS SMTP isn't configured, the UI displays a preview OTP banner so you can test the full 2FA/passwordless flow right away. Set `NODE_ENV=production` and `ALLOW_DEV_OTP_PREVIEW=false` in production.
