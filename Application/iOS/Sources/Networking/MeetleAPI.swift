import Foundation

enum MeetleAPIError: LocalizedError {
    case invalidURL
    case server(String)
    case decoding(String)

    var errorDescription: String? {
        switch self {
        case .invalidURL: "Invalid server address."
        case .server(let message): message
        case .decoding(let message): "Unexpected response format: \(message)"
        }
    }
}

final class MeetleAPI {
    let baseURL: URL
    private let session: URLSession
    private let decoder = JSONDecoder()
    private let encoder = JSONEncoder()
    private(set) var bearerToken: String?
    var onUnauthorized: (() -> Void)?

    init(baseURL: URL? = nil) {
        if let baseURL {
            self.baseURL = baseURL
        } else if let plistString = Bundle.main.object(forInfoDictionaryKey: "MEETLE_API_BASE_URL") as? String,
                  let parsed = URL(string: plistString) {
            self.baseURL = parsed
        } else {
            self.baseURL = URL(string: "http://localhost:3000")!
        }

        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 20
        config.httpShouldSetCookies = false
        self.session = URLSession(configuration: config)
    }

    func setToken(_ token: String?) {
        bearerToken = token
    }

    private func send<T: Decodable>(
        _ path: String,
        method: String = "GET",
        body: Encodable? = nil
    ) async throws -> T {
        guard let url = URL(string: path, relativeTo: baseURL)?.absoluteURL else {
            throw MeetleAPIError.invalidURL
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let bearerToken {
            request.setValue("Bearer \(bearerToken)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            request.httpBody = try encoder.encode(AnyEncodable(body))
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let urlError as URLError {
            if urlError.code == .timedOut {
                throw MeetleAPIError.server("Request timed out. Please try again.")
            } else if urlError.code == .notConnectedToInternet || urlError.code == .networkConnectionLost {
                throw MeetleAPIError.server("You appear to be offline. Check your connection and retry.")
            }
            throw MeetleAPIError.server("Network error. Please try again.")
        }
        guard let http = response as? HTTPURLResponse else {
            throw MeetleAPIError.server("No response from server.")
        }

        if !(200...299).contains(http.statusCode) {
            let apiErr = try? decoder.decode(APIErrorResponse.self, from: data)
            if http.statusCode == 401,
               bearerToken != nil,
               !path.contains("/api/auth/login"),
               !path.contains("/api/auth/otp") {
                onUnauthorized?()
            }
            throw MeetleAPIError.server(apiErr?.error ?? "Request failed (\(http.statusCode))")
        }

        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            throw MeetleAPIError.decoding(error.localizedDescription)
        }
    }

    // MARK: - Bootstrap & Auth

    func bootstrap(hostSlug: String? = nil) async throws -> BootstrapResponse {
        let query = hostSlug.map { "?host=\($0.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? $0)" } ?? ""
        return try await send("/api/bootstrap\(query)")
    }

    func authStatus() async throws -> [String: Bool] {
        try await send("/api/auth/status")
    }

    func setupAdmin(name: String, email: String, password: String, orgName: String, mfaEnabled: Bool) async throws -> AuthSessionResponse {
        struct Payload: Encodable { let name, email, password, orgName: String; let mfaEnabled: Bool }
        return try await send("/api/auth/setup", method: "POST", body: Payload(name: name, email: email, password: password, orgName: orgName, mfaEnabled: mfaEnabled))
    }

    func login(email: String, password: String) async throws -> LoginResponse {
        struct Payload: Encodable { let email, password: String }
        return try await send("/api/auth/login", method: "POST", body: Payload(email: email, password: password))
    }

    func requestOtp(email: String) async throws -> OtpRequestResponse {
        struct Payload: Encodable { let email: String }
        return try await send("/api/auth/otp/request", method: "POST", body: Payload(email: email))
    }

    func verifyOtp(challengeId: String, code: String) async throws -> AuthSessionResponse {
        struct Payload: Encodable { let challengeId, code: String }
        return try await send("/api/auth/otp/verify", method: "POST", body: Payload(challengeId: challengeId, code: code))
    }

    func register(name: String, email: String, password: String, orgName: String?) async throws -> AuthSessionResponse {
        struct Payload: Encodable { let name, email, password: String; let orgName: String? }
        return try await send("/api/auth/register", method: "POST", body: Payload(name: name, email: email, password: password, orgName: orgName))
    }

    func switchTenant(tenantId: String) async throws -> AuthSessionResponse {
        struct Payload: Encodable { let tenantId: String }
        return try await send("/api/auth/switch-tenant", method: "POST", body: Payload(tenantId: tenantId))
    }

    func setMfa(enabled: Bool) async throws -> UserEnvelope {
        struct Payload: Encodable { let enabled: Bool }
        return try await send("/api/auth/mfa", method: "PATCH", body: Payload(enabled: enabled))
    }

    func updateProfile(name: String, title: String, avatarUrl: String, handle: String, tagline: String, bio: String) async throws -> ProfileEnvelope {
        struct Payload: Encodable { let name, title, avatarUrl, handle, tagline, bio: String }
        return try await send("/api/auth/profile", method: "PATCH", body: Payload(name: name, title: title, avatarUrl: avatarUrl, handle: handle, tagline: tagline, bio: bio))
    }

    func logout() async throws {
        struct Empty: Decodable {}
        let _: Empty = try await send("/api/auth/logout", method: "POST")
    }

    // MARK: - Event Types & Bookings

    func createEventType(_ event: EventType) async throws -> EventType {
        let res: EventEnvelope = try await send("/api/event-types", method: "POST", body: event)
        return res.eventType
    }

    func updateEventType(_ event: EventType) async throws -> EventType {
        let encodedId = event.id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? event.id
        let res: EventEnvelope = try await send("/api/event-types/\(encodedId)", method: "PUT", body: event)
        return res.eventType
    }

    func deleteEventType(id: String) async throws {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        struct Empty: Decodable {}
        let _: Empty = try await send("/api/event-types/\(encodedId)", method: "DELETE")
    }

    func createBooking(
        id: String,
        hostSlug: String?,
        event: EventType,
        date: String,
        time: String,
        platform: PlatformId,
        name: String,
        email: String,
        phone: String?,
        company: String,
        notes: String,
        guests: [String],
        timezone: String
    ) async throws -> Booking {
        struct Payload: Encodable {
            let id: String
            let hostSlug: String?
            let eventId: String
            let eventTitle: String
            let duration: Int
            let color: String
            let location: PlatformId
            let date: String
            let time: String
            let name: String
            let email: String
            let phone: String?
            let company: String
            let notes: String
            let guests: [String]
            let timezone: String
        }
        let res: BookingEnvelope = try await send(
            "/api/bookings",
            method: "POST",
            body: Payload(
                id: id,
                hostSlug: hostSlug,
                eventId: event.id,
                eventTitle: event.title,
                duration: event.duration,
                color: event.color,
                location: platform,
                date: date,
                time: time,
                name: name,
                email: email,
                phone: phone,
                company: company,
                notes: notes,
                guests: guests,
                timezone: timezone
            )
        )
        return res.booking
    }

    func updateBooking(id: String, date: String, time: String, location: PlatformId) async throws -> Booking {
        struct Payload: Encodable { let date, time: String; let location: PlatformId }
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let res: BookingEnvelope = try await send("/api/bookings/\(encodedId)", method: "PATCH", body: Payload(date: date, time: time, location: location))
        return res.booking
    }

    func deleteBooking(id: String) async throws {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        struct Empty: Decodable {}
        let _: Empty = try await send("/api/bookings/\(encodedId)", method: "DELETE")
    }

    func sendScheduleInvite(recipients: [String], recipientName: String?, eventId: String?, message: String?) async throws -> ShareResponse {
        struct Payload: Encodable {
            let recipients: [String]
            let recipientName: String?
            let eventId: String?
            let message: String?
        }
        return try await send("/api/invites/schedule", method: "POST", body: Payload(recipients: recipients, recipientName: recipientName, eventId: eventId, message: message))
    }

    func shareBookingByEmail(bookingId: String, recipients: [String], note: String?) async throws -> ShareResponse {
        struct Payload: Encodable { let recipients: [String]; let note: String?; let addAsGuests: Bool }
        let encodedId = bookingId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? bookingId
        return try await send("/api/bookings/\(encodedId)/share", method: "POST", body: Payload(recipients: recipients, note: note, addAsGuests: true))
    }

    func saveSettings(_ payload: StoredSettingsPayload) async throws -> StoredSettingsPayload {
        struct Envelope: Codable { let settingsPayload: StoredSettingsPayload }
        let res: Envelope = try await send("/api/settings", method: "PUT", body: payload)
        return res.settingsPayload
    }

    // MARK: - Admin & Notifications

    func fetchNotifications() async throws -> NotificationsEnvelope {
        try await send("/api/admin/notifications")
    }

    func markNotificationRead(id: String) async throws -> UnreadEnvelope {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        return try await send("/api/admin/notifications/\(encodedId)/read", method: "PATCH")
    }

    func markAllNotificationsRead() async throws -> UnreadEnvelope {
        try await send("/api/admin/notifications/read-all", method: "POST")
    }

    func fetchTeam() async throws -> TeamEnvelope {
        try await send("/api/admin/team")
    }

    func inviteMember(email: String, role: UserRole) async throws -> InviteEnvelope {
        struct Payload: Encodable { let email: String; let role: UserRole }
        return try await send("/api/admin/invites", method: "POST", body: Payload(email: email, role: role))
    }

    func revokeInvite(id: String) async throws {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        struct Empty: Decodable {}
        let _: Empty = try await send("/api/admin/invites/\(encodedId)", method: "DELETE")
    }

    func updateMemberRole(membershipId: String, role: UserRole) async throws {
        struct Payload: Encodable { let role: UserRole }
        struct Empty: Decodable {}
        let encodedId = membershipId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? membershipId
        let _: Empty = try await send("/api/admin/members/\(encodedId)", method: "PATCH", body: Payload(role: role))
    }

    func removeMember(membershipId: String) async throws {
        struct Empty: Decodable {}
        let encodedId = membershipId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? membershipId
        let _: Empty = try await send("/api/admin/members/\(encodedId)", method: "DELETE")
    }

    func fetchTenants() async throws -> TenantsEnvelope {
        try await send("/api/admin/tenants")
    }

    func createTenant(name: String, plan: String) async throws -> TenantEnvelope {
        struct Payload: Encodable { let name, plan: String }
        return try await send("/api/admin/tenants", method: "POST", body: Payload(name: name, plan: plan))
    }

    func updateCurrentTenant(name: String? = nil, mfaRequired: Bool? = nil, ssoEnforced: Bool? = nil) async throws -> TenantEnvelope {
        struct Payload: Encodable {
            let name: String?
            let mfaRequired: Bool?
            let ssoEnforced: Bool?
        }
        return try await send("/api/admin/tenants/current", method: "PATCH", body: Payload(name: name, mfaRequired: mfaRequired, ssoEnforced: ssoEnforced))
    }

    func fetchAuditLogs() async throws -> AuditEnvelope {
        try await send("/api/admin/audit-logs")
    }
}

struct UserEnvelope: Codable { let user: SafeUser }
struct ProfileEnvelope: Codable { let user: SafeUser; let settingsPayload: StoredSettingsPayload? }
struct EventEnvelope: Codable { let eventType: EventType }
struct BookingEnvelope: Codable { let booking: Booking }
struct ShareResponse: Codable { let sent: Int; let booking: Booking? }
struct NotificationsEnvelope: Codable { let notifications: [NotificationItem]; let unreadCount: Int }
struct UnreadEnvelope: Codable { let unreadCount: Int }
struct TeamEnvelope: Codable { let members: [TeamMember]; let invites: [TeamInvite] }
struct InviteEnvelope: Codable { let invite: TeamInvite; let inviteUrl: String }
struct TenantsEnvelope: Codable { let tenants: [Tenant] }
struct TenantEnvelope: Codable { let tenant: Tenant }
struct AuditEnvelope: Codable { let logs: [AuditLogEntry] }

private struct AnyEncodable: Encodable {
    private let encodeFn: (Encoder) throws -> Void
    init(_ wrapped: Encodable) { encodeFn = wrapped.encode }
    func encode(to encoder: Encoder) throws { try encodeFn(encoder) }
}
