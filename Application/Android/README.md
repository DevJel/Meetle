# MEETLE for Android (Jetpack Compose)

Native Android (API 26+ / Android 8.0+) scheduling app built with **Kotlin**, **Jetpack Compose**, **Material 3**, **Retrofit**, **OkHttp**, and **Kotlinx Serialization**.

## Features

- **Adaptive Layout**: Material 3 `NavigationBar` on phones and `NavigationRail` on tablets/foldables — zero floating overlays.
- **Auth & Security**: Sign in with Password, 6-digit Email OTP, Sign up, and first-run workspace setup.
- **Dashboard**: Tabular KPI cards, Next Up meeting callout, search, range & platform filters, expandable meeting details, reschedule, cancel, CSV share export, Event Types CRUD + active toggle, and Platform overview.
- **Booking Flow**: Event picker, date/time slot selector, all 10 meeting platforms, guest details, instant confirmation with Android share sheet & join launcher.
- **Availability**: Weekly Mon–Sun toggles & time pickers, Copy Mon to Weekdays, blocked dates.
- **Notifications**: Category filters, unread count badge, mark read / mark all read.
- **Profile & Settings**: Android Photo Picker with on-device 256×256 JPEG compression, Email OTP 2FA toggle, scheduling defaults, workspace switcher, Light/Dark mode.
- **Admin Console (RBAC-gated)**: Team directory, member invites, workspaces, and audit log viewer.
- **Share & QR**: Public link share, ZXing QR code bitmap, and Email scheduling/join invites.

## Open & Run

1. Open `Application/Android` in **Android Studio Hedgehog (2023.1.1)+**.
2. Sync Gradle (`JDK 17`).
3. Update `MEETLE_API_BASE_URL` in `app/build.gradle.kts` if testing on a physical device or production deployment:
   - Debug emulator default: `http://10.0.2.2:3000` (points to host machine port 3000)
   - Release build: set your HTTPS domain via Gradle property `-PmeetleApiBaseUrl=https://your-domain.com`
4. Run on an emulator or physical device.
