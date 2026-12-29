# MEETLE for iOS (SwiftUI)

Native iOS 17+ / iPadOS 17+ scheduling app built with **SwiftUI**, **URLSession async/await**, and zero third-party dependencies.

## Features

- **Adaptive Layout**: `TabView` on iPhone and `NavigationSplitView` sidebar on iPad.
- **Auth & Security**: Sign in with Password, 6-digit Email OTP, Sign up, and first-run workspace setup.
- **Dashboard**: KPI metrics with tabular numerals, Next Up callout with direct Join/Copy, date range & platform filters, search, expandable meeting details, reschedule, cancel, CSV export (`ShareLink`), Event Types CRUD + active toggle, and Platform usage overview.
- **Booking Flow**: Event picker, graphical calendar, smart slot generator, multi-platform selector (all 10 platforms), instant confirmation + `.ics` calendar export.
- **Availability**: Weekly Mon–Sun schedule, Copy Mon to Weekdays, blocked dates editor.
- **Notifications**: Category filters, unread badge, tap-to-read, mark all read.
- **Profile & Settings**: On-device 256×256 JPEG avatar upload via `PhotosPicker`, Email OTP 2FA toggle, default provider, buffer/notice/max-per-day rules, workspace switcher, Light/Dark mode.
- **Admin Console (RBAC-gated)**: Team members, role invites, workspaces, and compliance audit log.
- **Share & QR**: Public booking link, CoreImage QR code generator, and Email invitation sender.

## Open & Run

1. Install Xcode 15+ and optionally [XcodeGen](https://github.com/yonaskolb/XcodeGen).
2. Generate the Xcode project:
   ```bash
   cd Application/iOS
   xcodegen generate
   open Meetle.xcodeproj
   ```
3. Set `MEETLE_API_BASE_URL` in `Sources/Info.plist` (defaults to `http://localhost:3000` for the iOS Simulator; use your HTTPS production domain for TestFlight/App Store builds).
4. Press **Run** (`⌘R`).
