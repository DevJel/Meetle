import SwiftUI

struct DashboardView: View {
    @EnvironmentObject private var store: AppStore
    var onGoBook: () -> Void

    enum Section: String, CaseIterable { case meetings = "Meetings", events = "Events", platforms = "Platforms" }
    enum RangeFilter: String, CaseIterable { case upcoming = "Upcoming", today = "Today", week = "Week", past = "Past", all = "All" }

    @State private var section: Section = .meetings
    @State private var range: RangeFilter = .upcoming
    @State private var query = ""
    @State private var platformFilter: PlatformId? = nil
    @State private var expandedId: String? = nil
    @State private var showShare = false
    @State private var shareBooking: Booking? = nil
    @State private var showEventEditor = false
    @State private var editingEvent: EventType? = nil

    private var todayKey: String { MeetleDateHelper.dateKey() }
    private var weekKey: String { MeetleDateHelper.weekAheadKey() }

    private var upcoming: [Booking] {
        store.bookings.filter { $0.date >= todayKey }.sorted { ($0.date + $0.time) < ($1.date + $1.time) }
    }

    private var filtered: [Booking] {
        let base: [Booking]
        switch range {
        case .upcoming: base = upcoming
        case .today: base = upcoming.filter { $0.date == todayKey }
        case .week: base = upcoming.filter { $0.date <= weekKey }
        case .past: base = store.bookings.filter { $0.date < todayKey }.sorted { ($0.date + $0.time) > ($1.date + $1.time) }
        case .all: base = store.bookings.sorted { ($0.date + $0.time) > ($1.date + $1.time) }
        }
        return base.filter { b in
            if let pf = platformFilter, b.location != pf { return false }
            let q = query.trimmingCharacters(in: .whitespaces).lowercased()
            if q.isEmpty { return true }
            return "\(b.name) \(b.email) \(b.eventTitle) \(b.company) \(b.location.label)".lowercased().contains(q)
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if let err = store.errorMessage {
                    MeetleErrorBannerView(title: "Sync issue", message: err) {
                        Task { await store.loadBootstrap() }
                    }
                }

                if store.isLoading && store.bookings.isEmpty && store.eventTypes.isEmpty {
                    MeetleAnimatedLoaderView(message: "Loading workspace…")
                }

                // KPI Strip
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                    kpiCard("Upcoming", upcoming.count, "\(store.bookings.count) total")
                    kpiCard("Today", upcoming.filter { $0.date == todayKey }.count, todayKey)
                    kpiCard("Next 7 days", upcoming.filter { $0.date <= weekKey }.count, "Scheduled")
                    kpiCard("Active events", store.eventTypes.filter(\.active).count, "of \(store.eventTypes.count)")
                }

                // Next Up Card
                if let next = upcoming.first {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("NEXT UP · \(MeetleDateHelper.displayDate(next.date).uppercased())")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(MeetleTheme.accent)
                        Text("\(next.eventTitle) with \(next.name)")
                            .font(.headline.weight(.bold))
                            .foregroundStyle(MeetleTheme.ink)
                        HStack(spacing: 8) {
                            Label("\(MeetleDateHelper.formatTime12h(next.time)) · \(next.duration)m", systemImage: "clock")
                                .font(.caption.monospacedDigit().weight(.semibold))
                                .foregroundStyle(MeetleTheme.muted)
                            PlatformBadgeView(platform: next.location, compact: true)
                        }
                        HStack(spacing: 8) {
                            if let url = URL(string: next.effectiveJoinLink), url.scheme == "https" {
                                Link(destination: url) {
                                    Label("Join \(next.location.shortLabel)", systemImage: "video.fill")
                                        .font(.caption.weight(.bold))
                                        .padding(.horizontal, 14)
                                        .padding(.vertical, 8)
                                        .background(MeetleTheme.accent, in: RoundedRectangle(cornerRadius: 10))
                                        .foregroundStyle(MeetleTheme.accentInk)
                                }
                            }
                            Button {
                                UIPasteboard.general.string = next.effectiveJoinLink
                                store.showToast("Meeting link copied")
                            } label: {
                                Label("Copy link", systemImage: "doc.on.doc")
                                    .font(.caption.weight(.semibold))
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                    .background(MeetleTheme.surface, in: RoundedRectangle(cornerRadius: 10))
                                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(MeetleTheme.line))
                            }
                        }
                    }
                    .meetleCard(borderColor: MeetleTheme.accent.opacity(0.35), background: MeetleTheme.accentSoft.opacity(0.6))
                }

                // Section Switcher
                Picker("Section", selection: $section) {
                    ForEach(Section.allCases, id: \.self) { s in
                        Text(s.rawValue).tag(s)
                    }
                }
                .pickerStyle(.segmented)

                switch section {
                case .meetings: meetingsSection
                case .events: eventsSection
                case .platforms: platformsSection
                }
            }
            .padding(16)
        }
        .background(MeetleTheme.background)
        .navigationTitle("Dashboard")
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                ShareLink(
                    item: store.exportBookingsCSV(),
                    preview: SharePreview("meetle-bookings.csv")
                ) {
                    Image(systemName: "square.and.arrow.up")
                }
                Button { showShare = true } label: {
                    Image(systemName: "link")
                }
                if store.activeRole?.canManageEvents == true {
                    Button {
                        editingEvent = nil
                        showEventEditor = true
                    } label: {
                        Image(systemName: "plus")
                    }
                }
            }
        }
        .refreshable {
            await store.loadBootstrap()
        }
        .sheet(isPresented: $showShare) {
            ShareSheetView(booking: nil)
        }
        .sheet(item: $shareBooking) { booking in
            ShareSheetView(booking: booking)
        }
        .sheet(isPresented: $showEventEditor) {
            EventEditorSheet(initial: editingEvent)
        }
    }

    private func kpiCard(_ label: String, _ value: Int, _ hint: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.caption.weight(.semibold))
                .foregroundStyle(MeetleTheme.muted)
            Text("\(value)")
                .font(.title.weight(.heavy).monospacedDigit())
                .foregroundStyle(MeetleTheme.ink)
            Text(hint)
                .font(.caption2.monospacedDigit())
                .foregroundStyle(MeetleTheme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .meetleCard(padding: 14)
    }

    private var meetingsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(MeetleTheme.muted)
                TextField("Search guest, email, event...", text: $query)
            }
            .padding(10)
            .background(MeetleTheme.surface, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(MeetleTheme.line))

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(RangeFilter.allCases, id: \.self) { r in
                        Button(r.rawValue) { range = r }
                            .font(.caption.weight(.bold))
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(range == r ? MeetleTheme.ink : MeetleTheme.surface, in: Capsule())
                            .foregroundStyle(range == r ? MeetleTheme.background : MeetleTheme.muted)
                            .overlay(Capsule().stroke(MeetleTheme.line, lineWidth: range == r ? 0 : 1))
                    }
                    if let pf = platformFilter {
                        Button("\(pf.shortLabel) ✕") { platformFilter = nil }
                            .font(.caption.weight(.bold))
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(MeetleTheme.accentSoft, in: Capsule())
                            .foregroundStyle(MeetleTheme.accent)
                    }
                }
            }

            if filtered.isEmpty {
                MeetleEmptyCalendarView(
                    title: "No meetings match",
                    subtitle: "Adjust your filters or schedule a new meeting.",
                    actionTitle: "Book a meeting",
                    action: onGoBook
                )
            } else {
                ForEach(filtered) { booking in
                    bookingCard(booking)
                }
            }
        }
    }

    private func bookingCard(_ booking: Booking) -> some View {
        let isExpanded = expandedId == booking.id
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Circle().fill(Color(hexString: booking.color)).frame(width: 9, height: 9)
                        Text(booking.eventTitle)
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(MeetleTheme.ink)
                    }
                    Text("\(booking.name) · \(booking.email)")
                        .font(.caption)
                        .foregroundStyle(MeetleTheme.muted)
                    Text("\(MeetleDateHelper.displayDate(booking.date)) · \(MeetleDateHelper.formatTime12h(booking.time)) · \(booking.duration)m")
                        .font(.caption.monospacedDigit().weight(.medium))
                        .foregroundStyle(MeetleTheme.muted)
                }
                Spacer()
                PlatformBadgeView(platform: booking.location, compact: true)
            }

            HStack(spacing: 8) {
                if let url = URL(string: booking.effectiveJoinLink), url.scheme == "https" {
                    Link(destination: url) {
                        Label("Join", systemImage: "video.fill")
                            .font(.caption.weight(.bold))
                            .padding(.horizontal, 12)
                            .padding(.vertical, 7)
                            .background(MeetleTheme.accent, in: RoundedRectangle(cornerRadius: 8))
                            .foregroundStyle(MeetleTheme.accentInk)
                    }
                }
                Button {
                    shareBooking = booking
                } label: {
                    Label("Invite", systemImage: "paperplane")
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 7)
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(MeetleTheme.line))
                }
                Button {
                    UIPasteboard.general.string = booking.effectiveJoinLink
                    store.showToast("Link copied")
                } label: {
                    Image(systemName: "doc.on.doc")
                        .font(.caption.weight(.semibold))
                        .padding(7)
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(MeetleTheme.line))
                }
                Spacer()
                Button {
                    expandedId = isExpanded ? nil : booking.id
                } label: {
                    Label(isExpanded ? "Hide" : "Details", systemImage: isExpanded ? "chevron.up" : "chevron.down")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(MeetleTheme.muted)
                }
            }

            if isExpanded {
                Divider()
                VStack(alignment: .leading, spacing: 8) {
                    Text("Meeting ID: \(booking.meetingId) · Passcode: \(booking.passcode)")
                        .font(.caption.monospaced())
                        .foregroundStyle(MeetleTheme.muted)
                    if !booking.notes.isEmpty {
                        Text("Notes: \(booking.notes)")
                            .font(.caption)
                            .foregroundStyle(MeetleTheme.ink)
                    }
                    HStack(spacing: 8) {
                        Button("Reschedule") {
                            store.reschedulingBooking = booking
                            onGoBook()
                        }
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(MeetleTheme.line))

                        Button("Cancel", role: .destructive) {
                            Task { await store.cancelBooking(booking) }
                        }
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .foregroundStyle(MeetleTheme.danger)
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(MeetleTheme.danger.opacity(0.4)))
                    }
                }
            }
        }
        .meetleCard()
    }

    private var eventsSection: some View {
        VStack(spacing: 10) {
            ForEach(store.eventTypes) { ev in
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Circle().fill(Color(hexString: ev.color)).frame(width: 10, height: 10)
                        Text(ev.title).font(.subheadline.weight(.bold))
                        Spacer()
                        if store.activeRole?.canManageEvents == true {
                            Toggle("", isOn: Binding(
                                get: { ev.active },
                                set: { active in Task { await store.toggleEventActive(ev, active: active) } }
                            ))
                            .labelsHidden()
                            .tint(MeetleTheme.accent)
                        }
                    }
                    Text("\(ev.duration) min · \(ev.price.isEmpty ? "Free" : ev.price)")
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(MeetleTheme.muted)
                    HStack(spacing: 8) {
                        PlatformBadgeView(platform: ev.location, compact: true)
                        Spacer()
                        Button("Copy link") {
                            let url = "\(store.publicBookingURL)&event=\(ev.slug)"
                            UIPasteboard.general.string = url
                            store.showToast("Event link copied")
                        }
                        .font(.caption.weight(.semibold))
                        if store.activeRole?.canManageEvents == true {
                            Button("Edit") {
                                editingEvent = ev
                                showEventEditor = true
                            }
                            .font(.caption.weight(.bold))
                            .foregroundStyle(MeetleTheme.accent)
                        }
                    }
                }
                .meetleCard()
            }
        }
    }

    private var platformsSection: some View {
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
            ForEach(PlatformId.allCases) { p in
                let count = store.bookings.filter { $0.location == p }.count
                let connected = store.settings?.providers[p.rawValue]?.connected ?? false
                Button {
                    if count > 0 {
                        platformFilter = p
                        range = .all
                        section = .meetings
                    }
                } label: {
                    HStack(spacing: 10) {
                        PlatformMonogramView(platform: p, size: 34)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.shortLabel)
                                .font(.caption.weight(.bold))
                                .foregroundStyle(MeetleTheme.ink)
                                .lineLimit(1)
                            Text("\(count) booked · \(connected ? "On" : "Off")")
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(MeetleTheme.muted)
                        }
                        Spacer()
                    }
                    .meetleCard(padding: 12)
                }
                .buttonStyle(.plain)
            }
        }
    }
}

struct EventEditorSheet: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    let initial: EventType?

    @State private var title = ""
    @State private var duration = 30
    @State private var description = ""
    @State private var price = "Free"
    @State private var platform: PlatformId = .msTeams
    @State private var active = true
    @State private var saving = false
    @State private var deleting = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Details") {
                    TextField("Title", text: $title)
                    Picker("Duration", selection: $duration) {
                        ForEach([15, 20, 30, 45, 60, 90], id: \.self) { m in
                            Text("\(m) min").tag(m)
                        }
                    }
                    TextField("Price", text: $price)
                    TextField("Description", text: $description, axis: .vertical)
                        .lineLimit(3...5)
                }
                Section("Platform") {
                    Picker("Default platform", selection: $platform) {
                        ForEach(PlatformId.allCases) { p in
                            Text(p.label).tag(p)
                        }
                    }
                    Toggle("Active on booking page", isOn: $active)
                }
                if let initial {
                    Section {
                        Button(deleting ? "Deleting…" : "Delete event type", role: .destructive) {
                            Task {
                                deleting = true
                                let ok = await store.deleteEventType(initial)
                                deleting = false
                                if ok { dismiss() }
                            }
                        }
                        .disabled(deleting || saving)
                    }
                }
            }
            .navigationTitle(initial == nil ? "New Event" : "Edit Event")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "Saving…" : "Save") {
                        Task {
                            saving = true
                            defer { saving = false }
                            let slug = title.lowercased().replacingOccurrences(of: " ", with: "-")
                            let ev = EventType(
                                id: initial?.id ?? "ev-\(UUID().uuidString.prefix(8))",
                                title: title.trimmingCharacters(in: .whitespaces),
                                duration: duration,
                                description: description,
                                location: platform,
                                allowedPlatforms: initial?.allowedPlatforms ?? [platform, .zoom, .googleMeet, .msTeams],
                                color: initial?.color ?? "#0c7a5c",
                                price: price.isEmpty ? "Free" : price,
                                active: active,
                                slug: slug,
                                question: initial?.question ?? ""
                            )
                            if await store.saveEventType(ev, isNew: initial == nil) {
                                dismiss()
                            }
                        }
                    }
                    .disabled(saving || deleting || title.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .onAppear {
                if let initial {
                    title = initial.title
                    duration = initial.duration
                    description = initial.description
                    price = initial.price
                    platform = initial.location
                    active = initial.active
                }
            }
        }
    }
}
