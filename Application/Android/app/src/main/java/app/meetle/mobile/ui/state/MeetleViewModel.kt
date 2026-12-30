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
    val isSaving: Boolean = false,
    val bootError: String? = null,
    val loadingNotifications: Boolean = false,
    val notificationsError: String? = null,
    val loadingAdmin: Boolean = false,
    val adminError: String? = null,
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
        MeetleNetwork.onUnauthorized = {
            if (_state.value.authUser != null) {
                MeetleNetwork.bearerToken = null
                _state.update {
                    it.copy(
                        authUser = null,
                        activeRole = null,
                        memberships = emptyList(),
                        unreadNotifications = 0,
                        notifications = emptyList(),
                        teamMembers = emptyList(),
                        teamInvites = emptyList(),
                        auditLogs = emptyList(),
                    )
                }
                showToast("Session expired. Please sign in again.")
            }
        }
        refreshBootstrap()
    }

    private fun errMsg(err: Throwable, fallback: String): String =
        MeetleNetwork.extractErrorMessage(err, fallback)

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
            _state.update { it.copy(isLoading = true, bootError = null) }
            runCatching { api.bootstrap() }
                .onSuccess { data ->
                    _state.update { s ->
                        s.copy(
                            isLoading = false,
                            bootError = null,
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
                    val message = errMsg(err, "Unable to reach server")
                    _state.update { it.copy(isLoading = false, bootError = message, authError = message) }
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
                .onFailure { err -> _state.update { it.copy(authError = errMsg(err, "Sign in failed")) } }
        }
    }

    fun requestOtp(email: String) {
        viewModelScope.launch {
            _state.update { it.copy(authError = null) }
            runCatching { api.requestOtp(OtpRequest(email.trim())) }
                .onSuccess { res ->
                    _state.update { it.copy(pendingOtpChallengeId = res.challengeId, previewOtp = res.previewOtp) }
                }
                .onFailure { err -> _state.update { it.copy(authError = errMsg(err, "Could not send code")) } }
        }
    }

    fun verifyOtp(code: String) {
        val challengeId = _state.value.pendingOtpChallengeId ?: return
        viewModelScope.launch {
            _state.update { it.copy(authError = null) }
            runCatching { api.verifyOtp(OtpVerifyRequest(challengeId, code.trim())) }
                .onSuccess(::applySession)
                .onFailure { err -> _state.update { it.copy(authError = errMsg(err, "Invalid code")) } }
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
                .onFailure { err -> _state.update { it.copy(authError = errMsg(err, "Registration failed")) } }
        }
    }

    fun setupAdmin(name: String, email: String, password: String, orgName: String, mfaEnabled: Boolean) {
        viewModelScope.launch {
            _state.update { it.copy(authError = null) }
            runCatching {
                api.setupAdmin(SetupRequest(name.trim(), email.trim(), password, orgName.trim(), mfaEnabled))
            }
                .onSuccess(::applySession)
                .onFailure { err -> _state.update { it.copy(authError = errMsg(err, "Setup failed")) } }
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
                    teamInvites = emptyList(),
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
                .onFailure { showToast(errMsg(it, "Could not switch workspace")) }
        }
    }

    fun cancelBooking(booking: Booking) {
        viewModelScope.launch {
            runCatching { api.deleteBooking(booking.id) }
                .onSuccess {
                    _state.update { s -> s.copy(bookings = s.bookings.filterNot { it.id == booking.id }) }
                    showToast("Booking cancelled")
                }
                .onFailure { showToast(errMsg(it, "Could not cancel")) }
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
            _state.update { it.copy(isSaving = true) }
            val rescheduling = _state.value.reschedulingBooking
            if (rescheduling != null) {
                runCatching { api.updateBooking(rescheduling.id, UpdateBookingRequest(date, time, platform)) }
                    .onSuccess { res ->
                        _state.update { s ->
                            s.copy(
                                isSaving = false,
                                bookings = s.bookings.map { if (it.id == res.booking.id) res.booking else it },
                                reschedulingBooking = null,
                            )
                        }
                        showToast("Booking rescheduled")
                        onConfirmed(res.booking)
                    }
                    .onFailure {
                        _state.update { s -> s.copy(isSaving = false) }
                        showToast(errMsg(it, "Could not reschedule"))
                    }
                return@launch
            }
            val ev = event ?: run {
                _state.update { it.copy(isSaving = false) }
                return@launch
            }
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
                    _state.update { s -> s.copy(isSaving = false, bookings = s.bookings + res.booking) }
                    showToast("Booked on ${PlatformInfo.fromId(platform).shortLabel}")
                    onConfirmed(res.booking)
                }
                .onFailure {
                    _state.update { s -> s.copy(isSaving = false) }
                    showToast(errMsg(it, "Could not create booking"))
                }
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
                .onFailure { showToast(errMsg(it, "Permission denied")) }
        }
    }

    fun saveEventType(ev: EventType, isNew: Boolean, onDone: () -> Unit) {
        viewModelScope.launch {
            _state.update { it.copy(isSaving = true) }
            runCatching {
                if (isNew) api.createEventType(ev) else api.updateEventType(ev.id, ev)
            }
                .onSuccess { res ->
                    _state.update { s ->
                        val list = if (isNew) s.eventTypes + res.eventType
                        else s.eventTypes.map { if (it.id == res.eventType.id) res.eventType else it }
                        s.copy(isSaving = false, eventTypes = list)
                    }
                    showToast(if (isNew) "Event type created" else "Event type updated")
                    onDone()
                }
                .onFailure {
                    _state.update { s -> s.copy(isSaving = false) }
                    showToast(errMsg(it, "Could not save event"))
                }
        }
    }

    fun deleteEventType(ev: EventType, onDone: () -> Unit) {
        viewModelScope.launch {
            _state.update { it.copy(isSaving = true) }
            runCatching { api.deleteEventType(ev.id) }
                .onSuccess {
                    _state.update { s -> s.copy(isSaving = false, eventTypes = s.eventTypes.filterNot { it.id == ev.id }) }
                    showToast("Event type deleted")
                    onDone()
                }
                .onFailure {
                    _state.update { s -> s.copy(isSaving = false) }
                    showToast(errMsg(it, "Could not delete event"))
                }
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
            _state.update { it.copy(isSaving = true) }
            val s = _state.value
            val payload = StoredSettingsPayload(settings, s.hours, s.blocked, s.timezone)
            runCatching { api.saveSettings(payload) }
                .onSuccess { res ->
                    _state.update {
                        it.copy(
                            isSaving = false,
                            settings = res.settingsPayload.settings,
                            hours = res.settingsPayload.hours,
                            blocked = res.settingsPayload.blocked,
                            timezone = res.settingsPayload.timezone,
                        )
                    }
                    showToast(msg)
                }
                .onFailure {
                    _state.update { st -> st.copy(isSaving = false) }
                    showToast(errMsg(it, "Could not save"))
                }
        }
    }

    fun updateProfile(name: String, title: String, avatarUrl: String, handle: String, tagline: String, bio: String) {
        viewModelScope.launch {
            _state.update { it.copy(isSaving = true) }
            runCatching { api.updateProfile(ProfileUpdateRequest(name, title, avatarUrl, handle, tagline, bio)) }
                .onSuccess { res ->
                    _state.update { s ->
                        s.copy(
                            isSaving = false,
                            authUser = res.user,
                            settings = res.settingsPayload?.settings ?: s.settings,
                        )
                    }
                    showToast("Profile saved")
                }
                .onFailure {
                    _state.update { s -> s.copy(isSaving = false) }
                    showToast(errMsg(it, "Could not save profile"))
                }
        }
    }

    fun toggleMfa(enabled: Boolean) {
        viewModelScope.launch {
            runCatching { api.setMfa(MfaRequest(enabled)) }
                .onSuccess { res ->
                    _state.update { it.copy(authUser = res.user) }
                    showToast(if (enabled) "Email OTP 2FA enabled" else "Email OTP 2FA disabled")
                }
                .onFailure { showToast(errMsg(it, "Could not update 2FA")) }
        }
    }

    fun loadNotifications() {
        viewModelScope.launch {
            _state.update { it.copy(loadingNotifications = true, notificationsError = null) }
            runCatching { api.fetchNotifications() }
                .onSuccess { res ->
                    _state.update {
                        it.copy(
                            loadingNotifications = false,
                            notificationsError = null,
                            notifications = res.notifications,
                            unreadNotifications = res.unreadCount,
                        )
                    }
                }
                .onFailure { err ->
                    _state.update {
                        it.copy(
                            loadingNotifications = false,
                            notificationsError = errMsg(err, "Could not load alerts"),
                        )
                    }
                }
        }
    }

    fun markRead(id: String) {
        viewModelScope.launch {
            val prev = _state.value.notifications
            _state.update { s ->
                s.copy(notifications = s.notifications.map { if (it.id == id) it.copy(read = true) else it })
            }
            runCatching { api.markNotificationRead(id) }
                .onSuccess { res -> _state.update { it.copy(unreadNotifications = res.unreadCount) } }
                .onFailure { err ->
                    _state.update { it.copy(notifications = prev) }
                    showToast(errMsg(err, "Could not mark notification read"))
                }
        }
    }

    fun markAllRead() {
        viewModelScope.launch {
            val prev = _state.value.notifications
            _state.update { s -> s.copy(notifications = s.notifications.map { it.copy(read = true) }) }
            runCatching { api.markAllNotificationsRead() }
                .onSuccess {
                    _state.update { it.copy(unreadNotifications = 0) }
                    showToast("All notifications marked read")
                }
                .onFailure { err ->
                    _state.update { it.copy(notifications = prev) }
                    showToast(errMsg(err, "Could not mark all read"))
                }
        }
    }

    fun loadAdminData() {
        val role = _state.value.activeRole
        viewModelScope.launch {
            _state.update { it.copy(loadingAdmin = true, adminError = null) }
            var firstError: String? = null
            if (RbacHelper.canManageTeam(role)) {
                runCatching { api.fetchTeam() }
                    .onSuccess { res -> _state.update { it.copy(teamMembers = res.members, teamInvites = res.invites) } }
                    .onFailure { if (firstError == null) firstError = errMsg(it, "Could not load team") }
            }
            runCatching { api.fetchTenants() }
                .onSuccess { res -> _state.update { it.copy(tenants = res.tenants) } }
                .onFailure { if (firstError == null) firstError = errMsg(it, "Could not load workspaces") }
            if (RbacHelper.canReadAudit(role)) {
                runCatching { api.fetchAuditLogs() }
                    .onSuccess { res -> _state.update { it.copy(auditLogs = res.logs) } }
                    .onFailure { if (firstError == null) firstError = errMsg(it, "Could not load audit log") }
            }
            _state.update { it.copy(loadingAdmin = false, adminError = firstError) }
        }
    }

    fun inviteMember(email: String, role: String, onDone: () -> Unit) {
        viewModelScope.launch {
            _state.update { it.copy(isSaving = true) }
            runCatching { api.inviteMember(InviteMemberRequest(email.trim(), role)) }
                .onSuccess { res ->
                    _state.update { it.copy(isSaving = false, teamInvites = listOf(res.invite) + it.teamInvites) }
                    showToast("Invite sent")
                    onDone()
                }
                .onFailure {
                    _state.update { s -> s.copy(isSaving = false) }
                    showToast(errMsg(it, "Failed to invite"))
                }
        }
    }

    fun revokeInvite(invite: TeamInvite) {
        viewModelScope.launch {
            runCatching { api.deleteInvite(invite.id) }
                .onSuccess {
                    _state.update { it.copy(teamInvites = it.teamInvites.filterNot { i -> i.id == invite.id }) }
                    showToast("Invite revoked")
                }
                .onFailure { showToast(errMsg(it, "Could not revoke invite")) }
        }
    }

    fun updateMemberRole(member: TeamMember, role: String) {
        viewModelScope.launch {
            runCatching { api.updateMemberRole(member.membershipId, UpdateMemberRoleRequest(role)) }
                .onSuccess {
                    _state.update { s ->
                        s.copy(teamMembers = s.teamMembers.map { if (it.membershipId == member.membershipId) it.copy(role = role) else it })
                    }
                    showToast("Updated ${member.name} to ${RbacHelper.roleLabel(role)}")
                }
                .onFailure { showToast(errMsg(it, "Could not change role")) }
        }
    }

    fun removeMember(member: TeamMember) {
        viewModelScope.launch {
            runCatching { api.removeMember(member.membershipId) }
                .onSuccess {
                    _state.update { s -> s.copy(teamMembers = s.teamMembers.filterNot { it.membershipId == member.membershipId }) }
                    showToast("Removed ${member.name}")
                }
                .onFailure { showToast(errMsg(it, "Could not remove member")) }
        }
    }

    fun createTenant(name: String, plan: String, onDone: () -> Unit) {
        viewModelScope.launch {
            _state.update { it.copy(isSaving = true) }
            runCatching { api.createTenant(CreateTenantRequest(name.trim(), plan)) }
                .onSuccess { res ->
                    _state.update { it.copy(isSaving = false, tenants = it.tenants + res.tenant) }
                    showToast("Workspace created")
                    onDone()
                }
                .onFailure {
                    _state.update { s -> s.copy(isSaving = false) }
                    showToast(errMsg(it, "Failed to create workspace"))
                }
        }
    }

    fun updateCurrentTenant(name: String? = null, mfaRequired: Boolean? = null, ssoEnforced: Boolean? = null) {
        viewModelScope.launch {
            _state.update { it.copy(isSaving = true) }
            runCatching { api.updateCurrentTenant(UpdateTenantRequest(name = name, mfaRequired = mfaRequired, ssoEnforced = ssoEnforced)) }
                .onSuccess { res ->
                    _state.update { s ->
                        s.copy(
                            isSaving = false,
                            activeTenant = res.tenant,
                            tenants = s.tenants.map { if (it.id == res.tenant.id) res.tenant else it },
                        )
                    }
                    showToast("Workspace policy saved")
                }
                .onFailure {
                    _state.update { s -> s.copy(isSaving = false) }
                    showToast(errMsg(it, "Could not update policy"))
                }
        }
    }

    fun sendInviteEmail(bookingId: String?, recipients: List<String>, note: String, onDone: () -> Unit) {
        viewModelScope.launch {
            _state.update { it.copy(isSaving = true) }
            val result = if (bookingId != null) {
                runCatching { api.shareBooking(bookingId, ShareBookingRequest(recipients, note.ifBlank { null })) }
            } else {
                runCatching { api.sendScheduleInvite(ScheduleInviteRequest(recipients, note.ifBlank { null })) }
            }
            result
                .onSuccess {
                    _state.update { it.copy(isSaving = false) }
                    showToast(if (bookingId != null) "Join link sent" else "Scheduling invite sent")
                    onDone()
                }
                .onFailure {
                    _state.update { s -> s.copy(isSaving = false) }
                    showToast(errMsg(it, "Could not send email"))
                }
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
