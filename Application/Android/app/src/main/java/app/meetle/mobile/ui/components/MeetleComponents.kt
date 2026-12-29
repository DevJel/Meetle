package app.meetle.mobile.ui.components

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.meetle.mobile.data.PlatformInfo
import app.meetle.mobile.ui.theme.MeetlePalette
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import java.io.ByteArrayOutputStream

@Composable
fun MeetleLogoMark(size: Dp = 32.dp) {
    val p = MeetlePalette.current
    Box(
        modifier = Modifier
            .size(size)
            .clip(RoundedCornerShape(size * 0.28f))
            .background(p.accent),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = "M",
            color = p.accentInk,
            fontWeight = FontWeight.Black,
            fontSize = (size.value * 0.56f).sp,
        )
    }
}

@Composable
fun MeetleCard(
    modifier: Modifier = Modifier,
    borderColor: Color = MeetlePalette.current.line,
    containerColor: Color = MeetlePalette.current.surface,
    contentPadding: Dp = 16.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = containerColor,
        border = BorderStroke(1.dp, borderColor),
    ) {
        Column(modifier = Modifier.padding(contentPadding), content = content)
    }
}

@Composable
fun PlatformBadge(platformId: String, compact: Boolean = false) {
    val meta = PlatformInfo.fromId(platformId)
    val tint = Color(meta.colorHex)
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(999.dp))
            .background(tint.copy(alpha = 0.12f))
            .padding(horizontal = if (compact) 8.dp else 10.dp, vertical = 4.dp),
    ) {
        Text(
            text = if (compact) meta.shortLabel else meta.label,
            color = tint,
            fontSize = if (compact) 11.sp else 12.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
        )
    }
}

@Composable
fun AvatarCircle(avatarUrl: String?, initials: String, size: Dp = 44.dp) {
    val p = MeetlePalette.current
    val bitmap = remember(avatarUrl) {
        if (avatarUrl != null && avatarUrl.startsWith("data:image/")) {
            val base64 = avatarUrl.substringAfter(",", "")
            runCatching {
                val bytes = Base64.decode(base64, Base64.DEFAULT)
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            }.getOrNull()
        } else null
    }

    Box(
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(p.accentSoft)
            .border(1.dp, p.line, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        if (bitmap != null) {
            Image(
                bitmap = bitmap.asImageBitmap(),
                contentDescription = "Avatar",
                modifier = Modifier.fillMaxSize(),
                contentScale = ContentScale.Crop,
            )
        } else {
            Text(
                text = initials.take(2).uppercase(),
                color = p.accent,
                fontWeight = FontWeight.ExtraBold,
                fontSize = (size.value * 0.36f).sp,
            )
        }
    }
}

@Composable
fun QrCodeImage(content: String, size: Dp = 180.dp) {
    val bitmap = remember(content) {
        runCatching {
            val writer = QRCodeWriter()
            val matrix = writer.encode(content, BarcodeFormat.QR_CODE, 360, 360)
            val bmp = Bitmap.createBitmap(360, 360, Bitmap.Config.RGB_565)
            for (x in 0 until 360) {
                for (y in 0 until 360) {
                    bmp.setPixel(x, y, if (matrix.get(x, y)) android.graphics.Color.BLACK else android.graphics.Color.WHITE)
                }
            }
            bmp
        }.getOrNull()
    }
    if (bitmap != null) {
        Image(
            bitmap = bitmap.asImageBitmap(),
            contentDescription = "QR Code",
            modifier = Modifier
                .size(size)
                .clip(RoundedCornerShape(12.dp))
                .background(Color.White)
                .padding(8.dp),
        )
    }
}

fun compressAvatarToDataUri(context: Context, uri: Uri, targetSize: Int = 256): String? {
    return runCatching {
        val input = context.contentResolver.openInputStream(uri) ?: return null
        val original = input.use { BitmapFactory.decodeStream(it) } ?: return null
        val side = minOf(original.width, original.height)
        val x = (original.width - side) / 2
        val y = (original.height - side) / 2
        val square = Bitmap.createBitmap(original, x, y, side, side)
        val scaled = Bitmap.createScaledBitmap(square, targetSize, targetSize, true)
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 82, out)
        val encoded = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        "data:image/jpeg;base64,$encoded"
    }.getOrNull()
}
