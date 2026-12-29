import SwiftUI

struct BookingFlowView: View {
    @EnvironmentObject private var store: AppStore

    @State private var selectedEvent: EventType?
    @State private var selectedDate = Date()
    @State private var selectedTime: String?
    @State private var selectedPlatform: PlatformId = .msTeams
    @State private var guestName = ""
    @State private var guestEmail = ""
    @State private var guestPhone = ""
    @State private var company = ""
    @State private var notes = ""
    @State private var confirmed: Booking?
    @State private var busy = false

    private var activeEvents: [EventType] {
        store.eventTypes.filter(\.active)
    }

    private var availableSlots: [String] {
        let duration = selectedEvent?.duration ?? store.reschedulingBooking?.duration ?? 30
        return MeetleDateHelper.generateSlots(for: selectedDate, hours: store.hours, blocked: store.blocked, duration: duration)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if let confirmed {
                    confirmationCard(confirmed)
                } else {
                    if let rescheduling = store.reschedulingBooking {
                        HStack {
                            Text("Rescheduling: \(rescheduling.eventTitle) with \(rescheduling.name)")
                                .font(.caption.weight(.bold))
                                .foregroundStyle(MeetleTheme.accent)
                            Spacer()
                            Button("Clear") { store.reschedulingBooking = nil }
                                .font(.caption.weight(.semibold))
                        }
                        .meetleCard(borderColor: MeetleTheme.accent.opacity(0.4), background: MeetleTheme.accentSoft.opacity(0.5))
                    } else {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("1. Choose event type")
                                .font(.subheadline.weight(.bold))
                            ForEach(activeEvents) { ev in
                                let picked = selectedEvent?.id == ev.id
                                Button {
                                    selectedEvent = ev
                                    selectedPlatform = ev.location
                                    selectedTime = nil
                                } label: {
                                    HStack {
                                        Circle().fill(Color(hexString: ev.color)).frame(width: 10, height: 10)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(ev.title).font(.subheadline.weight(.bold)).foregroundStyle(MeetleTheme.ink)
                                            Text("\(ev.duration) min · \(ev.price.isEmpty ? "Free" : ev.price)")
                                                .font(.caption.monospacedDigit())
                                                .foregroundStyle(MeetleTheme.muted)
                                        }
                                        Spacer()
                                        PlatformBadgeView(platform: ev.location, compact: true)
                                    }
                                    .meetleCard(
                                        borderColor: picked ? MeetleTheme.accent : MeetleTheme.line,
                                        background: picked ? MeetleTheme.accentSoft.opacity(0.55) : MeetleTheme.surface,
                                        padding: 12
                                    )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    if selectedEvent != nil || store.reschedulingBooking != nil {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("2. Pick date & time (\(store.timezone))")
                                .font(.subheadline.weight(.bold))
                            DatePicker("Date", selection: $selectedDate, in: Date()..., displayedComponents: .date)
                                .datePickerStyle(.graphical)
                                .tint(MeetleTheme.accent)
                                .meetleCard(padding: 10)
                                .onChange(of: selectedDate) { _, _ in selectedTime = nil }

                            if availableSlots.isEmpty {
                                Text("No open slots on this date.")
                                    .font(.caption)
                                    .foregroundStyle(MeetleTheme.muted)
                                    .meetleCard()
                            } else {
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: 88))], spacing: 8) {
                                    ForEach(availableSlots, id: \.self) { slot in
                                        let picked = selectedTime == slot
                                        Button(MeetleDateHelper.formatTime12h(slot)) {
                                            selectedTime = slot
                                        }
                                        .font(.caption.monospacedDigit().weight(.bold))
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 10)
                                        .background(picked ? MeetleTheme.accent : MeetleTheme.surface, in: RoundedRectangle(cornerRadius: 10))
                                        .foregroundStyle(picked ? MeetleTheme.accentInk : MeetleTheme.ink)
                                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(picked ? MeetleTheme.accent : MeetleTheme.line))
                                    }
                                }
                            }
                        }
                    }

                    if selectedTime != nil {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("3. Platform")
                                .font(.subheadline.weight(.bold))
                            let options = selectedEvent?.allowedPlatforms.isEmpty == false
                                ? selectedEvent!.allowedPlatforms
                                : PlatformId.allCases
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 8) {
                                    ForEach(options) { p in
                                        let picked = selectedPlatform == p
                                        Button {
                                            selectedPlatform = p
                                        } label: {
                                            PlatformBadgeView(platform: p)
                                                .overlay(Capsule().stroke(picked ? Color(hex: p.hexColor) : .clear, lineWidth: 2))
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                            }
                        }

                        if store.reschedulingBooking == nil {
                            VStack(alignment: .leading, spacing: 10) {
                                Text("4. Guest details")
                                    .font(.subheadline.weight(.bold))
                                field("Full name", text: $guestName)
                                field("Email", text: $guestEmail, keyboard: .emailAddress)
                                if selectedPlatform == .phone {
                                    field("Phone number", text: $guestPhone, keyboard: .phonePad)
                                }
                                field("Company (optional)", text: $company)
                                field("Notes (optional)", text: $notes)
                            }
                            .meetleCard()
                        }

                        Button {
                            Task { await submitBooking() }
                        } label: {
                            HStack {
                                if busy { ProgressView().tint(MeetleTheme.accentInk) }
                                Text(store.reschedulingBooking == nil ? "Confirm booking" : "Save new time")
                                    .font(.subheadline.weight(.bold))
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 13)
                            .background(MeetleTheme.accent, in: RoundedRectangle(cornerRadius: 12))
                            .foregroundStyle(MeetleTheme.accentInk)
                        }
                        .disabled(busy || (store.reschedulingBooking == nil && (guestName.isEmpty || guestEmail.isEmpty)))
                    }
                }
            }
            .padding(16)
        }
        .background(MeetleTheme.background)
        .navigationTitle("Book")
    }

    private func confirmationCard(_ booking: Booking) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Image(systemName: "checkmark.seal.fill")
                    .font(.title2)
                    .foregroundStyle(MeetleTheme.accent)
                Text("Meeting confirmed")
                    .font(.title3.weight(.extrabold))
            }
            Text("\(booking.eventTitle) with \(booking.name)")
                .font(.subheadline.weight(.bold))
            Text("\(MeetleDateHelper.displayDate(booking.date)) · \(MeetleDateHelper.formatTime12h(booking.time)) · \(booking.duration) min")
                .font(.caption.monospacedDigit())
                .foregroundStyle(MeetleTheme.muted)
            PlatformBadgeView(platform: booking.location)

            if !booking.effectiveJoinLink.isEmpty {
                Text(booking.effectiveJoinLink)
                    .font(.caption.monospaced())
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(MeetleTheme.surface2, in: RoundedRectangle(cornerRadius: 10))
            }

            HStack(spacing: 10) {
                if let url = URL(string: booking.effectiveJoinLink), url.scheme == "https" {
                    Link(destination: url) {
                        Label("Join", systemImage: "video.fill")
                            .font(.subheadline.weight(.bold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 11)
                            .background(MeetleTheme.accent, in: RoundedRectangle(cornerRadius: 10))
                            .foregroundStyle(MeetleTheme.accentInk)
                    }
                }
                ShareLink(item: booking.effectiveJoinLink) {
                    Label("Share", systemImage: "square.and.arrow.up")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 11)
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(MeetleTheme.line))
                }
            }

            Button("Book another meeting") {
                confirmed = nil
                selectedTime = nil
                guestName = ""
                guestEmail = ""
                notes = ""
            }
            .font(.footnote.weight(.semibold))
            .foregroundStyle(MeetleTheme.accent)
        }
        .meetleCard(padding: 20)
    }

    private func field(_ placeholder: String, text: Binding<String>, keyboard: UIKeyboardType = .default) -> some View {
        TextField(placeholder, text: text)
            .keyboardType(keyboard)
            .textInputAutocapitalization(keyboard == .emailAddress ? .never : .sentences)
            .padding(11)
            .background(MeetleTheme.background, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(MeetleTheme.line))
    }

    private func submitBooking() async {
        guard let time = selectedTime else { return }
        busy = true
        defer { busy = false }
        let dateKey = MeetleDateHelper.dateKey(selectedDate)

        do {
            if let existing = store.reschedulingBooking {
                let updated = try await store.api.updateBooking(id: existing.id, date: dateKey, time: time, location: selectedPlatform)
                if let idx = store.bookings.firstIndex(where: { $0.id == updated.id }) {
                    store.bookings[idx] = updated
                }
                store.reschedulingBooking = nil
                confirmed = updated
                store.showToast("Booking rescheduled")
            } else if let event = selectedEvent {
                let booking = try await store.api.createBooking(
                    id: "bk-\(UUID().uuidString.prefix(10))",
                    hostSlug: store.activeTenant?.slug,
                    event: event,
                    date: dateKey,
                    time: time,
                    platform: selectedPlatform,
                    name: guestName.trimmingCharacters(in: .whitespaces),
                    email: guestEmail.trimmingCharacters(in: .whitespaces),
                    phone: guestPhone.isEmpty ? nil : guestPhone,
                    company: company,
                    notes: notes,
                    guests: [],
                    timezone: store.timezone
                )
                store.bookings.append(booking)
                confirmed = booking
                store.showToast("Booked on \(selectedPlatform.shortLabel)")
            }
        } catch {
            store.showToast(error.localizedDescription)
        }
    }
}
