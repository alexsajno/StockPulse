package com.stockpulse.app.data

import java.security.SecureRandom
import java.util.UUID

data class Warehouse(
    val id: String,
    val name: String,
    val accessKey: String = "",
    val ownerUid: String = "",
    val memberUids: List<String> = emptyList(),
    val memberEmails: Map<String, String> = emptyMap(),
    val cloudSynced: Boolean = true,
    val updatedAt: Long = 0L
)

data class InventoryList(
    val id: String,
    val warehouseId: String,
    val name: String,
    val updatedAt: Long = 0L
)

data class ShelvingLocation(
    val id: String,
    val warehouseId: String,
    val name: String
)

data class CustomField(
    val id: String,
    val name: String,
    val type: String = "text", // text, number, date, datetime, boolean
    val mandatory: Boolean = false
)

data class InventoryItem(
    val id: String,
    val warehouseId: String,
    val listId: String,
    val name: String,
    val description: String = "",
    val quantity: Double = 0.0,
    val unit: String = "pcs",
    val minQuantity: Double = 0.0,
    val location: String = "",
    val photo: String = "",
    val customValues: Map<String, String> = emptyMap(),
    val updatedAt: Long = 0L
) {
    val isLowStock: Boolean
        get() = quantity <= minQuantity
}

data class ShelvingDraftEntry(
    val id: String,
    val originalName: String?,
    val name: String,
    val isNew: Boolean = false
)

data class CustomFieldDraftEntry(
    val id: String,
    val name: String,
    val type: String = "text",
    val mandatory: Boolean = false,
    val isDraftNew: Boolean = false
)

data class OfflineOp(
    val key: String,
    val type: String,
    val whId: String,
    val subcollection: String? = null,
    val docId: String? = null,
    val payloadJson: String? = null,
    val updatedAt: Long = System.currentTimeMillis()
)

data class GroupedAlert(
    val key: String,
    val name: String,
    val totalQty: Double,
    val totalMin: Double,
    val unit: String,
    val warehouseCount: Int
)

data class TodoList(
    val id: String,
    val displayName: String
)

data class TodoTask(
    val id: String,
    val listId: String,
    val title: String,
    val status: String
)

data class TodoMatchState(
    val taskId: String? = null,
    val listId: String? = null,
    val title: String = "",
    val status: String? = null,
    val query: String = "",
    val touched: Boolean = false
)

data class TodoFailedItem(
    val key: String,
    val name: String,
    val taskId: String,
    val listId: String,
    val title: String,
    val error: String
)

data class ToastMessage(
    val id: String = UUID.randomUUID().toString(),
    val message: String,
    val type: String = "info", // info, success, error
    val actionLabel: String? = null,
    val onAction: (() -> Unit)? = null
)

enum class AppLanguage(val code: String, val label: String, val isRtl: Boolean) {
    EN("en", "English", false),
    HE("he", "עברית", true),
    ES("es", "Español", false),
    FR("fr", "Français", false),
    RU("ru", "Русский", false);

    companion object {
        fun fromCode(code: String?): AppLanguage =
            entries.firstOrNull { it.code.equals(code, ignoreCase = true) } ?: EN
    }
}

enum class StockFilter(val id: String) { ALL("all"), LOW("low"), OK("ok") }
enum class StockSort(val id: String) {
    NAME_ASC("nameAsc"),
    NAME_DESC("nameDesc"),
    QTY_ASC("qtyAsc"),
    QTY_DESC("qtyDesc")
}
enum class ShelfSortDir(val id: String) {
    NAME_ASC("nameAsc"),
    NAME_DESC("nameDesc"),
    COUNT_ASC("countAsc"),
    COUNT_DESC("countDesc");

    companion object {
        fun fromId(id: String?): ShelfSortDir =
            entries.firstOrNull { it.id == id } ?: NAME_ASC
    }
}

object IdUtils {
    private val random = SecureRandom()
    private val keyChars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

    fun uid(prefix: String = "id"): String =
        "${prefix}_${System.currentTimeMillis().toString(36)}_${random.nextInt(1_000_000).toString(36)}"

    fun generateAccessKey(): String {
        val sb = StringBuilder("SP-")
        repeat(8) {
            if (it == 4) sb.append('-')
            sb.append(keyChars[random.nextInt(keyChars.length)])
        }
        return sb.toString()
    }

    fun formatQty(value: Double): String {
        val rounded = Math.round(value * 10000.0) / 10000.0
        return if (rounded == rounded.toLong().toDouble()) {
            rounded.toLong().toString()
        } else {
            rounded.toString().trimEnd('0').trimEnd('.')
        }
    }

    fun buildShareUrl(whId: String, accessKey: String): String =
        "${AppConfig.SHARE_BASE_URL}?join=${android.net.Uri.encode(whId)}&key=${android.net.Uri.encode(accessKey)}"

    fun parseInviteInput(raw: String): Pair<String, String>? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        if ("::" in trimmed) {
            val parts = trimmed.split("::", limit = 2)
            val whId = parts[0].trim()
            val key = parts[1].trim()
            return if (whId.isNotEmpty() && key.isNotEmpty()) whId to key else null
        }
        return try {
            val uri = android.net.Uri.parse(trimmed)
            val whId = uri.getQueryParameter("join")?.trim().orEmpty()
            val key = uri.getQueryParameter("key")?.trim().orEmpty()
            if (whId.isNotEmpty() && key.isNotEmpty()) whId to key else null
        } catch (_: Exception) {
            null
        }
    }
}
