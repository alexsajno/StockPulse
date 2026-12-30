package com.stockpulse.app.viewmodel

import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.firebase.auth.FirebaseUser
import com.stockpulse.app.StockPulseApplication
import com.stockpulse.app.data.*
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

sealed interface ActiveDialog {
    data object None : ActiveDialog
    data object Account : ActiveDialog
    data object DeleteAccount : ActiveDialog
    data class WarehouseName(val isRename: Boolean) : ActiveDialog
    data object ShareWarehouse : ActiveDialog
    data object JoinWarehouse : ActiveDialog
    data class ListEditor(val editing: InventoryList?) : ActiveDialog
    data class ItemEditor(val editing: InventoryItem?) : ActiveDialog
    data class MoveItem(val item: InventoryItem) : ActiveDialog
    data object ShelvingManager : ActiveDialog
    data object CustomFieldsManager : ActiveDialog
    data class Lightbox(val photoDataUrl: String, val caption: String) : ActiveDialog
    data object SendToTodo : ActiveDialog
}

data class TodoWizardUiState(
    val step: Int = 1,
    val warehouseFilter: String = "all",
    val selectedKeys: Set<String> = emptySet(),
    val selectedItems: List<GroupedAlert> = emptyList(),
    val lists: List<TodoList> = emptyList(),
    val tasks: List<TodoTask> = emptyList(),
    val listFilter: String = "all",
    val loadingTasks: Boolean = false,
    val loadError: String? = null,
    val matches: Map<String, TodoMatchState> = emptyMap(),
    val reopening: Boolean = false,
    val reopenedCount: Int = 0,
    val failedItems: List<TodoFailedItem> = emptyList(),
    val retryingKeys: Set<String> = emptySet()
)

data class MainUiState(
    val language: AppLanguage = AppLanguage.EN,
    val authInitialized: Boolean = false,
    val dbConnectionChecked: Boolean = false,
    val isDbOnline: Boolean = false,
    val isNetworkAvailable: Boolean = true,
    val initialDataLoaded: Boolean = false,
    val currentUser: FirebaseUser? = null,
    val isSchemaAdmin: Boolean = false,
    val warehouses: List<Warehouse> = emptyList(),
    val activeWarehouseId: String? = null,
    val lists: List<InventoryList> = emptyList(),
    val items: List<InventoryItem> = emptyList(),
    val locations: List<ShelvingLocation> = emptyList(),
    val globalFields: List<CustomField> = emptyList(),
    val activeView: String = "all", // "all", "alerts", or listId
    val searchQuery: String = "",
    val stockFilter: StockFilter = StockFilter.ALL,
    val stockSort: StockSort = StockSort.NAME_ASC,
    val locationFilter: String = "all",
    val shelfSortDir: ShelfSortDir = ShelfSortDir.NAME_ASC,
    val offlineQueueCount: Int = 0,
    val activeDialog: ActiveDialog = ActiveDialog.None,
    val toast: ToastMessage? = null,
    val isTodoLinked: Boolean = false,
    val todoWizard: TodoWizardUiState = TodoWizardUiState(),
    val highlightedItemIds: Set<String> = emptySet(),
    val highlightedListIds: Set<String> = emptySet(),
    val authBusy: Boolean = false,
    val authError: String? = null
) {
    val isBootSettled: Boolean
        get() {
            if (!authInitialized) return false
            if (currentUser == null) return dbConnectionChecked || !isNetworkAvailable
            if (!isNetworkAvailable) return true
            return dbConnectionChecked && initialDataLoaded
        }

    val isOnline: Boolean
        get() = currentUser != null && isDbOnline && isNetworkAvailable

    val activeWarehouse: Warehouse?
        get() = warehouses.firstOrNull { it.id == activeWarehouseId } ?: warehouses.firstOrNull()

    fun isWarehouseOwner(wh: Warehouse? = activeWarehouse): Boolean {
        val u = currentUser ?: return false
        return wh != null && wh.ownerUid == u.uid
    }

    val globalAlertCount: Int
        get() = TodoGraphClient.groupLowStockAlerts(items, warehouses, "all").size
}

class StockPulseViewModel(application: Application) : AndroidViewModel(application) {
    private val app = application as StockPulseApplication
    private val store = app.offlineStore
    private val repo = app.firebaseRepo
    private val todoClient = app.todoClient

    private val _uiState = MutableStateFlow(MainUiState())
    val uiState: StateFlow<MainUiState> = _uiState.asStateFlow()

    private val pendingOps = mutableListOf<OfflineOp>()
    private val recentLocalMutations = mutableMapOf<String, Long>()
    private val listsByWh = mutableMapOf<String, List<InventoryList>>()
    private val locationsByWh = mutableMapOf<String, List<ShelvingLocation>>()
    private val itemsByWh = mutableMapOf<String, List<InventoryItem>>()
    private var prevItems: Map<String, String>? = null
    private var prevLists: Map<String, String>? = null
    private var toastJob: Job? = null
    private var pendingInvite: Pair<String, String>? = null

    private val connectivityManager =
        application.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            _uiState.update { it.copy(isNetworkAvailable = true) }
            if (_uiState.value.currentUser != null) {
                viewModelScope.launch {
                    val online = repo.verifyServerConnection()
                    _uiState.update { it.copy(isDbOnline = online, dbConnectionChecked = true) }
                    if (online) flushQueueAndAttachSync()
                }
            }
        }

        override fun onLost(network: Network) {
            _uiState.update { it.copy(isNetworkAvailable = false, isDbOnline = false, dbConnectionChecked = true) }
        }
    }

    init {
        val cached = store.loadCachedData()
        pendingOps.addAll(store.loadOfflineQueue())
        cached.lists.groupBy { it.warehouseId }.forEach { (k, v) -> listsByWh[k] = v }
        cached.locations.groupBy { it.warehouseId }.forEach { (k, v) -> locationsByWh[k] = v }
        cached.items.groupBy { it.warehouseId }.forEach { (k, v) -> itemsByWh[k] = v }

        _uiState.update {
            it.copy(
                language = store.language,
                shelfSortDir = store.shelfSortDir,
                activeWarehouseId = store.activeWarehouseId,
                warehouses = cached.warehouses,
                lists = cached.lists,
                items = cached.items,
                locations = cached.locations,
                globalFields = cached.globalFields,
                offlineQueueCount = pendingOps.size,
                isNetworkAvailable = checkNetworkNow(),
                isTodoLinked = todoClient.isLinked
            )
        }

        runCatching {
            val req = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            connectivityManager.registerNetworkCallback(req, networkCallback)
        }

        repo.auth.addAuthStateListener { firebaseAuth ->
            val user = firebaseAuth.currentUser
            val prevUid = _uiState.value.currentUser?.uid
            if (prevUid != user?.uid) {
                _uiState.update {
                    it.copy(
                        currentUser = user,
                        authInitialized = true,
                        initialDataLoaded = false,
                        authError = null
                    )
                }
                if (user != null) {
                    viewModelScope.launch {
                        val online = checkNetworkNow() && repo.verifyServerConnection()
                        _uiState.update {
                            it.copy(
                                isDbOnline = online,
                                dbConnectionChecked = true,
                                initialDataLoaded = if (!online) true else it.initialDataLoaded
                            )
                        }
                        if (online) {
                            flushQueueAndAttachSync()
                            pendingInvite?.let { (whId, key) ->
                                pendingInvite = null
                                joinWarehouse(whId, key)
                            }
                        }
                    }
                } else {
                    repo.detachAll()
                    todoClient.clearSession()
                    listsByWh.clear(); locationsByWh.clear(); itemsByWh.clear()
                    store.clearCachedData()
                    store.activeWarehouseId = null
                    _uiState.update {
                        it.copy(
                            currentUser = null,
                            authInitialized = true,
                            isDbOnline = false,
                            dbConnectionChecked = true,
                            initialDataLoaded = true,
                            isSchemaAdmin = false,
                            warehouses = emptyList(),
                            activeWarehouseId = null,
                            lists = emptyList(),
                            items = emptyList(),
                            locations = emptyList(),
                            globalFields = emptyList(),
                            isTodoLinked = false
                        )
                    }
                }
            }
        }
    }

    override fun onCleared() {
        super.onCleared()
        repo.detachAll()
        runCatching { connectivityManager.unregisterNetworkCallback(networkCallback) }
    }

    private fun checkNetworkNow(): Boolean {
        val net = connectivityManager.activeNetwork ?: return false
        val caps = connectivityManager.getNetworkCapabilities(net) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    fun t(key: String): String = I18n.t(_uiState.value.language, key)
    fun fmt(key: String, params: Map<String, Any>): String = I18n.format(_uiState.value.language, key, params)

    fun showToast(message: String, type: String = "info", actionLabel: String? = null, onAction: (() -> Unit)? = null) {
        toastJob?.cancel()
        val toast = ToastMessage(message = message, type = type, actionLabel = actionLabel, onAction = onAction)
        _uiState.update { it.copy(toast = toast) }
        toastJob = viewModelScope.launch {
            delay(if (actionLabel != null) 5500L else 3200L)
            if (_uiState.value.toast?.id == toast.id) {
                _uiState.update { it.copy(toast = null) }
            }
        }
    }

    fun dismissToast() {
        toastJob?.cancel()
        _uiState.update { it.copy(toast = null) }
    }

    fun setLanguage(lang: AppLanguage) {
        store.language = lang
        _uiState.update { it.copy(language = lang) }
    }

    fun openDialog(dialog: ActiveDialog) {
        _uiState.update { it.copy(activeDialog = dialog, authError = null) }
    }

    fun closeDialog() {
        _uiState.update { it.copy(activeDialog = ActiveDialog.None, authError = null) }
    }

    fun setActiveView(view: String) {
        _uiState.update { it.copy(activeView = view) }
    }

    fun setSearchQuery(q: String) {
        _uiState.update { it.copy(searchQuery = q) }
    }

    fun setStockFilter(filter: StockFilter) {
        _uiState.update { it.copy(stockFilter = filter) }
    }

    fun setStockSort(sort: StockSort) {
        _uiState.update { it.copy(stockSort = sort) }
    }

    fun setLocationFilter(loc: String) {
        _uiState.update { it.copy(locationFilter = loc) }
    }

    fun setShelfSortDir(dir: ShelfSortDir) {
        store.shelfSortDir = dir
        _uiState.update { it.copy(shelfSortDir = dir) }
    }

    fun switchWarehouse(whId: String) {
        store.activeWarehouseId = whId
        _uiState.update {
            it.copy(
                activeWarehouseId = whId,
                activeView = if (it.activeView == "alerts") "alerts" else "all",
                locationFilter = "all"
            )
        }
    }

    // ---- Auth ----
    fun signInEmail(email: String, pass: String, isRegister: Boolean) {
        if (email.isBlank() || pass.length < 6) {
            _uiState.update { it.copy(authError = t("authPassPlaceholder")) }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null) }
            try {
                if (isRegister) repo.registerEmail(email, pass) else repo.signInEmail(email, pass)
                closeDialog()
            } catch (e: Exception) {
                _uiState.update { it.copy(authError = e.localizedMessage ?: e.message ?: "Auth error") }
            } finally {
                _uiState.update { it.copy(authBusy = false) }
            }
        }
    }

    fun sendPasswordReset(email: String) {
        if (email.isBlank()) {
            _uiState.update { it.copy(authError = t("authEmailPlaceholder")) }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null) }
            try {
                repo.sendPasswordReset(email)
                showToast(fmt("passwordResetSentMsg", mapOf("email" to email.trim())), "success")
            } catch (e: Exception) {
                _uiState.update { it.copy(authError = e.localizedMessage ?: e.message) }
            } finally {
                _uiState.update { it.copy(authBusy = false) }
            }
        }
    }

    fun signOut() {
        if (!_uiState.value.isOnline) {
            showToast(t("offlineActionBlockedError"), "error")
            return
        }
        todoClient.clearSession()
        repo.signOut()
        closeDialog()
    }

    fun deleteAccount(password: String) {
        if (!_uiState.value.isOnline) {
            showToast(t("offlineActionBlockedError"), "error")
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null) }
            try {
                repo.deleteAccount(password.ifBlank { null })
                todoClient.clearSession()
                closeDialog()
                showToast(t("accountDeletedMsg"), "success")
            } catch (e: Exception) {
                _uiState.update { it.copy(authError = e.localizedMessage ?: e.message) }
            } finally {
                _uiState.update { it.copy(authBusy = false) }
            }
        }
    }

    // ---- Sync & Offline Queue ----
    private fun markLocalMutation(id: String) {
        recentLocalMutations[id] = System.currentTimeMillis()
    }

    private fun isRecentLocalMutation(id: String): Boolean {
        val ts = recentLocalMutations[id] ?: return false
        if (System.currentTimeMillis() - ts > AppConfig.LOCAL_MUTATION_TTL_MS) {
            recentLocalMutations.remove(id)
            return false
        }
        return true
    }

    private fun persistCache() {
        val s = _uiState.value
        store.saveCachedData(
            CachedAppData(s.warehouses, s.lists, s.items, s.locations, s.globalFields)
        )
    }

    private fun enqueueOp(op: OfflineOp) {
        pendingOps.removeAll { it.key == op.key }
        if (op.type == "deleteWarehouse") {
            pendingOps.removeAll { it.whId == op.whId && it.type != "deleteWarehouse" }
        }
        pendingOps.add(op)
        store.saveOfflineQueue(pendingOps)
        _uiState.update { it.copy(offlineQueueCount = pendingOps.size) }
    }

    private fun flushQueueAndAttachSync() {
        val user = _uiState.value.currentUser ?: return
        viewModelScope.launch {
            if (pendingOps.isNotEmpty()) {
                val snapshot = pendingOps.toList()
                val succeeded = mutableSetOf<String>()
                for (op in snapshot) {
                    try {
                        repo.replayOfflineOp(op)
                        succeeded.add(op.key)
                    } catch (_: Exception) {
                        break
                    }
                }
                if (succeeded.isNotEmpty()) {
                    pendingOps.removeAll { it.key in succeeded }
                    store.saveOfflineQueue(pendingOps)
                    _uiState.update { it.copy(offlineQueueCount = pendingOps.size) }
                }
            }

            repo.attachGlobalSync(
                userEmailLower = user.email.orEmpty().trim().lowercase(),
                userUid = user.uid,
                onSchemaAdmin = { isAdmin ->
                    _uiState.update { it.copy(isSchemaAdmin = isAdmin) }
                },
                onGlobalFields = { fields ->
                    _uiState.update { it.copy(globalFields = fields) }
                    persistCache()
                },
                onWarehouses = { whs ->
                    val currentActive = _uiState.value.activeWarehouseId
                    val nextActive = when {
                        whs.isEmpty() -> null
                        currentActive != null && whs.any { it.id == currentActive } -> currentActive
                        else -> whs.first().id
                    }
                    store.activeWarehouseId = nextActive
                    _uiState.update {
                        it.copy(
                            warehouses = whs,
                            activeWarehouseId = nextActive,
                            initialDataLoaded = true
                        )
                    }
                    persistCache()
                    attachSubListeners(whs.map { it.id }.toSet())
                },
                onOnlineState = { online ->
                    _uiState.update { it.copy(isDbOnline = online, dbConnectionChecked = true) }
                },
                onError = {
                    _uiState.update { it.copy(isDbOnline = false, dbConnectionChecked = true, initialDataLoaded = true) }
                }
            )

            // Fallback timer so boot loader always dismisses cleanly
            delay(AppConfig.INITIAL_BOOT_TIMEOUT_MS)
            if (!_uiState.value.initialDataLoaded) {
                _uiState.update { it.copy(initialDataLoaded = true, dbConnectionChecked = true) }
            }
        }
    }

    private fun attachSubListeners(whIds: Set<String>) {
        listsByWh.keys.filter { it !in whIds }.forEach { listsByWh.remove(it) }
        locationsByWh.keys.filter { it !in whIds }.forEach { locationsByWh.remove(it) }
        itemsByWh.keys.filter { it !in whIds }.forEach { itemsByWh.remove(it) }

        repo.syncWarehouseSubListeners(
            warehouseIds = whIds,
            onLists = { whId, lists ->
                listsByWh[whId] = lists
                val allLists = listsByWh.values.flatten().sortedBy { it.name.lowercase() }
                detectListHighlights(allLists)
                _uiState.update { it.copy(lists = allLists) }
                persistCache()
            },
            onLocations = { whId, locs ->
                locationsByWh[whId] = locs
                val allLocs = locationsByWh.values.flatten()
                _uiState.update { it.copy(locations = allLocs) }
                persistCache()
            },
            onItems = { whId, items ->
                itemsByWh[whId] = items
                val allItems = itemsByWh.values.flatten()
                detectItemHighlights(allItems)
                _uiState.update { it.copy(items = allItems, initialDataLoaded = true) }
                persistCache()
            },
            onOnlineState = { online ->
                _uiState.update { it.copy(isDbOnline = online, dbConnectionChecked = true) }
            },
            onError = {
                _uiState.update { it.copy(isDbOnline = false, dbConnectionChecked = true) }
            }
        )
    }

    private fun detectItemHighlights(next: List<InventoryItem>) {
        val nextMap = next.associate { it.id to "${it.updatedAt}|${it.quantity}|${it.name}|${it.listId}" }
        val prev = prevItems
        prevItems = nextMap
        if (prev == null) return
        val changed = nextMap.filter { (id, sig) -> prev[id] != sig && !isRecentLocalMutation(id) }.keys
        if (changed.isNotEmpty()) {
            _uiState.update { it.copy(highlightedItemIds = it.highlightedItemIds + changed) }
            viewModelScope.launch {
                delay(AppConfig.HIGHLIGHT_DURATION_MS)
                _uiState.update { it.copy(highlightedItemIds = it.highlightedItemIds - changed) }
            }
        }
    }

    private fun detectListHighlights(next: List<InventoryList>) {
        val nextMap = next.associate { it.id to "${it.updatedAt}|${it.name}" }
        val prev = prevLists
        prevLists = nextMap
        if (prev == null) return
        val changed = nextMap.filter { (id, sig) -> prev[id] != sig && !isRecentLocalMutation(id) }.keys
        if (changed.isNotEmpty()) {
            _uiState.update { it.copy(highlightedListIds = it.highlightedListIds + changed) }
            viewModelScope.launch {
                delay(AppConfig.HIGHLIGHT_DURATION_MS)
                _uiState.update { it.copy(highlightedListIds = it.highlightedListIds - changed) }
            }
        }
    }

    // ---- Deep links ----
    fun handleIncomingUri(uri: Uri) {
        if (uri.scheme == "stockpulse" && uri.host == "oauth" && uri.path == "/callback") {
            viewModelScope.launch {
                val res = todoClient.handleOAuthRedirect(uri)
                if (res.isSuccess) {
                    _uiState.update { it.copy(isTodoLinked = true) }
                    showToast(t("todoLinkedMsg"), "success")
                } else {
                    showToast(fmt("todoAuthErrorMsg", mapOf("error" to (res.exceptionOrNull()?.message ?: "Error"))), "error")
                }
            }
            return
        }
        val whId = uri.getQueryParameter("join")?.trim().orEmpty()
        val key = uri.getQueryParameter("key")?.trim().orEmpty()
        if (whId.isNotEmpty() && key.isNotEmpty()) {
            if (_uiState.value.currentUser == null) {
                pendingInvite = whId to key
                openDialog(ActiveDialog.Account)
                showToast(t("signInBeforeJoinMsg"), "info")
            } else {
                joinWarehouse(whId, key)
            }
        }
    }

    // ---- Warehouses ----
    fun createOrRenameWarehouse(nameRaw: String, isRename: Boolean) {
        val user = _uiState.value.currentUser ?: return
        val name = nameRaw.trim()
        if (name.isEmpty()) return
        val currentWh = _uiState.value.activeWarehouse
        val duplicate = _uiState.value.warehouses.any {
            it.name.trim().equals(name, ignoreCase = true) && (!isRename || it.id != currentWh?.id)
        }
        if (duplicate) {
            showToast(t("duplicateWarehouseError"), "error")
            return
        }
        val now = System.currentTimeMillis()
        if (isRename && currentWh != null) {
            if (!_uiState.value.isWarehouseOwner(currentWh)) return
            val updated = currentWh.copy(name = name, updatedAt = now)
            markLocalMutation(updated.id)
            _uiState.update { s ->
                s.copy(warehouses = s.warehouses.map { if (it.id == updated.id) updated else it }.sortedBy { it.name.lowercase() })
            }
            persistCache()
            closeDialog()
            viewModelScope.launch {
                if (_uiState.value.isOnline) {
                    runCatching { repo.saveWarehouse(updated) }
                        .onFailure { enqueueWarehouseSave(updated) }
                } else {
                    enqueueWarehouseSave(updated)
                }
            }
        } else {
            val wh = Warehouse(
                id = IdUtils.uid("wh"),
                name = name,
                accessKey = IdUtils.generateAccessKey(),
                ownerUid = user.uid,
                memberUids = listOf(user.uid),
                memberEmails = if (!user.email.isNullOrBlank()) mapOf(user.uid to user.email!!) else emptyMap(),
                cloudSynced = _uiState.value.isOnline,
                updatedAt = now
            )
            markLocalMutation(wh.id)
            store.activeWarehouseId = wh.id
            _uiState.update {
                it.copy(
                    warehouses = (it.warehouses + wh).sortedBy { w -> w.name.lowercase() },
                    activeWarehouseId = wh.id,
                    activeView = "all"
                )
            }
            persistCache()
            closeDialog()
            viewModelScope.launch {
                if (_uiState.value.isOnline) {
                    runCatching { repo.saveWarehouse(wh) }
                        .onFailure { enqueueWarehouseSave(wh) }
                } else {
                    enqueueWarehouseSave(wh)
                }
            }
            attachSubListeners(_uiState.value.warehouses.map { it.id }.toSet())
        }
    }

    private fun enqueueWarehouseSave(wh: Warehouse) {
        val j = JSONObject().apply {
            put("name", wh.name)
            put("accessKey", wh.accessKey)
            put("ownerUid", wh.ownerUid)
            put("memberUids", JSONArray(wh.memberUids))
            put("memberEmails", JSONObject().apply { wh.memberEmails.forEach { (k, v) -> put(k, v) } })
            put("updatedAt", wh.updatedAt)
        }
        enqueueOp(OfflineOp(key = "wh:${wh.id}", type = "saveWarehouse", whId = wh.id, payloadJson = j.toString(), updatedAt = wh.updatedAt))
    }

    fun deleteActiveWarehouse() {
        val wh = _uiState.value.activeWarehouse ?: return
        if (!_uiState.value.isWarehouseOwner(wh)) return
        listsByWh.remove(wh.id); locationsByWh.remove(wh.id); itemsByWh.remove(wh.id)
        val remaining = _uiState.value.warehouses.filter { it.id != wh.id }
        val nextId = remaining.firstOrNull()?.id
        store.activeWarehouseId = nextId
        _uiState.update {
            it.copy(
                warehouses = remaining,
                activeWarehouseId = nextId,
                lists = listsByWh.values.flatten().sortedBy { l -> l.name.lowercase() },
                locations = locationsByWh.values.flatten(),
                items = itemsByWh.values.flatten(),
                activeView = "all"
            )
        }
        persistCache()
        viewModelScope.launch {
            if (_uiState.value.isOnline) {
                runCatching { repo.deleteWarehouseWithData(wh.id) }
                    .onFailure {
                        enqueueOp(OfflineOp(key = "wh:${wh.id}", type = "deleteWarehouse", whId = wh.id))
                    }
            } else {
                enqueueOp(OfflineOp(key = "wh:${wh.id}", type = "deleteWarehouse", whId = wh.id))
            }
        }
    }

    fun regenerateWarehouseKey() {
        val wh = _uiState.value.activeWarehouse ?: return
        if (!_uiState.value.isWarehouseOwner(wh)) return
        val nextKey = IdUtils.generateAccessKey()
        val updated = wh.copy(accessKey = nextKey, updatedAt = System.currentTimeMillis())
        _uiState.update { s -> s.copy(warehouses = s.warehouses.map { if (it.id == wh.id) updated else it }) }
        persistCache()
        viewModelScope.launch {
            runCatching { repo.updateWarehouseFields(wh.id, mapOf("accessKey" to nextKey, "updatedAt" to updated.updatedAt)) }
                .onSuccess { showToast(t("keyRegeneratedMsg"), "success") }
                .onFailure { showToast(it.message ?: "Error", "error") }
        }
    }

    fun joinWarehouseFromInput(raw: String) {
        val parsed = IdUtils.parseInviteInput(raw)
        if (parsed == null) {
            showToast(t("invalidInviteError"), "error")
            return
        }
        joinWarehouse(parsed.first, parsed.second)
    }

    private fun joinWarehouse(whId: String, key: String) {
        val user = _uiState.value.currentUser ?: return
        viewModelScope.launch {
            try {
                val wh = repo.joinWarehouseByIdAndKey(whId, key, user)
                store.activeWarehouseId = wh.id
                _uiState.update { s ->
                    val nextWhs = (s.warehouses.filter { it.id != wh.id } + wh).sortedBy { it.name.lowercase() }
                    s.copy(warehouses = nextWhs, activeWarehouseId = wh.id, activeView = "all")
                }
                closeDialog()
                showToast(fmt("unlockedAndJoinedMsg", mapOf("warehouse" to wh.name)), "success")
                attachSubListeners(_uiState.value.warehouses.map { it.id }.toSet())
            } catch (e: Exception) {
                showToast(e.message ?: "Join failed", "error")
            }
        }
    }

    fun leaveActiveWarehouse() {
        val wh = _uiState.value.activeWarehouse ?: return
        val user = _uiState.value.currentUser ?: return
        if (_uiState.value.isWarehouseOwner(wh)) return
        viewModelScope.launch {
            try {
                repo.leaveWarehouse(wh.id, user.uid)
                closeDialog()
                showToast(fmt("leftWarehouseMsg", mapOf("warehouse" to wh.name)), "info")
            } catch (e: Exception) {
                showToast(e.message ?: "Error", "error")
            }
        }
    }

    fun removeWarehouseMember(memberUid: String) {
        val wh = _uiState.value.activeWarehouse ?: return
        if (!_uiState.value.isWarehouseOwner(wh) || memberUid == wh.ownerUid) return
        viewModelScope.launch {
            try {
                repo.removeMember(wh.id, memberUid)
                showToast(t("memberRemovedMsg"), "info")
            } catch (e: Exception) {
                showToast(e.message ?: "Error", "error")
            }
        }
    }

    // ---- Lists ----
    fun saveList(editing: InventoryList?, nameRaw: String) {
        val wh = _uiState.value.activeWarehouse ?: return
        val name = nameRaw.trim()
        if (name.isEmpty()) return
        val list = if (editing != null) {
            editing.copy(name = name, updatedAt = System.currentTimeMillis())
        } else {
            InventoryList(id = IdUtils.uid("lst"), warehouseId = wh.id, name = name, updatedAt = System.currentTimeMillis())
        }
        markLocalMutation(list.id)
        val cur = (listsByWh[wh.id] ?: emptyList()).filter { it.id != list.id } + list
        listsByWh[wh.id] = cur
        _uiState.update { it.copy(lists = listsByWh.values.flatten().sortedBy { l -> l.name.lowercase() }) }
        persistCache()
        closeDialog()
        viewModelScope.launch {
            if (_uiState.value.isOnline) {
                runCatching { repo.saveList(list) }.onFailure { enqueueListSave(list) }
            } else {
                enqueueListSave(list)
            }
        }
    }

    private fun enqueueListSave(list: InventoryList) {
        val j = JSONObject().apply { put("name", list.name); put("updatedAt", list.updatedAt) }
        enqueueOp(OfflineOp("sub:${list.warehouseId}:lists:${list.id}", "saveSubDoc", list.warehouseId, "lists", list.id, j.toString(), list.updatedAt))
    }

    fun deleteList(list: InventoryList) {
        val curLists = (listsByWh[list.warehouseId] ?: emptyList()).filter { it.id != list.id }
        listsByWh[list.warehouseId] = curLists
        val deletedItems = (itemsByWh[list.warehouseId] ?: emptyList()).filter { it.listId == list.id }
        itemsByWh[list.warehouseId] = (itemsByWh[list.warehouseId] ?: emptyList()).filter { it.listId != list.id }
        _uiState.update {
            it.copy(
                lists = listsByWh.values.flatten().sortedBy { l -> l.name.lowercase() },
                items = itemsByWh.values.flatten(),
                activeView = if (it.activeView == list.id) "all" else it.activeView
            )
        }
        persistCache()
        viewModelScope.launch {
            if (_uiState.value.isOnline) {
                deletedItems.forEach { runCatching { repo.deleteSubDoc(it.warehouseId, "items", it.id) } }
                runCatching { repo.deleteSubDoc(list.warehouseId, "lists", list.id) }
            } else {
                deletedItems.forEach {
                    enqueueOp(OfflineOp("sub:${it.warehouseId}:items:${it.id}", "deleteSubDoc", it.warehouseId, "items", it.id))
                }
                enqueueOp(OfflineOp("sub:${list.warehouseId}:lists:${list.id}", "deleteSubDoc", list.warehouseId, "lists", list.id))
            }
        }
    }

    // ---- Items ----
    fun saveItem(item: InventoryItem) {
        val now = System.currentTimeMillis()
        val finalItem = item.copy(updatedAt = now)
        markLocalMutation(finalItem.id)
        val cur = (itemsByWh[finalItem.warehouseId] ?: emptyList()).filter { it.id != finalItem.id } + finalItem
        itemsByWh[finalItem.warehouseId] = cur
        _uiState.update { it.copy(items = itemsByWh.values.flatten()) }
        persistCache()
        closeDialog()
        viewModelScope.launch {
            if (_uiState.value.isOnline) {
                runCatching { repo.saveItem(finalItem) }.onFailure { enqueueItemSave(finalItem) }
            } else {
                enqueueItemSave(finalItem)
            }
        }
    }

    private fun enqueueItemSave(item: InventoryItem) {
        val j = store.itemToJson(item).apply { remove("id"); remove("warehouseId") }
        enqueueOp(OfflineOp("sub:${item.warehouseId}:items:${item.id}", "saveSubDoc", item.warehouseId, "items", item.id, j.toString(), item.updatedAt))
    }

    fun adjustItemQty(item: InventoryItem, delta: Double) {
        val step = AppConfig.unitStep(item.unit)
        val next = Math.round(((item.quantity + delta * step).coerceAtLeast(0.0)) * 10000.0) / 10000.0
        saveItem(item.copy(quantity = next))
    }

    fun duplicateItem(item: InventoryItem) {
        val copy = item.copy(id = IdUtils.uid("itm"), name = "${item.name} (Copy)", updatedAt = System.currentTimeMillis())
        saveItem(copy)
    }

    fun moveItem(item: InventoryItem, targetWhId: String, targetListId: String) {
        if (targetWhId == item.warehouseId && targetListId == item.listId) {
            closeDialog()
            return
        }
        if (targetWhId == item.warehouseId) {
            saveItem(item.copy(listId = targetListId))
        } else {
            val moved = item.copy(id = IdUtils.uid("itm"), warehouseId = targetWhId, listId = targetListId, updatedAt = System.currentTimeMillis())
            deleteItemInternal(item, withUndo = false)
            saveItem(moved)
        }
        closeDialog()
    }

    fun deleteItemWithUndo(item: InventoryItem) {
        deleteItemInternal(item, withUndo = true)
    }

    private fun deleteItemInternal(item: InventoryItem, withUndo: Boolean) {
        markLocalMutation(item.id)
        itemsByWh[item.warehouseId] = (itemsByWh[item.warehouseId] ?: emptyList()).filter { it.id != item.id }
        _uiState.update { it.copy(items = itemsByWh.values.flatten()) }
        persistCache()
        viewModelScope.launch {
            if (_uiState.value.isOnline) {
                runCatching { repo.deleteSubDoc(item.warehouseId, "items", item.id) }
                    .onFailure { enqueueOp(OfflineOp("sub:${item.warehouseId}:items:${item.id}", "deleteSubDoc", item.warehouseId, "items", item.id)) }
            } else {
                enqueueOp(OfflineOp("sub:${item.warehouseId}:items:${item.id}", "deleteSubDoc", item.warehouseId, "items", item.id))
            }
        }
        if (withUndo) {
            showToast(
                fmt("itemDeletedMsg", mapOf("name" to item.name)),
                type = "info",
                actionLabel = t("undoBtn"),
                onAction = { saveItem(item) }
            )
        }
    }

    // ---- Shelving Manager ----
    fun saveShelvingChanges(draft: List<ShelvingDraftEntry>) {
        val wh = _uiState.value.activeWarehouse ?: return
        val existingLocs = locationsByWh[wh.id] ?: emptyList()
        val draftIds = draft.map { it.id }.toSet()
        val deletedLocs = existingLocs.filter { it.id !in draftIds }

        val updatedLocs = draft.map { ShelvingLocation(id = it.id, warehouseId = wh.id, name = it.name.trim()) }
        locationsByWh[wh.id] = updatedLocs

        // Cascade shelf renames to matching items in this warehouse
        val renames = draft.filter { !it.isNew && it.originalName != null && it.originalName != it.name.trim() }
            .associate { it.originalName!! to it.name.trim() }
        val updatedItems = (itemsByWh[wh.id] ?: emptyList()).map { item ->
            val renamed = renames[item.location]
            if (renamed != null) item.copy(location = renamed, updatedAt = System.currentTimeMillis()) else item
        }
        itemsByWh[wh.id] = updatedItems

        _uiState.update { it.copy(locations = locationsByWh.values.flatten(), items = itemsByWh.values.flatten()) }
        persistCache()
        closeDialog()

        viewModelScope.launch {
            if (_uiState.value.isOnline) {
                deletedLocs.forEach { runCatching { repo.deleteSubDoc(wh.id, "locations", it.id) } }
                updatedLocs.forEach { runCatching { repo.saveLocation(it) } }
                updatedItems.filter { it.location in renames.values }.forEach { runCatching { repo.saveItem(it) } }
            }
            showToast(t("shelvingSavedMsg"), "success")
        }
    }

    // ---- Global Custom Fields (Schema Admin only) ----
    fun saveGlobalCustomFields(draft: List<CustomFieldDraftEntry>) {
        if (!_uiState.value.isSchemaAdmin) {
            showToast(t("schemaAdminOnlyError"), "error")
            return
        }
        val namesLower = mutableSetOf<String>()
        for (f in draft) {
            val clean = f.name.trim()
            if (clean.isEmpty()) {
                showToast(t("emptyFieldNameError"), "error")
                return
            }
            if (!namesLower.add(clean.lowercase())) {
                showToast(t("duplicateFieldError"), "error")
                return
            }
        }
        val nextFields = draft.map {
            CustomField(id = it.id, name = it.name.trim(), type = it.type, mandatory = it.mandatory)
        }
        val validIds = nextFields.map { it.id }.toSet()
        val prevIds = _uiState.value.globalFields.map { it.id }.toSet()
        val newBoolIds = nextFields.filter { it.type == "boolean" && it.id !in prevIds }.map { it.id }

        _uiState.update { it.copy(globalFields = nextFields) }
        persistCache()
        closeDialog()
        viewModelScope.launch {
            runCatching { repo.saveGlobalFields(nextFields) }
                .onSuccess {
                    // Clean up deleted keys / backfill false for new boolean fields
                    val touched = _uiState.value.items.mapNotNull { item ->
                        val nextCv = item.customValues.filterKeys { it in validIds }.toMutableMap()
                        newBoolIds.forEach { bid -> nextCv.putIfAbsent(bid, "false") }
                        if (nextCv != item.customValues) item.copy(customValues = nextCv) else null
                    }
                    touched.forEach { saveItem(it) }
                    showToast(t("fieldsSavedMsg"), "success")
                }
                .onFailure { showToast(it.message ?: "Error", "error") }
        }
    }

    // ---- Export / Import JSON ----
    fun buildActiveWarehouseExportJson(): String? {
        val wh = _uiState.value.activeWarehouse ?: return null
        val whLists = _uiState.value.lists.filter { it.warehouseId == wh.id }
        val whItems = _uiState.value.items.filter { it.warehouseId == wh.id }
        val whLocs = _uiState.value.locations.filter { it.warehouseId == wh.id }
        val root = JSONObject().apply {
            put("app", "StockPulse")
            put("version", AppConfig.APP_VERSION)
            put("exportedAt", System.currentTimeMillis())
            put("warehouse", JSONObject().apply { put("id", wh.id); put("name", wh.name) })
            put("lists", JSONArray().apply { whLists.forEach { put(JSONObject().apply { put("id", it.id); put("name", it.name) }) } })
            put("locations", JSONArray().apply { whLocs.forEach { put(JSONObject().apply { put("id", it.id); put("name", it.name) }) } })
            put("items", JSONArray().apply { whItems.forEach { put(store.itemToJson(it)) } })
        }
        return root.toString(2)
    }

    fun importJsonIntoActiveWarehouse(rawJson: String) {
        val wh = _uiState.value.activeWarehouse ?: return
        try {
            val root = JSONObject(rawJson)
            val listArr = root.optJSONArray("lists") ?: JSONArray()
            val locArr = root.optJSONArray("locations") ?: JSONArray()
            val itemArr = root.optJSONArray("items") ?: JSONArray()

            val existingListByName = _uiState.value.lists
                .filter { it.warehouseId == wh.id }
                .associateBy({ it.name.trim().lowercase() }, { it.id })
                .toMutableMap()
            val listIdMap = mutableMapOf<String, String>()

            for (i in 0 until listArr.length()) {
                val lo = listArr.optJSONObject(i) ?: continue
                val oldId = lo.optString("id")
                val name = lo.optString("name").trim()
                if (name.isEmpty()) continue
                val existingId = existingListByName[name.lowercase()]
                if (existingId != null) {
                    listIdMap[oldId] = existingId
                } else {
                    val newList = InventoryList(IdUtils.uid("lst"), wh.id, name, System.currentTimeMillis())
                    saveList(null, name)
                    existingListByName[name.lowercase()] = newList.id
                    listIdMap[oldId] = newList.id
                }
            }

            val existingLocNames = _uiState.value.locations
                .filter { it.warehouseId == wh.id }
                .map { it.name.trim().lowercase() }
                .toSet()
            val addedLocs = mutableListOf<ShelvingDraftEntry>()
            for (i in 0 until locArr.length()) {
                val lo = locArr.optJSONObject(i) ?: continue
                val name = lo.optString("name").trim()
                if (name.isNotEmpty() && name.lowercase() !in existingLocNames) {
                    addedLocs.add(ShelvingDraftEntry(IdUtils.uid("loc"), null, name, true))
                }
            }
            if (addedLocs.isNotEmpty()) {
                val currentDraft = _uiState.value.locations.filter { it.warehouseId == wh.id }
                    .map { ShelvingDraftEntry(it.id, it.name, it.name, false) }
                saveShelvingChanges(currentDraft + addedLocs)
            }

            val existingItemNames = _uiState.value.items
                .filter { it.warehouseId == wh.id }
                .map { it.name.trim().lowercase() }
                .toMutableSet()
            var imported = 0
            var skipped = 0
            for (i in 0 until itemArr.length()) {
                val io = itemArr.optJSONObject(i) ?: continue
                val name = io.optString("name").trim()
                if (name.isEmpty()) continue
                if (name.lowercase() in existingItemNames) {
                    skipped++
                    continue
                }
                val oldListId = io.optString("listId")
                val targetListId = listIdMap[oldListId] ?: existingListByName.values.firstOrNull().orEmpty()
                val cv = mutableMapOf<String, String>()
                io.optJSONObject("customValues")?.let { cvo -> cvo.keys().forEach { k -> cv[k] = cvo.opt(k)?.toString().orEmpty() } }
                saveItem(
                    InventoryItem(
                        id = IdUtils.uid("itm"),
                        warehouseId = wh.id,
                        listId = targetListId,
                        name = name,
                        description = io.optString("description"),
                        quantity = io.optDouble("quantity", 0.0),
                        unit = io.optString("unit", "pcs"),
                        minQuantity = io.optDouble("minQuantity", 0.0),
                        location = io.optString("location"),
                        photo = io.optString("photo"),
                        customValues = cv,
                        updatedAt = System.currentTimeMillis()
                    )
                )
                existingItemNames.add(name.lowercase())
                imported++
            }
            val msg = if (skipped > 0) {
                fmt("importItemsSkippedMsg", mapOf("count" to imported, "warehouse" to wh.name, "skipped" to skipped))
            } else {
                fmt("importItemsSuccessMsg", mapOf("count" to imported, "warehouse" to wh.name))
            }
            showToast(msg, "success")
        } catch (e: Exception) {
            showToast(e.message ?: "Invalid JSON", "error")
        }
    }

    // ---- Microsoft To Do (Stateless v1) ----
    fun buildTodoAuthUri(): Uri? {
        if (todoClient.isLinked) {
            todoClient.clearSession()
            _uiState.update { it.copy(isTodoLinked = false) }
            showToast(t("todoUnlinkedMsg"), "info")
            return null
        }
        if (AppConfig.MicrosoftTodo.CLIENT_ID.isBlank()) {
            showToast(t("todoConfigMissingMsg"), "error")
            return null
        }
        return todoClient.buildAuthorizationUri()
    }

    fun openSendToTodoWizard() {
        val s = _uiState.value
        if (!s.isOnline || !s.isTodoLinked) return
        val alerts = TodoGraphClient.groupLowStockAlerts(s.items, s.warehouses, "all")
        if (alerts.isEmpty()) return
        _uiState.update {
            it.copy(
                activeDialog = ActiveDialog.SendToTodo,
                todoWizard = TodoWizardUiState(
                    step = 1,
                    warehouseFilter = "all",
                    selectedKeys = alerts.map { a -> a.key }.toSet()
                )
            )
        }
    }

    fun todoSetWarehouseFilter(filter: String) {
        val s = _uiState.value
        val valid = TodoGraphClient.groupLowStockAlerts(s.items, s.warehouses, filter).map { it.key }.toSet()
        _uiState.update {
            it.copy(
                todoWizard = it.todoWizard.copy(
                    warehouseFilter = filter,
                    selectedKeys = it.todoWizard.selectedKeys.intersect(valid)
                )
            )
        }
    }

    fun todoToggleSelection(key: String) {
        _uiState.update {
            val cur = it.todoWizard.selectedKeys
            val next = if (key in cur) cur - key else cur + key
            it.copy(todoWizard = it.todoWizard.copy(selectedKeys = next))
        }
    }

    fun todoSelectAll() {
        val s = _uiState.value
        val keys = TodoGraphClient.groupLowStockAlerts(s.items, s.warehouses, s.todoWizard.warehouseFilter).map { it.key }.toSet()
        _uiState.update { it.copy(todoWizard = it.todoWizard.copy(selectedKeys = keys)) }
    }

    fun todoClearAll() {
        _uiState.update { it.copy(todoWizard = it.todoWizard.copy(selectedKeys = emptySet())) }
    }

    fun todoGoToStep2() {
        val s = _uiState.value
        val alerts = TodoGraphClient.groupLowStockAlerts(s.items, s.warehouses, s.todoWizard.warehouseFilter)
            .filter { it.key in s.todoWizard.selectedKeys }
        if (alerts.isEmpty()) return
        _uiState.update {
            it.copy(todoWizard = it.todoWizard.copy(step = 2, selectedItems = alerts, matches = emptyMap()))
        }
        todoLoadTasks(preserveExisting = false)
    }

    fun todoBackToStep1() {
        _uiState.update { it.copy(todoWizard = it.todoWizard.copy(step = 1)) }
    }

    fun todoSetListFilter(listId: String) {
        _uiState.update { it.copy(todoWizard = it.todoWizard.copy(listFilter = listId)) }
    }

    fun todoLoadTasks(preserveExisting: Boolean = true) {
        viewModelScope.launch {
            _uiState.update { it.copy(todoWizard = it.todoWizard.copy(loadingTasks = true, loadError = null)) }
            val res = todoClient.fetchListsAndTasks()
            res.onSuccess { (lists, tasks) ->
                _uiState.update { s ->
                    val filter = if (s.todoWizard.listFilter != "all" && lists.none { it.id == s.todoWizard.listFilter }) "all" else s.todoWizard.listFilter
                    val pool = if (filter == "all") tasks else tasks.filter { it.listId == filter }
                    val nextMatches = s.todoWizard.selectedItems.associate { item ->
                        val prev = s.todoWizard.matches[item.key]
                        if (preserveExisting && prev != null && prev.touched) {
                            item.key to prev
                        } else {
                            val auto = TodoGraphClient.autoMatchTaskForItem(item.name, pool)
                            item.key to if (auto != null) {
                                TodoMatchState(auto.id, auto.listId, auto.title, auto.status, auto.title, touched = false)
                            } else {
                                TodoMatchState()
                            }
                        }
                    }
                    s.copy(
                        todoWizard = s.todoWizard.copy(
                            lists = lists,
                            tasks = tasks,
                            listFilter = filter,
                            matches = nextMatches,
                            loadingTasks = false
                        )
                    )
                }
            }.onFailure { err ->
                if (err is TodoGraphClient.AuthExpiredException) {
                    _uiState.update { it.copy(isTodoLinked = false, activeDialog = ActiveDialog.None) }
                    showToast(t("todoSessionExpiredMsg"), "error")
                } else {
                    _uiState.update {
                        it.copy(todoWizard = it.todoWizard.copy(loadingTasks = false, loadError = err.message ?: "Error"))
                    }
                }
            }
        }
    }

    fun todoUpdateQuery(itemKey: String, query: String) {
        _uiState.update { s ->
            val next = s.todoWizard.matches.toMutableMap()
            next[itemKey] = TodoMatchState(query = query, touched = true)
            s.copy(todoWizard = s.todoWizard.copy(matches = next))
        }
    }

    fun todoSelectTask(itemKey: String, task: TodoTask) {
        _uiState.update { s ->
            val next = s.todoWizard.matches.toMutableMap()
            next[itemKey] = TodoMatchState(task.id, task.listId, task.title, task.status, task.title, touched = true)
            s.copy(todoWizard = s.todoWizard.copy(matches = next))
        }
    }

    fun todoClearTask(itemKey: String) {
        _uiState.update { s ->
            val next = s.todoWizard.matches.toMutableMap()
            next[itemKey] = TodoMatchState(touched = true)
            s.copy(todoWizard = s.todoWizard.copy(matches = next))
        }
    }

    fun todoExecuteReopen() {
        val w = _uiState.value.todoWizard
        val toReopen = w.selectedItems.mapNotNull { item ->
            val m = w.matches[item.key] ?: return@mapNotNull null
            if (m.taskId == null || m.listId == null || m.status != "completed") return@mapNotNull null
            Triple(item, m.listId, m.taskId to m.title)
        }
        _uiState.update {
            it.copy(todoWizard = it.todoWizard.copy(step = 3, reopening = true, reopenedCount = 0, failedItems = emptyList()))
        }
        viewModelScope.launch {
            if (toReopen.isEmpty()) {
                _uiState.update { it.copy(todoWizard = it.todoWizard.copy(reopening = false)) }
                return@launch
            }
            val outcomes = toReopen.map { (item, listId, taskPair) ->
                async {
                    val res = todoClient.reopenTask(listId, taskPair.first)
                    if (res.isSuccess) null
                    else TodoFailedItem(item.key, item.name, taskPair.first, listId, taskPair.second, res.exceptionOrNull()?.message ?: "Error")
                }
            }.awaitAll()
            val failed = outcomes.filterNotNull()
            val reopened = toReopen.size - failed.size
            _uiState.update {
                it.copy(
                    todoWizard = it.todoWizard.copy(
                        reopening = false,
                        reopenedCount = reopened,
                        failedItems = failed
                    )
                )
            }
        }
    }

    fun todoRetryFailed(item: TodoFailedItem) {
        viewModelScope.launch {
            _uiState.update { it.copy(todoWizard = it.todoWizard.copy(retryingKeys = it.todoWizard.retryingKeys + item.key)) }
            val res = todoClient.reopenTask(item.listId, item.taskId)
            _uiState.update { s ->
                val cur = s.todoWizard
                if (res.isSuccess) {
                    s.copy(
                        todoWizard = cur.copy(
                            reopenedCount = cur.reopenedCount + 1,
                            failedItems = cur.failedItems.filter { it.key != item.key },
                            retryingKeys = cur.retryingKeys - item.key
                        )
                    )
                } else {
                    s.copy(
                        todoWizard = cur.copy(
                            failedItems = cur.failedItems.map {
                                if (it.key == item.key) it.copy(error = res.exceptionOrNull()?.message ?: "Error") else it
                            },
                            retryingKeys = cur.retryingKeys - item.key
                        )
                    )
                }
            }
        }
    }
}
