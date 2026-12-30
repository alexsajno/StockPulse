package com.stockpulse.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.stockpulse.app.data.AppConfig
import com.stockpulse.app.data.AppLanguage
import com.stockpulse.app.data.I18n
import com.stockpulse.app.ui.theme.SpColors
import com.stockpulse.app.viewmodel.ActiveDialog
import com.stockpulse.app.viewmodel.MainUiState
import com.stockpulse.app.viewmodel.StockPulseViewModel

@Composable
fun SidebarContent(
    state: MainUiState,
    vm: StockPulseViewModel,
    onCloseDrawer: () -> Unit,
    onExportJson: () -> Unit,
    onImportJson: () -> Unit,
    onShareApp: () -> Unit
) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    val activeWh = state.activeWarehouse
    val isOwner = state.isWarehouseOwner(activeWh)
    val whLists = state.lists.filter { it.warehouseId == activeWh?.id }.sortedBy { it.name.lowercase() }
    val whItems = state.items.filter { it.warehouseId == activeWh?.id }
    val lowCount = whItems.count { it.isLowStock }

    var whMenuExpanded by remember { mutableStateOf(false) }
    var langMenuExpanded by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxHeight()
            .width(292.dp)
            .background(SpColors.Slate900)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        // Header: App Logo, Status, To Do Icon Button (left of Account), Account Button
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f)
            ) {
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(SpColors.Brand600),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Inventory2,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(20.dp)
                    )
                }
                Spacer(Modifier.width(10.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "StockPulse",
                        color = Color.White,
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(7.dp)
                                .clip(CircleShape)
                                .background(if (state.isOnline) SpColors.Emerald400 else SpColors.Rose500)
                        )
                        Spacer(Modifier.width(5.dp))
                        Text(
                            text = if (state.isOnline) tr("dbOnlineLabel")
                            else I18n.format(lang, "dbOfflineQueueLabel", mapOf("count" to state.offlineQueueCount)),
                            color = if (state.isOnline) SpColors.Emerald300 else SpColors.Rose300,
                            fontSize = 11.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            Spacer(Modifier.width(6.dp))

            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                // Compact To Do icon button directly to the left of Account (hidden if not linked or offline; disabled if 0 alerts)
                if (state.isTodoLinked && state.isOnline) {
                    val hasAlerts = state.globalAlertCount > 0
                    IconButton(
                        onClick = {
                            onCloseDrawer()
                            vm.openSendToTodoWizard()
                        },
                        enabled = hasAlerts,
                        modifier = Modifier
                            .size(32.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(SpColors.Slate800)
                            .border(1.dp, SpColors.Slate700, RoundedCornerShape(8.dp))
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.CheckCircleOutline,
                            contentDescription = tr("sendToTodoBtn"),
                            tint = if (hasAlerts) Color(0xFF60A5FA) else SpColors.Slate500,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }

                Surface(
                    onClick = {
                        onCloseDrawer()
                        vm.openDialog(ActiveDialog.Account)
                    },
                    shape = RoundedCornerShape(8.dp),
                    color = SpColors.Slate800,
                    border = BorderStroke(1.dp, SpColors.Slate700)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Person,
                            contentDescription = null,
                            tint = SpColors.Brand200,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = if (state.currentUser != null) tr("accountBtn") else tr("loginBtn"),
                            color = SpColors.Slate100,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1
                        )
                    }
                }
            }
        }

        HorizontalDivider(color = SpColors.Slate800)

        // Warehouse selector & action bar
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(SpColors.Slate800.copy(alpha = 0.6f))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = tr("activeWarehouse").uppercase(),
                    color = SpColors.Slate400,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 0.8.sp
                )
                if (activeWh != null) {
                    Surface(
                        shape = RoundedCornerShape(4.dp),
                        color = SpColors.Slate700
                    ) {
                        Text(
                            text = if (isOwner) tr("ownerBadge") else tr("sharedBadge"),
                            color = SpColors.Slate200,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }
            }

            Box {
                Surface(
                    onClick = { if (state.warehouses.isNotEmpty()) whMenuExpanded = true },
                    shape = RoundedCornerShape(8.dp),
                    color = SpColors.Slate900,
                    border = BorderStroke(1.dp, SpColors.Slate700),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = activeWh?.name ?: tr("noWarehouseSelected"),
                            color = Color.White,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f)
                        )
                        Icon(
                            imageVector = Icons.Rounded.ExpandMore,
                            contentDescription = null,
                            tint = SpColors.Slate400,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
                DropdownMenu(
                    expanded = whMenuExpanded,
                    onDismissRequest = { whMenuExpanded = false }
                ) {
                    state.warehouses.forEach { wh ->
                        DropdownMenuItem(
                            text = { Text(wh.name, fontWeight = if (wh.id == activeWh?.id) FontWeight.Bold else FontWeight.Normal) },
                            onClick = {
                                whMenuExpanded = false
                                vm.switchWarehouse(wh.id)
                            }
                        )
                    }
                }
            }

            // Action Bar: +, Rename, Delete, Share, Join
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                SidebarSmallIconBtn(Icons.Rounded.Add, SpColors.Slate200, tr("newWarehouseTooltip")) {
                    onCloseDrawer()
                    vm.openDialog(ActiveDialog.WarehouseName(isRename = false))
                }
                if (activeWh != null && isOwner) {
                    SidebarSmallIconBtn(Icons.Rounded.Edit, SpColors.Slate200, tr("renameWarehouseTooltip")) {
                        onCloseDrawer()
                        vm.openDialog(ActiveDialog.WarehouseName(isRename = true))
                    }
                    SidebarSmallIconBtn(Icons.Rounded.DeleteOutline, SpColors.Rose400, tr("deleteWarehouseBtn")) {
                        vm.deleteActiveWarehouse()
                    }
                }
                if (activeWh != null && state.isOnline) {
                    SidebarSmallIconBtn(Icons.Rounded.Share, Color(0xFF818CF8), tr("shareWarehouseTooltip")) {
                        onCloseDrawer()
                        vm.openDialog(ActiveDialog.ShareWarehouse)
                    }
                }
                if (state.isOnline) {
                    SidebarSmallIconBtn(Icons.Rounded.VpnKey, SpColors.Emerald400, tr("joinWithKey")) {
                        onCloseDrawer()
                        vm.openDialog(ActiveDialog.JoinWarehouse)
                    }
                }
            }
        }

        HorizontalDivider(color = SpColors.Slate800)

        // Navigation Views & Lists
        LazyColumn(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            item {
                SidebarNavRow(
                    label = tr("allLowStock"),
                    icon = Icons.Rounded.WarningAmber,
                    iconBg = SpColors.Rose500.copy(alpha = 0.2f),
                    iconTint = SpColors.Rose400,
                    active = state.activeView == "alerts",
                    badgeText = lowCount.toString(),
                    badgeBg = SpColors.Rose500,
                    highlighted = false,
                    onClick = {
                        vm.setActiveView("alerts")
                        onCloseDrawer()
                    }
                )
            }
            item {
                SidebarNavRow(
                    label = tr("allWarehouseItems"),
                    icon = Icons.Rounded.FormatListBulleted,
                    iconBg = SpColors.Brand500.copy(alpha = 0.2f),
                    iconTint = Color(0xFF818CF8),
                    active = state.activeView == "all",
                    badgeText = whItems.size.toString(),
                    badgeBg = SpColors.Slate700,
                    highlighted = false,
                    onClick = {
                        vm.setActiveView("all")
                        onCloseDrawer()
                    }
                )
            }

            if (activeWh != null) {
                item {
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 6.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = tr("inventoryLists").uppercase(),
                            color = SpColors.Slate400,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                            letterSpacing = 0.8.sp
                        )
                        Text(
                            text = "+ ${tr("newListBtn")}",
                            color = Color(0xFF818CF8),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.clickable {
                                onCloseDrawer()
                                vm.openDialog(ActiveDialog.ListEditor(null))
                            }
                        )
                    }
                }

                items(whLists, key = { it.id }) { list ->
                    val count = whItems.count { it.listId == list.id }
                    val highlighted = list.id in state.highlightedListIds
                    SidebarNavRow(
                        label = list.name,
                        icon = Icons.Rounded.Folder,
                        iconBg = SpColors.Slate800,
                        iconTint = SpColors.Slate300,
                        active = state.activeView == list.id,
                        badgeText = count.toString(),
                        badgeBg = SpColors.Slate700,
                        highlighted = highlighted,
                        onClick = {
                            vm.setActiveView(list.id)
                            onCloseDrawer()
                        }
                    )
                }
            }
        }

        HorizontalDivider(color = SpColors.Slate800)

        // Footer controls: Export, Import, Share, Language, Version
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (activeWh != null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    OutlinedButton(
                        onClick = { onCloseDrawer(); onExportJson() },
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, SpColors.Slate700),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(tr("exportJsonBtn"), color = SpColors.Slate200, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    OutlinedButton(
                        onClick = { onCloseDrawer(); onImportJson() },
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, SpColors.Slate700),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(tr("importJsonBtn"), color = SpColors.Slate200, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box {
                    Surface(
                        onClick = { langMenuExpanded = true },
                        shape = RoundedCornerShape(8.dp),
                        color = SpColors.Slate800,
                        border = BorderStroke(1.dp, SpColors.Slate700)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(Icons.Rounded.Language, null, tint = SpColors.Slate300, modifier = Modifier.size(15.dp))
                            Text(lang.label, color = Color.White, fontSize = 12.sp)
                        }
                    }
                    DropdownMenu(
                        expanded = langMenuExpanded,
                        onDismissRequest = { langMenuExpanded = false }
                    ) {
                        AppLanguage.entries.forEach { option ->
                            DropdownMenuItem(
                                text = { Text(option.label) },
                                onClick = {
                                    langMenuExpanded = false
                                    vm.setLanguage(option)
                                }
                            )
                        }
                    }
                }

                TextButton(onClick = onShareApp) {
                    Text(tr("shareAppUrl"), color = SpColors.Slate300, fontSize = 12.sp)
                }

                Text(
                    text = "v${AppConfig.APP_VERSION}",
                    color = SpColors.Slate500,
                    fontSize = 11.sp
                )
            }
        }
    }
}

@Composable
private fun SidebarSmallIconBtn(
    icon: ImageVector,
    tint: Color,
    contentDescription: String,
    onClick: () -> Unit
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(8.dp),
        color = SpColors.Slate800,
        border = BorderStroke(1.dp, SpColors.Slate700),
        modifier = Modifier.size(width = 38.dp, height = 34.dp)
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = contentDescription, tint = tint, modifier = Modifier.size(17.dp))
        }
    }
}

@Composable
private fun SidebarNavRow(
    label: String,
    icon: ImageVector,
    iconBg: Color,
    iconTint: Color,
    active: Boolean,
    badgeText: String,
    badgeBg: Color,
    highlighted: Boolean,
    onClick: () -> Unit
) {
    val bg = when {
        highlighted -> SpColors.Brand500.copy(alpha = 0.45f)
        active -> SpColors.Slate800
        else -> Color.Transparent
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(bg)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.weight(1f)
        ) {
            Box(
                modifier = Modifier
                    .size(26.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(iconBg),
                contentAlignment = Alignment.Center
            ) {
                Icon(icon, contentDescription = null, tint = iconTint, modifier = Modifier.size(15.dp))
            }
            Spacer(Modifier.width(10.dp))
            Text(
                text = label,
                color = if (active) Color.White else SpColors.Slate300,
                fontSize = 13.sp,
                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        Surface(shape = CircleShape, color = badgeBg) {
            Text(
                text = badgeText,
                color = Color.White,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
            )
        }
    }
}
