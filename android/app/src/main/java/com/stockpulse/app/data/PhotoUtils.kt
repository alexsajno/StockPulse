package com.stockpulse.app.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.util.Base64
import java.io.ByteArrayOutputStream

object PhotoUtils {
    fun decodeDataUrlToBitmap(dataUrl: String): Bitmap? {
        if (dataUrl.isBlank()) return null
        return try {
            val base64 = dataUrl.substringAfter("base64,", dataUrl)
            val bytes = Base64.decode(base64, Base64.DEFAULT)
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        } catch (_: Exception) {
            null
        }
    }

    fun compressUriToWebpDataUrl(context: Context, uri: Uri): String? {
        return try {
            val rawBytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
            val original = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size) ?: return null
            val maxDim = 900
            val scale = minOf(1.0f, maxDim.toFloat() / maxOf(original.width, original.height).toFloat())
            val targetW = (original.width * scale).toInt().coerceAtLeast(1)
            val targetH = (original.height * scale).toInt().coerceAtLeast(1)
            val scaled = if (scale < 1.0f) {
                Bitmap.createScaledBitmap(original, targetW, targetH, true)
            } else {
                original
            }

            val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Bitmap.CompressFormat.WEBP_LOSSY
            } else {
                @Suppress("DEPRECATION")
                Bitmap.CompressFormat.WEBP
            }

            var quality = 78
            while (quality >= 30) {
                val out = ByteArrayOutputStream()
                scaled.compress(format, quality, out)
                val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                val dataUrl = "data:image/webp;base64,$b64"
                if (dataUrl.length <= AppConfig.MAX_PHOTO_DATA_URL_LENGTH) {
                    return dataUrl
                }
                quality -= 12
            }
            null
        } catch (_: Exception) {
            null
        }
    }
}
