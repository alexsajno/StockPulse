package com.stockpulse.app.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.stockpulse.app.data.*
import com.stockpulse.app.ui.theme.SpColors
import com.stockpulse.app.viewmodel.MainUiState
import com.stockpulse.app.viewmodel.StockPulseViewModel

@Composable
fun SendToTodoDialog(
    state: MainUiState,
    vm: StockPulseViewModel
) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    fun fmt(key: String, params: Map<String, Any>) = I18n.format(lang, key, params)
    val wizard = state.todoWizard
    val context = LocalContext.current

    fun openExternalUrl(url: String) {
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    }

    Dialog(
        onDismissRequest = { vm.closeDialog() },
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = Color.White,
            modifier = Modifier
                .fillMaxWidth(0.95f)
                .heightIn(max = 680.dp)
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                // Header + Stepper
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 18.dp, vertical = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(tr("sendToTodoTitle"), fontWeight = FontWeight.Bold, fontSize = 17.sp, color = SpColors.Slate900)
                        IconButton(onClick = { vm.closeDialog() }, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Rounded.Close, contentDescription = tr("closeBtn"), tint = SpColors.Slate500)
                        }
                    }

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        StepPill(tr("todoStep1Label"), wizard.step == 1, wizard.step > 1)
                        Text("→", color = SpColors.Slate400, fontSize = 12.sp)
                        StepPill(tr("todoStep2Label"), wizard.step == 2, wizard.step > 2)
                        Text("→", color = SpColors.Slate400, fontSize = 12.sp)
                        StepPill(tr("todoStep3Label"), wizard.step == 3, false)
                    }
                }
                HorizontalDivider(color = SpColors.Slate200)

                // Body
                Box(
                    modifier = Modifier
                        .weight(1f, fill = false)
                        .fillMaxWidth()
                        .padding(16.dp)
                ) {
                    when (wizard.step) {
                        1 -> Step1SelectAlerts(state, vm)
                        2 -> Step2MatchTasks(state, vm) { url -> openExternalUrl(url) }
                        else -> Step3DoneSummary(state, vm)
                    }
                }

                HorizontalDivider(color = SpColors.Slate200)

                // Footer
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(SpColors.Slate50)
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    when (wizard.step) {
                        1 -> {
                            val alerts = TodoGraphClient.groupLowStockAlerts(state.items, state.warehouses, wizard.warehouseFilter)
                            val selCount = alerts.count { it.key in wizard.selectedKeys }
                            Text(
                                text = fmt("todoItemsSelectedCount", mapOf("selected" to selCount, "total" to alerts.size)),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = SpColors.Slate600
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(onClick = { vm.closeDialog() }, shape = RoundedCornerShape(10.dp)) {
                                    Text(tr("cancelBtn"), fontSize = 13.sp)
                                }
                                Button(
                                    onClick = vm::todoGoToStep2,
                                    enabled = selCount > 0,
                                    shape = RoundedCornerShape(10.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = SpColors.TodoBlue)
                                ) {
                                    Text(tr("todoNextBtn"), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                        2 -> {
                            OutlinedButton(onClick = vm::todoBackToStep1, shape = RoundedCornerShape(10.dp)) {
                                Text(tr("todoBackBtn"), fontSize = 13.sp)
                            }
                            Button(
                                onClick = vm::todoExecuteReopen,
                                enabled = !wizard.loadingTasks,
                                shape = RoundedCornerShape(10.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = SpColors.TodoBlue)
                            ) {
                                Text(tr("todoReopenBtn"), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                        else -> {
                            OutlinedButton(onClick = { vm.closeDialog() }, shape = RoundedCornerShape(10.dp)) {
                                Text(tr("closeBtn"), fontSize = 13.sp)
                            }
                            OutlinedButton(
                                onClick = { openExternalUrl(AppConfig.MicrosoftTodo.HOME_URL) },
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, SpColors.TodoBlueBorder),
                                colors = ButtonDefaults.outlinedButtonColors(
                                    containerColor = SpColors.TodoBlueLight,
                                    contentColor = SpColors.TodoBlue
                                )
                            ) {
                                Text(tr("todoOpenAppBtn"), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StepPill(label: String, active: Boolean, done: Boolean) {
    val bg = when {
        active -> SpColors.TodoBlue
        done -> SpColors.Emerald50
        else -> SpColors.Slate100
    }
    val fg = when {
        active -> Color.White
        done -> SpColors.Emerald700
        else -> SpColors.Slate500
    }
    Surface(shape = CircleShape, color = bg) {
        Text(
            text = label,
            color = fg,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
        )
    }
}

@Composable
private fun Step1SelectAlerts(state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    fun fmt(key: String, params: Map<String, Any>) = I18n.format(lang, key, params)
    val wizard = state.todoWizard
    val alerts = TodoGraphClient.groupLowStockAlerts(state.items, state.warehouses, wizard.warehouseFilter)
    var whMenu by remember { mutableStateOf(false) }
    val selectedWhName = if (wizard.warehouseFilter == "all") tr("todoAllWarehouses")
    else state.warehouses.firstOrNull { it.id == wizard.warehouseFilter }?.name ?: tr("todoAllWarehouses")

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(modifier = Modifier.weight(1f)) {
                Surface(
                    onClick = { whMenu = true },
                    shape = RoundedCornerShape(10.dp),
                    color = Color.White,
                    border = BorderStroke(1.dp, SpColors.Slate300),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(selectedWhName, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Icon(Icons.Rounded.ExpandMore, null, tint = SpColors.Slate400, modifier = Modifier.size(18.dp))
                    }
                }
                DropdownMenu(expanded = whMenu, onDismissRequest = { whMenu = false }) {
                    DropdownMenuItem(
                        text = { Text(tr("todoAllWarehouses")) },
                        onClick = { whMenu = false; vm.todoSetWarehouseFilter("all") }
                    )
                    state.warehouses.sortedBy { it.name.lowercase() }.forEach { wh ->
                        DropdownMenuItem(
                            text = { Text(wh.name) },
                            onClick = { whMenu = false; vm.todoSetWarehouseFilter(wh.id) }
                        )
                    }
                }
            }
            OutlinedButton(onClick = vm::todoSelectAll, shape = RoundedCornerShape(10.dp), contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)) {
                Text(tr("todoSelectAll"), fontSize = 11.sp)
            }
            OutlinedButton(onClick = vm::todoClearAll, shape = RoundedCornerShape(10.dp), contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)) {
                Text(tr("todoClearAll"), fontSize = 11.sp)
            }
        }

        if (alerts.isEmpty()) {
            Box(modifier = Modifier.fillMaxWidth().padding(vertical = 28.dp), contentAlignment = Alignment.Center) {
                Text(tr("todoNoAlertsInFilter"), fontSize = 13.sp, color = SpColors.Slate500)
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxWidth().heightIn(max = 360.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(alerts, key = { it.key }) { alert ->
                    val checked = alert.key in wizard.selectedKeys
                    val whCountLabel = if (alert.warehouseCount == 1) {
                        fmt("todoWarehouseCountOne", mapOf("count" to alert.warehouseCount))
                    } else {
                        fmt("todoWarehouseCountMany", mapOf("count" to alert.warehouseCount))
                    }
                    val line = fmt(
                        "todoAlertLine",
                        mapOf(
                            "name" to alert.name,
                            "qty" to IdUtils.formatQty(alert.totalQty),
                            "unit" to I18n.unitLabel(lang, alert.unit),
                            "min" to IdUtils.formatQty(alert.totalMin)
                        )
                    )
                    Surface(
                        onClick = { vm.todoToggleSelection(alert.key) },
                        shape = RoundedCornerShape(12.dp),
                        color = Color.White,
                        border = BorderStroke(1.dp, SpColors.Slate200),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Checkbox(
                                checked = checked,
                                onCheckedChange = { vm.todoToggleSelection(alert.key) }
                            )
                            Column(modifier = Modifier.weight(1f), horizontalAlignment = Alignment.Start) {
                                Text(line, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = SpColors.Slate900)
                                Text(whCountLabel, fontSize = 11.sp, color = SpColors.Slate500)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Step2MatchTasks(
    state: MainUiState,
    vm: StockPulseViewModel,
    onOpenUrl: (String) -> Unit
) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    fun fmt(key: String, params: Map<String, Any>) = I18n.format(lang, key, params)
    val wizard = state.todoWizard
    var listMenu by remember { mutableStateOf(false) }
    val selectedListName = if (wizard.listFilter == "all") tr("todoAllLists")
    else wizard.lists.firstOrNull { it.id == wizard.listFilter }?.displayName ?: tr("todoAllLists")
    val pool = if (wizard.listFilter == "all") wizard.tasks else wizard.tasks.filter { it.listId == wizard.listFilter }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(modifier = Modifier.weight(1f)) {
                Surface(
                    onClick = { if (!wizard.loadingTasks) listMenu = true },
                    shape = RoundedCornerShape(10.dp),
                    color = Color.White,
                    border = BorderStroke(1.dp, SpColors.Slate300),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(selectedListName, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Icon(Icons.Rounded.ExpandMore, null, tint = SpColors.Slate400, modifier = Modifier.size(18.dp))
                    }
                }
                DropdownMenu(expanded = listMenu, onDismissRequest = { listMenu = false }) {
                    DropdownMenuItem(
                        text = { Text(tr("todoAllLists")) },
                        onClick = { listMenu = false; vm.todoSetListFilter("all") }
                    )
                    wizard.lists.forEach { list ->
                        DropdownMenuItem(
                            text = { Text(list.displayName) },
                            onClick = { listMenu = false; vm.todoSetListFilter(list.id) }
                        )
                    }
                }
            }
            OutlinedButton(
                onClick = { vm.todoLoadTasks(preserveExisting = true) },
                enabled = !wizard.loadingTasks,
                shape = RoundedCornerShape(10.dp)
            ) {
                Text(tr("todoRefreshBtn"), fontSize = 12.sp)
            }
        }

        when {
            wizard.loadingTasks -> {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 36.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    CircularProgressIndicator(color = SpColors.TodoBlue)
                    Text(tr("todoLoadingTasks"), fontSize = 13.sp, color = SpColors.Slate600)
                }
            }
            wizard.loadError != null -> {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = SpColors.Rose50,
                    border = BorderStroke(1.dp, SpColors.Rose200),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = fmt("todoLoadTasksError", mapOf("error" to wizard.loadError)),
                        color = SpColors.Rose700,
                        fontSize = 13.sp,
                        modifier = Modifier.padding(14.dp)
                    )
                }
            }
            else -> {
                LazyColumn(
                    modifier = Modifier.fillMaxWidth().heightIn(max = 360.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    items(wizard.selectedItems, key = { it.key }) { item ->
                        val match = wizard.matches[item.key] ?: TodoMatchState()
                        val whCountLabel = if (item.warehouseCount == 1) {
                            fmt("todoWarehouseCountOne", mapOf("count" to item.warehouseCount))
                        } else {
                            fmt("todoWarehouseCountMany", mapOf("count" to item.warehouseCount))
                        }
                        val line = fmt(
                            "todoAlertLine",
                            mapOf(
                                "name" to item.name,
                                "qty" to IdUtils.formatQty(item.totalQty),
                                "unit" to I18n.unitLabel(lang, item.unit),
                                "min" to IdUtils.formatQty(item.totalMin)
                            )
                        )
                        var expanded by remember(item.key) { mutableStateOf(false) }
                        val q = match.query.trim().lowercase()
                        val candidates = remember(pool, q) {
                            if (q.isEmpty()) pool else pool.filter { it.title.lowercase().contains(q) }
                        }

                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = Color.White,
                            border = BorderStroke(1.dp, SpColors.Slate200),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Column(horizontalAlignment = Alignment.Start) {
                                    Text(line, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = SpColors.Slate900)
                                    Text(whCountLabel, fontSize = 11.sp, color = SpColors.Slate500)
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Box(modifier = Modifier.weight(1f)) {
                                        OutlinedTextField(
                                            value = match.query,
                                            onValueChange = {
                                                vm.todoUpdateQuery(item.key, it)
                                                expanded = true
                                            },
                                            placeholder = { Text(tr("todoSearchTaskPlaceholder"), fontSize = 12.sp) },
                                            trailingIcon = {
                                                if (match.taskId != null || match.query.isNotEmpty()) {
                                                    IconButton(onClick = {
                                                        vm.todoClearTask(item.key)
                                                        expanded = false
                                                    }) {
                                                        Icon(Icons.Rounded.Close, contentDescription = tr("todoClearTaskAria"), modifier = Modifier.size(16.dp))
                                                    }
                                                }
                                            },
                                            singleLine = true,
                                            shape = RoundedCornerShape(10.dp),
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        DropdownMenu(
                                            expanded = expanded && candidates.isNotEmpty(),
                                            onDismissRequest = { expanded = false },
                                            modifier = Modifier.heightIn(max = 200.dp)
                                        ) {
                                            candidates.take(25).forEach { task ->
                                                DropdownMenuItem(
                                                    text = { Text(task.title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                                    onClick = {
                                                        vm.todoSelectTask(item.key, task)
                                                        expanded = false
                                                    }
                                                )
                                            }
                                        }
                                    }

                                    if (match.taskId != null) {
                                        OutlinedButton(
                                            onClick = { onOpenUrl("https://to-do.live.com/tasks/id/${Uri.encode(match.taskId)}/details") },
                                            shape = RoundedCornerShape(10.dp),
                                            border = BorderStroke(1.dp, SpColors.TodoBlueBorder),
                                            colors = ButtonDefaults.outlinedButtonColors(
                                                containerColor = SpColors.TodoBlueLight,
                                                contentColor = SpColors.TodoBlue
                                            ),
                                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp)
                                        ) {
                                            Text(tr("todoOpenInTodoBtn"), fontSize = 11.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Step3DoneSummary(state: MainUiState, vm: StockPulseViewModel) {
    val lang = state.language
    fun tr(key: String) = I18n.t(lang, key)
    fun fmt(key: String, params: Map<String, Any>) = I18n.format(lang, key, params)
    val wizard = state.todoWizard

    if (wizard.reopening) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(vertical = 36.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            CircularProgressIndicator(color = SpColors.TodoBlue)
            Text(tr("todoReopeningProgress"), fontSize = 14.sp, color = SpColors.Slate700)
        }
        return
    }

    val summary = if (wizard.reopenedCount == 1) {
        fmt("todoReopenedSummaryOne", mapOf("count" to wizard.reopenedCount))
    } else {
        fmt("todoReopenedSummaryMany", mapOf("count" to wizard.reopenedCount))
    }

    Column(
        modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Box(
            modifier = Modifier
                .size(48.dp)
                .clip(CircleShape)
                .background(Color(0xFFD1FAE5)),
            contentAlignment = Alignment.Center
        ) {
            Icon(Icons.Rounded.Check, null, tint = SpColors.Emerald700, modifier = Modifier.size(28.dp))
        }
        Text(summary, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = SpColors.Slate900)

        if (wizard.failedItems.isNotEmpty()) {
            Spacer(Modifier.height(6.dp))
            wizard.failedItems.forEach { fail ->
                val retrying = fail.key in wizard.retryingKeys
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = SpColors.Rose50,
                    border = BorderStroke(1.dp, SpColors.Rose200),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(fail.title.ifBlank { fail.name }, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = Color(0xFF881337))
                            Text(fail.error, fontSize = 11.sp, color = SpColors.Rose700)
                        }
                        Spacer(Modifier.width(8.dp))
                        OutlinedButton(
                            onClick = { vm.todoRetryFailed(fail) },
                            enabled = !retrying,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, SpColors.Rose300),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                        ) {
                            Text(tr("todoRetryBtn"), color = SpColors.Rose700, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }
    }
}
