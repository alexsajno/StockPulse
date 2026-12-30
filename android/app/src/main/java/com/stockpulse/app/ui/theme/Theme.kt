package com.stockpulse.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object SpColors {
    val Brand50 = Color(0xFFEEF2FF)
    val Brand100 = Color(0xFFE0E7FF)
    val Brand200 = Color(0xFFC7D2FE)
    val Brand500 = Color(0xFF6366F1)
    val Brand600 = Color(0xFF4F46E5)
    val Brand700 = Color(0xFF4338CA)

    val Slate50 = Color(0xFFF8FAFC)
    val Slate100 = Color(0xFFF1F5F9)
    val Slate200 = Color(0xFFE2E8F0)
    val Slate300 = Color(0xFFCBD5E1)
    val Slate400 = Color(0xFF94A3B8)
    val Slate500 = Color(0xFF64748B)
    val Slate600 = Color(0xFF475569)
    val Slate700 = Color(0xFF334155)
    val Slate800 = Color(0xFF1E293B)
    val Slate900 = Color(0xFF0F172A)

    val Emerald50 = Color(0xFFECFDF5)
    val Emerald300 = Color(0xFF6EE7B7)
    val Emerald400 = Color(0xFF34D399)
    val Emerald500 = Color(0xFF10B981)
    val Emerald700 = Color(0xFF047857)

    val Rose50 = Color(0xFFFFF1F2)
    val Rose100 = Color(0xFFFFE4E6)
    val Rose200 = Color(0xFFFECDD3)
    val Rose300 = Color(0xFFFDA4AF)
    val Rose400 = Color(0xFFFB7185)
    val Rose500 = Color(0xFFF43F5E)
    val Rose600 = Color(0xFFE11D48)
    val Rose700 = Color(0xFFBE123C)

    val Amber50 = Color(0xFFFFFBEB)
    val Amber200 = Color(0xFFFDE68A)
    val Amber700 = Color(0xFFB45309)

    val Purple50 = Color(0xFFFAF5FF)
    val Purple200 = Color(0xFFE9D5FF)
    val Purple800 = Color(0xFF6B21A8)

    val TodoBlue = Color(0xFF2564CF)
    val TodoBlueDark = Color(0xFF1E54B3)
    val TodoBlueLight = Color(0xFFEFF6FF)
    val TodoBlueBorder = Color(0xFFBFDBFE)
}

private val LightColors = lightColorScheme(
    primary = SpColors.Brand600,
    onPrimary = Color.White,
    primaryContainer = SpColors.Brand100,
    onPrimaryContainer = SpColors.Brand700,
    secondary = SpColors.Slate800,
    onSecondary = Color.White,
    background = SpColors.Slate50,
    onBackground = SpColors.Slate900,
    surface = Color.White,
    onSurface = SpColors.Slate900,
    surfaceVariant = SpColors.Slate100,
    onSurfaceVariant = SpColors.Slate600,
    outline = SpColors.Slate300,
    error = SpColors.Rose600,
    onError = Color.White
)

@Composable
fun StockPulseTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = LightColors,
        content = content
    )
}
