import SwiftUI

struct AvailabilityView: View {
    @EnvironmentObject private var store: AppStore
    @State private var dateToBlock = Date()
    @State private var saving = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    Text("Hours in \(store.timezone)")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(MeetleTheme.muted)
                    Spacer()
                    Button("Copy Mon → Weekdays") {
                        guard let monday = store.hours.first else { return }
                        for idx in 1...min(4, store.hours.count - 1) {
                            store.hours[idx].on = monday.on
                            store.hours[idx].start = monday.start
                            store.hours[idx].end = monday.end
                        }
                        store.showToast("Copied Monday hours to Tue–Fri")
                    }
                    .font(.caption.weight(.bold))
                    .foregroundStyle(MeetleTheme.accent)
                }

                VStack(spacing: 0) {
                    ForEach($store.hours) { $item in
                        VStack(alignment: .leading, spacing: 8) {
                            Toggle(item.day, isOn: $item.on)
                                .font(.subheadline.weight(.bold))
                                .tint(MeetleTheme.accent)
                            if item.on {
                                HStack(spacing: 10) {
                                    TextField("09:00", text: $item.start)
                                        .font(.caption.monospacedDigit())
                                        .padding(8)
                                        .background(MeetleTheme.background, in: RoundedRectangle(cornerRadius: 8))
                                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(MeetleTheme.line))
                                    Text("to").font(.caption).foregroundStyle(MeetleTheme.muted)
                                    TextField("17:00", text: $item.end)
                                        .font(.caption.monospacedDigit())
                                        .padding(8)
                                        .background(MeetleTheme.background, in: RoundedRectangle(cornerRadius: 8))
                                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(MeetleTheme.line))
                                }
                            } else {
                                Text("Unavailable")
                                    .font(.caption)
                                    .foregroundStyle(MeetleTheme.muted)
                            }
                        }
                        .padding(.vertical, 10)
                        if item.id != store.hours.last?.id {
                            Divider()
                        }
                    }
                }
                .meetleCard()

                VStack(alignment: .leading, spacing: 12) {
                    Text("Blocked dates")
                        .font(.subheadline.weight(.bold))
                    HStack {
                        DatePicker("Date", selection: $dateToBlock, in: Date()..., displayedComponents: .date)
                            .labelsHidden()
                        Spacer()
                        Button {
                            let key = MeetleDateHelper.dateKey(dateToBlock)
                            if !store.blocked.contains(key) {
                                store.blocked.append(key)
                                store.blocked.sort()
                                store.showToast("Date blocked — save to apply")
                            }
                        } label: {
                            Label("Block", systemImage: "plus")
                                .font(.caption.weight(.bold))
                                .padding(.horizontal, 14)
                                .padding(.vertical, 9)
                                .background(MeetleTheme.accent, in: RoundedRectangle(cornerRadius: 10))
                                .foregroundStyle(MeetleTheme.accentInk)
                        }
                    }

                    if !store.blocked.isEmpty {
                        ForEach(store.blocked, id: \.self) { key in
                            HStack {
                                Text(MeetleDateHelper.displayDate(key))
                                    .font(.caption.monospacedDigit().weight(.semibold))
                                Spacer()
                                Button {
                                    store.blocked.removeAll { $0 == key }
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundStyle(MeetleTheme.muted)
                                }
                            }
                            .padding(.vertical, 4)
                        }
                    }
                }
                .meetleCard()

                Button {
                    Task {
                        saving = true
                        await store.saveAvailability()
                        saving = false
                    }
                } label: {
                    Text(saving ? "Saving…" : "Save availability")
                        .font(.subheadline.weight(.bold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 13)
                        .background(MeetleTheme.accent, in: RoundedRectangle(cornerRadius: 12))
                        .foregroundStyle(MeetleTheme.accentInk)
                }
                .disabled(saving)
            }
            .padding(16)
        }
        .background(MeetleTheme.background)
        .navigationTitle("Availability")
    }
}
