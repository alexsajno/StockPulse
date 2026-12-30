package com.stockpulse.app.data

import android.net.Uri
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.withContext
import okhttp3.FormBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import kotlin.math.roundToLong

class TodoGraphClient {
    private val http = OkHttpClient()
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    @Volatile private var accessToken: String? = null
    @Volatile private var expiresAtMs: Long = 0L
    @Volatile private var pendingVerifier: String? = null
    @Volatile private var pendingState: String? = null

    val isLinked: Boolean
        get() = !accessToken.isNullOrEmpty() && System.currentTimeMillis() < (expiresAtMs - 30_000L)

    fun clearSession() {
        accessToken = null
        expiresAtMs = 0L
        pendingVerifier = null
        pendingState = null
    }

    fun buildAuthorizationUri(): Uri {
        val random = SecureRandom()
        val verifierBytes = ByteArray(32).also { random.nextBytes(it) }
        val verifier = base64Url(verifierBytes)
        val challengeBytes = MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII))
        val challenge = base64Url(challengeBytes)
        val stateBytes = ByteArray(16).also { random.nextBytes(it) }
        val state = base64Url(stateBytes)

        pendingVerifier = verifier
        pendingState = state

        return Uri.parse("https://login.microsoftonline.com/${AppConfig.MicrosoftTodo.TENANT}/oauth2/v2.0/authorize")
            .buildUpon()
            .appendQueryParameter("client_id", AppConfig.MicrosoftTodo.CLIENT_ID)
            .appendQueryParameter("response_type", "code")
            .appendQueryParameter("redirect_uri", AppConfig.MicrosoftTodo.REDIRECT_URI)
            .appendQueryParameter("response_mode", "query")
            .appendQueryParameter("scope", AppConfig.MicrosoftTodo.SCOPE)
            .appendQueryParameter("state", state)
            .appendQueryParameter("code_challenge", challenge)
            .appendQueryParameter("code_challenge_method", "S256")
            .appendQueryParameter("prompt", "select_account")
            .build()
    }

    suspend fun handleOAuthRedirect(uri: Uri): Result<Unit> = withContext(Dispatchers.IO) {
        val error = uri.getQueryParameter("error")
        if (!error.isNullOrBlank()) {
            val desc = uri.getQueryParameter("error_description") ?: error
            pendingVerifier = null
            pendingState = null
            return@withContext Result.failure(IllegalStateException(desc))
        }

        val code = uri.getQueryParameter("code")
        val returnedState = uri.getQueryParameter("state")
        val verifier = pendingVerifier
        val expectedState = pendingState
        pendingVerifier = null
        pendingState = null

        if (code.isNullOrBlank() || verifier.isNullOrBlank() || returnedState != expectedState) {
            return@withContext Result.failure(IllegalStateException("Invalid OAuth callback state"))
        }

        try {
            val body = FormBody.Builder()
                .add("client_id", AppConfig.MicrosoftTodo.CLIENT_ID)
                .add("grant_type", "authorization_code")
                .add("code", code)
                .add("redirect_uri", AppConfig.MicrosoftTodo.REDIRECT_URI)
                .add("code_verifier", verifier)
                .add("scope", AppConfig.MicrosoftTodo.SCOPE)
                .build()

            val request = Request.Builder()
                .url("https://login.microsoftonline.com/${AppConfig.MicrosoftTodo.TENANT}/oauth2/v2.0/token")
                .post(body)
                .build()

            http.newCall(request).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                val json = JSONObject(raw.ifBlank { "{}" })
                if (!res.isSuccessful || !json.has("access_token")) {
                    val msg = json.optString("error_description").ifBlank { json.optString("error", "HTTP ${res.code}") }
                    return@withContext Result.failure(IllegalStateException(msg))
                }
                accessToken = json.getString("access_token")
                val expiresIn = json.optLong("expires_in", 3600L)
                expiresAtMs = System.currentTimeMillis() + expiresIn * 1000L
                Result.success(Unit)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun fetchListsAndTasks(): Result<Pair<List<TodoList>, List<TodoTask>>> = withContext(Dispatchers.IO) {
        try {
            val listObjs = fetchAllPaged("${AppConfig.MicrosoftTodo.GRAPH_BASE_URL}/me/todo/lists")
            val lists = listObjs.map {
                TodoList(id = it.optString("id"), displayName = it.optString("displayName"))
            }.sortedBy { it.displayName.lowercase() }

            val taskLists = lists.map { list ->
                async {
                    val encodedId = Uri.encode(list.id)
                    val taskObjs = fetchAllPaged("${AppConfig.MicrosoftTodo.GRAPH_BASE_URL}/me/todo/lists/$encodedId/tasks?\$top=100")
                    taskObjs.map { t ->
                        TodoTask(
                            id = t.optString("id"),
                            listId = list.id,
                            title = t.optString("title"),
                            status = t.optString("status", "notStarted")
                        )
                    }
                }
            }.awaitAll()

            Result.success(lists to taskLists.flatten())
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun reopenTask(listId: String, taskId: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val token = accessToken
            if (token.isNullOrEmpty() || !isLinked) {
                clearSession()
                return@withContext Result.failure(AuthExpiredException("Session expired"))
            }
            val url = "${AppConfig.MicrosoftTodo.GRAPH_BASE_URL}/me/todo/lists/${Uri.encode(listId)}/tasks/${Uri.encode(taskId)}"
            val payload = JSONObject().put("status", "notStarted").toString()
            val req = Request.Builder()
                .url(url)
                .header("Authorization", "Bearer $token")
                .patch(payload.toRequestBody(jsonMedia))
                .build()

            http.newCall(req).execute().use { res ->
                if (res.code == 401) {
                    clearSession()
                    return@withContext Result.failure(AuthExpiredException("Session expired"))
                }
                if (!res.isSuccessful) {
                    val msg = runCatching {
                        JSONObject(res.body?.string().orEmpty()).optJSONObject("error")?.optString("message")
                    }.getOrNull().orEmpty().ifBlank { "HTTP ${res.code}" }
                    return@withContext Result.failure(IllegalStateException(msg))
                }
                Result.success(Unit)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private fun fetchAllPaged(initialUrl: String): List<JSONObject> {
        val out = mutableListOf<JSONObject>()
        var nextUrl: String? = initialUrl
        while (!nextUrl.isNullOrBlank()) {
            val token = accessToken
            if (token.isNullOrEmpty() || !isLinked) {
                clearSession()
                throw AuthExpiredException("Session expired")
            }
            val req = Request.Builder()
                .url(nextUrl)
                .header("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                if (res.code == 401) {
                    clearSession()
                    throw AuthExpiredException("Session expired")
                }
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    val msg = runCatching {
                        JSONObject(raw).optJSONObject("error")?.optString("message")
                    }.getOrNull().orEmpty().ifBlank { "HTTP ${res.code}" }
                    throw IllegalStateException(msg)
                }
                val json = JSONObject(raw.ifBlank { "{}" })
                val arr = json.optJSONArray("value")
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        arr.optJSONObject(i)?.let { out.add(it) }
                    }
                }
                nextUrl = json.optString("@odata.nextLink").ifBlank { null }
            }
        }
        return out
    }

    private fun base64Url(bytes: ByteArray): String =
        Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

    class AuthExpiredException(message: String) : Exception(message)

    companion object {
        fun groupLowStockAlerts(
            items: List<InventoryItem>,
            warehouses: List<Warehouse>,
            warehouseFilter: String = "all"
        ): List<GroupedAlert> {
            val accessibleIds = warehouses.map { it.id }.toSet()
            data class Acc(
                val name: String,
                var qty: Double = 0.0,
                var min: Double = 0.0,
                val unit: String,
                val whIds: MutableSet<String> = mutableSetOf()
            )
            val grouped = linkedMapOf<String, Acc>()
            for (item in items) {
                if (item.warehouseId !in accessibleIds) continue
                if (warehouseFilter != "all" && item.warehouseId != warehouseFilter) continue
                if (item.quantity > item.minQuantity) continue
                val exactName = item.name.trim()
                if (exactName.isEmpty()) continue
                val acc = grouped.getOrPut(exactName) { Acc(name = exactName, unit = item.unit.ifBlank { "pcs" }) }
                acc.qty += item.quantity
                acc.min += item.minQuantity
                acc.whIds.add(item.warehouseId)
            }
            return grouped.values.map {
                GroupedAlert(
                    key = it.name,
                    name = it.name,
                    totalQty = (it.qty * 10000.0).roundToLong() / 10000.0,
                    totalMin = (it.min * 10000.0).roundToLong() / 10000.0,
                    unit = it.unit,
                    warehouseCount = it.whIds.size
                )
            }.sortedBy { it.name.lowercase() }
        }

        fun autoMatchTaskForItem(itemName: String, tasks: List<TodoTask>): TodoTask? {
            val needle = itemName.trim().lowercase()
            if (needle.isEmpty() || tasks.isEmpty()) return null
            val matches = tasks.filter { it.title.lowercase().contains(needle) }
            if (matches.isEmpty()) return null
            return matches.sortedWith(
                compareBy<TodoTask> { if (it.title.trim().lowercase() == needle) 0 else 1 }
                    .thenBy { if (it.status == "completed") 0 else 1 }
                    .thenBy { it.title.trim().length }
                    .thenBy { it.title.lowercase() }
            ).first()
        }
    }
}
