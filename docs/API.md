# MEETLE API Reference

All endpoints are served identically by:

- **Express (`server.ts`)** during local development / Node.js hosting
- **Cloudflare Pages Functions (`functions/api/[[route]].ts`)** on Cloudflare Pages

Base path: `/api`

---

## Endpoints

### `GET /api/health`
Returns server status, runtime (`node-express` or `cloudflare-pages`), active storage mode (`memory` | `d1`), and boolean flags for configured live API providers (never returns secret values).

```json
{
  "status": "ok",
  "runtime": "cloudflare-pages",
  "storageMode": "d1",
  "liveProviders": {
    "ms_teams": true,
    "zoom": false,
    "google_meet": false,
    "webex": false
  }
}
```

### `GET /api/bootstrap`
Fetches initial application state in a single request:
`{ eventTypes, bookings, settingsPayload, liveProviders, storageMode }`.

### Event Types

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/event-types` | List active event types |
| `POST` | `/api/event-types` | Create a new event type |
| `PUT` | `/api/event-types/:id` | Update an event type |
| `DELETE` | `/api/event-types/:id` | Delete an event type |

#### Event Type Payload
```json
{
  "title": "30 Min Product Sync",
  "duration": 30,
  "description": "Quick roadmap check-in",
  "location": "ms_teams",
  "allowedPlatforms": ["ms_teams", "zoom", "google_meet", "webex", "jitsi"],
  "color": "#5B5FC7",
  "price": "Free",
  "active": true,
  "slug": "30-min-product-sync",
  "question": "What should we discuss?"
}
```

### Bookings

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/bookings` | List bookings sorted chronologically |
| `POST` | `/api/bookings` | Create a booking and auto-provision meeting link |
| `PATCH` / `PUT` | `/api/bookings/:id` | Reschedule or switch platform (regenerates link if platform changes) |
| `DELETE` | `/api/bookings/:id` | Cancel / delete a booking |
| `GET` | `/api/bookings/:id/ics` | Download RFC 5545 `.ics` calendar invite |

#### Booking Payload (`POST /api/bookings`)
```json
{
  "eventId": "ev-consult",
  "eventTitle": "30 Min Consultation",
  "duration": 30,
  "color": "#2563eb",
  "location": "ms_teams",
  "date": "2026-12-30",
  "time": "10:00",
  "name": "Alex Santos",
  "email": "alex@company.com",
  "phone": "+63 917 000 0000",
  "company": "Acme Corp",
  "notes": "Discuss architecture review",
  "guests": ["team@company.com"],
  "timezone": "Asia/Manila"
}
```

### Settings

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/settings` | Fetch host profile, providers, rules, hours, blocked dates, timezone |
| `PUT` | `/api/settings` | Update settings payload |

### Meeting Link Generator

#### `POST /api/meetings/generate`
Provisions a meeting link directly for any supported `PlatformId` (`ms_teams`, `zoom`, `google_meet`, `webex`, `jitsi`, `slack`, `discord`, `phone`, `in_person`, `custom`).

---

## Live Provider Setup

### Microsoft Teams (Microsoft Graph API)
1. Register an app in **Microsoft Entra ID** (Azure AD).
2. Add application permission **`OnlineMeetings.ReadWrite.All`** and grant admin consent.
3. Configure an application access policy allowing the app to create meetings for the organizer user (`New-CsApplicationAccessPolicy` + `Grant-CsApplicationAccessPolicy`).
4. Set environment variables: `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_ORGANIZER_USER_ID`.

### Zoom (Server-to-Server OAuth)
1. Create a **Server-to-Server OAuth** app in the Zoom App Marketplace.
2. Add scope **`meeting:write:admin`** (or `meeting:write:meeting`).
3. Set `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`.

### Google Meet (Google Calendar API)
1. Create an OAuth 2.0 client in Google Cloud Console with the Calendar API enabled.
2. Authorize scope `https://www.googleapis.com/auth/calendar.events` and obtain a refresh token.
3. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, and optional `GOOGLE_CALENDAR_ID`.

### Cisco Webex
1. Create a Webex integration/bot with `meeting:schedules_write` permission.
2. Set `WEBEX_BOT_TOKEN`.

When credentials are not configured (or if an upstream API request fails), MEETLE automatically falls back to **Instant Link Mode** so scheduling never breaks.
