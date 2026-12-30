package com.stockpulse.app.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.stockpulse.app.data.*
import com.stockpulse.app.ui.theme.SpColors
import com.stockpulse.app.viewmodel.ActiveDialog
import com.stockpulse.app.viewmodel.MainUiState
import com.stockpulse.app.viewmodel.StockPulseViewModel
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainWorkspace(
    state: MainUiState,
    vm: StockPulseViewModel,
    onOpenDrawer: () -> Unit
) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()

    val warehouses = state.warehouses
    val activeWh = state.activeWarehouse

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(SpColors.Slate50)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        // Top Header
        Surface(
            color = Color.White,
            shadowElevation = 1.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                        IconButton(onClick = onOpenDrawer) {
                            Icon(Icons.Rounded.Menu, contentDescription = "Menu", tint = SpColors.Slate700)
                        }
                        val activeList = state.lists.firstOrNull { it.id == state.activeView }
                        val title = when (state.activeView) {
                            "alerts" -> tr("allLowStock")
                            "all" -> activeWh?.name ?: tr("allWarehouseItems")
                            else -> activeList?.name ?: activeWh?.name ?: "StockPulse"
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = title,
                                fontWeight = FontWeight.Bold,
                                fontSize = 16.sp,
                                color = SpColors.Slate900,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            if (activeWh != null && state.activeView != "all") {
                                Text(
                                    text = activeWh.name,
                                    fontSize = 11.sp,
                                    color = SpColors.Slate500,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (activeWh != null && state.activeView !in listOf("all", "alerts")) {
                            val listObj = state.lists.firstOrNull { it.id == state.activeView }
                            if (listObj != null) {
                                IconButton(onClick = { vm.openDialog(ActiveDialog.ListEditor(listObj)) }) {
                                    Icon(Icons.Rounded.Edit, null, tint = SpColors.Slate600, modifier = Modifier.size(19.dp))
                                }
                                IconButton(onClick = { vm.deleteList(listObj) }) {
                                    Icon(Icons.Rounded.DeleteOutline, null, tint = SpColors.Rose600, modifier = Modifier.size(19.dp))
                                }
                            }
                        }

                        if (activeWh != null) {
                            Button(
                                onClick = { vm.openDialog(ActiveDialog.ItemEditor(null)) },
                                shape = RoundedCornerShape(10.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 7.dp)
                            ) {
                                Icon(Icons.Rounded.Add, null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(tr("addItemBtn"), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                            }
                        }
                    }
                }

                if (activeWh != null) {
                    Spacer(Modifier.height(8.dp))
                    // Action chips row
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        SmallHeaderChip(tr("manageShelvingBtn"), Icons.Rounded.Layers, SpColors.Slate100, SpColors.Slate700) {
                            vm.openDialog(ActiveDialog.ShelvingManager)
                        }
                        if (state.isSchemaAdmin) {
                            SmallHeaderChip(tr("manageFieldsBtn"), Icons.Rounded.Tune, SpColors.Purple50, SpColors.Purple800) {
                                vm.openDialog(ActiveDialog.CustomFieldsManager)
                            }
                        }
                        SmallHeaderChip(tr("copyRestockBtn"), Icons.Rounded.ContentCopy, SpColors.Rose50, SpColors.Rose700) {
                            val lows = state.items.filter { it.warehouseId == activeWh.id && it.isLowStock }
                            val text = lows.joinToString("\n") {
                                "- ${it.name}: ${IdUtils.formatQty(it.quantity)} ${I18n.unitLabel(lang, it.unit)} (min ${IdUtils.formatQty(it.minQuantity)})"
                            }
                            clipboard.setText(AnnotatedString(text))
                            vm.showToast(tr("copiedMsg"), "success")
                        }
                        SmallHeaderChip(tr("copyActiveListBtn"), Icons.Rounded.ListAlt, SpColors.Brand50, SpColors.Brand700) {
                            val visible = filterAndSortItems(state, activeWh.id)
                            val text = visible.joinToString("\n") {
                                "- ${it.name}: ${IdUtils.formatQty(it.quantity)} ${I18n.unitLabel(lang, it.unit)}"
                            }
                            clipboard.setText(AnnotatedString(text))
                            vm.showToast(tr("copiedMsg"), "success")
                        }
                    }
                }
            }
        }

        // Fresh start screen when no warehouses exist
        if (warehouses.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(24.dp),
                contentAlignment = Alignment.Center
            ) {
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = Color.White,
                    border = BorderStroke(1.dp, SpColors.Slate200),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(56.dp)
                                .clip(RoundedCornerShape(16.dp))
                                .background(SpColors.Brand50),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Rounded.Inventory2, null, tint = SpColors.Brand600, modifier = Modifier.size(28.dp))
                        }
                        Text(tr("createOrJoinPromptTitle"), fontWeight = FontWeight.Bold, fontSize = 18.sp, color = SpColors.Slate900)
                        Text(tr("createOrJoinPromptSubtitle"), fontSize = 13.sp, color = SpColors.Slate500)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            Button(
                                onClick = { vm.openDialog(ActiveDialog.WarehouseName(false)) },
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600),
                                modifier = Modifier.weight(1f)
                            ) {
                                Text(tr("createWarehouseBtn"), fontSize = 13.sp)
                            }
                            if (state.isOnline) {
                                OutlinedButton(
                                    onClick = { vm.openDialog(ActiveDialog.JoinWarehouse) },
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Text(tr("joinViaLinkBtn"), fontSize = 13.sp)
                                }
                            }
                        }
                    }
                }
            }
            return@Column
        }

        // Warehouse swipe tabs strip
        val activeIndex = warehouses.indexOfFirst { it.id == activeWh?.id }.coerceAtLeast(0)
        val pagerState = rememberPagerState(initialPage = activeIndex, pageCount = { warehouses.size })

        LaunchedEffect(activeIndex) {
            if (pagerState.currentPage != activeIndex && activeIndex in warehouses.indices) {
                pagerState.animateScrollToPage(activeIndex)
            }
        }
        LaunchedEffect(pagerState.currentPage) {
            val target = warehouses.getOrNull(pagerState.currentPage)
            if (target != null && target.id != state.activeWarehouseId) {
                vm.switchWarehouse(target.id)
            }
        }

        if (warehouses.size > 1) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color.White)
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                warehouses.forEachIndexed { idx, wh ->
                    val selected = wh.id == activeWh?.id
                    Surface(
                        onClick = {
                            scope.launch { pagerState.animateScrollToPage(idx) }
                            vm.switchWarehouse(wh.id)
                        },
                        shape = RoundedCornerShape(999.dp),
                        color = if (selected) SpColors.Brand600 else SpColors.Slate100
                    ) {
                        Text(
                            text = wh.name,
                            color = if (selected) Color.White else SpColors.Slate700,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                        )
                    }
                }
            }
            HorizontalDivider(color = SpColors.Slate200)
        }

        // Search & Filter Controls
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedTextField(
                value = state.searchQuery,
                onValueChange = vm::setSearchQuery,
                placeholder = { Text(tr("searchPlaceholder"), fontSize = 13.sp) },
                leadingIcon = { Icon(Icons.Rounded.Search, null, tint = SpColors.Slate400) },
                trailingIcon = {
                    if (state.searchQuery.isNotEmpty()) {
                        IconButton(onClick = { vm.setSearchQuery("") }) {
                            Icon(Icons.Rounded.Close, null, modifier = Modifier.size(18.dp))
                        }
                    }
                },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = Color.White,
                    unfocusedContainerColor = Color.White,
                    focusedBorderColor = SpColors.Brand500,
                    unfocusedBorderColor = SpColors.Slate200
                ),
                modifier = Modifier.fillMaxWidth()
            )

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                FilterDropdownChip(
                    label = when (state.stockFilter) {
                        StockFilter.ALL -> tr("filterAll")
                        StockFilter.LOW -> tr("filterLow")
                        StockFilter.OK -> tr("filterOk")
                    },
                    options = listOf(
                        StockFilter.ALL to tr("filterAll"),
                        StockFilter.LOW to tr("filterLow"),
                        StockFilter.OK to tr("filterOk")
                    ),
                    onSelect = vm::setStockFilter
                )
                FilterDropdownChip(
                    label = when (state.stockSort) {
                        StockSort.NAME_ASC -> tr("sortAlphaAsc")
                        StockSort.NAME_DESC -> tr("sortAlphaDesc")
                        StockSort.QTY_ASC -> tr("sortCountAsc")
                        StockSort.QTY_DESC -> tr("sortCountDesc")
                    },
                    options = listOf(
                        StockSort.NAME_ASC to tr("sortAlphaAsc"),
                        StockSort.NAME_DESC to tr("sortAlphaDesc"),
                        StockSort.QTY_ASC to tr("sortCountAsc"),
                        StockSort.QTY_DESC to tr("sortCountDesc")
                    ),
                    onSelect = vm::setStockSort
                )
                val whLocs = state.locations.filter { it.warehouseId == activeWh?.id }.sortedBy { it.name.lowercase() }
                if (whLocs.isNotEmpty()) {
                    FilterDropdownChip(
                        label = if (state.locationFilter == "all") tr("allLocations") else state.locationFilter,
                        options = listOf("all" to tr("allLocations")) + whLocs.map { it.name to it.name },
                        onSelect = vm::setLocationFilter
                    )
                }
            }
        }

        // Swipeable warehouse pages
        HorizontalPager(
            state = pagerState,
            modifier = Modifier.weight(1f)
        ) { pageIdx ->
            val pageWh = warehouses.getOrNull(pageIdx) ?: return@HorizontalPager
            val items = filterAndSortItems(state, pageWh.id)
            if (items.isEmpty()) {
                Box(
                    modifier = Modifier.fillMaxSize().padding(32.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(tr("emptyItemsMsg"), color = SpColors.Slate500, fontSize = 14.sp)
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 12.dp, end = 12.dp, bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    items(items, key = { it.id }) { item ->
                        val dismissState = rememberSwipeToDismissBoxState(
                            confirmValueChange = { value ->
                                if (value == SwipeToDismissBoxValue.EndToStart) {
                                    vm.deleteItemWithUndo(item)
                                    true
                                } else {
                                    false
                                }
                            }
                        )
                        SwipeToDismissBox(
                            state = dismissState,
                            enableDismissFromStartToEnd = false,
                            backgroundContent = {
                                Box(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .clip(RoundedCornerShape(14.dp))
                                        .background(SpColors.Rose600)
                                        .padding(horizontal = 20.dp),
                                    contentAlignment = Alignment.CenterEnd
                                ) {
                                    Icon(Icons.Rounded.Delete, null, tint = Color.White)
                                }
                            }
                        ) {
                            ItemCard(
                                item = item,
                                state = state,
                                vm = vm,
                                onCopyGrocery = {
                                    clipboard.setText(AnnotatedString("${item.name} - ${IdUtils.formatQty(item.quantity)} ${I18n.unitLabel(lang, item.unit)}"))
                                    vm.showToast(tr("copiedMsg"), "success")
                                }
                            )
                        }
                    }
                }
            }
        }
    }
}

private fun filterAndSortItems(state: MainUiState, whId: String): List<InventoryItem> {
    val q = state.searchQuery.trim().lowercase()
    return state.items
        .filter { item ->
            if (item.warehouseId != whId) return@filter false
            if (state.activeView == "alerts" && !item.isLowStock) return@filter false
            if (state.activeView != "all" && state.activeView != "alerts" && item.listId != state.activeView) return@filter false
            if (state.stockFilter == StockFilter.LOW && !item.isLowStock) return@filter false
            if (state.stockFilter == StockFilter.OK && item.isLowStock) return@filter false
            if (state.locationFilter != "all" && item.location != state.locationFilter) return@filter false
            if (q.isNotEmpty() && !item.name.lowercase().contains(q) && !item.description.lowercase().contains(q) && !item.location.lowercase().contains(q)) {
                return@filter false
            }
            true
        }
        .let { list ->
            when (state.stockSort) {
                StockSort.NAME_ASC -> list.sortedBy { it.name.lowercase() }
                StockSort.NAME_DESC -> list.sortedByDescending { it.name.lowercase() }
                StockSort.QTY_ASC -> list.sortedBy { it.quantity }
                StockSort.QTY_DESC -> list.sortedByDescending { it.quantity }
            }
        }
}

@Composable
private fun ItemCard(
    item: InventoryItem,
    state: MainUiState,
    vm: StockPulseViewModel,
    onCopyGrocery: () -> Unit
) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    val highlighted = item.id in state.highlightedItemIds
    val bg by animateColorAsState(
        targetValue = if (highlighted) SpColors.Brand100 else Color.White,
        label = "syncBlink"
    )
    val listName = state.lists.firstOrNull { it.id == item.listId }?.name
    val missingMandatory = state.globalFields.filter {
        it.mandatory && it.type != "boolean" && item.customValues[it.id].isNullOrBlank()
    }
    val bitmap = remember(item.photo) { PhotoUtils.decodeDataUrlToBitmap(item.photo) }

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = bg,
        border = BorderStroke(1.dp, if (item.isLowStock) SpColors.Rose200 else SpColors.Slate200),
        shadowElevation = 1.dp,
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (bitmap != null) {
                    Image(
                        bitmap = bitmap.asImageBitmap(),
                        contentDescription = item.name,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .size(56.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { vm.openDialog(ActiveDialog.Lightbox(item.photo, item.name)) }
                    )
                }

                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = item.name,
                            fontWeight = FontWeight.Bold,
                            fontSize = 15.sp,
                            color = SpColors.Slate900,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false)
                        )
                        if (item.isLowStock) {
                            Surface(shape = RoundedCornerShape(999.dp), color = SpColors.Rose100) {
                                Text(
                                    text = tr("lowStockBadge"),
                                    color = SpColors.Rose700,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }

                    if (item.description.isNotBlank()) {
                        Text(
                            text = item.description,
                            fontSize = 12.sp,
                            color = SpColors.Slate500,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }

                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        if (!listName.isNullOrBlank()) {
                            MetaChip(listName, SpColors.Brand50, SpColors.Brand700)
                        }
                        if (item.location.isNotBlank()) {
                            MetaChip(item.location, SpColors.Slate100, SpColors.Slate700)
                        }
                        missingMandatory.forEach { field ->
                            Surface(
                                onClick = { vm.openDialog(ActiveDialog.ItemEditor(item)) },
                                shape = RoundedCornerShape(6.dp),
                                color = SpColors.Amber50,
                                border = BorderStroke(1.dp, SpColors.Amber200)
                            ) {
                                Text(
                                    text = I18n.format(lang, "missingFieldBadge", mapOf("field" to field.name)),
                                    color = SpColors.Amber700,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }
                }
            }

            // Bottom row: qty stepper & quick actions
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Surface(
                        onClick = { vm.adjustItemQty(item, -1.0) },
                        shape = RoundedCornerShape(8.dp),
                        color = SpColors.Slate100,
                        modifier = Modifier.size(32.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Rounded.Remove, null, tint = SpColors.Slate700, modifier = Modifier.size(16.dp))
                        }
                    }
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            text = "${IdUtils.formatQty(item.quantity)} ${I18n.unitLabel(lang, item.unit)}",
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp,
                            color = if (item.isLowStock) SpColors.Rose700 else SpColors.Slate900
                        )
                        Text(
                            text = "min ${IdUtils.formatQty(item.minQuantity)}",
                            fontSize = 10.sp,
                            color = SpColors.Slate400
                        )
                    }
                    Surface(
                        onClick = { vm.adjustItemQty(item, 1.0) },
                        shape = RoundedCornerShape(8.dp),
                        color = SpColors.Brand50,
                        modifier = Modifier.size(32.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Rounded.Add, null, tint = SpColors.Brand700, modifier = Modifier.size(16.dp))
                        }
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    IconButton(onClick = { vm.openDialog(ActiveDialog.ItemEditor(item)) }, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Rounded.Edit, null, tint = SpColors.Slate600, modifier = Modifier.size(17.dp))
                    }
                    IconButton(onClick = { vm.openDialog(ActiveDialog.MoveItem(item)) }, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Rounded.DriveFileMove, null, tint = SpColors.Slate600, modifier = Modifier.size(17.dp))
                    }
                    IconButton(onClick = { vm.duplicateItem(item) }, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Rounded.FileCopy, null, tint = SpColors.Slate600, modifier = Modifier.size(16.dp))
                    }
                    IconButton(onClick = onCopyGrocery, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Rounded.ContentCopy, null, tint = SpColors.Slate600, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun MetaChip(label: String, bg: Color, fg: Color) {
    Surface(shape = RoundedCornerShape(6.dp), color = bg) {
        Text(
            text = label,
            color = fg,
            fontSize = 10.sp,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
        )
    }
}

@Composable
private fun SmallHeaderChip(
    label: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    bg: Color,
    fg: Color,
    onClick: () -> Unit
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(10.dp),
        color = bg
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Icon(icon, null, tint = fg, modifier = Modifier.size(14.dp))
            Text(label, color = fg, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
        }
    }
}

@Composable
private fun <T> FilterDropdownChip(
    label: String,
    options: List<Pair<T, String>>,
    onSelect: (T) -> Unit
) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        Surface(
            onClick = { expanded = true },
            shape = RoundedCornerShape(10.dp),
            color = Color.White,
            border = BorderStroke(1.dp, SpColors.Slate200)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(label, color = SpColors.Slate700, fontSize = 12.sp, fontWeight = FontWeight.Medium, maxLines = 1)
                Icon(Icons.Rounded.ExpandMore, null, tint = SpColors.Slate400, modifier = Modifier.size(16.dp))
            }
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEach { (value, text) ->
                DropdownMenuItem(
                    text = { Text(text, fontSize = 13.sp) },
                    onClick = {
                        expanded = false
                        onSelect(value)
                    }
                )
            }
        }
    }
}
