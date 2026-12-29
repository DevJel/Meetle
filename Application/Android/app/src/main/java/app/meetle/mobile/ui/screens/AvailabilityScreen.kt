package app.meetle.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.meetle.mobile.data.DateHelper
import app.meetle.mobile.ui.components.MeetleCard
import app.meetle.mobile.ui.state.MeetleUiState
import app.meetle.mobile.ui.state.MeetleViewModel
import app.meetle.mobile.ui.theme.MeetlePalette

@Composable
fun AvailabilityScreen(state: MeetleUiState, vm: MeetleViewModel) {
    val palette = MeetlePalette.current
    var dateToBlock by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.bg)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Availability", style = MaterialTheme.typography.headlineSmall, color = palette.ink)
                Text("Weekly hours in ${state.timezone}", fontSize = 12.sp, color = palette.muted)
            }
            OutlinedButton(onClick = {
                val mon = state.hours.firstOrNull() ?: return@OutlinedButton
                val updated = state.hours.mapIndexed { idx, row ->
                    if (idx in 1..4) row.copy(on = mon.on, start = mon.start, end = mon.end) else row
                }
                vm.updateHours(updated)
                vm.showToast("Copied Monday hours to Tue–Fri")
            }) {
                Text("Copy Mon", fontSize = 12.sp)
            }
        }

        MeetleCard {
            state.hours.forEachIndexed { idx, item ->
                Column(modifier = Modifier.padding(vertical = 8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(item.day, fontWeight = FontWeight.Bold, color = palette.ink)
                        Switch(
                            checked = item.on,
                            onCheckedChange = { on ->
                                vm.updateHours(state.hours.mapIndexed { i, r -> if (i == idx) r.copy(on = on) else r })
                            },
                        )
                    }
                    if (item.on) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            OutlinedTextField(
                                value = item.start,
                                onValueChange = { start ->
                                    vm.updateHours(state.hours.mapIndexed { i, r -> if (i == idx) r.copy(start = start) else r })
                                },
                                label = { Text("Start") },
                                singleLine = true,
                                modifier = Modifier.weight(1f),
                            )
                            Text("to", color = palette.muted, fontSize = 12.sp)
                            OutlinedTextField(
                                value = item.end,
                                onValueChange = { end ->
                                    vm.updateHours(state.hours.mapIndexed { i, r -> if (i == idx) r.copy(end = end) else r })
                                },
                                label = { Text("End") },
                                singleLine = true,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    } else {
                        Text("Unavailable", fontSize = 12.sp, color = palette.muted)
                    }
                }
                if (idx < state.hours.lastIndex) {
                    HorizontalDivider(color = palette.line)
                }
            }
        }

        MeetleCard {
            Text("Blocked dates", fontWeight = FontWeight.Bold, color = palette.ink)
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = dateToBlock,
                    onValueChange = { dateToBlock = it },
                    placeholder = { Text("YYYY-MM-DD") },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
                Button(
                    onClick = {
                        val key = dateToBlock.trim()
                        if (Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(key) && !state.blocked.contains(key)) {
                            vm.updateBlocked((state.blocked + key).sorted())
                            dateToBlock = ""
                            vm.showToast("Date blocked — tap Save")
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                ) { Text("Block") }
            }
            state.blocked.forEach { d ->
                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(DateHelper.formatDisplayDate(d), fontSize = 13.sp, color = palette.ink)
                    TextButton(onClick = { vm.updateBlocked(state.blocked.filterNot { it == d }) }) {
                        Text("Remove", color = palette.danger, fontSize = 12.sp)
                    }
                }
            }
        }

        Button(
            onClick = { vm.saveSettingsPayload(msg = "Availability saved") },
            modifier = Modifier.fillMaxWidth().height(50.dp),
            colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
            shape = RoundedCornerShape(12.dp),
        ) { Text("Save availability", fontWeight = FontWeight.Bold) }
    }
}
