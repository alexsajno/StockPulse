package com.stockpulse.app.data

object AppConfig {
    const val APP_VERSION = "1.0.6"
    const val GLOBAL_SCHEMA_ID = "app_global_fields"
    const val MAX_PHOTO_DATA_URL_LENGTH = 350_000
    const val LOCAL_MUTATION_TTL_MS = 8_000L
    const val HIGHLIGHT_DURATION_MS = 2_150L
    const val INITIAL_BOOT_TIMEOUT_MS = 4_000L
    const val SHARE_BASE_URL = "https://alexsajno.github.io/StockPulse/"

    object Firebase {
        const val API_KEY = "AIzaSyCsxg9X2RwiaAcMydV0EcfyDpKWyy9UjBg"
        const val AUTH_DOMAIN = "stockpulse-d76da.firebaseapp.com"
        const val PROJECT_ID = "stockpulse-d76da"
        const val STORAGE_BUCKET = "stockpulse-d76da.firebasestorage.app"
        const val MESSAGING_SENDER_ID = "270900878295"
        const val APP_ID = "1:270900878295:web:d794be4ed6b38a9dfb4992"
    }

    object MicrosoftTodo {
        const val CLIENT_ID = "2af7cf9a-6f9a-41fe-aef4-60b69d7d2102"
        const val TENANT = "common"
        const val SCOPE = "Tasks.ReadWrite"
        const val REDIRECT_URI = "stockpulse://oauth/callback"
        const val HOME_URL = "https://to-do.live.com/tasks/"
        const val GRAPH_BASE_URL = "https://graph.microsoft.com/v1.0"
    }

    val SUPPORTED_UNITS = listOf(
        "pcs", "kg", "g", "L", "ml", "oz", "lb",
        "pack", "box", "bottle", "can", "jar", "bag", "roll"
    )

    val SUPPORTED_FIELD_TYPES = listOf(
        "text", "number", "date", "datetime", "boolean"
    )

    fun unitStep(unit: String): Double = when (unit) {
        "kg", "L", "lb" -> 0.5
        "g", "ml", "oz" -> 50.0
        else -> 1.0
    }
}
