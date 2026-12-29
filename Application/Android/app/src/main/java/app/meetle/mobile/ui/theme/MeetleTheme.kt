package app.meetle.mobile.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

@Immutable
data class MeetleColors(
    val bg: Color,
    val surface: Color,
    val surface2: Color,
    val ink: Color,
    val muted: Color,
    val line: Color,
    val accent: Color,
    val accentInk: Color,
    val accentSoft: Color,
    val gold: Color,
    val danger: Color,
)

private val LightMeetleColors = MeetleColors(
    bg = Color(0xFFF4F6F2),
    surface = Color(0xFFFFFFFF),
    surface2 = Color(0xFFEEF2EC),
    ink = Color(0xFF101613),
    muted = Color(0xFF66706A),
    line = Color(0xFFE2E8E0),
    accent = Color(0xFF0C7A5C),
    accentInk = Color(0xFFFFFFFF),
    accentSoft = Color(0xFFE2F2EA),
    gold = Color(0xFFC99A2E),
    danger = Color(0xFFC0392B),
)

private val DarkMeetleColors = MeetleColors(
    bg = Color(0xFF0D120F),
    surface = Color(0xFF161D18),
    surface2 = Color(0xFF1E2821),
    ink = Color(0xFFEEF4EE),
    muted = Color(0xFF9AA79D),
    line = Color(0xFF27332A),
    accent = Color(0xFF2FBF8F),
    accentInk = Color(0xFF06231A),
    accentSoft = Color(0xFF173528),
    gold = Color(0xFFE0B84F),
    danger = Color(0xFFFF7A6B),
)

val LocalMeetleColors = staticCompositionLocalOf { LightMeetleColors }

private val LightScheme = lightColorScheme(
    primary = LightMeetleColors.accent,
    onPrimary = LightMeetleColors.accentInk,
    primaryContainer = LightMeetleColors.accentSoft,
    onPrimaryContainer = LightMeetleColors.accent,
    background = LightMeetleColors.bg,
    onBackground = LightMeetleColors.ink,
    surface = LightMeetleColors.surface,
    onSurface = LightMeetleColors.ink,
    surfaceVariant = LightMeetleColors.surface2,
    onSurfaceVariant = LightMeetleColors.muted,
    outline = LightMeetleColors.line,
    error = LightMeetleColors.danger,
)

private val DarkScheme = darkColorScheme(
    primary = DarkMeetleColors.accent,
    onPrimary = DarkMeetleColors.accentInk,
    primaryContainer = DarkMeetleColors.accentSoft,
    onPrimaryContainer = DarkMeetleColors.accent,
    background = DarkMeetleColors.bg,
    onBackground = DarkMeetleColors.ink,
    surface = DarkMeetleColors.surface,
    onSurface = DarkMeetleColors.ink,
    surfaceVariant = DarkMeetleColors.surface2,
    onSurfaceVariant = DarkMeetleColors.muted,
    outline = DarkMeetleColors.line,
    error = DarkMeetleColors.danger,
)

private val MeetleTypography = Typography(
    headlineSmall = TextStyle(fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.5).sp),
    titleLarge = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.3).sp),
    titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Bold),
    bodyMedium = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.Normal),
    labelLarge = TextStyle(fontSize = 13.sp, fontWeight = FontWeight.Bold),
    labelSmall = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.SemiBold),
)

@Composable
fun MeetleTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val palette = if (darkTheme) DarkMeetleColors else LightMeetleColors
    val scheme = if (darkTheme) DarkScheme else LightScheme
    CompositionLocalProvider(LocalMeetleColors provides palette) {
        MaterialTheme(
            colorScheme = scheme,
            typography = MeetleTypography,
            content = content,
        )
    }
}

object MeetlePalette {
    val current: MeetleColors
        @Composable get() = LocalMeetleColors.current
}
