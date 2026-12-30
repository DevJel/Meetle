package app.meetle.mobile.ui.components

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.meetle.mobile.ui.theme.MeetlePalette

@Composable
fun MeetleAnimatedLoader(
    message: String = "Loading workspace…",
    modifier: Modifier = Modifier,
) {
    val palette = MeetlePalette.current
    val infinite = rememberInfiniteTransition(label = "meetle_loader")
    val angle by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(1050, easing = LinearEasing)),
        label = "loader_angle",
    )
    val pulse by infinite.animateFloat(
        initialValue = 0.85f,
        targetValue = 1.15f,
        animationSpec = infiniteRepeatable(
            tween(1300, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "loader_pulse",
    )

    Column(
        modifier = modifier.fillMaxWidth().padding(vertical = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Canvas(modifier = Modifier.size(56.dp)) {
            val center = Offset(size.width / 2f, size.height / 2f)
            drawCircle(
                color = palette.accent.copy(alpha = 0.22f),
                radius = (size.minDimension / 2.2f) * pulse,
                center = center,
                style = Stroke(width = 3.dp.toPx()),
            )
            drawArc(
                color = palette.accent,
                startAngle = angle,
                sweepAngle = 220f,
                useCenter = false,
                topLeft = Offset(size.width * 0.14f, size.height * 0.14f),
                size = Size(size.width * 0.72f, size.height * 0.72f),
                style = Stroke(width = 3.5.dp.toPx(), cap = StrokeCap.Round),
            )
            drawCircle(
                color = palette.accent,
                radius = 5.dp.toPx(),
                center = center,
            )
        }
        Text(message, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.muted)
    }
}

@Composable
fun MeetleSuccessCheck(
    size: Dp = 56.dp,
    modifier: Modifier = Modifier,
) {
    val palette = MeetlePalette.current
    val progress = remember { Animatable(0f) }

    LaunchedEffect(Unit) {
        progress.animateTo(1f, animationSpec = tween(480, easing = FastOutSlowInEasing))
    }

    Canvas(modifier = modifier.size(size)) {
        val w = this.size.width
        val h = this.size.height
        drawCircle(color = palette.accentSoft, radius = w / 2f)
        drawCircle(color = palette.accent.copy(alpha = 0.35f), radius = w / 2f, style = Stroke(width = 2.dp.toPx()))

        val fullPath = Path().apply {
            moveTo(w * 0.27f, h * 0.52f)
            lineTo(w * 0.44f, h * 0.68f)
            lineTo(w * 0.74f, h * 0.35f)
        }
        val measure = PathMeasure().apply { setPath(fullPath, false) }
        val animatedPath = Path()
        measure.getSegment(0f, measure.length * progress.value, animatedPath, true)
        drawPath(
            path = animatedPath,
            color = palette.accent,
            style = Stroke(width = 4.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
        )
    }
}

@Composable
fun MeetleEmptyState(
    title: String,
    subtitle: String,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
) {
    val palette = MeetlePalette.current
    val infinite = rememberInfiniteTransition(label = "meetle_empty")
    val offsetY by infinite.animateFloat(
        initialValue = 0f,
        targetValue = -5f,
        animationSpec = infiniteRepeatable(
            tween(2100, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "empty_float",
    )

    MeetleCard(contentPadding = 28.dp) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                modifier = Modifier
                    .offset(y = offsetY.dp)
                    .size(width = 68.dp, height = 60.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(palette.accentSoft.copy(alpha = 0.65f)),
                contentAlignment = Alignment.Center,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Box(Modifier.size(width = 44.dp, height = 8.dp).clip(RoundedCornerShape(3.dp)).background(palette.accent))
                    Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        repeat(3) {
                            Box(Modifier.size(width = 11.dp, height = 8.dp).clip(RoundedCornerShape(2.dp)).background(palette.muted.copy(alpha = 0.3f)))
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        Box(Modifier.size(width = 11.dp, height = 8.dp).clip(RoundedCornerShape(2.dp)).background(palette.accent.copy(alpha = 0.7f)))
                        repeat(2) {
                            Box(Modifier.size(width = 11.dp, height = 8.dp).clip(RoundedCornerShape(2.dp)).background(palette.muted.copy(alpha = 0.2f)))
                        }
                    }
                }
            }
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = palette.ink)
            Text(subtitle, fontSize = 13.sp, color = palette.muted, textAlign = TextAlign.Center)
            if (actionLabel != null && onAction != null) {
                Button(
                    onClick = onAction,
                    colors = ButtonDefaults.buttonColors(containerColor = palette.accent, contentColor = palette.accentInk),
                    shape = RoundedCornerShape(10.dp),
                ) {
                    Text(actionLabel, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
fun MeetleErrorBanner(
    title: String = "Unable to sync",
    message: String,
    onRetry: (() -> Unit)? = null,
) {
    val palette = MeetlePalette.current
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(palette.danger.copy(alpha = 0.08f))
            .border(1.dp, palette.danger.copy(alpha = 0.4f), RoundedCornerShape(16.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(palette.danger.copy(alpha = 0.14f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.Shield, contentDescription = null, tint = palette.danger, modifier = Modifier.size(18.dp))
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(title, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = palette.ink)
                Text(message, fontSize = 12.sp, color = palette.muted)
            }
        }
        if (onRetry != null) {
            OutlinedButton(
                onClick = onRetry,
                shape = RoundedCornerShape(8.dp),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
            ) {
                Icon(Icons.Outlined.Refresh, contentDescription = null, modifier = Modifier.size(14.dp))
                Spacer(Modifier.width(6.dp))
                Text("Retry", fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}
