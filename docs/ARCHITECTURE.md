# MEETLE Architecture

## Overview

MEETLE runs a **shared domain core** across local Node.js development and Cloudflare's edge runtime with API route parity:

```text
Web (React 19 + Tailwind v4)   iOS (Application/iOS)   Android (Application/Android)
            │                           │                           │
            └───────────────────────────┼───────────────────────────┘
                                        │  /api/*
                                        ▼
                 ┌──────────────────────────┬──────────────────────────┐
                 │  Node.js Express Server  │  Cloudflare Pages Worker │
                 │  server.ts (+ scheduler) │  functions/api/[[route]] │
                 └─────────────┬────────────┴────────────┬─────────────┘
                               │                         │
                               └───────────┬─────────────┘
                                           ▼
     server/meetle-core.ts · auth-core.ts · enterprise-store.ts · mailer.ts
   email-platform.ts · mcp-engine.ts · platform-analytics.ts · gemini-assistant.ts
                      server/smtp-node.ts (Node.js only)
                                           │
                              ┌────────────┴────────────┐
                              ▼                         ▼
                       In-Memory Store           Cloudflare D1
                   (zero-config preview)     (optional binding)
```

## Module Responsibilities

| Module | Responsibility |
|---|---|
| `server/auth-core.ts` | Password hashing, HMAC-SHA256 Bearer tokens, OTP generation/salted hashing, constant-time checks |
| `server/meetle-core.ts` | Web-standard validation, slugging, and meeting provider link provisioning (with Instant Link fallback) |
| `server/enterprise-store.ts` | Multi-tenant store covering users, workspaces, RBAC, bookings, event types, projects, leads, email messages/templates/campaigns/settings, MCP configs/tokens/servers/logs, notifications, and audit logs |
| `server/mailer.ts` | Table-based branded AWS SES SMTP–compatible HTML templates for OTP, resets, alerts, invites, and bookings |
| `server/email-platform.ts` | HTML sanitizer, plain-text converter, `{{merge_tag}}` interpolation, and campaign HTML wrapper |
| `server/smtp-node.ts` | Node.js `nodemailer` transport for AWS SES SMTP (used exclusively by `server.ts`) |
| `server/mcp-engine.ts` | JSON-RPC 2.0 MCP server, tool registry, SHA-256 token hashing, public URL validator, and read-only AI context builder |
| `server/gemini-assistant.ts` | Server-side Gemini (`@google/genai` `gemini-helium`) client for workspace AI chat |
| `server/platform-analytics.ts` | Super Admin bonding topology graph, health telemetry, and global config sanitization |

## Frontend Tab & Subtab Architecture

Every major workspace tab organizes dense workflows into clean, single-line underline subtabs:

- **Dashboard**: `Meetings`, `Event types`, `Platforms`, `Insights`
- **Projects**: `Board`, `List`, `Timeline`, `Calendar`, `Analytics`, `Activity`, `Settings`
- **Leads**: `Pipeline`, `List`, `Follow-ups`, `Analytics`
- **Email**: `Inbox`, `Sent`, `Outbox`, `Scheduled`, `Campaigns`, `Templates`, `Settings`
- **AI & MCP**: `Assistant`, `MCP Tools`, `Tokens & Clients`, `External Servers`, `Request Log`
- **Availability**: `Weekly Hours`, `Blocked Dates`, `Timezone & Rules`
- **Settings**: `Host Profile`, `Meeting Platforms`, `Booking Rules`, `Share & Backup`
- **Profile**: `Public Profile`, `Security & 2FA`, `Password`
- **Admin**: `Team & RBAC` (`Members`, `Invites`, `Role Matrix`), `Workspaces` (`Current Policy`, `All Workspaces`), `Email & outbox` (`SMTP & Test`, `Outbox`, `Templates`), `Audit log`
- **Platform Admin**: `Overview & Topology`, `Users & Admins`, `Workspaces`, `Health & Flows`, `Bindings`, `Settings`, `Global Audit`

## Security Safeguards

- All API secrets, OAuth credentials, `GEMINI_API_KEY`, `EMAIL_INBOUND_SECRET`, and AWS SES SMTP credentials stay strictly server-side (`process.env` or Cloudflare secrets).
- `/api/health` returns only `{ "status": "ok" }` with no runtime or provider disclosure.
- HTTP security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Strict-Transport-Security` in production, and `X-Frame-Options: SAMEORIGIN`) apply server-side; `X-Frame-Options` is omitted only on `/book?embed=1`.
- Email HTML bodies are sanitized server-side (`sanitizeEmailHtml`) and rendered client-side exclusively inside `<iframe sandbox="" srcDoc={...}>` (`SafeEmailHtmlFrame.tsx`).
- External MCP server URLs are validated to require public `http:` / `https:` hosts (blocking loopback, private IP, and link-local metadata ranges).
- MCP API tokens (`mtl_mcp_*`) are stored as SHA-256 hashes only; plaintext tokens are returned once at creation.
- Password logins are rate-limited (`429` after 10 failures / 15 min per email+IP); Email OTP password resets are non-enumerating and trigger security alerts.
- Inbound email webhook (`POST /api/email/inbound`) uses constant-time comparison against `x-meetle-inbound-secret` and returns `503` when `EMAIL_INBOUND_SECRET` is unset.
- CSV exports (bookings, leads, audit logs) neutralize formula-injection prefixes (`=`, `+`, `-`, `@`).
