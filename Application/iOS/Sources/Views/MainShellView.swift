import SwiftUI

enum MeetleTab: String, CaseIterable, Identifiable {
    case dashboard, book, availability, alerts, profile

    var id: String { rawValue }

    var label: String {
        switch self {
        case .dashboard: "Dashboard"
        case .book: "Book"
        case .availability: "Hours"
        case .alerts: "Alerts"
        case .profile: "Profile"
        }
    }

    var icon: String {
        switch self {
        case .dashboard: "rectangle.grid.2x2.fill"
        case .book: "calendar.badge.plus"
        case .availability: "clock.fill"
        case .alerts: "bell.fill"
        case .profile: "person.crop.circle.fill"
        }
    }
}

struct MainShellView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var selectedTab: MeetleTab = .dashboard

    var body: some View {
        if sizeClass == .regular {
            // iPad / Large Screen: NavigationSplitView sidebar (zero overlays)
            NavigationSplitView {
                List(MeetleTab.allCases, selection: $selectedTab) { tab in
                    Label(tab.label, systemImage: tab.icon)
                        .badge(tab == .alerts ? store.unreadNotifications : 0)
                        .tag(tab)
                }
                .navigationTitle("MEETLE")
            } detail: {
                destinationView(for: selectedTab)
            }
            .tint(MeetleTheme.accent)
        } else {
            // iPhone: native TabView (zero overlapping drawers)
            TabView(selection: $selectedTab) {
                ForEach(MeetleTab.allCases) { tab in
                    NavigationStack {
                        destinationView(for: tab)
                    }
                    .tabItem {
                        Label(tab.label, systemImage: tab.icon)
                    }
                    .badge(tab == .alerts && store.unreadNotifications > 0 ? store.unreadNotifications : 0)
                    .tag(tab)
                }
            }
            .tint(MeetleTheme.accent)
        }
    }

    @ViewBuilder
    private func destinationView(for tab: MeetleTab) -> some View {
        switch tab {
        case .dashboard:
            DashboardView(onGoBook: { selectedTab = .book })
        case .book:
            BookingFlowView()
        case .availability:
            AvailabilityView()
        case .alerts:
            NotificationsView()
        case .profile:
            ProfileSettingsView()
        }
    }
}
