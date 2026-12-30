import Foundation
import SwiftUI

@MainActor
final class AppStore: ObservableObject {
    let api = MeetleAPI()

    @Published var isLoading = false
    @Published var isSaving = false
    @Published var loadingNotifications = false
    @Published var notificationsError: String?
    @Published var loadingAdmin = false
    @Published var adminError: String?
    @Published var setupRequired = false
    @Published var authUser: SafeUser?
    @Published var activeTenant: Tenant?
    @Published var activeRole: UserRole?
    @Published var memberships: [MembershipWithTenant] = []

    @Published var eventTypes: [EventType] = []
    @Published var bookings: [Booking] = []
    @Published var settings: WorkspaceSettings?
    @Published var hours: [DayAvailability] = []
    @Published var blocked: [String] = []
    @Published var timezone: String = TimeZone.current.identifier
    @Published var unreadNotifications = 0

    @Published var notifications: [NotificationItem] = []
    @Published var teamMembers: [TeamMember] = []
    @Published var teamInvites: [TeamInvite] = []
    @Published var tenants: [Tenant] = []
    @Published var auditLogs: [AuditLogEntry] = []

    @Published var toastMessage: String?
    @Published var errorMessage: String?
    @Published var darkMode: Bool = false

    @Published var reschedulingBooking: Booking?

    init() {
        api.onUnauthorized = { [weak self] in
            Task { @MainActor in
                guard let self, self.authUser != nil else { return }
                self.api.setToken(nil)
                self.authUser = nil
                self.activeRole = nil
                self.memberships = []
                self.unreadNotifications = 0
                self.notifications = []
                self.teamMembers = []
                self.teamInvites = []
                self.auditLogs = []
                self.showToast("Session expired. Please sign in again.")
            }
        }
    }

    var publicBookingURL: String {
        let origin = api.baseURL.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let handle = settings?.profile.handle ?? activeTenant?.slug ?? "host"
        return "\(origin)/book?host=\(handle)"
    }

    func showToast(_ message: String) {
        toastMessage = message
        Task {
            try? await Task.sleep(for: .seconds(2.8))
            if toastMessage == message {
                toastMessage = nil
            }
        }
    }

    func loadBootstrap() async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }
        do {
            let data = try await api.bootstrap()
            eventTypes = data.eventTypes
            bookings = data.bookings
            settings = data.settingsPayload.settings
            hours = data.settingsPayload.hours
            blocked = data.settingsPayload.blocked
            timezone = data.settingsPayload.timezone
            if let tenant = data.tenant, activeTenant == nil {
                activeTenant = tenant
            }
            if let setup = data.setupRequired {
                setupRequired = setup
            }
            if let unread = data.unreadNotifications {
                unreadNotifications = unread
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func applySession(_ session: AuthSessionResponse) async {
        api.setToken(session.token)
        authUser = session.user
        activeTenant = session.activeTenant
        activeRole = session.activeRole
        memberships = session.memberships
        setupRequired = false
        await loadBootstrap()
        showToast("Welcome, \(session.user.name.components(separatedBy: " ").first ?? session.user.name)")
    }

    func signOut() async {
        try? await api.logout()
        api.setToken(nil)
        authUser = nil
        activeRole = nil
        memberships = []
        unreadNotifications = 0
        notifications = []
        teamMembers = []
        auditLogs = []
        await loadBootstrap()
        showToast("Signed out")
    }

    func switchTenant(_ tenantId: String) async {
        do {
            let session = try await api.switchTenant(tenantId: tenantId)
            await applySession(session)
        } catch {
            showToast(error.localizedDescription)
        }
    }

    func saveAvailability() async {
        guard let settings else { return }
        isSaving = true
        defer { isSaving = false }
        do {
            let payload = StoredSettingsPayload(settings: settings, hours: hours, blocked: blocked, timezone: timezone)
            let saved = try await api.saveSettings(payload)
            self.settings = saved.settings
            self.hours = saved.hours
            self.blocked = saved.blocked
            self.timezone = saved.timezone
            showToast("Availability saved")
        } catch {
            showToast(error.localizedDescription)
        }
    }

    func saveSettings() async {
        guard let settings else { return }
        isSaving = true
        defer { isSaving = false }
        do {
            let payload = StoredSettingsPayload(settings: settings, hours: hours, blocked: blocked, timezone: timezone)
            let saved = try await api.saveSettings(payload)
            self.settings = saved.settings
            self.hours = saved.hours
            self.blocked = saved.blocked
            self.timezone = saved.timezone
            showToast("Settings saved")
        } catch {
            showToast(error.localizedDescription)
        }
    }

    func toggleEventActive(_ event: EventType, active: Bool) async {
        var updated = event
        updated.active = active
        do {
            let saved = try await api.updateEventType(updated)
            if let idx = eventTypes.firstIndex(where: { $0.id == saved.id }) {
                eventTypes[idx] = saved
            }
            showToast(active ? "\(event.title) is live" : "\(event.title) paused")
        } catch {
            showToast(error.localizedDescription)
        }
    }

    func saveEventType(_ event: EventType, isNew: Bool) async -> Bool {
        do {
            let saved = isNew ? try await api.createEventType(event) : try await api.updateEventType(event)
            if isNew {
                eventTypes.append(saved)
            } else if let idx = eventTypes.firstIndex(where: { $0.id == saved.id }) {
                eventTypes[idx] = saved
            }
            showToast(isNew ? "Event type created" : "Event type updated")
            return true
        } catch {
            showToast(error.localizedDescription)
            return false
        }
    }

    func deleteEventType(_ event: EventType) async -> Bool {
        do {
            try await api.deleteEventType(id: event.id)
            eventTypes.removeAll { $0.id == event.id }
            showToast("Event type deleted")
            return true
        } catch {
            showToast(error.localizedDescription)
            return false
        }
    }

    func cancelBooking(_ booking: Booking) async {
        do {
            try await api.deleteBooking(id: booking.id)
            bookings.removeAll { $0.id == booking.id }
            showToast("Booking cancelled")
        } catch {
            showToast(error.localizedDescription)
        }
    }

    func toggleMfa(_ enabled: Bool) async {
        do {
            let res = try await api.setMfa(enabled: enabled)
            authUser = res.user
            showToast(enabled ? "Email OTP 2FA enabled" : "Email OTP 2FA disabled")
        } catch {
            showToast(error.localizedDescription)
        }
    }

    func loadNotifications() async {
        loadingNotifications = true
        notificationsError = nil
        defer { loadingNotifications = false }
        do {
            let res = try await api.fetchNotifications()
            notifications = res.notifications
            unreadNotifications = res.unreadCount
        } catch {
            notificationsError = error.localizedDescription
        }
    }

    func markRead(_ item: NotificationItem) async {
        guard let idx = notifications.firstIndex(where: { $0.id == item.id }) else { return }
        let prev = notifications[idx].read
        notifications[idx].read = true
        do {
            let res = try await api.markNotificationRead(id: item.id)
            unreadNotifications = res.unreadCount
        } catch {
            notifications[idx].read = prev
            showToast(error.localizedDescription)
        }
    }

    func markAllRead() async {
        let snapshot = notifications
        notifications = notifications.map { n in
            var copy = n
            copy.read = true
            return copy
        }
        do {
            let res = try await api.markAllNotificationsRead()
            unreadNotifications = res.unreadCount
            showToast("All notifications marked read")
        } catch {
            notifications = snapshot
            showToast(error.localizedDescription)
        }
    }

    func loadAdminData() async {
        guard let role = activeRole else { return }
        loadingAdmin = true
        adminError = nil
        defer { loadingAdmin = false }
        var errors: [String] = []
        if role.canManageTeam {
            do {
                let team = try await api.fetchTeam()
                teamMembers = team.members
                teamInvites = team.invites
            } catch {
                errors.append(error.localizedDescription)
            }
        }
        do {
            let ts = try await api.fetchTenants()
            tenants = ts.tenants
        } catch {
            errors.append(error.localizedDescription)
        }
        if role.canReadAudit {
            do {
                let logs = try await api.fetchAuditLogs()
                auditLogs = logs.logs
            } catch {
                errors.append(error.localizedDescription)
            }
        }
        if let first = errors.first {
            adminError = first
        }
    }

    func revokeInvite(_ invite: TeamInvite) async {
        do {
            try await api.revokeInvite(id: invite.id)
            teamInvites.removeAll { $0.id == invite.id }
            showToast("Invite revoked")
        } catch {
            showToast(error.localizedDescription)
        }
    }

    func updateMemberRole(member: TeamMember, role: UserRole) async {
        do {
            try await api.updateMemberRole(membershipId: member.membershipId, role: role)
            if let idx = teamMembers.firstIndex(where: { $0.membershipId == member.membershipId }) {
                teamMembers[idx].role = role
            }
            showToast("Updated \(member.name) to \(role.label)")
        } catch {
            showToast(error.localizedDescription)
        }
    }

    func removeMember(_ member: TeamMember) async {
        do {
            try await api.removeMember(membershipId: member.membershipId)
            teamMembers.removeAll { $0.membershipId == member.membershipId }
            showToast("Removed \(member.name)")
        } catch {
            showToast(error.localizedDescription)
        }
    }

    func updateCurrentTenant(name: String? = nil, mfaRequired: Bool? = nil, ssoEnforced: Bool? = nil) async {
        isSaving = true
        defer { isSaving = false }
        do {
            let res = try await api.updateCurrentTenant(name: name, mfaRequired: mfaRequired, ssoEnforced: ssoEnforced)
            activeTenant = res.tenant
            if let idx = tenants.firstIndex(where: { $0.id == res.tenant.id }) {
                tenants[idx] = res.tenant
            }
            showToast("Workspace policy saved")
        } catch {
            showToast(error.localizedDescription)
        }
    }

    func exportBookingsCSV() -> String {
        let header = "Date,Time,Timezone,Duration,Event,Platform,Guest,Email,Meeting Link"
        let rows = bookings.map { b in
            [
                b.date,
                b.time,
                b.timezone,
                "\(b.duration)",
                b.eventTitle,
                b.location.label,
                b.name,
                b.email,
                b.effectiveJoinLink,
            ]
            .map { "\"\($0.replacingOccurrences(of: "\"", with: "\"\""))\"" }
            .joined(separator: ",")
        }
        return ([header] + rows).joined(separator: "\n")
    }
}
