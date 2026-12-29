package app.meetle.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.meetle.mobile.ui.components.MeetleCard
import app.meetle.mobile.ui.state.MeetleUiState
import app.meetle.mobile.ui.state.MeetleViewModel
import app.meetle.mobile.ui.theme.MeetlePalette

@Composable
fun NotificationsScreen(state: MeetleUiState, vm: MeetleViewModel) {
    val palette = MeetlePalette.current
    var filter by remember { mutableStateOf("all") }
    val filters = listOf("all", "unread", "booking", "team", "auth")

    LaunchedEffect(Unit) { vm.loadNotifications() }

    val visible = remember(state.notifications, filter) {
        state.notifications.filter {
            when (filter) {
                "all" -> true
                "unread" -> !it.read
                else -> it.category == filter
            }
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(palette.bg),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Alerts", style = MaterialTheme.typography.headlineSmall, color = palette.ink)
                TextButton(onClick = { vm.markAllRead() }) {
                    Text("Mark all read", color = palette.accent, fontWeight = FontWeight.Bold)
                }
            }
            Spacer(Modifier.height(6.dp))
            Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                filters.forEach { f ->
                    FilterChip(
                        selected = filter == f,
                        onClick = { filter = f },
                        label = { Text(f.replaceFirstChar { it.uppercase() }) },
                    )
                }
            }
        }

        if (visible.isEmpty()) {
            item {
                MeetleCard(contentPadding = 28.dp) {
                    Text("You're all caught up", fontWeight = FontWeight.Bold, color = palette.ink)
                    Text("No notifications match this filter.", fontSize = 13.sp, color = palette.muted)
                }
            }
        } else {
            items(visible, key = { it.id }) { item ->
                MeetleCard(
                    modifier = Modifier.clickable { if (!item.read) vm.markRead(item.id) },
                    borderColor = if (item.read) palette.line else palette.accent.copy(alpha = 0.4f),
                    containerColor = if (item.read) palette.surface else palette.accentSoft.copy(alpha = 0.45f),
                ) {
                    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Box(
                            modifier = Modifier
                                .padding(top = 5.dp)
                                .size(9.dp)
                                .clip(CircleShape)
                                .background(if (item.read) palette.line else palette.accent),
                        )
                        Column {
                            Text(item.title, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = palette.ink)
                            Text(item.message, fontSize = 12.sp, color = palette.muted)
                        }
                    }
                }
            }
        }
    }
}
