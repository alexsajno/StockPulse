package com.stockpulse.app

import android.app.Application
import com.stockpulse.app.data.FirebaseRepository
import com.stockpulse.app.data.OfflineStore
import com.stockpulse.app.data.TodoGraphClient

class StockPulseApplication : Application() {
    lateinit var offlineStore: OfflineStore
        private set
    lateinit var firebaseRepo: FirebaseRepository
        private set
    lateinit var todoClient: TodoGraphClient
        private set

    override fun onCreate() {
        super.onCreate()
        offlineStore = OfflineStore(this)
        firebaseRepo = FirebaseRepository(this)
        todoClient = TodoGraphClient()
    }
}
