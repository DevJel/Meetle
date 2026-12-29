package app.meetle.mobile.ui.screens

import android.content.Intent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.meetle.mobile.data.Booking
import app.meetle.mobile.ui.components.QrCodeImage
import app.meetle.mobile.ui.state.MeetleUiState
import app.meetle.mobile.ui.state.MeetleViewModel
import app.meetle.mobile.ui.theme.MeetlePalette

@Composable
fun ShareSheetDialog(
    state: MeetleUiState,
    vm: MeetleViewModel,
    booking: Booking?,
    onDismiss: () -> Unit,
) {
    val palette = MeetlePalette.current
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current

    val shareUrl = booking?.effectiveJoinLink ?: state.publicBookingUrl
    var recipients by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (booking == null) "Share & Invite" else "Invite Guest", fontWeight = FontWeight.ExtraBold) },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                QrCodeImage(content = shareUrl, size = 160.dp)
                Text(shareUrl, fontSize = 11.sp, color = palette.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        clipboard.setText(AnnotatedString(shareUrl))
                        vm.showToast("Link copied")
                    }) { Text("Copy") }
                    OutlinedButton(onClick = {
                        val send = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_TEXT, shareUrl)
                        }
                        context.startActivity(Intent.createChooser(send, "Share link"))
                    }) { Text("Share") }
                }
                HorizontalDivider(color = palette.line)
                OutlinedTextField(
                    value = recipients,
                    onValueChange = { recipients = it },
                    label = { Text("Recipient emails (comma-separated)") },
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it },
                    label = { Text("Optional message") },
                    maxLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            Button(
                enabled = recipients.isNotBlank(),
                onClick = {
                    val emails = recipients.split(",").map { it.trim() }.filter { it.isNotEmpty() }
                    if (emails.isNotEmpty()) {
                        vm.sendInviteEmail(booking?.id, emails, note, onDismiss)
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
            ) { Text("Send invite") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Close") }
        },
    )
}
