package app.meetle.mobile.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.meetle.mobile.data.*
import app.meetle.mobile.ui.components.MeetleCard
import app.meetle.mobile.ui.components.MeetleSuccessCheck
import app.meetle.mobile.ui.components.PlatformBadge
import app.meetle.mobile.ui.state.MeetleUiState
import app.meetle.mobile.ui.state.MeetleViewModel
import app.meetle.mobile.ui.theme.MeetlePalette
import java.time.LocalDate

@Composable
fun BookingFlowScreen(state: MeetleUiState, vm: MeetleViewModel) {
    val palette = MeetlePalette.current
    val context = LocalContext.current

    var selectedEvent by remember { mutableStateOf<EventType?>(null) }
    var dateKey by remember { mutableStateOf(LocalDate.now().toString()) }
    var selectedTime by remember { mutableStateOf<String?>(null) }
    var selectedPlatform by remember { mutableStateOf("ms_teams") }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var company by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var confirmed by remember { mutableStateOf<Booking?>(null) }

    val duration = selectedEvent?.duration ?: state.reschedulingBooking?.duration ?: 30
    val slots = remember(dateKey, state.hours, state.blocked, duration) {
        DateHelper.generateSlots(dateKey, state.hours, state.blocked, duration)
    }
    val nextDays = remember { (0L..13L).map { LocalDate.now().plusDays(it) } }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.bg)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text("Book a meeting", style = MaterialTheme.typography.headlineSmall, color = palette.ink)

        val activeBooking = confirmed
        if (activeBooking != null) {
            MeetleCard(contentPadding = 20.dp) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    MeetleSuccessCheck(size = 50.dp)
                    Text("Meeting confirmed", style = MaterialTheme.typography.titleLarge, color = palette.accent)
                }
                Spacer(Modifier.height(6.dp))
                Text("${activeBooking.eventTitle} with ${activeBooking.name}", fontWeight = FontWeight.Bold)
                Text(
                    "${DateHelper.formatDisplayDate(activeBooking.date)} · ${DateHelper.formatTime12h(activeBooking.time)} · ${activeBooking.duration}m",
                    color = palette.muted,
                    fontSize = 13.sp,
                )
                Spacer(Modifier.height(8.dp))
                PlatformBadge(activeBooking.location)
                if (activeBooking.effectiveJoinLink.isNotBlank()) {
                    Spacer(Modifier.height(10.dp))
                    Text(activeBooking.effectiveJoinLink, fontSize = 12.sp, color = palette.muted)
                }
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (activeBooking.effectiveJoinLink.startsWith("https://")) {
                        Button(
                            onClick = { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(activeBooking.effectiveJoinLink))) },
                            colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                        ) { Text("Join") }
                    }
                    OutlinedButton(onClick = {
                        val send = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_TEXT, activeBooking.effectiveJoinLink)
                        }
                        context.startActivity(Intent.createChooser(send, "Share meeting link"))
                    }) { Text("Share") }
                }
                TextButton(onClick = { confirmed = null; selectedTime = null; name = ""; email = ""; notes = "" }) {
                    Text("Book another meeting", color = palette.accent)
                }
            }
            return@Column
        }

        if (state.reschedulingBooking != null) {
            MeetleCard(borderColor = palette.accent.copy(alpha = 0.4f), containerColor = palette.accentSoft.copy(alpha = 0.5f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text("Rescheduling: ${state.reschedulingBooking.eventTitle}", fontWeight = FontWeight.Bold, color = palette.accent, fontSize = 13.sp)
                    TextButton(onClick = { vm.startReschedule(null) }) { Text("Clear") }
                }
            }
        } else {
            Text("1. Choose event type", fontWeight = FontWeight.Bold, fontSize = 14.sp)
            state.eventTypes.filter { it.active }.forEach { ev ->
                val picked = selectedEvent?.id == ev.id
                MeetleCard(
                    modifier = Modifier.clickable {
                        selectedEvent = ev
                        selectedPlatform = ev.location
                        selectedTime = null
                    },
                    borderColor = if (picked) palette.accent else palette.line,
                    containerColor = if (picked) palette.accentSoft.copy(alpha = 0.5f) else palette.surface,
                    contentPadding = 14.dp,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(ev.title, fontWeight = FontWeight.Bold, color = palette.ink)
                            Text("${ev.duration} min · ${ev.price.ifBlank { "Free" }}", fontSize = 12.sp, color = palette.muted)
                        }
                        PlatformBadge(ev.location, compact = true)
                    }
                }
            }
        }

        if (selectedEvent != null || state.reschedulingBooking != null) {
            Text("2. Select date & time (${state.timezone})", fontWeight = FontWeight.Bold, fontSize = 14.sp)
            Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                nextDays.forEach { d ->
                    val key = d.toString()
                    FilterChip(
                        selected = dateKey == key,
                        onClick = { dateKey = key; selectedTime = null },
                        label = { Text("${d.month.name.take(3)} ${d.dayOfMonth}") },
                    )
                }
            }

            if (slots.isEmpty()) {
                MeetleCard { Text("No open slots on this date.", color = palette.muted, fontSize = 13.sp) }
            } else {
                Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    slots.forEach { slot ->
                        FilterChip(
                            selected = selectedTime == slot,
                            onClick = { selectedTime = slot },
                            label = { Text(DateHelper.formatTime12h(slot)) },
                        )
                    }
                }
            }
        }

        if (selectedTime != null) {
            Text("3. Platform", fontWeight = FontWeight.Bold, fontSize = 14.sp)
            val options = selectedEvent?.allowedPlatforms?.ifEmpty { PlatformInfo.entries.map { it.id } }
                ?: PlatformInfo.entries.map { it.id }
            Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                options.forEach { pid ->
                    FilterChip(
                        selected = selectedPlatform == pid,
                        onClick = { selectedPlatform = pid },
                        label = { Text(PlatformInfo.fromId(pid).shortLabel) },
                    )
                }
            }

            if (state.reschedulingBooking == null) {
                MeetleCard {
                    Text("4. Guest details", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Full name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (selectedPlatform == "phone") {
                        Spacer(Modifier.height(8.dp))
                        OutlinedTextField(value = phone, onValueChange = { phone = it }, label = { Text("Phone number") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    }
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = company, onValueChange = { company = it }, label = { Text("Company (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = notes, onValueChange = { notes = it }, label = { Text("Notes (optional)") }, maxLines = 3, modifier = Modifier.fillMaxWidth())
                }
            }

            Button(
                onClick = {
                    vm.submitBooking(
                        event = selectedEvent,
                        date = dateKey,
                        time = selectedTime!!,
                        platform = selectedPlatform,
                        name = name,
                        email = email,
                        phone = phone,
                        company = company,
                        notes = notes,
                        onConfirmed = { confirmed = it },
                    )
                },
                enabled = !state.isSaving && (state.reschedulingBooking != null || (name.isNotBlank() && email.isNotBlank())),
                modifier = Modifier.fillMaxWidth().height(50.dp),
                colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                shape = RoundedCornerShape(12.dp),
            ) {
                Text(
                    when {
                        state.isSaving -> "Saving…"
                        state.reschedulingBooking == null -> "Confirm booking"
                        else -> "Save new time"
                    },
                    fontWeight = FontWeight.Bold,
                )
            }
        }
    }
}
