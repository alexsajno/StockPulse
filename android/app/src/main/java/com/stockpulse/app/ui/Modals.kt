package com.stockpulse.app.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.stockpulse.app.data.*
import com.stockpulse.app.ui.theme.SpColors
import com.stockpulse.app.viewmodel.ActiveDialog
import com.stockpulse.app.viewmodel.MainUiState
import com.stockpulse.app.viewmodel.StockPulseViewModel

@Composable
fun ActiveModalHost(state: MainUiState, vm: StockPulseViewModel) {
    when (val d = state.activeDialog) {
        ActiveDialog.None -> {}
        ActiveDialog.Account -> AccountDialog(state, vm)
        ActiveDialog.DeleteAccount -> DeleteAccountDialog(state, vm)
        is ActiveDialog.WarehouseName -> WarehouseNameDialog(d.isRename, state, vm)
        ActiveDialog.ShareWarehouse -> ShareWarehouseDialog(state, vm)
        ActiveDialog.JoinWarehouse -> JoinWarehouseDialog(state, vm)
        is ActiveDialog.ListEditor -> ListEditorDialog(d.editing, state, vm)
        is ActiveDialog.ItemEditor -> ItemEditorDialog(d.editing, state, vm)
        is ActiveDialog.MoveItem -> MoveItemDialog(d.item, state, vm)
        ActiveDialog.ShelvingManager -> ShelvingManagerDialog(state, vm)
        ActiveDialog.CustomFieldsManager -> CustomFieldsManagerDialog(state, vm)
        is ActiveDialog.Lightbox -> LightboxDialog(d.photoDataUrl, d.caption) { vm.closeDialog() }
        ActiveDialog.SendToTodo -> SendToTodoDialog(state, vm)
    }
}

@Composable
private fun SpDialogShell(
    title: String,
    onDismiss: () -> Unit,
    content: @Composable ColumnScope.() -> Unit
) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = Color.White,
            modifier = Modifier.fillMaxWidth(0.93f).heightIn(max = 660.dp)
        ) {
            Column {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(title, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = SpColors.Slate900)
                    IconButton(onClick = onDismiss, modifier = Modifier.size(30.dp)) {
                        Icon(Icons.Rounded.Close, null, tint = SpColors.Slate500)
                    }
                }
                HorizontalDivider(color = SpColors.Slate200)
                Column(
                    modifier = Modifier.padding(18.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    content = content
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AccountDialog(state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    val context = LocalContext.current
    var email by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    val user = state.currentUser

    SpDialogShell(title = if (user != null) tr("accountBtn") else tr("loginBtn"), onDismiss = vm::closeDialog) {
        if (user == null) {
            Text(tr("signInHeroSubtitle"), fontSize = 12.sp, color = SpColors.Slate500)
            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                label = { Text(tr("authEmailPlaceholder")) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = pass,
                onValueChange = { pass = it },
                label = { Text(tr("authPassPlaceholder")) },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth()
            )
            if (state.authError != null) {
                Text(state.authError, color = SpColors.Rose700, fontSize = 12.sp)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                Button(
                    onClick = { vm.signInEmail(email, pass, isRegister = false) },
                    enabled = !state.authBusy,
                    colors = ButtonDefaults.buttonColors(containerColor = SpColors.Slate800),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.weight(1f)
                ) { Text(tr("signInBtn")) }
                Button(
                    onClick = { vm.signInEmail(email, pass, isRegister = true) },
                    enabled = !state.authBusy,
                    colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.weight(1f)
                ) { Text(tr("registerBtn")) }
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                TextButton(onClick = { vm.sendPasswordReset(email) }, enabled = !state.authBusy) {
                    Text(tr("forgotPasswordBtn"), fontSize = 12.sp, color = SpColors.Brand600)
                }
            }
        } else {
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = SpColors.Slate50,
                border = BorderStroke(1.dp, SpColors.Slate200),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Column {
                        if (!user.displayName.isNullOrBlank()) {
                            Text(user.displayName!!, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = SpColors.Slate900)
                        }
                        Text(user.email ?: user.uid, fontSize = 12.sp, color = SpColors.Slate500)
                    }
                    // Delete Account | Link Microsoft To Do (blue) | Sign Out
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = { vm.openDialog(ActiveDialog.DeleteAccount) },
                            enabled = state.isOnline,
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.dp, SpColors.Rose200),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = SpColors.Rose50,
                                contentColor = SpColors.Rose700
                            )
                        ) {
                            Text(tr("deleteAccountBtn"), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                        Button(
                            onClick = {
                                val uri = vm.buildTodoAuthUri()
                                if (uri != null) {
                                    runCatching { CustomTabsIntent.Builder().build().launchUrl(context, uri) }
                                }
                            },
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = SpColors.TodoBlue,
                                contentColor = Color.White
                            )
                        ) {
                            Text(
                                text = tr(if (state.isTodoLinked) "unlinkMicrosoftTodoBtn" else "linkMicrosoftTodoBtn"),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                        OutlinedButton(
                            onClick = vm::signOut,
                            enabled = state.isOnline,
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Text(tr("signOutBtn"), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DeleteAccountDialog(state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    var pass by remember { mutableStateOf("") }
    SpDialogShell(title = tr("deleteAccountBtn"), onDismiss = vm::closeDialog) {
        Text(tr("deleteAccountConfirmDesc"), fontSize = 13.sp, color = SpColors.Slate600)
        OutlinedTextField(
            value = pass,
            onValueChange = { pass = it },
            label = { Text(tr("authPassPlaceholder")) },
            visualTransformation = PasswordVisualTransformation(),
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        if (state.authError != null) Text(state.authError, color = SpColors.Rose700, fontSize = 12.sp)
        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = vm::closeDialog, shape = RoundedCornerShape(10.dp)) { Text(tr("cancelBtn")) }
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = { vm.deleteAccount(pass) },
                enabled = !state.authBusy,
                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Rose600),
                shape = RoundedCornerShape(10.dp)
            ) { Text(tr("deleteAccountBtn")) }
        }
    }
}

@Composable
private fun WarehouseNameDialog(isRename: Boolean, state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    var name by remember { mutableStateOf(if (isRename) state.activeWarehouse?.name.orEmpty() else "") }
    SpDialogShell(
        title = tr(if (isRename) "renameWarehouseTooltip" else "newWarehouseTooltip"),
        onDismiss = vm::closeDialog
    ) {
        OutlinedTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text(tr("warehouseNameLabel")) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = vm::closeDialog, shape = RoundedCornerShape(10.dp)) { Text(tr("cancelBtn")) }
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = { vm.createOrRenameWarehouse(name, isRename) },
                enabled = name.isNotBlank(),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600)
            ) { Text(tr("saveBtn")) }
        }
    }
}

@Composable
private fun ShareWarehouseDialog(state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    val clipboard = LocalClipboardManager.current
    val wh = state.activeWarehouse ?: return
    val isOwner = state.isWarehouseOwner(wh)
    val shareUrl = IdUtils.buildShareUrl(wh.id, wh.accessKey)
    val shareCode = "${wh.id}::${wh.accessKey}"

    SpDialogShell(title = I18n.format(lang, "shareWarehouseTitle", mapOf("name" to wh.name)), onDismiss = vm::closeDialog) {
        Text(tr("shareLinkLabel"), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = SpColors.Slate700)
        OutlinedTextField(
            value = shareUrl,
            onValueChange = {},
            readOnly = true,
            singleLine = true,
            textStyle = LocalTextStyle.current.copy(fontFamily = FontFamily.Monospace, fontSize = 11.sp),
            modifier = Modifier.fillMaxWidth()
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                onClick = {
                    clipboard.setText(AnnotatedString(shareUrl))
                    vm.showToast(tr("copiedMsg"), "success")
                },
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600)
            ) { Text(tr("copyLinkBtn"), fontSize = 12.sp) }
            OutlinedButton(
                onClick = {
                    clipboard.setText(AnnotatedString(shareCode))
                    vm.showToast(tr("copiedMsg"), "success")
                },
                shape = RoundedCornerShape(10.dp)
            ) { Text(tr("copyCodeBtn"), fontSize = 12.sp) }
            if (isOwner) {
                OutlinedButton(onClick = vm::regenerateWarehouseKey, shape = RoundedCornerShape(10.dp)) {
                    Icon(Icons.Rounded.Refresh, null, modifier = Modifier.size(16.dp))
                }
            }
        }

        HorizontalDivider(color = SpColors.Slate200)
        Text(tr("membersLabel"), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = SpColors.Slate700)
        wh.memberUids.forEach { uid ->
            val label = wh.memberEmails[uid]?.ifBlank { uid } ?: uid
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (uid == wh.ownerUid) "$label (${tr("ownerBadge")})" else label,
                    fontSize = 12.sp,
                    color = SpColors.Slate700,
                    modifier = Modifier.weight(1f)
                )
                if (isOwner && uid != wh.ownerUid) {
                    TextButton(onClick = { vm.removeWarehouseMember(uid) }) {
                        Text(tr("removeBtn"), color = SpColors.Rose600, fontSize = 11.sp)
                    }
                }
            }
        }
        if (!isOwner) {
            OutlinedButton(
                onClick = vm::leaveActiveWarehouse,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, SpColors.Rose200),
                colors = ButtonDefaults.outlinedButtonColors(containerColor = SpColors.Rose50, contentColor = SpColors.Rose700)
            ) { Text(tr("leaveWarehouseBtn")) }
        }
    }
}

@Composable
private fun JoinWarehouseDialog(state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    var input by remember { mutableStateOf("") }
    SpDialogShell(title = tr("joinWarehouseTitle"), onDismiss = vm::closeDialog) {
        OutlinedTextField(
            value = input,
            onValueChange = { input = it },
            label = { Text(tr("inviteCodeLabel")) },
            placeholder = { Text(tr("joinInvitePlaceholder"), fontSize = 12.sp) },
            modifier = Modifier.fillMaxWidth()
        )
        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = vm::closeDialog, shape = RoundedCornerShape(10.dp)) { Text(tr("cancelBtn")) }
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = { vm.joinWarehouseFromInput(input) },
                enabled = input.isNotBlank(),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600)
            ) { Text(tr("joinBtn")) }
        }
    }
}

@Composable
private fun ListEditorDialog(editing: InventoryList?, state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    var name by remember { mutableStateOf(editing?.name.orEmpty()) }
    SpDialogShell(title = tr(if (editing == null) "newListBtn" else "editListTitle"), onDismiss = vm::closeDialog) {
        OutlinedTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text(tr("listNameLabel")) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = vm::closeDialog, shape = RoundedCornerShape(10.dp)) { Text(tr("cancelBtn")) }
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = { vm.saveList(editing, name) },
                enabled = name.isNotBlank(),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600)
            ) { Text(tr("saveBtn")) }
        }
    }
}

@Composable
private fun ItemEditorDialog(editing: InventoryItem?, state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    val context = LocalContext.current
    val wh = state.activeWarehouse ?: return
    val whLists = state.lists.filter { it.warehouseId == wh.id }.sortedBy { it.name.lowercase() }
    val whLocs = state.locations.filter { it.warehouseId == wh.id }.sortedBy { it.name.lowercase() }

    var name by remember { mutableStateOf(editing?.name.orEmpty()) }
    var desc by remember { mutableStateOf(editing?.description.orEmpty()) }
    var listId by remember {
        mutableStateOf(
            editing?.listId
                ?: state.activeView.takeIf { it != "all" && it != "alerts" }
                ?: whLists.firstOrNull()?.id.orEmpty()
        )
    }
    var qty by remember { mutableStateOf(if (editing != null) IdUtils.formatQty(editing.quantity) else "1") }
    var minQty by remember { mutableStateOf(if (editing != null) IdUtils.formatQty(editing.minQuantity) else "0") }
    var unit by remember { mutableStateOf(editing?.unit ?: "pcs") }
    var location by remember { mutableStateOf(editing?.location.orEmpty()) }
    var photo by remember { mutableStateOf(editing?.photo.orEmpty()) }
    val customValues = remember {
        mutableStateMapOf<String, String>().apply { editing?.customValues?.let { putAll(it) } }
    }

    var listMenu by remember { mutableStateOf(false) }
    var unitMenu by remember { mutableStateOf(false) }
    var locMenu by remember { mutableStateOf(false) }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            val dataUrl = PhotoUtils.compressUriToWebpDataUrl(context, uri)
            if (dataUrl != null) {
                photo = dataUrl
            } else {
                vm.showToast(tr("photoTooLargeError"), "error")
            }
        }
    }

    SpDialogShell(title = tr(if (editing == null) "addItemBtn" else "editItemTitle"), onDismiss = vm::closeDialog) {
        OutlinedTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text(tr("itemNameLabel")) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
            value = desc,
            onValueChange = { desc = it },
            label = { Text(tr("itemDescLabel")) },
            maxLines = 3,
            modifier = Modifier.fillMaxWidth()
        )

        // List selector
        Box {
            OutlinedButton(onClick = { listMenu = true }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(10.dp)) {
                Text(whLists.firstOrNull { it.id == listId }?.name ?: tr("selectListLabel"), modifier = Modifier.weight(1f))
                Icon(Icons.Rounded.ExpandMore, null)
            }
            DropdownMenu(expanded = listMenu, onDismissRequest = { listMenu = false }) {
                whLists.forEach { l ->
                    DropdownMenuItem(text = { Text(l.name) }, onClick = { listMenu = false; listId = l.id })
                }
            }
        }

        // Qty, Min, Unit
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = qty,
                onValueChange = { qty = it },
                label = { Text(tr("qtyLabel")) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            OutlinedTextField(
                value = minQty,
                onValueChange = { minQty = it },
                label = { Text(tr("minQtyLabel")) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            Box(modifier = Modifier.weight(1f)) {
                OutlinedButton(
                    onClick = { unitMenu = true },
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp).height(52.dp)
                ) {
                    Text(I18n.unitLabel(lang, unit), fontSize = 12.sp, maxLines = 1)
                }
                DropdownMenu(expanded = unitMenu, onDismissRequest = { unitMenu = false }) {
                    AppConfig.SUPPORTED_UNITS.forEach { u ->
                        DropdownMenuItem(text = { Text(I18n.unitLabel(lang, u)) }, onClick = { unitMenu = false; unit = u })
                    }
                }
            }
        }

        // Shelf / Location
        Box {
            OutlinedButton(onClick = { locMenu = true }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(10.dp)) {
                Text(location.ifBlank { tr("noLocationOption") }, modifier = Modifier.weight(1f))
                Icon(Icons.Rounded.ExpandMore, null)
            }
            DropdownMenu(expanded = locMenu, onDismissRequest = { locMenu = false }) {
                DropdownMenuItem(text = { Text(tr("noLocationOption")) }, onClick = { locMenu = false; location = "" })
                whLocs.forEach { loc ->
                    DropdownMenuItem(text = { Text(loc.name) }, onClick = { locMenu = false; location = loc.name })
                }
            }
        }

        // Photo
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val bmp = remember(photo) { PhotoUtils.decodeDataUrlToBitmap(photo) }
            if (bmp != null) {
                Image(
                    bitmap = bmp.asImageBitmap(),
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.size(48.dp).clip(RoundedCornerShape(8.dp))
                )
            }
            OutlinedButton(onClick = { photoPicker.launch("image/*") }, shape = RoundedCornerShape(10.dp)) {
                Icon(Icons.Rounded.PhotoCamera, null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(tr("uploadPhotoBtn"), fontSize = 12.sp)
            }
            if (photo.isNotBlank()) {
                TextButton(onClick = { photo = "" }) { Text(tr("removeBtn"), color = SpColors.Rose600, fontSize = 12.sp) }
            }
        }

        // Global custom fields
        state.globalFields.forEach { field ->
            val curVal = customValues[field.id].orEmpty()
            if (field.type == "boolean") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(field.name, fontSize = 13.sp, color = SpColors.Slate800)
                    Switch(
                        checked = curVal == "true",
                        onCheckedChange = { customValues[field.id] = it.toString() }
                    )
                }
            } else {
                OutlinedTextField(
                    value = curVal,
                    onValueChange = { customValues[field.id] = it },
                    label = { Text(if (field.mandatory) "${field.name} *" else field.name) },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = if (field.type == "number") KeyboardType.Decimal else KeyboardType.Text
                    ),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = vm::closeDialog, shape = RoundedCornerShape(10.dp)) { Text(tr("cancelBtn")) }
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = {
                    val item = InventoryItem(
                        id = editing?.id ?: IdUtils.uid("itm"),
                        warehouseId = editing?.warehouseId ?: wh.id,
                        listId = listId,
                        name = name.trim(),
                        description = desc.trim(),
                        quantity = qty.toDoubleOrNull() ?: 0.0,
                        unit = unit,
                        minQuantity = minQty.toDoubleOrNull() ?: 0.0,
                        location = location,
                        photo = photo,
                        customValues = customValues.toMap()
                    )
                    vm.saveItem(item)
                },
                enabled = name.isNotBlank(),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600)
            ) { Text(tr("saveBtn")) }
        }
    }
}

@Composable
private fun MoveItemDialog(item: InventoryItem, state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    var targetWhId by remember { mutableStateOf(item.warehouseId) }
    val targetLists = state.lists.filter { it.warehouseId == targetWhId }.sortedBy { it.name.lowercase() }
    var targetListId by remember(targetWhId) { mutableStateOf(targetLists.firstOrNull { it.id == item.listId }?.id ?: targetLists.firstOrNull()?.id.orEmpty()) }
    var whMenu by remember { mutableStateOf(false) }
    var listMenu by remember { mutableStateOf(false) }

    SpDialogShell(title = tr("moveItemTitle"), onDismiss = vm::closeDialog) {
        Text(item.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
        Box {
            OutlinedButton(onClick = { whMenu = true }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(10.dp)) {
                Text(state.warehouses.firstOrNull { it.id == targetWhId }?.name.orEmpty(), modifier = Modifier.weight(1f))
                Icon(Icons.Rounded.ExpandMore, null)
            }
            DropdownMenu(expanded = whMenu, onDismissRequest = { whMenu = false }) {
                state.warehouses.forEach { w ->
                    DropdownMenuItem(text = { Text(w.name) }, onClick = { whMenu = false; targetWhId = w.id })
                }
            }
        }
        Box {
            OutlinedButton(onClick = { listMenu = true }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(10.dp)) {
                Text(targetLists.firstOrNull { it.id == targetListId }?.name ?: tr("selectListLabel"), modifier = Modifier.weight(1f))
                Icon(Icons.Rounded.ExpandMore, null)
            }
            DropdownMenu(expanded = listMenu, onDismissRequest = { listMenu = false }) {
                targetLists.forEach { l ->
                    DropdownMenuItem(text = { Text(l.name) }, onClick = { listMenu = false; targetListId = l.id })
                }
            }
        }
        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = vm::closeDialog, shape = RoundedCornerShape(10.dp)) { Text(tr("cancelBtn")) }
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = { vm.moveItem(item, targetWhId, targetListId) },
                enabled = targetListId.isNotBlank(),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600)
            ) { Text(tr("moveBtn")) }
        }
    }
}

@Composable
private fun ShelvingManagerDialog(state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    val wh = state.activeWarehouse ?: return
    val draft = remember {
        mutableStateListOf<ShelvingDraftEntry>().apply {
            state.locations.filter { it.warehouseId == wh.id }.forEach {
                add(ShelvingDraftEntry(it.id, it.name, it.name, isNew = false))
            }
        }
    }
    var newShelf by remember { mutableStateOf("") }
    val itemCounts = remember(state.items, wh.id) {
        state.items.filter { it.warehouseId == wh.id }.groupingBy { it.location }.eachCount()
    }

    SpDialogShell(title = tr("manageShelvingBtn"), onDismiss = vm::closeDialog) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = newShelf,
                onValueChange = { newShelf = it },
                placeholder = { Text(tr("newShelfPlaceholder")) },
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            Button(
                onClick = {
                    val clean = newShelf.trim()
                    if (clean.isNotEmpty() && draft.none { it.name.equals(clean, ignoreCase = true) }) {
                        draft.add(ShelvingDraftEntry(IdUtils.uid("loc"), null, clean, isNew = true))
                        newShelf = ""
                    }
                },
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600)
            ) { Text(tr("addBtn")) }
        }

        draft.forEachIndexed { idx, entry ->
            val count = itemCounts[entry.originalName ?: entry.name] ?: 0
            val canDelete = draft.size > 1 && count == 0
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                OutlinedTextField(
                    value = entry.name,
                    onValueChange = { draft[idx] = entry.copy(name = it) },
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                Text("($count)", fontSize = 12.sp, color = SpColors.Slate500)
                IconButton(
                    onClick = { if (canDelete) draft.removeAt(idx) },
                    enabled = canDelete
                ) {
                    Icon(Icons.Rounded.DeleteOutline, null, tint = if (canDelete) SpColors.Rose600 else SpColors.Slate300)
                }
            }
        }

        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = vm::closeDialog, shape = RoundedCornerShape(10.dp)) { Text(tr("cancelBtn")) }
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = { vm.saveShelvingChanges(draft.toList()) },
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600)
            ) { Text(tr("saveBtn")) }
        }
    }
}

@Composable
private fun CustomFieldsManagerDialog(state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    val draft = remember {
        mutableStateListOf<CustomFieldDraftEntry>().apply {
            state.globalFields.forEach { add(CustomFieldDraftEntry(it.id, it.name, it.type, it.mandatory, false)) }
        }
    }
    var newName by remember { mutableStateOf("") }
    var newType by remember { mutableStateOf("text") }
    var newMandatory by remember { mutableStateOf(false) }
    var typeMenu by remember { mutableStateOf(false) }

    SpDialogShell(title = tr("manageFieldsBtn"), onDismiss = vm::closeDialog) {
        Text(tr("fieldsHint"), fontSize = 12.sp, color = SpColors.Slate500)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = newName,
                onValueChange = { newName = it },
                placeholder = { Text(tr("newFieldNamePlaceholder"), fontSize = 12.sp) },
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            Box {
                OutlinedButton(onClick = { typeMenu = true }, shape = RoundedCornerShape(10.dp)) {
                    Text(I18n.fieldTypeLabel(lang, newType), fontSize = 11.sp)
                }
                DropdownMenu(expanded = typeMenu, onDismissRequest = { typeMenu = false }) {
                    AppConfig.SUPPORTED_FIELD_TYPES.forEach { t ->
                        DropdownMenuItem(text = { Text(I18n.fieldTypeLabel(lang, t)) }, onClick = { typeMenu = false; newType = t })
                    }
                }
            }
            Button(
                onClick = {
                    val clean = newName.trim()
                    if (clean.isEmpty()) return@Button
                    if (draft.any { it.name.trim().equals(clean, ignoreCase = true) }) {
                        vm.showToast(tr("duplicateFieldError"), "error")
                        return@Button
                    }
                    draft.add(CustomFieldDraftEntry(IdUtils.uid("fld"), clean, newType, newMandatory, true))
                    newName = ""
                    newMandatory = false
                },
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600)
            ) { Text(tr("addBtn"), fontSize = 12.sp) }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = newMandatory, onCheckedChange = { newMandatory = it })
            Text(tr("mandatoryFieldLabel"), fontSize = 12.sp, color = SpColors.Slate700)
        }

        HorizontalDivider(color = SpColors.Slate200)
        draft.forEachIndexed { idx, f ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(f.name, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    Text(
                        "${I18n.fieldTypeLabel(lang, f.type)}${if (f.mandatory) " • ${tr("mandatoryFieldLabel")}" else ""}",
                        fontSize = 11.sp,
                        color = SpColors.Slate500
                    )
                }
                IconButton(onClick = { draft.removeAt(idx) }) {
                    Icon(Icons.Rounded.DeleteOutline, null, tint = SpColors.Rose600)
                }
            }
        }

        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = vm::closeDialog, shape = RoundedCornerShape(10.dp)) { Text(tr("cancelBtn")) }
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = { vm.saveGlobalCustomFields(draft.toList()) },
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600)
            ) { Text(tr("saveBtn")) }
        }
    }
}

@Composable
private fun LightboxDialog(photoDataUrl: String, caption: String, onDismiss: () -> Unit) {
    val bmp = remember(photoDataUrl) { PhotoUtils.decodeDataUrlToBitmap(photoDataUrl) }
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(
            modifier = Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.88f)).padding(20.dp),
            contentAlignment = Alignment.Center
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (bmp != null) {
                    Image(
                        bitmap = bmp.asImageBitmap(),
                        contentDescription = caption,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.fillMaxWidth().weight(1f, fill = false).clip(RoundedCornerShape(16.dp))
                    )
                }
                Text(caption, color = Color.White, fontWeight = FontWeight.SemiBold)
                Button(onClick = onDismiss, colors = ButtonDefaults.buttonColors(containerColor = SpColors.Slate800)) {
                    Text("×", fontSize = 18.sp)
                }
            }
        }
    }
}
