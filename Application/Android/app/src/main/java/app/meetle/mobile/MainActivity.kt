package app.meetle.mobile

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import app.meetle.mobile.ui.screens.*
import app.meetle.mobile.ui.state.MeetleViewModel
import app.meetle.mobile.ui.theme.MeetlePalette
import app.meetle.mobile.ui.theme.MeetleTheme

enum class MeetleDest(val label: String, val icon: ImageVector) {
    Dashboard("Dashboard", Icons.Outlined.Dashboard),
    Book("Book", Icons.Outlined.Event),
    Hours("Hours", Icons.Outlined.Schedule),
    Alerts("Alerts", Icons.Outlined.Notifications),
    Profile("Profile", Icons.Outlined.Person),
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val vm: MeetleViewModel = viewModel()
            val state by vm.state.collectAsState()

            MeetleTheme(darkTheme = state.darkMode) {
                Box(modifier = Modifier.fillMaxSize()) {
                    if (state.authUser == null) {
                        AuthScreen(state = state, vm = vm)
                    } else {
                        AdaptiveWorkspaceShell(state = state, vm = vm)
                    }

                    state.toastMessage?.let { msg ->
                        Surface(
                            modifier = Modifier
                                .align(Alignment.BottomCenter)
                                .navigationBarsPadding()
                                .padding(bottom = 84.dp, start = 20.dp, end = 20.dp),
                            color = MeetlePalette.current.ink,
                            shape = MaterialTheme.shapes.large,
                            shadowElevation = 6.dp,
                        ) {
                            Text(
                                text = msg,
                                color = MeetlePalette.current.bg,
                                style = MaterialTheme.typography.labelLarge,
                                modifier = Modifier.padding(horizontal = 18.dp, vertical = 10.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AdaptiveWorkspaceShell(
    state: app.meetle.mobile.ui.state.MeetleUiState,
    vm: MeetleViewModel,
) {
    val palette = MeetlePalette.current
    val screenWidthDp = LocalConfiguration.current.screenWidthDp
    val useRail = screenWidthDp >= 600 // Tablet / Foldable / Landscape -> NavigationRail
    var selected by remember { mutableStateOf(MeetleDest.Dashboard) }
    var showAdmin by remember { mutableStateOf(false) }

    if (showAdmin) {
        AdminScreen(state = state, vm = vm, onBack = { showAdmin = false })
        return
    }

    val content: @Composable (Modifier) -> Unit = { mod ->
        Box(modifier = mod.fillMaxSize()) {
            when (selected) {
                MeetleDest.Dashboard -> DashboardScreen(
                    state = state,
                    vm = vm,
                    onGoBook = { selected = MeetleDest.Book },
                )
                MeetleDest.Book -> BookingFlowScreen(state = state, vm = vm)
                MeetleDest.Hours -> AvailabilityScreen(state = state, vm = vm)
                MeetleDest.Alerts -> NotificationsScreen(state = state, vm = vm)
                MeetleDest.Profile -> ProfileSettingsScreen(
                    state = state,
                    vm = vm,
                    onOpenAdmin = { showAdmin = true },
                )
            }
        }
    }

    if (useRail) {
        Row(modifier = Modifier.fillMaxSize().safeDrawingPadding()) {
            NavigationRail(containerColor = palette.surface) {
                Spacer(Modifier.height(12.dp))
                MeetleDest.entries.forEach { dest ->
                    NavigationRailItem(
                        selected = selected == dest,
                        onClick = { selected = dest },
                        icon = {
                            if (dest == MeetleDest.Alerts && state.unreadNotifications > 0) {
                                BadgedBox(badge = { Badge { Text("${state.unreadNotifications}") } }) {
                                    Icon(dest.icon, contentDescription = dest.label)
                                }
                            } else {
                                Icon(dest.icon, contentDescription = dest.label)
                            }
                        },
                        label = { Text(dest.label, fontWeight = FontWeight.SemiBold) },
                    )
                }
            }
            HorizontalDivider(modifier = Modifier.fillMaxHeight().width(1.dp), color = palette.line)
            content(Modifier.weight(1f))
        }
    } else {
        Scaffold(
            containerColor = palette.bg,
            bottomBar = {
                NavigationBar(containerColor = palette.surface, tonalElevation = 0.dp) {
                    MeetleDest.entries.forEach { dest ->
                        NavigationBarItem(
                            selected = selected == dest,
                            onClick = { selected = dest },
                            icon = {
                                if (dest == MeetleDest.Alerts && state.unreadNotifications > 0) {
                                    BadgedBox(badge = { Badge { Text("${state.unreadNotifications}") } }) {
                                        Icon(dest.icon, contentDescription = dest.label)
                                    }
                                } else {
                                    Icon(dest.icon, contentDescription = dest.label)
                                }
                            },
                            label = { Text(dest.label) },
                        )
                    }
                }
            },
        ) { innerPadding ->
            content(Modifier.padding(innerPadding))
        }
    }
}
