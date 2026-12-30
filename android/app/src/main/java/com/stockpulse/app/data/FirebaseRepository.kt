package com.stockpulse.app.data

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.EmailAuthProvider
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.SetOptions
import com.google.firebase.firestore.Source
import kotlinx.coroutines.tasks.await
import org.json.JSONArray
import org.json.JSONObject

class FirebaseRepository(context: Context) {
    private val app: FirebaseApp
    val auth: FirebaseAuth
    val db: FirebaseFirestore

    private val globalListeners = mutableListOf<ListenerRegistration>()
    private val warehouseListeners = mutableMapOf<String, MutableList<ListenerRegistration>>()

    init {
        app = FirebaseApp.getApps(context).firstOrNull() ?: FirebaseApp.initializeApp(
            context,
            FirebaseOptions.Builder()
                .setApiKey(AppConfig.Firebase.API_KEY)
                .setProjectId(AppConfig.Firebase.PROJECT_ID)
                .setStorageBucket(AppConfig.Firebase.STORAGE_BUCKET)
                .setGcmSenderId(AppConfig.Firebase.MESSAGING_SENDER_ID)
                .setApplicationId(AppConfig.Firebase.APP_ID)
                .build()
        )
        auth = FirebaseAuth.getInstance(app)
        db = FirebaseFirestore.getInstance(app)
    }

    val currentUser: FirebaseUser?
        get() = auth.currentUser

    suspend fun verifyServerConnection(): Boolean = try {
        db.collection("meta").document("schemaAdmins").get(Source.SERVER).await()
        true
    } catch (_: Exception) {
        false
    }

    suspend fun signInEmail(email: String, pass: String): FirebaseUser {
        val res = auth.signInWithEmailAndPassword(email.trim(), pass).await()
        return res.user ?: throw IllegalStateException("No user returned")
    }

    suspend fun registerEmail(email: String, pass: String): FirebaseUser {
        val res = auth.createUserWithEmailAndPassword(email.trim(), pass).await()
        return res.user ?: throw IllegalStateException("No user returned")
    }

    suspend fun sendPasswordReset(email: String) {
        auth.sendPasswordResetEmail(email.trim()).await()
    }

    fun signOut() {
        detachAll()
        auth.signOut()
    }

    suspend fun deleteAccount(password: String?) {
        val user = auth.currentUser ?: throw IllegalStateException("Not signed in")
        if (!password.isNullOrEmpty() && !user.email.isNullOrBlank()) {
            val cred = EmailAuthProvider.getCredential(user.email!!, password)
            user.reauthenticate(cred).await()
        }
        detachAll()
        user.delete().await()
    }

    fun attachGlobalSync(
        userEmailLower: String,
        userUid: String,
        onSchemaAdmin: (Boolean) -> Unit,
        onGlobalFields: (List<CustomField>) -> Unit,
        onWarehouses: (List<Warehouse>) -> Unit,
        onOnlineState: (Boolean) -> Unit,
        onError: (Exception) -> Unit
    ) {
        detachGlobal()

        globalListeners += db.collection("meta").document("schemaAdmins")
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    onSchemaAdmin(false)
                    onError(err)
                    return@addSnapshotListener
                }
                onOnlineState(true)
                val emails = (snap?.get("adminEmails") as? List<*>)
                    ?.mapNotNull { it?.toString()?.trim()?.lowercase() }
                    ?: emptyList()
                onSchemaAdmin(userEmailLower.isNotBlank() && userEmailLower in emails)
            }

        globalListeners += db.collection("meta").document("globalFields")
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    onError(err)
                    return@addSnapshotListener
                }
                onOnlineState(true)
                val rawFields = (snap?.get("fields") as? List<*>) ?: emptyList<Any>()
                val fields = rawFields.mapNotNull { entry ->
                    val map = entry as? Map<*, *> ?: return@mapNotNull null
                    val id = map["id"]?.toString()?.trim().orEmpty()
                    val name = map["name"]?.toString()?.trim().orEmpty()
                    if (id.isEmpty() || name.isEmpty()) return@mapNotNull null
                    CustomField(
                        id = id,
                        name = name,
                        type = map["type"]?.toString() ?: "text",
                        mandatory = map["mandatory"] == true
                    )
                }
                onGlobalFields(fields)
            }

        globalListeners += db.collection("warehouses")
            .whereArrayContains("memberUids", userUid)
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    onError(err)
                    return@addSnapshotListener
                }
                onOnlineState(true)
                val whs = snap?.documents?.mapNotNull { docToWarehouse(it) } ?: emptyList()
                onWarehouses(whs.sortedBy { it.name.lowercase() })
            }
    }

    fun syncWarehouseSubListeners(
        warehouseIds: Set<String>,
        onLists: (String, List<InventoryList>) -> Unit,
        onLocations: (String, List<ShelvingLocation>) -> Unit,
        onItems: (String, List<InventoryItem>) -> Unit,
        onOnlineState: (Boolean) -> Unit,
        onError: (Exception) -> Unit
    ) {
        val removed = warehouseListeners.keys.filter { it !in warehouseIds }
        removed.forEach { id ->
            warehouseListeners.remove(id)?.forEach { it.remove() }
        }

        for (whId in warehouseIds) {
            if (warehouseListeners.containsKey(whId)) continue
            val regs = mutableListOf<ListenerRegistration>()
            val whRef = db.collection("warehouses").document(whId)

            regs += whRef.collection("lists").addSnapshotListener { snap, err ->
                if (err != null) {
                    onError(err); return@addSnapshotListener
                }
                onOnlineState(true)
                val lists = snap?.documents?.mapNotNull { d ->
                    val name = d.getString("name") ?: return@mapNotNull null
                    InventoryList(
                        id = d.id,
                        warehouseId = whId,
                        name = name,
                        updatedAt = d.getLong("updatedAt") ?: 0L
                    )
                } ?: emptyList()
                onLists(whId, lists)
            }

            regs += whRef.collection("locations").addSnapshotListener { snap, err ->
                if (err != null) {
                    onError(err); return@addSnapshotListener
                }
                onOnlineState(true)
                val locs = snap?.documents?.mapNotNull { d ->
                    val name = d.getString("name") ?: return@mapNotNull null
                    ShelvingLocation(id = d.id, warehouseId = whId, name = name)
                } ?: emptyList()
                onLocations(whId, locs)
            }

            regs += whRef.collection("items").addSnapshotListener { snap, err ->
                if (err != null) {
                    onError(err); return@addSnapshotListener
                }
                onOnlineState(true)
                val items = snap?.documents?.mapNotNull { docToItem(whId, it) } ?: emptyList()
                onItems(whId, items)
            }

            warehouseListeners[whId] = regs
        }
    }

    fun detachGlobal() {
        globalListeners.forEach { it.remove() }
        globalListeners.clear()
    }

    fun detachAll() {
        detachGlobal()
        warehouseListeners.values.flatten().forEach { it.remove() }
        warehouseListeners.clear()
    }

    suspend fun saveWarehouse(wh: Warehouse) {
        val data = hashMapOf<String, Any>(
            "name" to wh.name,
            "accessKey" to wh.accessKey,
            "ownerUid" to wh.ownerUid,
            "memberUids" to wh.memberUids,
            "memberEmails" to wh.memberEmails,
            "cloudSynced" to true,
            "updatedAt" to wh.updatedAt
        )
        db.collection("warehouses").document(wh.id).set(data, SetOptions.merge()).await()
    }

    suspend fun updateWarehouseFields(whId: String, fields: Map<String, Any>) {
        db.collection("warehouses").document(whId).update(fields).await()
    }

    suspend fun deleteWarehouseWithData(whId: String) {
        val whRef = db.collection("warehouses").document(whId)
        for (sub in listOf("items", "lists", "locations")) {
            val snap = whRef.collection(sub).get().await()
            val batch = db.batch()
            snap.documents.forEach { batch.delete(it.reference) }
            if (snap.documents.isNotEmpty()) batch.commit().await()
        }
        whRef.delete().await()
    }

    suspend fun saveList(list: InventoryList) {
        db.collection("warehouses").document(list.warehouseId)
            .collection("lists").document(list.id)
            .set(mapOf("name" to list.name, "updatedAt" to list.updatedAt), SetOptions.merge())
            .await()
    }

    suspend fun deleteSubDoc(whId: String, subcollection: String, docId: String) {
        db.collection("warehouses").document(whId)
            .collection(subcollection).document(docId)
            .delete()
            .await()
    }

    suspend fun saveLocation(loc: ShelvingLocation) {
        db.collection("warehouses").document(loc.warehouseId)
            .collection("locations").document(loc.id)
            .set(mapOf("name" to loc.name), SetOptions.merge())
            .await()
    }

    suspend fun saveItem(item: InventoryItem) {
        val data = hashMapOf<String, Any>(
            "listId" to item.listId,
            "name" to item.name,
            "description" to item.description,
            "quantity" to item.quantity,
            "unit" to item.unit,
            "minQuantity" to item.minQuantity,
            "location" to item.location,
            "photo" to item.photo,
            "customValues" to item.customValues,
            "updatedAt" to item.updatedAt
        )
        db.collection("warehouses").document(item.warehouseId)
            .collection("items").document(item.id)
            .set(data, SetOptions.merge())
            .await()
    }

    suspend fun saveGlobalFields(fields: List<CustomField>) {
        val serialized = fields.map {
            mapOf(
                "id" to it.id,
                "name" to it.name,
                "type" to it.type,
                "mandatory" to it.mandatory
            )
        }
        db.collection("meta").document("globalFields")
            .set(
                mapOf(
                    "schemaId" to AppConfig.GLOBAL_SCHEMA_ID,
                    "fields" to serialized,
                    "updatedAt" to System.currentTimeMillis()
                ),
                SetOptions.merge()
            )
            .await()
    }

    suspend fun joinWarehouseByIdAndKey(whId: String, key: String, user: FirebaseUser): Warehouse {
        val ref = db.collection("warehouses").document(whId)
        val snap = ref.get(Source.SERVER).await()
        if (!snap.exists()) throw IllegalStateException("Warehouse not found")
        val storedKey = snap.getString("accessKey").orEmpty()
        if (storedKey != key) throw IllegalStateException("Invalid invite key")
        val email = user.email.orEmpty()
        val updates = mutableMapOf<String, Any>(
            "memberUids" to FieldValue.arrayUnion(user.uid),
            "updatedAt" to System.currentTimeMillis()
        )
        if (email.isNotBlank()) {
            updates["memberEmails.${user.uid}"] = email
        }
        ref.update(updates).await()
        return docToWarehouse(ref.get(Source.SERVER).await())
            ?: throw IllegalStateException("Failed to load joined warehouse")
    }

    suspend fun leaveWarehouse(whId: String, uid: String) {
        val ref = db.collection("warehouses").document(whId)
        ref.update(
            mapOf(
                "memberUids" to FieldValue.arrayRemove(uid),
                "memberEmails.$uid" to FieldValue.delete(),
                "updatedAt" to System.currentTimeMillis()
            )
        ).await()
    }

    suspend fun removeMember(whId: String, memberUid: String) {
        leaveWarehouse(whId, memberUid)
    }

    suspend fun replayOfflineOp(op: OfflineOp) {
        when (op.type) {
            "saveWarehouse" -> {
                val j = JSONObject(op.payloadJson ?: return)
                val uids = mutableListOf<String>()
                j.optJSONArray("memberUids")?.let { arr -> for (i in 0 until arr.length()) uids.add(arr.optString(i)) }
                val emails = mutableMapOf<String, String>()
                j.optJSONObject("memberEmails")?.let { obj -> obj.keys().forEach { k -> emails[k] = obj.optString(k) } }
                saveWarehouse(
                    Warehouse(
                        id = op.whId,
                        name = j.optString("name"),
                        accessKey = j.optString("accessKey"),
                        ownerUid = j.optString("ownerUid"),
                        memberUids = uids,
                        memberEmails = emails,
                        cloudSynced = true,
                        updatedAt = j.optLong("updatedAt", op.updatedAt)
                    )
                )
            }
            "deleteWarehouse" -> deleteWarehouseWithData(op.whId)
            "saveSubDoc" -> {
                val sub = op.subcollection ?: return
                val docId = op.docId ?: return
                val j = JSONObject(op.payloadJson ?: return)
                val map = jsonToMap(j)
                db.collection("warehouses").document(op.whId)
                    .collection(sub).document(docId)
                    .set(map, SetOptions.merge())
                    .await()
            }
            "deleteSubDoc" -> {
                val sub = op.subcollection ?: return
                val docId = op.docId ?: return
                deleteSubDoc(op.whId, sub, docId)
            }
        }
    }

    private fun jsonToMap(obj: JSONObject): Map<String, Any> {
        val out = mutableMapOf<String, Any>()
        obj.keys().forEach { key ->
            val v = obj.opt(key)
            when (v) {
                is JSONObject -> out[key] = jsonToMap(v)
                is JSONArray -> out[key] = (0 until v.length()).mapNotNull { v.opt(it) }
                null, JSONObject.NULL -> {}
                else -> out[key] = v
            }
        }
        return out
    }

    private fun docToWarehouse(d: DocumentSnapshot): Warehouse? {
        val name = d.getString("name") ?: return null
        val uids = (d.get("memberUids") as? List<*>)?.mapNotNull { it?.toString() } ?: emptyList()
        val emails = (d.get("memberEmails") as? Map<*, *>)
            ?.entries
            ?.associate { (k, v) -> k.toString() to (v?.toString().orEmpty()) }
            ?: emptyMap()
        return Warehouse(
            id = d.id,
            name = name,
            accessKey = d.getString("accessKey").orEmpty(),
            ownerUid = d.getString("ownerUid").orEmpty(),
            memberUids = uids,
            memberEmails = emails,
            cloudSynced = d.getBoolean("cloudSynced") ?: true,
            updatedAt = d.getLong("updatedAt") ?: 0L
        )
    }

    private fun docToItem(whId: String, d: DocumentSnapshot): InventoryItem? {
        val name = d.getString("name") ?: return null
        val rawCv = (d.get("customValues") as? Map<*, *>) ?: emptyMap<Any, Any>()
        val cv = rawCv.entries.associate { (k, v) -> k.toString() to (v?.toString().orEmpty()) }
        return InventoryItem(
            id = d.id,
            warehouseId = whId,
            listId = d.getString("listId").orEmpty(),
            name = name,
            description = d.getString("description").orEmpty(),
            quantity = (d.get("quantity") as? Number)?.toDouble() ?: 0.0,
            unit = d.getString("unit") ?: "pcs",
            minQuantity = (d.get("minQuantity") as? Number)?.toDouble() ?: 0.0,
            location = d.getString("location").orEmpty(),
            photo = d.getString("photo").orEmpty(),
            customValues = cv,
            updatedAt = d.getLong("updatedAt") ?: 0L
        )
    }
}
