package app.meetle.mobile.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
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
                colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.fillMaxWidth(),
            ) { Text("Save profile", fontWeight = FontWeight.Bold) }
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
