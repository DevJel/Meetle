# MEETLE

**Meet, in a click.**

MEETLE is a minimalist, Apple-style meeting scheduling platform built with React, TypeScript, Tailwind CSS, and a dual-runtime API that runs seamlessly on both **Node.js (Express)** and **Cloudflare Pages Functions + D1**.

## Supported Meeting Platforms

Guests can choose their preferred platform directly upon scheduling (per event type):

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

## Features

- Event types (15 / 20 / 30 / 45 / 60 / 90 / 120 min + custom duration)
- Multi-platform selector upon scheduling (host configures allowed platforms per event)
- Public booking page with timezone selector, calendar, and smart time slots
- Availability & weekly working hours editor + blocked dates
- Booking dashboard: search, platform filter, join link, copy invite, `.ics` download, reschedule, cancel
- Calendar invites for **Google Calendar**, **Outlook 365 / Teams**, **Outlook.com**, **Yahoo Calendar**, and **RFC 5545 `.ics`**
- Host profile customization, buffer time, minimum notice, and max bookings/day rules
- Shareable link, iframe embed snippet, and JSON backup export
- Clean light & dark theme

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
├── docs/
│   ├── API.md                    # REST API & live provider OAuth setup
│   ├── ARCHITECTURE.md           # Dual-runtime design & data model
│   └── DEPLOYMENT.md             # GitHub + Cloudflare Pages + D1 guide
├── functions/
│   ├── api/[[route]].ts          # Cloudflare Pages Functions API handler
│   └── schema.sql                # Cloudflare D1 SQLite schema
├── public/
│   ├── _headers                  # Cloudflare security & cache headers
│   └── _redirects                # Cloudflare SPA routing rules
├── server/
│   └── meetle-core.ts            # Shared validation, storage, & meeting providers
├── src/
│   ├── components/               # BookingFlow, Dashboard, Availability, Settings, Modals
│   ├── lib/                      # api, calendar, dates, defaults, platforms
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

- [Enterprise RBAC, Multi-Tenancy & AWS SES SMTP OTP](./docs/AWS_SMTP_AND_RBAC.md)
- [Deployment Guide (GitHub & Cloudflare)](./docs/DEPLOYMENT.md)
- [API Reference & Live Provider Setup](./docs/API.md)
- [Architecture Overview](./docs/ARCHITECTURE.md)
