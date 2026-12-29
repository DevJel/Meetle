package app.meetle.mobile.ui.state

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.meetle.mobile.data.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.UUID

data class MeetleUiState(
    val isLoading: Boolean = false,
    val setupRequired: Boolean = false,
    val darkMode: Boolean = false,
    val authUser: SafeUser? = null,
    val activeTenant: Tenant? = null,
    val activeRole: String? = null,
    val memberships: List<MembershipWithTenant> = emptyList(),
    val eventTypes: List<EventType> = emptyList(),
    val bookings: List<Booking> = emptyList(),
    val settings: WorkspaceSettings = WorkspaceSettings(),
    val hours: List<DayAvailability> = emptyList(),
    val blocked: List<String> = emptyList(),
    val timezone: String = "UTC",
    val unreadNotifications: Int = 0,
    val notifications: List<NotificationItem> = emptyList(),
    val teamMembers: List<TeamMember> = emptyList(),
    val teamInvites: List<TeamInvite> = emptyList(),
    val tenants: List<Tenant> = emptyList(),
    val auditLogs: List<AuditLogEntry> = emptyList(),
    val reschedulingBooking: Booking? = null,
    val toastMessage: String? = null,
    val authError: String? = null,
    val pendingOtpChallengeId: String? = null,
    val previewOtp: String? = null,
) {
    val publicBookingUrl: String
        get() {
            val handle = settings.profile.handle.ifBlank { activeTenant?.slug ?: "host" }
            return "${MeetleNetwork.baseUrl}/book?host=$handle"
        }
}

class MeetleViewModel : ViewModel() {
    private val api = MeetleNetwork.api
    private val _state = MutableStateFlow(MeetleUiState())
    val state: StateFlow<MeetleUiState> = _state.asStateFlow()

    init {
        refreshBootstrap()
    }

    fun showToast(msg: String) {
        _state.update { it.copy(toastMessage = msg) }
        viewModelScope.launch {
            delay(2800)
            _state.update { if (it.toastMessage == msg) it.copy(toastMessage = null) else it }
        }
    }

    fun toggleDarkMode() {
        _state.update { it.copy(darkMode = !it.darkMode) }
    }

    fun refreshBootstrap() {
        viewModelScope.launch {
            _state.update { it.copy(isLoading = true) }
            runCatching { api.bootstrap() }
                .onSuccess { data ->
                    _state.update { s ->
                        s.copy(
                            isLoading = false,
                            eventTypes = data.eventTypes,
                            bookings = data.bookings,
                            settings = data.settingsPayload.settings,
                            hours = data.settingsPayload.hours,
                            blocked = data.settingsPayload.blocked,
                            timezone = data.settingsPayload.timezone,
                            activeTenant = s.activeTenant ?: data.tenant,
                            setupRequired = data.setupRequired ?: s.setupRequired,
                            unreadNotifications = data.unreadNotifications ?: s.unreadNotifications,
                        )
                    }
                }
                .onFailure { err ->
                    _state.update { it.copy(isLoading = false, authError = err.message) }
                }
        }
    }

    private fun applySession(session: AuthSessionResponse) {
        MeetleNetwork.bearerToken = session.token
        _state.update {
            it.copy(
                authUser = session.user,
                activeTenant = session.activeTenant,
                activeRole = session.activeRole,
                memberships = session.memberships,
                setupRequired = false,
                authError = null,
                pendingOtpChallengeId = null,
                previewOtp = null,
            )
        }
        refreshBootstrap()
        showToast("Welcome, ${session.user.name.substringBefore(" ")}")
    }

    fun signIn(email: String, password: String) {
        viewModelScope.launch {
            _state.update { it.copy(authError = null) }
            runCatching { api.login(LoginRequest(email.trim(), password)) }
                .onSuccess { res ->
                    if (res.otpRequired == true && res.challengeId != null) {
                        _state.update {
                            it.copy(pendingOtpChallengeId = res.challengeId, previewOtp = res.previewOtp)
                        }
                    } else {
                        res.toSessionOrNull()?.let(::applySession)
                    }
                }
                .onFailure { err -> _state.update { it.copy(authError = err.message ?: "Sign in failed") } }
        }
    }

    fun requestOtp(email: String) {
        viewModelScope.launch {
            _state.update { it.copy(authError = null) }
            runCatching { api.requestOtp(OtpRequest(email.trim())) }
                .onSuccess { res ->
                    _state.update { it.copy(pendingOtpChallengeId = res.challengeId, previewOtp = res.previewOtp) }
                }
                .onFailure { err -> _state.update { it.copy(authError = err.message ?: "Could not send code") } }
        }
    }

    fun verifyOtp(code: String) {
        val challengeId = _state.value.pendingOtpChallengeId ?: return
        viewModelScope.launch {
            _state.update { it.copy(authError = null) }
            runCatching { api.verifyOtp(OtpVerifyRequest(challengeId, code.trim())) }
                .onSuccess(::applySession)
                .onFailure { err -> _state.update { it.copy(authError = err.message ?: "Invalid code") } }
        }
    }

    fun clearOtp() {
        _state.update { it.copy(pendingOtpChallengeId = null, previewOtp = null, authError = null) }
    }

    fun register(name: String, email: String, password: String, orgName: String) {
        viewModelScope.launch {
            _state.update { it.copy(authError = null) }
            runCatching {
                api.register(RegisterRequest(name.trim(), email.trim(), password, orgName.trim().ifBlank { null }))
            }
                .onSuccess(::applySession)
                .onFailure { err -> _state.update { it.copy(authError = err.message ?: "Registration failed") } }
        }
    }

    fun setupAdmin(name: String, email: String, password: String, orgName: String, mfaEnabled: Boolean) {
        viewModelScope.launch {
            _state.update { it.copy(authError = null) }
            runCatching {
                api.setupAdmin(SetupRequest(name.trim(), email.trim(), password, orgName.trim(), mfaEnabled))
            }
                .onSuccess(::applySession)
                .onFailure { err -> _state.update { it.copy(authError = err.message ?: "Setup failed") } }
        }
    }

    fun signOut() {
        viewModelScope.launch {
            runCatching { api.logout() }
            MeetleNetwork.bearerToken = null
            _state.update {
                it.copy(
                    authUser = null,
                    activeRole = null,
                    memberships = emptyList(),
                    unreadNotifications = 0,
                    notifications = emptyList(),
                    teamMembers = emptyList(),
                    auditLogs = emptyList(),
                )
            }
            refreshBootstrap()
            showToast("Signed out")
        }
    }

    fun switchTenant(tenantId: String) {
        viewModelScope.launch {
            runCatching { api.switchTenant(SwitchTenantRequest(tenantId)) }
                .onSuccess(::applySession)
                .onFailure { showToast(it.message ?: "Could not switch workspace") }
        }
    }

    fun cancelBooking(booking: Booking) {
        viewModelScope.launch {
            runCatching { api.deleteBooking(booking.id) }
                .onSuccess {
                    _state.update { s -> s.copy(bookings = s.bookings.filterNot { it.id == booking.id }) }
                    showToast("Booking cancelled")
                }
                .onFailure { showToast(it.message ?: "Could not cancel") }
        }
    }

    fun startReschedule(booking: Booking?) {
        _state.update { it.copy(reschedulingBooking = booking) }
    }

    fun submitBooking(
        event: EventType?,
        date: String,
        time: String,
        platform: String,
        name: String,
        email: String,
        phone: String,
        company: String,
        notes: String,
        onConfirmed: (Booking) -> Unit,
    ) {
        viewModelScope.launch {
            val rescheduling = _state.value.reschedulingBooking
            if (rescheduling != null) {
                runCatching { api.updateBooking(rescheduling.id, UpdateBookingRequest(date, time, platform)) }
                    .onSuccess { res ->
                        _state.update { s ->
                            s.copy(
                                bookings = s.bookings.map { if (it.id == res.booking.id) res.booking else it },
                                reschedulingBooking = null,
                            )
                        }
                        showToast("Booking rescheduled")
                        onConfirmed(res.booking)
                    }
                    .onFailure { showToast(it.message ?: "Could not reschedule") }
                return@launch
            }
            val ev = event ?: return@launch
            val req = CreateBookingRequest(
                id = "bk-${UUID.randomUUID().toString().take(10)}",
                hostSlug = _state.value.activeTenant?.slug,
                eventId = ev.id,
                eventTitle = ev.title,
                duration = ev.duration,
                color = ev.color,
                location = platform,
                date = date,
                time = time,
                name = name.trim(),
                email = email.trim(),
                phone = phone.trim().ifBlank { null },
                company = company.trim(),
                notes = notes.trim(),
                timezone = _state.value.timezone,
            )
            runCatching { api.createBooking(req) }
                .onSuccess { res ->
                    _state.update { s -> s.copy(bookings = s.bookings + res.booking) }
                    showToast("Booked on ${PlatformInfo.fromId(platform).shortLabel}")
                    onConfirmed(res.booking)
                }
                .onFailure { showToast(it.message ?: "Could not create booking") }
        }
    }

    fun toggleEventActive(ev: EventType, active: Boolean) {
        viewModelScope.launch {
            val updated = ev.copy(active = active)
            runCatching { api.updateEventType(ev.id, updated) }
                .onSuccess { res ->
                    _state.update { s ->
                        s.copy(eventTypes = s.eventTypes.map { if (it.id == res.eventType.id) res.eventType else it })
                    }
                    showToast(if (active) "${ev.title} is live" else "${ev.title} paused")
                }
                .onFailure { showToast(it.message ?: "Permission denied") }
        }
    }

    fun saveEventType(ev: EventType, isNew: Boolean, onDone: () -> Unit) {
        viewModelScope.launch {
            runCatching {
                if (isNew) api.createEventType(ev) else api.updateEventType(ev.id, ev)
            }
                .onSuccess { res ->
                    _state.update { s ->
                        val list = if (isNew) s.eventTypes + res.eventType
                        else s.eventTypes.map { if (it.id == res.eventType.id) res.eventType else it }
                        s.copy(eventTypes = list)
                    }
                    showToast(if (isNew) "Event type created" else "Event type updated")
                    onDone()
                }
                .onFailure { showToast(it.message ?: "Could not save event") }
        }
    }

    fun updateHours(next: List<DayAvailability>) {
        _state.update { it.copy(hours = next) }
    }

    fun updateBlocked(next: List<String>) {
        _state.update { it.copy(blocked = next) }
    }

    fun saveSettingsPayload(settings: WorkspaceSettings = _state.value.settings, msg: String = "Saved") {
        viewModelScope.launch {
            val s = _state.value
            val payload = StoredSettingsPayload(settings, s.hours, s.blocked, s.timezone)
            runCatching { api.saveSettings(payload) }
                .onSuccess { res ->
                    _state.update {
                        it.copy(
                            settings = res.settingsPayload.settings,
                            hours = res.settingsPayload.hours,
                            blocked = res.settingsPayload.blocked,
                            timezone = res.settingsPayload.timezone,
                        )
                    }
                    showToast(msg)
                }
                .onFailure { showToast(it.message ?: "Could not save") }
        }
    }

    fun updateProfile(name: String, title: String, avatarUrl: String, handle: String, tagline: String, bio: String) {
        viewModelScope.launch {
            runCatching { api.updateProfile(ProfileUpdateRequest(name, title, avatarUrl, handle, tagline, bio)) }
                .onSuccess { res ->
                    _state.update { s ->
                        s.copy(
                            authUser = res.user,
                            settings = res.settingsPayload?.settings ?: s.settings,
                        )
                    }
                    showToast("Profile saved")
                }
                .onFailure { showToast(it.message ?: "Could not save profile") }
        }
    }

    fun toggleMfa(enabled: Boolean) {
        viewModelScope.launch {
            runCatching { api.setMfa(MfaRequest(enabled)) }
                .onSuccess { res ->
                    _state.update { it.copy(authUser = res.user) }
                    showToast(if (enabled) "Email OTP 2FA enabled" else "Email OTP 2FA disabled")
                }
                .onFailure { showToast(it.message ?: "Could not update 2FA") }
        }
    }

    fun loadNotifications() {
        viewModelScope.launch {
            runCatching { api.fetchNotifications() }
                .onSuccess { res ->
                    _state.update { it.copy(notifications = res.notifications, unreadNotifications = res.unreadCount) }
                }
        }
    }

    fun markRead(id: String) {
        viewModelScope.launch {
            _state.update { s ->
                s.copy(notifications = s.notifications.map { if (it.id == id) it.copy(read = true) else it })
            }
            runCatching { api.markNotificationRead(id) }
                .onSuccess { res -> _state.update { it.copy(unreadNotifications = res.unreadCount) } }
        }
    }

    fun markAllRead() {
        viewModelScope.launch {
            _state.update { s -> s.copy(notifications = s.notifications.map { it.copy(read = true) }) }
            runCatching { api.markAllNotificationsRead() }
                .onSuccess {
                    _state.update { it.copy(unreadNotifications = 0) }
                    showToast("All notifications marked read")
                }
        }
    }

    fun loadAdminData() {
        val role = _state.value.activeRole
        viewModelScope.launch {
            if (RbacHelper.canManageTeam(role)) {
                runCatching { api.fetchTeam() }.onSuccess { res ->
                    _state.update { it.copy(teamMembers = res.members, teamInvites = res.invites) }
                }
            }
            runCatching { api.fetchTenants() }.onSuccess { res ->
                _state.update { it.copy(tenants = res.tenants) }
            }
            if (RbacHelper.canReadAudit(role)) {
                runCatching { api.fetchAuditLogs() }.onSuccess { res ->
                    _state.update { it.copy(auditLogs = res.logs) }
                }
            }
        }
    }

    fun inviteMember(email: String, role: String, onDone: () -> Unit) {
        viewModelScope.launch {
            runCatching { api.inviteMember(InviteMemberRequest(email.trim(), role)) }
                .onSuccess { res ->
                    _state.update { it.copy(teamInvites = listOf(res.invite) + it.teamInvites) }
                    showToast("Invite sent")
                    onDone()
                }
                .onFailure { showToast(it.message ?: "Failed to invite") }
        }
    }

    fun createTenant(name: String, plan: String, onDone: () -> Unit) {
        viewModelScope.launch {
            runCatching { api.createTenant(CreateTenantRequest(name.trim(), plan)) }
                .onSuccess { res ->
                    _state.update { it.copy(tenants = it.tenants + res.tenant) }
                    showToast("Workspace created")
                    onDone()
                }
                .onFailure { showToast(it.message ?: "Failed to create workspace") }
        }
    }

    fun sendInviteEmail(bookingId: String?, recipients: List<String>, note: String, onDone: () -> Unit) {
        viewModelScope.launch {
            val result = if (bookingId != null) {
                runCatching { api.shareBooking(bookingId, ShareBookingRequest(recipients, note.ifBlank { null })) }
            } else {
                runCatching { api.sendScheduleInvite(ScheduleInviteRequest(recipients, note.ifBlank { null })) }
            }
            result
                .onSuccess {
                    showToast(if (bookingId != null) "Join link sent" else "Scheduling invite sent")
                    onDone()
                }
                .onFailure { showToast(it.message ?: "Could not send email") }
        }
    }

    fun exportCsv(): String {
        val header = "Date,Time,Timezone,Duration,Event,Platform,Guest,Email,Meeting Link"
        val rows = _state.value.bookings.map { b ->
            listOf(b.date, b.time, b.timezone, "${b.duration}", b.eventTitle, PlatformInfo.fromId(b.location).label, b.name, b.email, b.effectiveJoinLink)
                .joinToString(",") { "\"${it.replace("\"", "\"\"")}\"" }
        }
        return (listOf(header) + rows).joinToString("\n")
    }
}
