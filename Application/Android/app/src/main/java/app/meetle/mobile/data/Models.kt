package app.meetle.mobile.data

import kotlinx.serialization.Serializable
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.util.Locale

enum class PlatformInfo(
    val id: String,
    val label: String,
    val shortLabel: String,
    val colorHex: Long,
) {
    MS_TEAMS("ms_teams", "Microsoft Teams", "MS Teams", 0xFF5B5FC7),
    ZOOM("zoom", "Zoom", "Zoom", 0xFF2D8CFF),
    GOOGLE_MEET("google_meet", "Google Meet", "Meet", 0xFF00897B),
    WEBEX("webex", "Cisco Webex", "Webex", 0xFF00A0D1),
    JITSI("jitsi", "Jitsi Meet", "Jitsi", 0xFF1D76BA),
    SLACK("slack", "Slack Huddle", "Slack", 0xFF4A154B),
    DISCORD("discord", "Discord", "Discord", 0xFF5865F2),
    PHONE("phone", "Phone Call", "Phone", 0xFF0C7A5C),
    IN_PERSON("in_person", "In-person", "In-person", 0xFFC99A2E),
    CUSTOM("custom", "Custom Link", "Custom", 0xFF475569);

    companion object {
        fun fromId(id: String): PlatformInfo = entries.firstOrNull { it.id == id } ?: CUSTOM
    }
}

object RbacHelper {
    fun roleLabel(role: String): String = when (role) {
        "super_admin" -> "Super Admin"
        "org_admin" -> "Org Admin"
        "manager" -> "Manager"
        "host" -> "Host"
        "viewer" -> "Viewer"
        else -> role
    }

    fun canManageEvents(role: String?): Boolean = role != null && role != "viewer"
    fun canManageSettings(role: String?): Boolean = role in setOf("super_admin", "org_admin")
    fun canManageTeam(role: String?): Boolean = role in setOf("super_admin", "org_admin", "manager")
    fun canInviteTeam(role: String?): Boolean = role in setOf("super_admin", "org_admin")
    fun canCreateTenant(role: String?): Boolean = role == "super_admin"
    fun canReadAudit(role: String?): Boolean = role in setOf("super_admin", "org_admin", "manager")
}

@Serializable
data class EventType(
    val id: String,
    val title: String,
    val duration: Int = 30,
    val description: String = "",
    val location: String = "ms_teams",
    val allowedPlatforms: List<String> = emptyList(),
    val physicalAddress: String? = null,
    val customUrl: String? = null,
    val color: String = "#0c7a5c",
    val price: String = "Free",
    val active: Boolean = true,
    val slug: String = "",
    val question: String = "",
)

@Serializable
data class Booking(
    val id: String,
    val eventId: String,
    val eventTitle: String,
    val duration: Int = 30,
    val color: String = "#0c7a5c",
    val location: String = "ms_teams",
    val date: String,
    val time: String,
    val name: String,
    val email: String,
    val phone: String? = null,
    val company: String = "",
    val notes: String = "",
    val guests: List<String> = emptyList(),
    val meetingLink: String = "",
    val zoomLink: String? = null,
    val meetingId: String = "—",
    val passcode: String = "—",
    val meetingSource: String = "instant",
    val meetleLink: String = "",
    val timezone: String = "UTC",
) {
    val effectiveJoinLink: String get() = meetingLink.ifBlank { zoomLink.orEmpty() }
}

@Serializable
data class DayAvailability(
    val day: String,
    val on: Boolean = false,
    val start: String = "09:00",
    val end: String = "17:00",
)

@Serializable
data class ProviderConfig(
    val connected: Boolean = false,
    val account: String = "",
    val autoLink: Boolean = true,
)

@Serializable
data class HostProfile(
    val name: String = "",
    val initials: String = "ME",
    val handle: String = "",
    val tagline: String = "Meet, in a click.",
    val bio: String = "",
    val email: String = "",
    val title: String? = null,
    val avatarUrl: String? = null,
)

@Serializable
data class WorkspaceSettings(
    val profile: HostProfile = HostProfile(),
    val defaultProvider: String = "ms_teams",
    val autoGenerateLinks: Boolean = true,
    val allowGuestPlatformChoice: Boolean = true,
    val providers: Map<String, ProviderConfig> = emptyMap(),
    val gcalSync: Boolean = false,
    val outlookSync: Boolean = false,
    val remind24: Boolean = true,
    val remind1: Boolean = true,
    val buffer: Int = 10,
    val minNotice: Int = 60,
    val maxPerDay: Int = 8,
)

@Serializable
data class StoredSettingsPayload(
    val settings: WorkspaceSettings,
    val hours: List<DayAvailability>,
    val blocked: List<String>,
    val timezone: String,
)

@Serializable
data class Tenant(
    val id: String,
    val name: String,
    val slug: String,
    val plan: String = "starter",
    val domain: String? = null,
    val mfaRequired: Boolean = false,
    val ssoEnforced: Boolean = false,
    val brandColor: String = "#0c7a5c",
)

@Serializable
data class SafeUser(
    val id: String,
    val email: String,
    val name: String,
    val initials: String,
    val title: String? = null,
    val avatarUrl: String? = null,
    val emailVerified: Boolean = false,
    val mfaEnabled: Boolean = false,
    val status: String = "active",
)

@Serializable
data class MembershipWithTenant(
    val id: String,
    val userId: String,
    val tenantId: String,
    val role: String,
    val status: String,
    val tenant: Tenant,
)

@Serializable
data class AuthSessionResponse(
    val token: String,
    val user: SafeUser,
    val activeTenant: Tenant,
    val activeRole: String,
    val memberships: List<MembershipWithTenant>,
)

@Serializable
data class LoginResponse(
    val otpRequired: Boolean? = null,
    val challengeId: String? = null,
    val email: String? = null,
    val deliveryMode: String? = null,
    val previewOtp: String? = null,
    val token: String? = null,
    val user: SafeUser? = null,
    val activeTenant: Tenant? = null,
    val activeRole: String? = null,
    val memberships: List<MembershipWithTenant>? = null,
) {
    fun toSessionOrNull(): AuthSessionResponse? {
        return if (token != null && user != null && activeTenant != null && activeRole != null && memberships != null) {
            AuthSessionResponse(token, user, activeTenant, activeRole, memberships)
        } else null
    }
}

@Serializable
data class OtpRequestResponse(
    val challengeId: String,
    val email: String,
    val expiresInSeconds: Int = 600,
    val deliveryMode: String = "email",
    val previewOtp: String? = null,
)

@Serializable
data class BootstrapResponse(
    val eventTypes: List<EventType> = emptyList(),
    val bookings: List<Booking> = emptyList(),
    val settingsPayload: StoredSettingsPayload,
    val liveProviders: Map<String, Boolean> = emptyMap(),
    val tenant: Tenant? = null,
    val setupRequired: Boolean? = null,
    val unreadNotifications: Int? = null,
)

@Serializable
data class NotificationItem(
    val id: String,
    val tenantId: String,
    val category: String,
    val title: String,
    val message: String,
    val read: Boolean,
    val createdAt: String,
)

@Serializable
data class TeamMember(
    val membershipId: String,
    val userId: String,
    val email: String,
    val name: String,
    val initials: String,
    val title: String? = null,
    val avatarUrl: String? = null,
    val role: String,
    val status: String = "active",
    val mfaEnabled: Boolean = false,
)

@Serializable
data class TeamInvite(
    val id: String,
    val email: String,
    val role: String,
    val expiresAt: String = "",
)

@Serializable
data class AuditLogEntry(
    val id: String,
    val actorEmail: String,
    val actorRole: String? = null,
    val action: String,
    val targetType: String = "",
    val summary: String,
    val createdAt: String,
)

@Serializable data class LoginRequest(val email: String, val password: String)
@Serializable data class SetupRequest(val name: String, val email: String, val password: String, val orgName: String, val mfaEnabled: Boolean)
@Serializable data class RegisterRequest(val name: String, val email: String, val password: String, val orgName: String? = null)
@Serializable data class OtpRequest(val email: String)
@Serializable data class OtpVerifyRequest(val challengeId: String, val code: String)
@Serializable data class SwitchTenantRequest(val tenantId: String)
@Serializable data class MfaRequest(val enabled: Boolean)
@Serializable data class ProfileUpdateRequest(val name: String, val title: String, val avatarUrl: String, val handle: String, val tagline: String, val bio: String)
@Serializable data class CreateBookingRequest(
    val id: String,
    val hostSlug: String? = null,
    val eventId: String,
    val eventTitle: String,
    val duration: Int,
    val color: String,
    val location: String,
    val date: String,
    val time: String,
    val name: String,
    val email: String,
    val phone: String? = null,
    val company: String = "",
    val notes: String = "",
    val guests: List<String> = emptyList(),
    val timezone: String,
)
@Serializable data class UpdateBookingRequest(val date: String, val time: String, val location: String)
@Serializable data class ScheduleInviteRequest(val recipients: List<String>, val message: String? = null)
@Serializable data class ShareBookingRequest(val recipients: List<String>, val note: String? = null, val addAsGuests: Boolean = true)
@Serializable data class InviteMemberRequest(val email: String, val role: String)
@Serializable data class UpdateMemberRoleRequest(val role: String)
@Serializable data class CreateTenantRequest(val name: String, val plan: String)
@Serializable data class UpdateTenantRequest(
    val name: String? = null,
    val mfaRequired: Boolean? = null,
    val ssoEnforced: Boolean? = null,
)

@Serializable data class EventEnvelope(val eventType: EventType)
@Serializable data class BookingEnvelope(val booking: Booking)
@Serializable data class SettingsEnvelope(val settingsPayload: StoredSettingsPayload)
@Serializable data class UserEnvelope(val user: SafeUser)
@Serializable data class ProfileEnvelope(val user: SafeUser, val settingsPayload: StoredSettingsPayload? = null)
@Serializable data class NotificationsEnvelope(val notifications: List<NotificationItem>, val unreadCount: Int)
@Serializable data class UnreadEnvelope(val unreadCount: Int)
@Serializable data class TeamEnvelope(val members: List<TeamMember>, val invites: List<TeamInvite>)
@Serializable data class InviteEnvelope(val invite: TeamInvite, val inviteUrl: String = "")
@Serializable data class TenantsEnvelope(val tenants: List<Tenant>)
@Serializable data class TenantEnvelope(val tenant: Tenant)
@Serializable data class AuditEnvelope(val logs: List<AuditLogEntry>)
@Serializable data class ShareEnvelope(val sent: Int = 0)
@Serializable data class GenericOk(val ok: Boolean = true)

object DateHelper {
    private val displayFmt = DateTimeFormatter.ofPattern("EEE, MMM d, yyyy", Locale.US)

    fun todayKey(): String = LocalDate.now().toString()
    fun weekAheadKey(): String = LocalDate.now().plusDays(7).toString()

    fun formatDisplayDate(key: String): String = runCatching {
        LocalDate.parse(key).format(displayFmt)
    }.getOrDefault(key)

    fun formatTime12h(hhmm: String): String {
        val parts = hhmm.split(":")
        if (parts.size != 2) return hhmm
        val h = parts[0].toIntOrNull() ?: return hhmm
        val m = parts[1].toIntOrNull() ?: return hhmm
        val suffix = if (h >= 12) "PM" else "AM"
        val h12 = if (h % 12 == 0) 12 else h % 12
        return "%d:%02d %s".format(h12, m, suffix)
    }

    fun generateSlots(dateKey: String, hours: List<DayAvailability>, blocked: List<String>, duration: Int): List<String> {
        if (blocked.contains(dateKey)) return emptyList()
        val date = runCatching { LocalDate.parse(dateKey) }.getOrNull() ?: return emptyList()
        val shortDay = date.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.US)
        val dayCfg = hours.firstOrNull { it.day.startsWith(shortDay, ignoreCase = true) } ?: return emptyList()
        if (!dayCfg.on) return emptyList()

        fun toMin(s: String): Int? {
            val p = s.split(":")
            if (p.size != 2) return null
            val h = p[0].toIntOrNull() ?: return null
            val m = p[1].toIntOrNull() ?: return null
            return h * 60 + m
        }

        val start = toMin(dayCfg.start) ?: return emptyList()
        val end = toMin(dayCfg.end) ?: return emptyList()
        val step = duration.coerceIn(15, 60)
        val slots = mutableListOf<String>()
        var cur = start
        while (cur + duration <= end) {
            slots += "%02d:%02d".format(cur / 60, cur % 60)
            cur += step
        }
        return slots
    }
}
