package com.stockpulse.app.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class CachedAppData(
    val warehouses: List<Warehouse> = emptyList(),
    val lists: List<InventoryList> = emptyList(),
    val items: List<InventoryItem> = emptyList(),
    val locations: List<ShelvingLocation> = emptyList(),
    val globalFields: List<CustomField> = emptyList()
)

class OfflineStore(context: Context) {
    private val prefs = context.getSharedPreferences("stockpulse_prefs_v1", Context.MODE_PRIVATE)

    var language: AppLanguage
        get() = AppLanguage.fromCode(prefs.getString(KEY_LANG, "en"))
        set(value) = prefs.edit().putString(KEY_LANG, value.code).apply()

    var activeWarehouseId: String?
        get() = prefs.getString(KEY_ACTIVE_WH, null)
        set(value) {
            if (value == null) prefs.edit().remove(KEY_ACTIVE_WH).apply()
            else prefs.edit().putString(KEY_ACTIVE_WH, value).apply()
        }

    var shelfSortDir: ShelfSortDir
        get() = ShelfSortDir.fromId(prefs.getString(KEY_SHELF_SORT, "nameAsc"))
        set(value) = prefs.edit().putString(KEY_SHELF_SORT, value.id).apply()

    fun loadCachedData(): CachedAppData {
        val raw = prefs.getString(KEY_CACHE, null) ?: return CachedAppData()
        return try {
            val root = JSONObject(raw)
            CachedAppData(
                warehouses = parseWarehouses(root.optJSONArray("warehouses")),
                lists = parseLists(root.optJSONArray("lists")),
                items = parseItems(root.optJSONArray("items")),
                locations = parseLocations(root.optJSONArray("locations")),
                globalFields = parseFields(root.optJSONArray("globalFields"))
            )
        } catch (_: Exception) {
            CachedAppData()
        }
    }

    fun saveCachedData(data: CachedAppData) {
        val root = JSONObject().apply {
            put("warehouses", JSONArray().apply { data.warehouses.forEach { put(warehouseToJson(it)) } })
            put("lists", JSONArray().apply { data.lists.forEach { put(listToJson(it)) } })
            put("items", JSONArray().apply { data.items.forEach { put(itemToJson(it)) } })
            put("locations", JSONArray().apply { data.locations.forEach { put(locationToJson(it)) } })
            put("globalFields", JSONArray().apply { data.globalFields.forEach { put(fieldToJson(it)) } })
            put("updatedAt", System.currentTimeMillis())
        }
        prefs.edit().putString(KEY_CACHE, root.toString()).apply()
    }

    fun clearCachedData() {
        prefs.edit().remove(KEY_CACHE).apply()
    }

    fun loadOfflineQueue(): List<OfflineOp> {
        val raw = prefs.getString(KEY_QUEUE, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    add(
                        OfflineOp(
                            key = o.optString("key"),
                            type = o.optString("type"),
                            whId = o.optString("whId"),
                            subcollection = o.optString("subcollection").ifEmpty { null },
                            docId = o.optString("docId").ifEmpty { null },
                            payloadJson = o.optString("payloadJson").ifEmpty { null },
                            updatedAt = o.optLong("updatedAt", 0L)
                        )
                    )
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun saveOfflineQueue(ops: List<OfflineOp>) {
        val arr = JSONArray()
        ops.forEach { op ->
            arr.put(
                JSONObject().apply {
                    put("key", op.key)
                    put("type", op.type)
                    put("whId", op.whId)
                    if (op.subcollection != null) put("subcollection", op.subcollection)
                    if (op.docId != null) put("docId", op.docId)
                    if (op.payloadJson != null) put("payloadJson", op.payloadJson)
                    put("updatedAt", op.updatedAt)
                }
            )
        }
        prefs.edit().putString(KEY_QUEUE, arr.toString()).apply()
    }

    fun clearOfflineQueue() {
        prefs.edit().remove(KEY_QUEUE).apply()
    }

    private fun warehouseToJson(w: Warehouse) = JSONObject().apply {
        put("id", w.id)
        put("name", w.name)
        put("accessKey", w.accessKey)
        put("ownerUid", w.ownerUid)
        put("memberUids", JSONArray(w.memberUids))
        put("memberEmails", JSONObject().apply { w.memberEmails.forEach { (k, v) -> put(k, v) } })
        put("cloudSynced", w.cloudSynced)
        put("updatedAt", w.updatedAt)
    }

    private fun parseWarehouses(arr: JSONArray?): List<Warehouse> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val uids = mutableListOf<String>()
                o.optJSONArray("memberUids")?.let { ua ->
                    for (j in 0 until ua.length()) uids.add(ua.optString(j))
                }
                val emails = mutableMapOf<String, String>()
                o.optJSONObject("memberEmails")?.let { em ->
                    em.keys().forEach { k -> emails[k] = em.optString(k) }
                }
                add(
                    Warehouse(
                        id = o.optString("id"),
                        name = o.optString("name"),
                        accessKey = o.optString("accessKey"),
                        ownerUid = o.optString("ownerUid"),
                        memberUids = uids,
                        memberEmails = emails,
                        cloudSynced = o.optBoolean("cloudSynced", true),
                        updatedAt = o.optLong("updatedAt", 0L)
                    )
                )
            }
        }
    }

    private fun listToJson(l: InventoryList) = JSONObject().apply {
        put("id", l.id)
        put("warehouseId", l.warehouseId)
        put("name", l.name)
        put("updatedAt", l.updatedAt)
    }

    private fun parseLists(arr: JSONArray?): List<InventoryList> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(
                    InventoryList(
                        id = o.optString("id"),
                        warehouseId = o.optString("warehouseId"),
                        name = o.optString("name"),
                        updatedAt = o.optLong("updatedAt", 0L)
                    )
                )
            }
        }
    }

    private fun locationToJson(loc: ShelvingLocation) = JSONObject().apply {
        put("id", loc.id)
        put("warehouseId", loc.warehouseId)
        put("name", loc.name)
    }

    private fun parseLocations(arr: JSONArray?): List<ShelvingLocation> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(
                    ShelvingLocation(
                        id = o.optString("id"),
                        warehouseId = o.optString("warehouseId"),
                        name = o.optString("name")
                    )
                )
            }
        }
    }

    private fun fieldToJson(f: CustomField) = JSONObject().apply {
        put("id", f.id)
        put("name", f.name)
        put("type", f.type)
        put("mandatory", f.mandatory)
    }

    private fun parseFields(arr: JSONArray?): List<CustomField> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(
                    CustomField(
                        id = o.optString("id"),
                        name = o.optString("name"),
                        type = o.optString("type", "text"),
                        mandatory = o.optBoolean("mandatory", false)
                    )
                )
            }
        }
    }

    fun itemToJson(item: InventoryItem) = JSONObject().apply {
        put("id", item.id)
        put("warehouseId", item.warehouseId)
        put("listId", item.listId)
        put("name", item.name)
        put("description", item.description)
        put("quantity", item.quantity)
        put("unit", item.unit)
        put("minQuantity", item.minQuantity)
        put("location", item.location)
        put("photo", item.photo)
        put("customValues", JSONObject().apply { item.customValues.forEach { (k, v) -> put(k, v) } })
        put("updatedAt", item.updatedAt)
    }

    private fun parseItems(arr: JSONArray?): List<InventoryItem> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val cv = mutableMapOf<String, String>()
                o.optJSONObject("customValues")?.let { cvo ->
                    cvo.keys().forEach { k -> cv[k] = cvo.opt(k)?.toString().orEmpty() }
                }
                add(
                    InventoryItem(
                        id = o.optString("id"),
                        warehouseId = o.optString("warehouseId"),
                        listId = o.optString("listId"),
                        name = o.optString("name"),
                        description = o.optString("description"),
                        quantity = o.optDouble("quantity", 0.0),
                        unit = o.optString("unit", "pcs"),
                        minQuantity = o.optDouble("minQuantity", 0.0),
                        location = o.optString("location"),
                        photo = o.optString("photo"),
                        customValues = cv,
                        updatedAt = o.optLong("updatedAt", 0L)
                    )
                )
            }
        }
    }

    companion object {
        private const val KEY_LANG = "sp_lang"
        private const val KEY_ACTIVE_WH = "sp_active_wh"
        private const val KEY_SHELF_SORT = "sp_shelf_sort"
        private const val KEY_CACHE = "sp_cached_data_v1"
        private const val KEY_QUEUE = "sp_pending_offline_ops_v1"
    }
}
