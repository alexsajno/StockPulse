package com.stockpulse.app.ui

import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.stockpulse.app.data.AppConfig
import com.stockpulse.app.data.I18n
import com.stockpulse.app.ui.theme.SpColors
import com.stockpulse.app.viewmodel.ActiveDialog
import com.stockpulse.app.viewmodel.StockPulseViewModel
import kotlinx.coroutines.launch

@Composable
fun StockPulseApp(vm: StockPulseViewModel) {
    val state by vm.uiState.collectAsStateWithLifecycle()
    val layoutDir = if (state.language.isRtl) LayoutDirection.Rtl else LayoutDirection.Ltr
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val drawerState = rememberDrawerState(DrawerValue.Closed)

    val exportLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/json")
    ) { uri ->
        if (uri != null) {
            val json = vm.buildActiveWarehouseExportJson() ?: return@rememberLauncherForActivityResult
            runCatching {
                context.contentResolver.openOutputStream(uri)?.use { it.write(json.toByteArray(Charsets.UTF_8)) }
                vm.showToast(I18n.t(state.language, "exportSuccessMsg"), "success")
            }.onFailure {
                vm.showToast(it.message ?: "Export failed", "error")
            }
        }
    }

    val importLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            runCatching {
                val text = context.contentResolver.openInputStream(uri)?.use { it.bufferedReader().readText() }.orEmpty()
                if (text.isNotBlank()) vm.importJsonIntoActiveWarehouse(text)
            }.onFailure {
                vm.showToast(it.message ?: "Import failed", "error")
            }
        }
    }

    CompositionLocalProvider(LocalLayoutDirection provides layoutDir) {
        Box(modifier = Modifier.fillMaxSize().background(SpColors.Slate50)) {
            when {
                !state.isBootSettled -> {
                    Column(
                        modifier = Modifier.fillMaxSize(),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        CircularProgressIndicator(color = SpColors.Brand600)
                        Spacer(Modifier.height(12.dp))
                        Text(
                            text = I18n.t(state.language, "loadingApp"),
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 14.sp,
                            color = SpColors.Slate700
                        )
                    }
                }

                state.currentUser == null -> {
                    Box(
                        modifier = Modifier.fillMaxSize().padding(24.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Surface(
                            shape = RoundedCornerShape(24.dp),
                            color = Color.White,
                            border = BorderStroke(1.dp, SpColors.Slate200),
                            shadowElevation = 4.dp,
                            modifier = Modifier.fillMaxWidth().widthIn(max = 400.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(28.dp),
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
                                    Icon(
                                        imageVector = Icons.Rounded.Lock,
                                        contentDescription = null,
                                        tint = SpColors.Brand600,
                                        modifier = Modifier.size(28.dp)
                                    )
                                }
                                Text(
                                    text = I18n.t(state.language, "signInHeroTitle"),
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 20.sp,
                                    color = SpColors.Slate900,
                                    textAlign = TextAlign.Center
                                )
                                Text(
                                    text = I18n.t(state.language, "signInHeroSubtitle"),
                                    fontSize = 13.sp,
                                    color = SpColors.Slate500,
                                    textAlign = TextAlign.Center
                                )
                                Spacer(Modifier.height(4.dp))
                                Button(
                                    onClick = { vm.openDialog(ActiveDialog.Account) },
                                    shape = RoundedCornerShape(12.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = SpColors.Brand600),
                                    modifier = Modifier.fillMaxWidth().height(46.dp)
                                ) {
                                    Text(
                                        text = I18n.t(state.language, "loginBtn"),
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 14.sp
                                    )
                                }
                            }
                        }
                    }
                }

                else -> {
                    ModalNavigationDrawer(
                        drawerState = drawerState,
                        drawerContent = {
                            SidebarContent(
                                state = state,
                                vm = vm,
                                onCloseDrawer = { scope.launch { drawerState.close() } },
                                onExportJson = {
                                    val whName = state.activeWarehouse?.name?.replace(Regex("[^a-zA-Z0-9_-]"), "_") ?: "warehouse"
                                    exportLauncher.launch("stockpulse-$whName.json")
                                },
                                onImportJson = {
                                    importLauncher.launch(arrayOf("application/json", "*/*"))
                                },
                                onShareApp = {
                                    val intent = Intent(Intent.ACTION_SEND).apply {
                                        type = "text/plain"
                                        putExtra(Intent.EXTRA_TEXT, AppConfig.SHARE_BASE_URL)
                                    }
                                    context.startActivity(Intent.createChooser(intent, "StockPulse"))
                                }
                            )
                        }
                    ) {
                        MainWorkspace(
                            state = state,
                            vm = vm,
                            onOpenDrawer = { scope.launch { drawerState.open() } }
                        )
                    }
                }
            }

            // Active Modal Host
            ActiveModalHost(state, vm)

            // Toast / Undo Snackbar Overlay
            state.toast?.let { toast ->
                val bg = when (toast.type) {
                    "success" -> SpColors.Emerald700
                    "error" -> SpColors.Rose700
                    else -> SpColors.Slate900
                }
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .navigationBarsPadding()
                        .padding(16.dp)
                        .fillMaxWidth(),
                    contentAlignment = Alignment.Center
                ) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = bg,
                        shadowElevation = 6.dp
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Text(
                                text = toast.message,
                                color = Color.White,
                                fontSize = 13.sp,
                                modifier = Modifier.weight(1f, fill = false)
                            )
                            if (toast.actionLabel != null && toast.onAction != null) {
                                TextButton(
                                    onClick = {
                                        val action = toast.onAction
                                        vm.dismissToast()
                                        action.invoke()
                                    }
                                ) {
                                    Text(toast.actionLabel, color = SpColors.Emerald300, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
