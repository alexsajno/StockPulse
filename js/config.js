export const EMBEDDED_FIREBASE_CONFIG = {
  apiKey: "AIzaSyCsxg9X2RwiaAcMydV0EcfyDpKWyy9UjBg",
  authDomain: "stockpulse-d76da.firebaseapp.com",
  projectId: "stockpulse-d76da",
  storageBucket: "stockpulse-d76da.firebasestorage.app",
  messagingSenderId: "270900878295",
  appId: "1:270900878295:web:d794be4ed6b38a9dfb4992"
};

export const APP_VERSION = '1.0.6';
export const GLOBAL_SCHEMA_ID = 'app_global_fields';
export const MAX_PHOTO_DATA_URL_LENGTH = 350000; // ~260 KB binary safety cap well below Firestore 1 MiB doc limit

// Microsoft Entra ID (Azure AD) SPA app registration config for stateless Microsoft To Do integration.
// Set clientId to your Azure App Registration's Application (client) ID (SPA platform, redirect URI = app origin/path).
export const MICROSOFT_TODO_CONFIG = {
  clientId: '2af7cf9a-6f9a-41fe-aef4-60b69d7d2102',
  tenant: 'common',
  scopes: ['Tasks.ReadWrite']
};