import SwiftUI

@main
struct MeetleApp: App {
    @StateObject private var store = AppStore()

    var body: some Scene {
        WindowGroup {
            Group {
                if store.authUser != nil {
                    MainShellView()
                } else {
                    AuthView()
                }
            }
            .environmentObject(store)
            .preferredColorScheme(store.darkMode ? .dark : .light)
            .task {
                await store.loadBootstrap()
            }
            .overlay(alignment: .bottom) {
                if let toast = store.toastMessage {
                    HStack(spacing: 8) {
                        Image(systemName: "checkmark.circle.fill")
                            .foregroundStyle(MeetleTheme.accent)
                        Text(toast)
                            .font(.subheadline.weight(.semibold))
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(MeetleTheme.ink, in: Capsule())
                    .foregroundStyle(MeetleTheme.background)
                    .padding(.bottom, 20)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .animation(.spring(duration: 0.3), value: store.toastMessage)
                }
            }
        }
    }
}
