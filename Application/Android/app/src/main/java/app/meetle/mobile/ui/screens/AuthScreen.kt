package app.meetle.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.meetle.mobile.ui.components.MeetleCard
import app.meetle.mobile.ui.components.MeetleLogoMark
import app.meetle.mobile.ui.state.MeetleUiState
import app.meetle.mobile.ui.state.MeetleViewModel
import app.meetle.mobile.ui.theme.MeetlePalette

private enum class AuthMode { SIGN_IN, OTP, SIGN_UP, SETUP }

@Composable
fun AuthScreen(state: MeetleUiState, vm: MeetleViewModel) {
    val palette = MeetlePalette.current
    var mode by remember(state.setupRequired) {
        mutableStateOf(if (state.setupRequired) AuthMode.SETUP else AuthMode.SIGN_IN)
    }
    var name by remember { mutableStateOf("") }
    var orgName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var otpCode by remember { mutableStateOf("") }
    var enableMfa by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.bg)
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        MeetleLogoMark(size = 48.dp)
        Spacer(Modifier.height(12.dp))
        Text(
            text = "MEETLE",
            fontWeight = FontWeight.Black,
            fontSize = 22.sp,
            letterSpacing = 4.sp,
            color = palette.ink,
        )
        Spacer(Modifier.height(6.dp))
        Text(
            text = when (mode) {
                AuthMode.SIGN_IN -> "Sign in to manage your schedule and meetings."
                AuthMode.OTP -> "We'll email you a one-time 6-digit verification code."
                AuthMode.SIGN_UP -> "Create your account and start scheduling."
                AuthMode.SETUP -> "Create your workspace owner account."
            },
            style = MaterialTheme.typography.bodyMedium,
            color = palette.muted,
            textAlign = TextAlign.Center,
        )

        Spacer(Modifier.height(24.dp))

        MeetleCard(modifier = Modifier.widthIn(max = 440.dp), contentPadding = 20.dp) {
            state.authError?.let { err ->
                Surface(
                    color = palette.danger.copy(alpha = 0.1f),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp),
                ) {
                    Text(err, color = palette.danger, modifier = Modifier.padding(12.dp), fontSize = 13.sp)
                }
            }

            if (state.pendingOtpChallengeId != null) {
                Text("6-digit verification code", style = MaterialTheme.typography.labelLarge, color = palette.muted)
                Spacer(Modifier.height(6.dp))
                OutlinedTextField(
                    value = otpCode,
                    onValueChange = { otpCode = it.take(6) },
                    placeholder = { Text("000000") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                state.previewOtp?.let { code ->
                    Spacer(Modifier.height(6.dp))
                    Text("Preview code: $code", color = palette.accent, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                Spacer(Modifier.height(14.dp))
                Button(
                    onClick = { vm.verifyOtp(otpCode) },
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Text("Verify code", fontWeight = FontWeight.Bold)
                }
                TextButton(onClick = { vm.clearOtp(); otpCode = "" }, modifier = Modifier.align(Alignment.CenterHorizontally)) {
                    Text("Start over", color = palette.muted)
                }
            } else {
                if (mode == AuthMode.SIGN_UP || mode == AuthMode.SETUP) {
                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text("Full name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp),
                    )
                    OutlinedTextField(
                        value = orgName,
                        onValueChange = { orgName = it },
                        label = { Text("Workspace name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp),
                    )
                }

                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("Email") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp),
                )

                if (mode != AuthMode.OTP) {
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text("Password") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp),
                    )
                }

                if (mode == AuthMode.SETUP) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text("Require Email OTP 2FA", style = MaterialTheme.typography.bodyMedium)
                        Switch(checked = enableMfa, onCheckedChange = { enableMfa = it })
                    }
                }

                Spacer(Modifier.height(8.dp))

                Button(
                    onClick = {
                        when (mode) {
                            AuthMode.SIGN_IN -> vm.signIn(email, password)
                            AuthMode.OTP -> vm.requestOtp(email)
                            AuthMode.SIGN_UP -> vm.register(name, email, password, orgName)
                            AuthMode.SETUP -> vm.setupAdmin(name, email, password, orgName, enableMfa)
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Text(
                        when (mode) {
                            AuthMode.SIGN_IN -> "Sign in"
                            AuthMode.OTP -> "Send verification code"
                            AuthMode.SIGN_UP -> "Create account"
                            AuthMode.SETUP -> "Create workspace"
                        },
                        fontWeight = FontWeight.Bold,
                    )
                }

                if (mode == AuthMode.SIGN_IN || mode == AuthMode.OTP) {
                    TextButton(
                        onClick = { mode = if (mode == AuthMode.SIGN_IN) AuthMode.OTP else AuthMode.SIGN_IN },
                        modifier = Modifier.align(Alignment.CenterHorizontally),
                    ) {
                        Text(
                            if (mode == AuthMode.SIGN_IN) "Sign in with email code instead" else "Sign in with password",
                            color = palette.accent,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }
        }

        if (state.pendingOtpChallengeId == null) {
            Spacer(Modifier.height(14.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    if (mode == AuthMode.SIGN_UP || mode == AuthMode.SETUP) "Already have an account?" else "New to MEETLE?",
                    color = palette.muted,
                    fontSize = 13.sp,
                )
                TextButton(
                    onClick = {
                        mode = when (mode) {
                            AuthMode.SIGN_UP, AuthMode.SETUP -> AuthMode.SIGN_IN
                            else -> if (state.setupRequired) AuthMode.SETUP else AuthMode.SIGN_UP
                        }
                    },
                ) {
                    Text(
                        if (mode == AuthMode.SIGN_UP || mode == AuthMode.SETUP) "Sign in" else "Sign up",
                        color = palette.accent,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                    )
                }
            }
        }
    }
}
