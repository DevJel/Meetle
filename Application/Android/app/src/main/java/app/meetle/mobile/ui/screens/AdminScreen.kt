package app.meetle.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.meetle.mobile.data.RbacHelper
import app.meetle.mobile.ui.components.AvatarCircle
import app.meetle.mobile.ui.components.MeetleAnimatedLoader
import app.meetle.mobile.ui.components.MeetleCard
import app.meetle.mobile.ui.components.MeetleErrorBanner
import app.meetle.mobile.ui.state.MeetleUiState
import app.meetle.mobile.ui.state.MeetleViewModel
import app.meetle.mobile.ui.theme.MeetlePalette

private enum class AdminTab(val label: String) { TEAM("Team"), WORKSPACES("Workspaces"), AUDIT("Audit") }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AdminScreen(
    state: MeetleUiState,
    vm: MeetleViewModel,
    onBack: () -> Unit,
) {
    val palette = MeetlePalette.current
    var tab by remember { mutableStateOf(AdminTab.TEAM) }
    var inviteEmail by remember { mutableStateOf("") }
    var inviteRole by remember { mutableStateOf("host") }
    var newOrgName by remember { mutableStateOf("") }
    var editingOrgName by remember(state.activeTenant?.name) { mutableStateOf(state.activeTenant?.name.orEmpty()) }
    var roleMenuFor by remember { mutableStateOf<String?>(null) }
    val assignableRoles = remember(state.activeRole) {
        listOf("super_admin", "org_admin", "manager", "host", "viewer")
            .filter { state.activeRole == "super_admin" || it != "super_admin" }
    }

    LaunchedEffect(Unit) { vm.loadAdminData() }

    Scaffold(
        containerColor = palette.bg,
        topBar = {
            TopAppBar(
                title = { Text("Admin Console", fontWeight = FontWeight.ExtraBold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = { vm.loadAdminData() }, enabled = !state.loadingAdmin) {
                        Icon(Icons.Outlined.Refresh, contentDescription = "Refresh")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = palette.surface),
            )
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            TabRow(selectedTabIndex = tab.ordinal, containerColor = palette.surface, contentColor = palette.accent) {
                AdminTab.entries.forEach { t ->
                    Tab(selected = tab == t, onClick = { tab = t }, text = { Text(t.label, fontWeight = FontWeight.Bold) })
                }
            }

            if (state.loadingAdmin && state.teamMembers.isEmpty() && state.tenants.isEmpty()) {
                MeetleAnimatedLoader(message = "Loading admin console…")
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize().background(palette.bg),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    state.adminError?.let { err ->
                        item {
                            MeetleErrorBanner(title = "Admin sync issue", message = err, onRetry = { vm.loadAdminData() })
                        }
                    }

                    when (tab) {
                        AdminTab.TEAM -> {
                            if (RbacHelper.canInviteTeam(state.activeRole)) {
                                item {
                                    MeetleCard {
                                        Text("Invite team member", fontWeight = FontWeight.Bold)
                                        Spacer(Modifier.height(8.dp))
                                        OutlinedTextField(
                                            value = inviteEmail,
                                            onValueChange = { inviteEmail = it },
                                            label = { Text("Email address") },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth(),
                                        )
                                        Spacer(Modifier.height(8.dp))
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            assignableRoles.take(4).forEach { r ->
                                                FilterChip(
                                                    selected = inviteRole == r,
                                                    onClick = { inviteRole = r },
                                                    label = { Text(RbacHelper.roleLabel(r), fontSize = 11.sp) },
                                                )
                                            }
                                        }
                                        Spacer(Modifier.height(8.dp))
                                        Button(
                                            enabled = !state.isSaving && inviteEmail.isNotBlank(),
                                            onClick = { vm.inviteMember(inviteEmail, inviteRole) { inviteEmail = "" } },
                                            colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                                            shape = RoundedCornerShape(10.dp),
                                        ) { Text(if (state.isSaving) "Sending…" else "Send invite") }
                                    }
                                }
                            }

                            if (state.teamInvites.isNotEmpty()) {
                                item {
                                    Text("Pending invites (${state.teamInvites.size})", fontWeight = FontWeight.Bold, fontSize = 13.sp, color = palette.muted)
                                }
                                items(state.teamInvites, key = { it.id }) { invite ->
                                    MeetleCard {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                                            Column(modifier = Modifier.weight(1f)) {
                                                Text(invite.email, fontWeight = FontWeight.SemiBold, color = palette.ink)
                                                Text(RbacHelper.roleLabel(invite.role), fontSize = 12.sp, color = palette.muted)
                                            }
                                            if (RbacHelper.canInviteTeam(state.activeRole)) {
                                                TextButton(onClick = { vm.revokeInvite(invite) }) {
                                                    Text("Revoke", color = palette.danger, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            items(state.teamMembers, key = { it.membershipId }) { m ->
                                MeetleCard {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        AvatarCircle(m.avatarUrl, m.initials, size = 38.dp)
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(m.name, fontWeight = FontWeight.Bold, color = palette.ink)
                                            Text(m.email, fontSize = 12.sp, color = palette.muted)
                                        }
                                        Text(
                                            RbacHelper.roleLabel(m.role),
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = palette.accent,
                                        )
                                    }
                                    if (RbacHelper.canInviteTeam(state.activeRole) && m.userId != state.authUser?.id) {
                                        Spacer(Modifier.height(6.dp))
                                        Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                                            Box {
                                                TextButton(onClick = { roleMenuFor = m.membershipId }) {
                                                    Text("Change role", fontSize = 12.sp)
                                                }
                                                DropdownMenu(
                                                    expanded = roleMenuFor == m.membershipId,
                                                    onDismissRequest = { roleMenuFor = null },
                                                ) {
                                                    assignableRoles.forEach { r ->
                                                        DropdownMenuItem(
                                                            text = { Text(RbacHelper.roleLabel(r)) },
                                                            onClick = {
                                                                roleMenuFor = null
                                                                vm.updateMemberRole(m, r)
                                                            },
                                                        )
                                                    }
                                                }
                                            }
                                            TextButton(onClick = { vm.removeMember(m) }) {
                                                Text("Remove", color = palette.danger, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        AdminTab.WORKSPACES -> {
                            state.activeTenant?.let { current ->
                                if (RbacHelper.canManageSettings(state.activeRole)) {
                                    item {
                                        MeetleCard {
                                            Text("Workspace policy", fontWeight = FontWeight.Bold)
                                            Spacer(Modifier.height(8.dp))
                                            OutlinedTextField(
                                                value = editingOrgName,
                                                onValueChange = { editingOrgName = it },
                                                label = { Text("Workspace name") },
                                                singleLine = true,
                                                modifier = Modifier.fillMaxWidth(),
                                            )
                                            Spacer(Modifier.height(8.dp))
                                            Button(
                                                enabled = !state.isSaving && editingOrgName.isNotBlank(),
                                                onClick = { vm.updateCurrentTenant(name = editingOrgName.trim()) },
                                                colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                                            ) { Text(if (state.isSaving) "Saving…" else "Save workspace name") }
                                            Spacer(Modifier.height(6.dp))
                                            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                                                Text("Require Email OTP 2FA", fontSize = 13.sp)
                                                Switch(checked = current.mfaRequired, onCheckedChange = { vm.updateCurrentTenant(mfaRequired = it) })
                                            }
                                            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                                                Text("Enforce SSO sign-in", fontSize = 13.sp)
                                                Switch(checked = current.ssoEnforced, onCheckedChange = { vm.updateCurrentTenant(ssoEnforced = it) })
                                            }
                                        }
                                    }
                                }
                            }

                            if (RbacHelper.canCreateTenant(state.activeRole)) {
                                item {
                                    MeetleCard {
                                        Text("Create workspace", fontWeight = FontWeight.Bold)
                                        Spacer(Modifier.height(8.dp))
                                        OutlinedTextField(
                                            value = newOrgName,
                                            onValueChange = { newOrgName = it },
                                            label = { Text("Workspace name") },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth(),
                                        )
                                        Spacer(Modifier.height(8.dp))
                                        Button(
                                            enabled = !state.isSaving && newOrgName.isNotBlank(),
                                            onClick = { vm.createTenant(newOrgName, "business") { newOrgName = "" } },
                                            colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                                        ) { Text(if (state.isSaving) "Creating…" else "Create") }
                                    }
                                }
                            }
                            items(state.tenants, key = { it.id }) { t ->
                                MeetleCard {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Column {
                                            Text(t.name, fontWeight = FontWeight.Bold, color = palette.ink)
                                            Text("/${t.slug} · ${t.plan.uppercase()}", fontSize = 12.sp, color = palette.muted)
                                        }
                                        if (t.id == state.activeTenant?.id) {
                                            Text("Active", color = palette.accent, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                        } else {
                                            TextButton(onClick = { vm.switchTenant(t.id) }) { Text("Switch") }
                                        }
                                    }
                                }
                            }
                        }

                        AdminTab.AUDIT -> {
                            if (state.auditLogs.isEmpty()) {
                                item {
                                    MeetleCard { Text("No audit entries recorded yet.", color = palette.muted) }
                                }
                            } else {
                                items(state.auditLogs, key = { it.id }) { log ->
                                    MeetleCard {
                                        Text(log.action, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.accent)
                                        Text(log.summary, fontSize = 13.sp, color = palette.ink)
                                        Text(log.actorEmail, fontSize = 11.sp, color = palette.muted)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
