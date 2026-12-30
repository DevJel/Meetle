# MEETLE

**Meet, in a click.**

MEETLE is a minimalist, Apple-style workspace platform built with React 19, TypeScript, Tailwind CSS v4, and a dual-runtime API that runs with route parity on both **Node.js (Express)** and **Cloudflare Pages Functions + D1**.

## Workspace Tabs & Subtabs

| Tab | Subtabs | Purpose |
|---|---|---|
| **Dashboard** | `Meetings` · `Event types` · `Platforms` · `Insights` | Schedule management, CSV/ICS export, platform toggles, and live booking analytics |
| **Projects** | `Board` · `List` · `Timeline` · `Calendar` · `Analytics` · `Activity` · `Settings` | Interactive Kanban project management with updatable board, column, card, and label colors plus lead linking |
| **Leads** | `Pipeline` · `List` · `Follow-ups` · `Analytics` | Sales CRM with editable stage colors, drag-and-drop deals, booking import, CSV export, and one-click project conversion |
| **Email** | `Inbox` · `Sent` · `Outbox` · `Scheduled` · `Campaigns` · `Templates` · `Settings` | Unified email platform and AWS SES SMTP campaign blasting with HTML composer, merge tags, and sandboxed live preview |
| **AI & MCP** | `Assistant` · `MCP Tools` · `Tokens & Clients` · `External Servers` · `Request Log` | Workspace-aware Gemini assistant, MCP JSON-RPC 2.0 server, hashed revocable tokens, and external server management |
| **Availability** | `Weekly Hours` · `Blocked Dates` · `Timezone & Rules` | Working hours, holiday blocks, and scheduling constraints |
| **Notifications** | `All` · `Unread` · `Bookings` · `Email` · `Team` · `Security` · `System` | Real-time workspace activity and email alerts |
| **Settings** | `Host Profile` · `Meeting Platforms` · `Booking Rules` · `Share & Backup` | Profile branding, video platform defaults, buffers/caps, QR/embed snippets, and JSON backup |
| **Profile** | `Public Profile` · `Security & 2FA` · `Password` | Personal identity, avatar upload, Email OTP 2FA toggle, and password change |
| **Admin** | `Team & RBAC` (`Members` · `Invites` · `Role Matrix`) · `Workspaces` (`Current Policy` · `All Workspaces`) · `Email & outbox` (`SMTP & Test` · `Outbox` · `Templates`) · `Audit log` | Multi-tenant administration, RBAC matrix, AWS SES SMTP diagnostics, branded HTML templates, and compliance logs |
| **Platform Admin** (`/platform-admin`) | `Overview & Topology` · `Users & Admins` · `Workspaces` · `Health & Flows` · `Bindings` · `Settings` · `Global Audit` | Dedicated Super Admin Control Plane with live SVG bonding topology, cross-tenant CRUD, and global feature flags |

## Supported Meeting Platforms

Guests choose their preferred platform directly upon scheduling (per event type):

| Platform | Instant Link | Live API Ready | Calendar / Notes |
|---|---|---|---|
| **Microsoft Teams** | Yes (Meeting ID + Passcode) | Microsoft Graph API | Outlook 365 / Teams deeplink |
| **Zoom** | Yes (Meeting ID + Passcode) | Zoom S2S OAuth API | Waiting room enabled |
| **Google Meet** | Yes (`meet.google.com`) | Google Calendar API | Auto Google Calendar invite |
| **Cisco Webex** | Yes (Number + Passcode) | Webex Meetings API | Browser & desktop support |
| **Jitsi Meet** | Yes (`meet.jit.si`) | No key required | Zero-account encrypted room |
| **Slack Huddle** | Yes (Workspace huddle) | Workspace link | Great for team check-ins |
| **Discord** | Yes (Voice invite) | Invite link | Ideal for communities |
| **Phone Call** | Host callback | — | Captures guest phone number |
| **In-person** | Venue address | — | Custom address per event |
| **Custom Link** | Host URL | — | Whereby, FaceTime, Riverside, etc. |

## Quick Start

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

### Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Express + Vite dev server on port 3000 |
| `npm run build` | Build production frontend into `dist/` |
| `npm run start` | Run production Express server serving `dist/` + `/api/*` |
| `npm run lint` | Run TypeScript type-checking (`tsc --noEmit`) |

## Project Structure

```text
├── .github/workflows/deploy.yml  # GitHub Actions CI/CD -> Cloudflare Pages
├── Application/
│   ├── Android/                  # Native Android app connected to MEETLE API
│   └── iOS/                      # Native iOS app connected to MEETLE API
├── docs/
│   ├── API.md                    # Complete REST, Email, Projects, Leads, AI & MCP API reference
│   ├── ARCHITECTURE.md           # Dual-runtime design, security & data model
│   ├── AWS_SMTP_AND_RBAC.md      # Multi-tenancy, RBAC, SES SMTP, campaigns & Email OTP
│   ├── DEPLOYMENT.md             # GitHub + Cloudflare Pages + D1 + secrets guide
│   └── PLATFORM_ADMIN.md         # Super Admin Control Plane & global policies
├── functions/
│   └── api/[[route]].ts          # Cloudflare Pages Functions API handler (full parity)
├── public/
│   ├── _headers                  # Cloudflare security & cache headers
│   └── _redirects                # Cloudflare SPA routing rules
├── server/
│   ├── auth-core.ts              # Password hashing, session tokens & Email OTP helpers
│   ├── email-platform.ts         # HTML sanitizer, merge tags, campaign composer
│   ├── enterprise-store.ts       # Multi-tenant store (bookings, projects, leads, email, MCP)
│   ├── gemini-assistant.ts       # Server-side Gemini assistant integration
│   ├── mailer.ts                 # Branded AWS SES SMTP–compatible HTML email builders
│   ├── mcp-engine.ts             # MCP JSON-RPC 2.0 handler, tools, token hashing & context builder
│   ├── meetle-core.ts            # Shared validation & meeting provider provisioning
│   ├── platform-analytics.ts     # Topology graph, telemetry & platform config
│   └── smtp-node.ts              # Node.js AWS SES SMTP transport (nodemailer)
├── src/
│   ├── components/               # All views, subtab consoles, compose & drawer modals
│   ├── lib/                      # api, calendar, dates, defaults, media, platforms, rbac
│   ├── types/meetle.ts           # Shared TypeScript interfaces
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── .env.example
├── index.html
├── server.ts                     # Node.js Express + Vite server entry
├── tsconfig.json
├── vite.config.ts
└── wrangler.toml                 # Cloudflare Pages & D1 config
```

## Documentation

- [API Reference & Live Provider Setup](./docs/API.md)
- [Architecture Overview](./docs/ARCHITECTURE.md)
- [Enterprise RBAC, Multi-Tenancy & AWS SES SMTP](./docs/AWS_SMTP_AND_RBAC.md)
- [Deployment Guide (GitHub & Cloudflare)](./docs/DEPLOYMENT.md)
- [Platform Admin Control Plane](./docs/PLATFORM_ADMIN.md)
