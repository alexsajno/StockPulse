package com.stockpulse.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import com.stockpulse.app.ui.StockPulseApp
import com.stockpulse.app.ui.theme.StockPulseTheme
import com.stockpulse.app.viewmodel.StockPulseViewModel

class MainActivity : ComponentActivity() {
    private val vm: StockPulseViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        intent?.data?.let { vm.handleIncomingUri(it) }

        setContent {
            StockPulseTheme {
                StockPulseApp(vm)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.data?.let { vm.handleIncomingUri(it) }
    }
}
