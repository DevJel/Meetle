package app.meetle.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.meetle.mobile.data.RbacHelper
import app.meetle.mobile.ui.components.AvatarCircle
import app.meetle.mobile.ui.components.MeetleCard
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
    var newOrgName by remember { mutableStateOf("") }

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

            LazyColumn(
                modifier = Modifier.fillMaxSize().background(palette.bg),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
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
                                    Button(
                                        enabled = inviteEmail.isNotBlank(),
                                        onClick = { vm.inviteMember(inviteEmail, "host") { inviteEmail = "" } },
                                        colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                                        shape = RoundedCornerShape(10.dp),
                                    ) { Text("Send invite") }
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
                            }
                        }
                    }

                    AdminTab.WORKSPACES -> {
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
                                        enabled = newOrgName.isNotBlank(),
                                        onClick = { vm.createTenant(newOrgName, "business") { newOrgName = "" } },
                                        colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                                    ) { Text("Create") }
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
