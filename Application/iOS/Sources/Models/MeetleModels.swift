import Foundation

enum PlatformId: String, Codable, CaseIterable, Identifiable {
    case msTeams = "ms_teams"
    case zoom = "zoom"
    case googleMeet = "google_meet"
    case webex = "webex"
    case jitsi = "jitsi"
    case slack = "slack"
    case discord = "discord"
    case phone = "phone"
    case inPerson = "in_person"
    case custom = "custom"

    var id: String { rawValue }

    var label: String {
        switch self {
        case .msTeams: "Microsoft Teams"
        case .zoom: "Zoom"
        case .googleMeet: "Google Meet"
        case .webex: "Cisco Webex"
        case .jitsi: "Jitsi Meet"
        case .slack: "Slack Huddle"
        case .discord: "Discord"
        case .phone: "Phone Call"
        case .inPerson: "In-person"
        case .custom: "Custom Link"
        }
    }

    var shortLabel: String {
        switch self {
        case .msTeams: "MS Teams"
        case .zoom: "Zoom"
        case .googleMeet: "Meet"
        case .webex: "Webex"
        case .jitsi: "Jitsi"
        case .slack: "Slack"
        case .discord: "Discord"
        case .phone: "Phone"
        case .inPerson: "In-person"
        case .custom: "Custom"
        }
    }

    var hexColor: UInt32 {
        switch self {
        case .msTeams: 0x5B5FC7
        case .zoom: 0x2D8CFF
        case .googleMeet: 0x00897B
        case .webex: 0x00A0D1
        case .jitsi: 0x1D76BA
        case .slack: 0x4A154B
        case .discord: 0x5865F2
        case .phone: 0x0C7A5C
        case .inPerson: 0xC99A2E
        case .custom: 0x475569
        }
    }

    var sfSymbol: String {
        switch self {
        case .msTeams: "person.2.wave.2.fill"
        case .zoom: "video.fill"
        case .googleMeet: "video.badge.checkmark"
        case .webex: "waveform.circle.fill"
        case .jitsi: "lock.shield.fill"
        case .slack: "number"
        case .discord: "headphones"
        case .phone: "phone.fill"
        case .inPerson: "mappin.and.ellipse"
        case .custom: "link"
        }
    }
}

enum UserRole: String, Codable, CaseIterable, Identifiable {
    case superAdmin = "super_admin"
    case orgAdmin = "org_admin"
    case manager = "manager"
    case host = "host"
    case viewer = "viewer"

    var id: String { rawValue }

    var label: String {
        switch self {
        case .superAdmin: "Super Admin"
        case .orgAdmin: "Org Admin"
        case .manager: "Manager"
        case .host: "Host"
        case .viewer: "Viewer"
        }
    }

    var canManageEvents: Bool {
        self != .viewer
    }

    var canManageSettings: Bool {
        self == .superAdmin || self == .orgAdmin
    }

    var canManageTeam: Bool {
        self == .superAdmin || self == .orgAdmin || self == .manager
    }

    var canInviteTeam: Bool {
        self == .superAdmin || self == .orgAdmin
    }

    var canReadAudit: Bool {
        self == .superAdmin || self == .orgAdmin || self == .manager
    }

    var canCreateTenant: Bool {
        self == .superAdmin
    }

    var canAssignSuperAdmin: Bool {
        self == .superAdmin
    }
}

struct EventType: Codable, Identifiable, Equatable {
    var id: String
    var title: String
    var duration: Int
    var description: String
    var location: PlatformId
    var allowedPlatforms: [PlatformId]
    var physicalAddress: String?
    var customUrl: String?
    var color: String
    var price: String
    var active: Bool
    var slug: String
    var question: String
}

struct Booking: Codable, Identifiable, Equatable {
    var id: String
    var eventId: String
    var eventTitle: String
    var duration: Int
    var color: String
    var location: PlatformId
    var date: String // YYYY-MM-DD
    var time: String // HH:MM
    var name: String
    var email: String
    var phone: String?
    var company: String
    var notes: String
    var guests: [String]
    var meetingLink: String
    var zoomLink: String?
    var meetingId: String
    var passcode: String
    var meetingSource: String
    var meetleLink: String
    var timezone: String

    var effectiveJoinLink: String {
        !meetingLink.isEmpty ? meetingLink : (zoomLink ?? "")
    }
}

struct DayAvailability: Codable, Identifiable, Equatable {
    var id: String { day }
    var day: String
    var on: Bool
    var start: String
    var end: String
}

struct ProviderConfig: Codable, Equatable {
    var connected: Bool
    var account: String
    var autoLink: Bool
}

struct HostProfile: Codable, Equatable {
    var name: String
    var initials: String
    var handle: String
    var tagline: String
    var bio: String
    var email: String
    var title: String?
    var avatarUrl: String?
}

struct WorkspaceSettings: Codable, Equatable {
    var profile: HostProfile
    var defaultProvider: PlatformId
    var autoGenerateLinks: Bool
    var allowGuestPlatformChoice: Bool
    var providers: [String: ProviderConfig]
    var gcalSync: Bool
    var outlookSync: Bool
    var remind24: Bool
    var remind1: Bool
    var buffer: Int
    var minNotice: Int
    var maxPerDay: Int
}

struct StoredSettingsPayload: Codable, Equatable {
    var settings: WorkspaceSettings
    var hours: [DayAvailability]
    var blocked: [String]
    var timezone: String
}

struct Tenant: Codable, Identifiable, Equatable {
    var id: String
    var name: String
    var slug: String
    var plan: String
    var domain: String?
    var mfaRequired: Bool
    var ssoEnforced: Bool
    var brandColor: String
}

struct SafeUser: Codable, Identifiable, Equatable {
    var id: String
    var email: String
    var name: String
    var initials: String
    var title: String?
    var avatarUrl: String?
    var emailVerified: Bool
    var mfaEnabled: Bool
    var status: String
}

struct MembershipWithTenant: Codable, Identifiable, Equatable {
    var id: String
    var userId: String
    var tenantId: String
    var role: UserRole
    var status: String
    var tenant: Tenant
}

struct AuthSessionResponse: Codable {
    var token: String
    var user: SafeUser
    var activeTenant: Tenant
    var activeRole: UserRole
    var memberships: [MembershipWithTenant]
}

struct LoginResponse: Codable {
    var otpRequired: Bool?
    var challengeId: String?
    var email: String?
    var deliveryMode: String?
    var previewOtp: String?
    var token: String?
    var user: SafeUser?
    var activeTenant: Tenant?
    var activeRole: UserRole?
    var memberships: [MembershipWithTenant]?

    var asSession: AuthSessionResponse? {
        guard let token, let user, let activeTenant, let activeRole, let memberships else { return nil }
        return AuthSessionResponse(
            token: token,
            user: user,
            activeTenant: activeTenant,
            activeRole: activeRole,
            memberships: memberships
        )
    }
}

struct OtpRequestResponse: Codable {
    var challengeId: String
    var email: String
    var expiresInSeconds: Int
    var deliveryMode: String
    var previewOtp: String?
}

struct BootstrapResponse: Codable {
    var eventTypes: [EventType]
    var bookings: [Booking]
    var settingsPayload: StoredSettingsPayload
    var liveProviders: [String: Bool]
    var tenant: Tenant?
    var setupRequired: Bool?
    var unreadNotifications: Int?
}

struct NotificationItem: Codable, Identifiable, Equatable {
    var id: String
    var tenantId: String
    var category: String
    var title: String
    var message: String
    var read: Bool
    var createdAt: String
}

struct TeamMember: Codable, Identifiable, Equatable {
    var id: String { membershipId }
    var membershipId: String
    var userId: String
    var email: String
    var name: String
    var initials: String
    var title: String?
    var avatarUrl: String?
    var role: UserRole
    var status: String
    var mfaEnabled: Bool
}

struct TeamInvite: Codable, Identifiable, Equatable {
    var id: String
    var email: String
    var role: UserRole
    var expiresAt: String
}

struct AuditLogEntry: Codable, Identifiable, Equatable {
    var id: String
    var actorEmail: String
    var actorRole: String?
    var action: String
    var targetType: String
    var summary: String
    var createdAt: String
}

struct APIErrorResponse: Codable {
    var error: String?
}

enum MeetleDateHelper {
    private static let dayFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.locale = Locale(identifier: "en_US_POSIX")
        return f
    }()

    private static let displayDateFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "EEE, MMM d, yyyy"
        return f
    }()

    static func dateKey(_ date: Date = Date()) -> String {
        dayFormatter.string(from: date)
    }

    static func weekAheadKey() -> String {
        let d = Calendar.current.date(byAdding: .day, value: 7, to: Date()) ?? Date()
        return dayFormatter.string(from: d)
    }

    static func displayDate(_ key: String) -> String {
        guard let date = dayFormatter.date(from: key) else { return key }
        return displayDateFormatter.string(from: date)
    }

    static func formatTime12h(_ hhmm: String) -> String {
        let parts = hhmm.split(separator: ":")
        guard parts.count == 2, let hour = Int(parts[0]), let minute = Int(parts[1]) else { return hhmm }
        let suffix = hour >= 12 ? "PM" : "AM"
        let h12 = hour % 12 == 0 ? 12 : hour % 12
        return String(format: "%d:%02d %@", h12, minute, suffix)
    }

    static func generateSlots(for date: Date, hours: [DayAvailability], blocked: [String], duration: Int) -> [String] {
        let key = dateKey(date)
        if blocked.contains(key) { return [] }
        let weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
        let weekdayIndex = Calendar.current.component(.weekday, from: date) - 1
        let shortName = weekdayNames[max(0, min(6, weekdayIndex))]
        guard let entry = hours.first(where: { $0.day.prefix(3).caseInsensitiveCompare(shortName) == .orderedSame }),
              entry.on else { return [] }

        func toMinutes(_ hhmm: String) -> Int? {
            let p = hhmm.split(separator: ":")
            guard p.count == 2, let h = Int(p[0]), let m = Int(p[1]) else { return nil }
            return h * 60 + m
        }

        guard let start = toMinutes(entry.start), let end = toMinutes(entry.end), end > start else { return [] }
        let step = max(15, min(duration, 60))
        var result: [String] = []
        var current = start
        while current + duration <= end {
            result.append(String(format: "%02d:%02d", current / 60, current % 60))
            current += step
        }
        return result
    }
}
