package app.meetle.mobile.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.meetle.mobile.data.*
import app.meetle.mobile.ui.components.MeetleAnimatedLoader
import app.meetle.mobile.ui.components.MeetleCard
import app.meetle.mobile.ui.components.MeetleEmptyState
import app.meetle.mobile.ui.components.MeetleErrorBanner
import app.meetle.mobile.ui.components.PlatformBadge
import app.meetle.mobile.ui.state.MeetleUiState
import app.meetle.mobile.ui.state.MeetleViewModel
import app.meetle.mobile.ui.theme.MeetlePalette

private enum class DashSection(val label: String) { MEETINGS("Meetings"), EVENTS("Events"), PLATFORMS("Platforms") }
private enum class DashRange(val label: String) { UPCOMING("Upcoming"), TODAY("Today"), WEEK("Week"), PAST("Past"), ALL("All") }

@Composable
fun DashboardScreen(
    state: MeetleUiState,
    vm: MeetleViewModel,
    onGoBook: () -> Unit,
) {
    val palette = MeetlePalette.current
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current

    var section by remember { mutableStateOf(DashSection.MEETINGS) }
    var range by remember { mutableStateOf(DashRange.UPCOMING) }
    var query by remember { mutableStateOf("") }
    var platformFilter by remember { mutableStateOf<String?>(null) }
    var expandedId by remember { mutableStateOf<String?>(null) }
    var showShare by remember { mutableStateOf(false) }
    var shareBooking by remember { mutableStateOf<Booking?>(null) }
    var showEventDialog by remember { mutableStateOf(false) }
    var editingEvent by remember { mutableStateOf<EventType?>(null) }

    val todayKey = DateHelper.todayKey()
    val weekKey = DateHelper.weekAheadKey()
    val upcoming = remember(state.bookings, todayKey) {
        state.bookings.filter { it.date >= todayKey }.sortedBy { it.date + it.time }
    }
    val filtered = remember(state.bookings, range, query, platformFilter, todayKey, weekKey) {
        val base = when (range) {
            DashRange.UPCOMING -> upcoming
            DashRange.TODAY -> upcoming.filter { it.date == todayKey }
            DashRange.WEEK -> upcoming.filter { it.date <= weekKey }
            DashRange.PAST -> state.bookings.filter { it.date < todayKey }.sortedByDescending { it.date + it.time }
            DashRange.ALL -> state.bookings.sortedByDescending { it.date + it.time }
        }
        val q = query.trim().lowercase()
        base.filter { b ->
            if (platformFilter != null && b.location != platformFilter) return@filter false
            if (q.isEmpty()) return@filter true
            "${b.name} ${b.email} ${b.eventTitle} ${b.company} ${PlatformInfo.fromId(b.location).label}"
                .lowercase().contains(q)
        }
    }

    if (showShare || shareBooking != null) {
        ShareSheetDialog(
            state = state,
            vm = vm,
            booking = shareBooking,
            onDismiss = { showShare = false; shareBooking = null },
        )
    }

    if (showEventDialog) {
        EventEditorDialog(
            initial = editingEvent,
            saving = state.isSaving,
            onDismiss = { showEventDialog = false },
            onSave = { ev, isNew -> vm.saveEventType(ev, isNew) { showEventDialog = false } },
            onDelete = editingEvent?.let { ev -> { vm.deleteEventType(ev) { showEventDialog = false } } },
        )
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(palette.bg),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // Header
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Dashboard", style = MaterialTheme.typography.headlineSmall, color = palette.ink)
                    Text(
                        state.activeTenant?.name ?: "Workspace",
                        style = MaterialTheme.typography.bodyMedium,
                        color = palette.muted,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    IconButton(onClick = { vm.refreshBootstrap() }, enabled = !state.isLoading) {
                        Icon(Icons.Outlined.Refresh, contentDescription = "Refresh", tint = palette.ink)
                    }
                    IconButton(onClick = {
                        val send = Intent(Intent.ACTION_SEND).apply {
                            type = "text/csv"
                            putExtra(Intent.EXTRA_TEXT, vm.exportCsv())
                        }
                        context.startActivity(Intent.createChooser(send, "Export bookings"))
                    }) {
                        Icon(Icons.Outlined.Download, contentDescription = "Export CSV", tint = palette.ink)
                    }
                    IconButton(onClick = { showShare = true }) {
                        Icon(Icons.Outlined.Share, contentDescription = "Share link", tint = palette.ink)
                    }
                    if (RbacHelper.canManageEvents(state.activeRole)) {
                        IconButton(onClick = { editingEvent = null; showEventDialog = true }) {
                            Icon(Icons.Outlined.AddCircleOutline, contentDescription = "New event", tint = palette.accent)
                        }
                    }
                }
            }
        }

        state.bootError?.let { err ->
            item {
                MeetleErrorBanner(title = "Sync issue", message = err, onRetry = { vm.refreshBootstrap() })
            }
        }

        if (state.isLoading && state.bookings.isEmpty() && state.eventTypes.isEmpty()) {
            item {
                MeetleAnimatedLoader(message = "Loading workspace…")
            }
        }

        // KPI Grid
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard("Upcoming", upcoming.size, "${state.bookings.size} total", Modifier.weight(1f))
                KpiCard("Today", upcoming.count { it.date == todayKey }, todayKey, Modifier.weight(1f))
            }
            Spacer(Modifier.height(10.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard("Next 7d", upcoming.count { it.date <= weekKey }, "Scheduled", Modifier.weight(1f))
                KpiCard("Active events", state.eventTypes.count { it.active }, "of ${state.eventTypes.size}", Modifier.weight(1f))
            }
        }

        // Next Up Banner
        upcoming.firstOrNull()?.let { next ->
            item {
                MeetleCard(
                    borderColor = palette.accent.copy(alpha = 0.4f),
                    containerColor = palette.accentSoft.copy(alpha = 0.55f),
                ) {
                    Text(
                        "NEXT UP · ${DateHelper.formatDisplayDate(next.date).uppercase()}",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = palette.accent,
                    )
                    Spacer(Modifier.height(4.dp))
                    Text("${next.eventTitle} with ${next.name}", style = MaterialTheme.typography.titleMedium, color = palette.ink)
                    Spacer(Modifier.height(6.dp))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            "${DateHelper.formatTime12h(next.time)} · ${next.duration}m",
                            fontSize = 12.sp,
                            color = palette.muted,
                            fontWeight = FontWeight.SemiBold,
                        )
                        PlatformBadge(next.location, compact = true)
                    }
                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (next.effectiveJoinLink.startsWith("https://")) {
                            Button(
                                onClick = { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(next.effectiveJoinLink))) },
                                colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                                shape = RoundedCornerShape(10.dp),
                                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                            ) {
                                Text("Join ${PlatformInfo.fromId(next.location).shortLabel}", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                        OutlinedButton(
                            onClick = {
                                clipboard.setText(AnnotatedString(next.effectiveJoinLink))
                                vm.showToast("Meeting link copied")
                            },
                            shape = RoundedCornerShape(10.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                        ) {
                            Text("Copy link", fontSize = 12.sp)
                        }
                    }
                }
            }
        }

        // Section Tabs
        item {
            TabRow(
                selectedTabIndex = section.ordinal,
                containerColor = palette.bg,
                contentColor = palette.accent,
            ) {
                DashSection.entries.forEach { tab ->
                    Tab(
                        selected = section == tab,
                        onClick = { section = tab },
                        text = { Text(tab.label, fontWeight = FontWeight.Bold, fontSize = 13.sp) },
                    )
                }
            }
        }

        when (section) {
            DashSection.MEETINGS -> {
                item {
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        placeholder = { Text("Search guest, email, event...") },
                        leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                    )
                    Spacer(Modifier.height(8.dp))
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        DashRange.entries.forEach { r ->
                            FilterChip(
                                selected = range == r,
                                onClick = { range = r },
                                label = { Text(r.label) },
                            )
                        }
                        platformFilter?.let { pf ->
                            FilterChip(
                                selected = true,
                                onClick = { platformFilter = null },
                                label = { Text("${PlatformInfo.fromId(pf).shortLabel} ✕") },
                            )
                        }
                    }
                }

                if (filtered.isEmpty()) {
                    item {
                        MeetleEmptyState(
                            title = "No meetings match",
                            subtitle = "Adjust your filters or schedule a new meeting.",
                            actionLabel = "Book a meeting",
                            onAction = onGoBook,
                        )
                    }
                } else {
                    items(filtered, key = { it.id }) { booking ->
                        val isExpanded = expandedId == booking.id
                        MeetleCard {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.Top,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Box(
                                            modifier = Modifier.size(8.dp).clip(CircleShape)
                                                .background(Color(runCatching { android.graphics.Color.parseColor(booking.color) }.getOrDefault(0xFF0C7A5C.toInt()))),
                                        )
                                        Text(booking.eventTitle, fontWeight = FontWeight.Bold, color = palette.ink)
                                    }
                                    Text("${booking.name} · ${booking.email}", fontSize = 12.sp, color = palette.muted)
                                    Text(
                                        "${DateHelper.formatDisplayDate(booking.date)} · ${DateHelper.formatTime12h(booking.time)} · ${booking.duration}m",
                                        fontSize = 12.sp,
                                        color = palette.muted,
                                    )
                                }
                                PlatformBadge(booking.location, compact = true)
                            }
                            Spacer(Modifier.height(10.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                if (booking.effectiveJoinLink.startsWith("https://")) {
                                    Button(
                                        onClick = { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(booking.effectiveJoinLink))) },
                                        colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                                        shape = RoundedCornerShape(8.dp),
                                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                                    ) { Text("Join", fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                                }
                                OutlinedButton(
                                    onClick = { shareBooking = booking },
                                    shape = RoundedCornerShape(8.dp),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                ) { Text("Invite", fontSize = 12.sp) }
                                OutlinedButton(
                                    onClick = {
                                        clipboard.setText(AnnotatedString(booking.effectiveJoinLink))
                                        vm.showToast("Link copied")
                                    },
                                    shape = RoundedCornerShape(8.dp),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                ) { Text("Copy", fontSize = 12.sp) }
                                Spacer(Modifier.weight(1f))
                                TextButton(onClick = { expandedId = if (isExpanded) null else booking.id }) {
                                    Text(if (isExpanded) "Hide" else "Details", fontSize = 12.sp, color = palette.muted)
                                }
                            }
                            if (isExpanded) {
                                HorizontalDivider(modifier = Modifier.padding(vertical = 8.dp), color = palette.line)
                                Text("Meeting ID: ${booking.meetingId} · Passcode: ${booking.passcode}", fontSize = 11.sp, color = palette.muted)
                                if (booking.notes.isNotBlank()) {
                                    Spacer(Modifier.height(4.dp))
                                    Text("Notes: ${booking.notes}", fontSize = 12.sp, color = palette.ink)
                                }
                                Spacer(Modifier.height(8.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(onClick = { vm.startReschedule(booking); onGoBook() }) {
                                        Text("Reschedule", fontSize = 12.sp)
                                    }
                                    TextButton(onClick = { vm.cancelBooking(booking) }) {
                                        Text("Cancel", fontSize = 12.sp, color = palette.danger, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }
                }
            }

            DashSection.EVENTS -> {
                items(state.eventTypes, key = { it.id }) { ev ->
                    MeetleCard {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(ev.title, fontWeight = FontWeight.Bold, color = palette.ink)
                                Text("${ev.duration} min · ${ev.price.ifBlank { "Free" }}", fontSize = 12.sp, color = palette.muted)
                            }
                            if (RbacHelper.canManageEvents(state.activeRole)) {
                                Switch(checked = ev.active, onCheckedChange = { vm.toggleEventActive(ev, it) })
                            }
                        }
                        Spacer(Modifier.height(8.dp))
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            PlatformBadge(ev.location, compact = true)
                            Spacer(Modifier.weight(1f))
                            TextButton(onClick = {
                                clipboard.setText(AnnotatedString("${state.publicBookingUrl}&event=${ev.slug}"))
                                vm.showToast("Event link copied")
                            }) { Text("Copy link", fontSize = 12.sp) }
                            if (RbacHelper.canManageEvents(state.activeRole)) {
                                TextButton(onClick = { editingEvent = ev; showEventDialog = true }) {
                                    Text("Edit", fontSize = 12.sp, color = palette.accent, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
            }

            DashSection.PLATFORMS -> {
                items(PlatformInfo.entries, key = { it.id }) { p ->
                    val count = state.bookings.count { it.location == p.id }
                    val connected = state.settings.providers[p.id]?.connected == true
                    MeetleCard {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Column {
                                Text(p.label, fontWeight = FontWeight.Bold, color = palette.ink)
                                Text("$count bookings · ${if (connected) "Active" else "Off"}", fontSize = 12.sp, color = palette.muted)
                            }
                            if (count > 0) {
                                OutlinedButton(onClick = {
                                    platformFilter = p.id
                                    range = DashRange.ALL
                                    section = DashSection.MEETINGS
                                }) { Text("Filter", fontSize = 12.sp) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun KpiCard(label: String, value: Int, hint: String, modifier: Modifier = Modifier) {
    val palette = MeetlePalette.current
    MeetleCard(modifier = modifier, contentPadding = 14.dp) {
        Text(label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.muted)
        Text("$value", fontSize = 28.sp, fontWeight = FontWeight.Black, color = palette.ink)
        Text(hint, fontSize = 11.sp, color = palette.muted)
    }
}

@Composable
private fun EventEditorDialog(
    initial: EventType?,
    saving: Boolean,
    onDismiss: () -> Unit,
    onSave: (EventType, Boolean) -> Unit,
    onDelete: (() -> Unit)? = null,
) {
    val palette = MeetlePalette.current
    var title by remember { mutableStateOf(initial?.title.orEmpty()) }
    var duration by remember { mutableStateOf((initial?.duration ?: 30).toString()) }
    var price by remember { mutableStateOf(initial?.price ?: "Free") }
    var description by remember { mutableStateOf(initial?.description.orEmpty()) }
    var active by remember { mutableStateOf(initial?.active ?: true) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (initial == null) "New Event Type" else "Edit Event Type") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Title") }, singleLine = true)
                OutlinedTextField(value = duration, onValueChange = { duration = it }, label = { Text("Duration (min)") }, singleLine = true)
                OutlinedTextField(value = price, onValueChange = { price = it }, label = { Text("Price") }, singleLine = true)
                OutlinedTextField(value = description, onValueChange = { description = it }, label = { Text("Description") }, maxLines = 3)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text("Active")
                    Switch(checked = active, onCheckedChange = { active = it })
                }
                if (onDelete != null) {
                    TextButton(onClick = onDelete, enabled = !saving) {
                        Text("Delete event type", color = palette.danger, fontWeight = FontWeight.Bold)
                    }
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !saving && title.isNotBlank(),
                onClick = {
                    val slug = title.trim().lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-')
                    val ev = (initial ?: EventType(id = "ev-${System.currentTimeMillis()}", title = title)).copy(
                        title = title.trim(),
                        duration = duration.toIntOrNull()?.coerceIn(10, 240) ?: 30,
                        price = price.ifBlank { "Free" },
                        description = description,
                        slug = slug,
                        active = active,
                        allowedPlatforms = initial?.allowedPlatforms?.ifEmpty { listOf("ms_teams", "zoom", "google_meet") }
                            ?: listOf("ms_teams", "zoom", "google_meet"),
                    )
                    onSave(ev, initial == null)
                },
            ) { Text(if (saving) "Saving…" else "Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !saving) { Text("Cancel") } },
    )
}
