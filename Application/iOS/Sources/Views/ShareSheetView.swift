import CoreImage.CIFilterBuiltins
import SwiftUI

struct ShareSheetView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    let booking: Booking?

    @State private var recipients = ""
    @State private var note = ""
    @State private var sending = false

    private var shareURL: String {
        booking?.effectiveJoinLink ?? store.publicBookingURL
    }

    var body: some View {
        NavigationStack {
            Form {
                Section(booking == nil ? "Booking link" : "Meeting join link") {
                    Text(shareURL)
                        .font(.caption.monospaced())
                        .textSelection(.enabled)
                    if let qr = generateQR(from: shareURL) {
                        HStack {
                            Spacer()
                            Image(uiImage: qr)
                                .interpolation(.none)
                                .resizable()
                                .scaledToFit()
                                .frame(width: 170, height: 170)
                                .padding(10)
                                .background(Color.white, in: RoundedRectangle(cornerRadius: 12))
                            Spacer()
                        }
                    }
                    Button("Copy link") {
                        UIPasteboard.general.string = shareURL
                        store.showToast("Link copied")
                    }
                    ShareLink(item: shareURL) {
                        Label("Share via system sheet", systemImage: "square.and.arrow.up")
                    }
                }

                Section(booking == nil ? "Invite to schedule by email" : "Send join link by email") {
                    TextField("guest@company.com, other@company.com", text: $recipients)
                        .textInputAutocapitalization(.never)
                        .keyboardType(.emailAddress)
                    TextField("Optional message", text: $note, axis: .vertical).lineLimit(2...4)
                    Button(sending ? "Sending…" : "Send email invite") {
                        Task { await sendEmail() }
                    }
                    .fontWeight(.bold)
                    .foregroundStyle(MeetleTheme.accent)
                    .disabled(sending || recipients.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .navigationTitle(booking == nil ? "Share & Invite" : "Invite Guest")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }

    private func sendEmail() async {
        let emails = recipients
            .split(separator: ",")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        guard !emails.isEmpty else { return }

        sending = true
        defer { sending = false }
        do {
            if let booking {
                _ = try await store.api.shareBookingByEmail(bookingId: booking.id, recipients: emails, note: note.isEmpty ? nil : note)
                store.showToast("Join link sent")
            } else {
                _ = try await store.api.sendScheduleInvite(recipients: emails, recipientName: nil, eventId: nil, message: note.isEmpty ? nil : note)
                store.showToast("Scheduling invite sent")
            }
            dismiss()
        } catch {
            store.showToast(error.localizedDescription)
        }
    }

    private func generateQR(from string: String) -> UIImage? {
        #if canImport(UIKit)
        let context = CIContext()
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(string.utf8)
        filter.correctionLevel = "M"
        guard let outputImage = filter.outputImage else { return nil }
        let scaled = outputImage.transformed(by: CGAffineTransform(scaleX: 8, y: 8))
        guard let cgImage = context.createCGImage(scaled, from: scaled.extent) else { return nil }
        return UIImage(cgImage: cgImage)
        #else
        return nil
        #endif
    }
}
