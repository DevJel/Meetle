# MEETLE Architecture

## Overview

MEETLE is designed around a **single shared domain core** that runs identically across local Node.js development and Cloudflare's global edge runtime:

```text
Browser (React 19 + TypeScript + Tailwind v4)
          │
          │  /api/*
          ▼
   ┌──────────────────────────┬──────────────────────────┐
   │  Node.js Express Server  │  Cloudflare Pages Worker │
   │  server.ts               │  functions/api/[[route]] │
   └─────────────┬────────────┴────────────┬─────────────┘
                 │                         │
                 └───────────┬─────────────┘
                             ▼
                  server/meetle-core.ts
        (Validation, Web-standard fetch providers,
         instant link fallback, storage interface)
                             │
                ┌────────────┴────────────┐
                ▼                         ▼
         In-Memory Store           Cloudflare D1
     (zero-config preview)     (functions/schema.sql)
```

## Key Design Decisions

1. **Web-Standard Backend Core (`server/meetle-core.ts`)**: Uses only standard APIs (`fetch`, `crypto.getRandomValues`, `URL`, `URLSearchParams`) so zero code duplication is needed between Express and Cloudflare Workers.
2. **Multi-Platform Strategy (`src/lib/platforms.ts`)**: Every event type defines a default `location` and an `allowedPlatforms` list. Guests can switch platforms right inside the calendar or booking form, and rescheduling to a new platform automatically provisions a fresh meeting link.
3. **Resilient Provider Provisioning**: Live API integrations (Microsoft Graph for Teams, Zoom S2S OAuth, Google Calendar for Meet, Webex API) automatically fall back to deterministic instant link generation when secrets are absent.
4. **Calendar Interoperability (`src/lib/calendar.ts`)**: Generates deeplinks for Google Calendar, Outlook Live, Microsoft 365 / Teams (`outlook.office.com`), Yahoo Calendar, and RFC 5545 `.ics` files with proper text escaping.

## Security Safeguards

- All OAuth tokens and API secrets remain strictly server-side (`process.env` or Cloudflare Worker secrets) and are never exposed to the browser or committed to Git.
- `/api/health` only reports boolean provider availability flags.
- All user-supplied URLs (custom meeting URLs) are validated to allow only `http:` and `https:` schemes.
- All Cloudflare D1 queries use parameterized prepared statements (`.bind(...)`).
- Input payloads for bookings, event types, emails, dates, times, and durations are validated and bounded server-side before storage.
- `public/_headers` sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Cache-Control: no-store` on API responses.
