package app.meetle.mobile.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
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
import app.meetle.mobile.data.PlatformInfo
import app.meetle.mobile.data.RbacHelper
import app.meetle.mobile.ui.components.AvatarCircle
import app.meetle.mobile.ui.components.MeetleCard
import app.meetle.mobile.ui.components.compressAvatarToDataUri
import app.meetle.mobile.ui.state.MeetleUiState
import app.meetle.mobile.ui.state.MeetleViewModel
import app.meetle.mobile.ui.theme.MeetlePalette

@Composable
fun ProfileSettingsScreen(
    state: MeetleUiState,
    vm: MeetleViewModel,
    onOpenAdmin: () -> Unit,
) {
    val palette = MeetlePalette.current
    val context = LocalContext.current
    val user = state.authUser

    var name by remember(user?.name) { mutableStateOf(user?.name.orEmpty()) }
    var title by remember(user?.title) { mutableStateOf(user?.title ?: state.settings.profile.title.orEmpty()) }
    var avatarUrl by remember(user?.avatarUrl) { mutableStateOf(user?.avatarUrl ?: state.settings.profile.avatarUrl.orEmpty()) }
    var handle by remember(state.settings.profile.handle) { mutableStateOf(state.settings.profile.handle) }
    var tagline by remember(state.settings.profile.tagline) { mutableStateOf(state.settings.profile.tagline) }
    var bio by remember(state.settings.profile.bio) { mutableStateOf(state.settings.profile.bio) }

    var defaultProvider by remember(state.settings.defaultProvider) { mutableStateOf(state.settings.defaultProvider) }
    var autoGenerateLinks by remember(state.settings.autoGenerateLinks) { mutableStateOf(state.settings.autoGenerateLinks) }
    var allowGuestChoice by remember(state.settings.allowGuestPlatformChoice) { mutableStateOf(state.settings.allowGuestPlatformChoice) }
    var buffer by remember(state.settings.buffer) { mutableStateOf(state.settings.buffer.toString()) }
    var minNotice by remember(state.settings.minNotice) { mutableStateOf(state.settings.minNotice.toString()) }
    var maxPerDay by remember(state.settings.maxPerDay) { mutableStateOf(state.settings.maxPerDay.toString()) }
    var gcalSync by remember(state.settings.gcalSync) { mutableStateOf(state.settings.gcalSync) }
    var outlookSync by remember(state.settings.outlookSync) { mutableStateOf(state.settings.outlookSync) }
    var remind24 by remember(state.settings.remind24) { mutableStateOf(state.settings.remind24) }
    var remind1 by remember(state.settings.remind1) { mutableStateOf(state.settings.remind1) }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            compressAvatarToDataUri(context, uri)?.let { encoded ->
                avatarUrl = encoded
                vm.showToast("Photo ready — tap Save profile")
            } ?: vm.showToast("Could not process photo")
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.bg)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text("Profile & Settings", style = MaterialTheme.typography.headlineSmall, color = palette.ink)

        MeetleCard {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                AvatarCircle(avatarUrl = avatarUrl.ifBlank { null }, initials = user?.initials ?: "ME", size = 58.dp)
                Column(modifier = Modifier.weight(1f)) {
                    Text(user?.name.orEmpty(), fontWeight = FontWeight.Bold, color = palette.ink)
                    Text(
                        "${user?.email.orEmpty()} · ${RbacHelper.roleLabel(state.activeRole.orEmpty())}",
                        fontSize = 12.sp,
                        color = palette.muted,
                    )
                    TextButton(
                        contentPadding = PaddingValues(0.dp),
                        onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                    ) { Text("Upload photo", color = palette.accent, fontWeight = FontWeight.Bold, fontSize = 12.sp) }
                }
            }
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Full name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Role / job title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(value = handle, onValueChange = { handle = it.lowercase() }, label = { Text("Public handle") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(value = tagline, onValueChange = { tagline = it }, label = { Text("Tagline") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(value = bio, onValueChange = { bio = it }, label = { Text("Bio") }, maxLines = 3, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(12.dp))
            Button(
                onClick = { vm.updateProfile(name.trim(), title.trim(), avatarUrl, handle.trim(), tagline.trim(), bio.trim()) },
                enabled = !state.isSaving,
                colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.fillMaxWidth(),
            ) { Text(if (state.isSaving) "Saving…" else "Save profile", fontWeight = FontWeight.Bold) }
        }

        if (state.memberships.size > 1) {
            MeetleCard {
                Text("Switch workspace", fontWeight = FontWeight.Bold, color = palette.ink)
                Spacer(Modifier.height(6.dp))
                state.memberships.forEach { m ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(m.tenant.name, fontSize = 14.sp, color = palette.ink)
                        if (m.tenant.id == state.activeTenant?.id) {
                            Text("Active", color = palette.accent, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        } else {
                            TextButton(onClick = { vm.switchTenant(m.tenant.id) }) { Text("Switch") }
                        }
                    }
                }
            }
        }

        MeetleCard {
            Text("Scheduling Rules", fontWeight = FontWeight.Bold, color = palette.ink)
            Spacer(Modifier.height(8.dp))
            Text("Default platform", fontSize = 12.sp, color = palette.muted)
            Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                PlatformInfo.entries.forEach { p ->
                    FilterChip(
                        selected = defaultProvider == p.id,
                        onClick = { defaultProvider = p.id },
                        label = { Text(p.shortLabel, fontSize = 11.sp) },
                    )
                }
            }
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedTextField(value = buffer, onValueChange = { buffer = it }, label = { Text("Buffer (m)") }, singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(value = minNotice, onValueChange = { minNotice = it }, label = { Text("Notice (h)") }, singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(value = maxPerDay, onValueChange = { maxPerDay = it }, label = { Text("Max/day") }, singleLine = true, modifier = Modifier.weight(1f))
            }
            Spacer(Modifier.height(6.dp))
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Auto-generate meeting links", fontSize = 13.sp)
                Switch(checked = autoGenerateLinks, onCheckedChange = { autoGenerateLinks = it })
            }
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Let guests choose platform", fontSize = 13.sp)
                Switch(checked = allowGuestChoice, onCheckedChange = { allowGuestChoice = it })
            }
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Google Calendar sync", fontSize = 13.sp)
                Switch(checked = gcalSync, onCheckedChange = { gcalSync = it })
            }
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Outlook Calendar sync", fontSize = 13.sp)
                Switch(checked = outlookSync, onCheckedChange = { outlookSync = it })
            }
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text("24-hour reminder", fontSize = 13.sp)
                Switch(checked = remind24, onCheckedChange = { remind24 = it })
            }
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text("1-hour reminder", fontSize = 13.sp)
                Switch(checked = remind1, onCheckedChange = { remind1 = it })
            }
            Spacer(Modifier.height(10.dp))
            Button(
                onClick = {
                    val updated = state.settings.copy(
                        defaultProvider = defaultProvider,
                        autoGenerateLinks = autoGenerateLinks,
                        allowGuestPlatformChoice = allowGuestChoice,
                        buffer = buffer.toIntOrNull()?.coerceIn(0, 120) ?: state.settings.buffer,
                        minNotice = minNotice.toIntOrNull()?.coerceIn(0, 168) ?: state.settings.minNotice,
                        maxPerDay = maxPerDay.toIntOrNull()?.coerceIn(1, 50) ?: state.settings.maxPerDay,
                        gcalSync = gcalSync,
                        outlookSync = outlookSync,
                        remind24 = remind24,
                        remind1 = remind1,
                    )
                    vm.saveSettingsPayload(updated, "Workspace preferences saved")
                },
                enabled = !state.isSaving,
                colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.fillMaxWidth(),
            ) { Text(if (state.isSaving) "Saving…" else "Save workspace preferences", fontWeight = FontWeight.Bold) }
        }

        MeetleCard {
            Text("Preferences", fontWeight = FontWeight.Bold, color = palette.ink)
            Spacer(Modifier.height(8.dp))
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Dark appearance")
                Switch(checked = state.darkMode, onCheckedChange = { vm.toggleDarkMode() })
            }
            if (user != null) {
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Email OTP 2FA")
                    Switch(checked = user.mfaEnabled, onCheckedChange = { vm.toggleMfa(it) })
                }
            }
        }

        OutlinedButton(
            onClick = onOpenAdmin,
            modifier = Modifier.fillMaxWidth().height(48.dp),
            shape = RoundedCornerShape(12.dp),
        ) { Text("Open Admin Console", fontWeight = FontWeight.Bold) }

        OutlinedButton(
            onClick = { vm.signOut() },
            modifier = Modifier.fillMaxWidth().height(48.dp),
            shape = RoundedCornerShape(12.dp),
        ) { Text("Sign out", color = palette.danger, fontWeight = FontWeight.Bold) }
    }
}
