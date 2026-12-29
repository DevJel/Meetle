import SwiftUI

struct NotificationsView: View {
    @EnvironmentObject private var store: AppStore
    @State private var filter: String = "all"

    private let filters = ["all", "unread", "booking", "team", "auth"]

    private var visible: [NotificationItem] {
        store.notifications.filter { item in
            if filter == "all" { return true }
            if filter == "unread" { return !item.read }
            return item.category == filter
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(filters, id: \.self) { f in
                            Button(f.capitalized) { filter = f }
                                .font(.caption.weight(.bold))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(filter == f ? MeetleTheme.ink : MeetleTheme.surface, in: Capsule())
                                .foregroundStyle(filter == f ? MeetleTheme.background : MeetleTheme.muted)
                                .overlay(Capsule().stroke(MeetleTheme.line, lineWidth: filter == f ? 0 : 1))
                        }
                    }
                }

                if visible.isEmpty {
                    VStack(spacing: 8) {
                        Image(systemName: "bell.slash")
                            .font(.title2)
                            .foregroundStyle(MeetleTheme.muted)
                        Text("You're all caught up")
                            .font(.headline.weight(.bold))
                        Text("No notifications match this filter.")
                            .font(.caption)
                            .foregroundStyle(MeetleTheme.muted)
                    }
                    .frame(maxWidth: .infinity)
                    .meetleCard(padding: 28)
                } else {
                    ForEach(visible) { item in
                        Button {
                            if !item.read {
                                Task { await store.markRead(item) }
                            }
                        } label: {
                            HStack(alignment: .top, spacing: 12) {
                                Circle()
                                    .fill(item.read ? MeetleTheme.line : MeetleTheme.accent)
                                    .frame(width: 9, height: 9)
                                    .padding(.top, 5)
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(item.title)
                                        .font(.subheadline.weight(.bold))
                                        .foregroundStyle(MeetleTheme.ink)
                                    Text(item.message)
                                        .font(.caption)
                                        .foregroundStyle(MeetleTheme.muted)
                                }
                                Spacer()
                            }
                            .meetleCard(
                                borderColor: item.read ? MeetleTheme.line : MeetleTheme.accent.opacity(0.4),
                                background: item.read ? MeetleTheme.surface : MeetleTheme.accentSoft.opacity(0.45),
                                padding: 14
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(16)
        }
        .background(MeetleTheme.background)
        .navigationTitle("Alerts")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Mark all read") {
                    Task { await store.markAllRead() }
                }
                .font(.caption.weight(.semibold))
            }
        }
        .task { await store.loadNotifications() }
        .refreshable { await store.loadNotifications() }
    }
}
