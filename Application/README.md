# MEETLE Native Mobile Applications

This folder contains the native **iOS (SwiftUI)** and **Android (Jetpack Compose / Material 3)** client applications for **MEETLE**, aligned with the web design system and connected to the same `/api/*` backend endpoints.

```text
Application/
├── iOS/        # Swift 5.9 + SwiftUI (iOS 17+ / iPadOS 17+)
└── Android/    # Kotlin + Jetpack Compose + Material 3 (Android 8.0+ / API 26+)
```

## Shared Design System

Both mobile apps mirror the web application's visual palette and typography:

| Token | Light | Dark | Usage |
|---|---|---|---|
| Background | `#F4F6F2` | `#0D120F` | Canvas surface |
| Surface | `#FFFFFF` | `#161D18` | Cards, inputs, sheets |
| Surface 2 | `#EEF2EC` | `#1E2821` | Subtle wells, chips |
| Primary Ink | `#101613` | `#EEF4EE` | Headings, body |
| Muted Ink | `#66706A` | `#9AA79D` | Captions, metadata |
| Hairline Border | `#E2E8E0` | `#27332A` | Single-elevation borders |
| Accent | `#0C7A5C` | `#2FBF8F` | Primary CTAs, active nav |
| Accent Soft | `#E2F2EA` | `#173528` | Active tint, highlights |
| Danger | `#C0392B` | `#FF7A6B` | Destructive actions |

## Adaptive, Overlay-Free Navigation

- **iOS**: `TabView` on iPhone and `NavigationSplitView` sidebar on iPad — zero floating hamburger drawers or overlapping panels.
- **Android**: Material 3 `NavigationBar` on phones and `NavigationRail` on tablets/foldables — content strictly sits in its dedicated pane.

## Connected Backend Endpoints

Both apps communicate over HTTPS (or local dev HTTP in debug builds) using the exact same REST API served by `server.ts` and Cloudflare Pages Functions:

- `GET /api/bootstrap`
- `GET /api/auth/status`, `POST /api/auth/setup`, `POST /api/auth/login`, `POST /api/auth/register`
- `POST /api/auth/otp/request`, `POST /api/auth/otp/verify`
- `GET /api/auth/me`, `POST /api/auth/switch-tenant`, `PATCH /api/auth/mfa`, `PATCH /api/auth/profile`, `POST /api/auth/logout`
- `POST /api/event-types`, `PUT /api/event-types/:id`, `DELETE /api/event-types/:id`
- `POST /api/bookings`, `PATCH /api/bookings/:id`, `DELETE /api/bookings/:id`
- `POST /api/bookings/:id/share`, `POST /api/invites/schedule`
- `PUT /api/settings`
- `GET /api/admin/team`, `POST /api/admin/invites`, `DELETE /api/admin/invites/:id`, `PATCH /api/admin/members/:id`, `DELETE /api/admin/members/:id`
- `GET /api/admin/tenants`, `POST /api/admin/tenants`, `PATCH /api/admin/tenants/current`
- `GET /api/admin/notifications`, `PATCH /api/admin/notifications/:id/read`, `POST /api/admin/notifications/read-all`
- `GET /api/admin/audit-logs`

## Security Practices

- Session bearer tokens are kept in memory during the session (optional OS secure storage: Keychain on iOS / EncryptedSharedPreferences on Android can be opted in).
- No API keys, SMTP credentials, or platform secrets are bundled in either mobile binary.
- Uploaded profile photos are resized and re-encoded on-device to 256×256 JPEG before sending to `/api/auth/profile`.
- Deep links (`/book` and `/login`) are validated before routing.

See [iOS/README.md](./iOS/README.md) and [Android/README.md](./Android/README.md) for build and simulator instructions.
