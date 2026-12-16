# StockPulse — Family & Home Inventory Manager

StockPulse is a multi-language (LTR & RTL) family and home inventory web application built with a cloud-first Firestore architecture, Firebase Authentication, real-time cross-device sync highlights, offline queuing, JSON backup/restore, and PWA support.

## Core Capabilities

- **Authentication, Real-Time Sync & Offline Queue:** Sign in with Google or Email & Password (including password reset, reauthentication, and account deletion). Warehouses, lists, items, shelving locations, and global custom fields sync with Firestore via real-time `onSnapshot` listeners (`memoryLocalCache()`), live connection monitoring (`verifyServerConnection()`), and an offline operation queue (`uiState.pendingOfflineOps`). When signed in and offline, the workspace remains accessible with local state updates and queued operation count indicators, while remote changes trigger `.sync-blink` highlights on items and parent lists with a 5-second local-mutation suppression window (`markLocalMutation()`).
- **Multi-Warehouse & List Organization:** Switch between warehouses, create or rename warehouses via modal with case-insensitive duplicate checks, delete warehouses (owner-only), leave shared warehouses, remove shared members (owner-only), and organize items into custom inventory lists sorted alphabetically.
- **Sharing & Invite Links:** Share warehouses via shareable invite URLs (`?join=<warehouseId>&key=<accessKey>`) or invite codes (`warehouseId::accessKey`), regenerate access keys (owner-only), and join automatically when opening an invite link.
- **Smart Views, Filtering & Sorting:** View **Low-Stock Alerts** (`quantity <= minQuantity`), **All Items**, or individual lists. Filter by search text (including custom field values), shelving location, and stock status, and sort items by name (A–Z / Z–A), low-stock alerts first, shelving, or recent updates.
- **Shelving Management:** Maintain shelving presets per warehouse with draft editing, item counts per shelf, deletion guards (preventing deletion of the last shelf or shelves holding items), automatic item location updates when renaming shelves, and sorting by name or item count.
- **Global Custom Fields (Schema Admins):** Schema administrators (`meta/schemaAdmins`, tracked via `state.isSchemaAdmin`) define application-wide custom fields (`text`, `number`, `date`, `datetime`, `boolean`) with optional `mandatory` enforcement. The **Fields** button is shown only when a warehouse is selected and `state.isSchemaAdmin` is `true`, and unauthorized access attempts display a toast notification. Includes duplicate-name protection, backfill/cleanup of item `customValues` on save, and warning badges on cards for missing mandatory fields.
- **Quantity Adjustments, Duplication & Transfers:** Increment/decrement quantities with unit-aware steps (`0.5` for `kg`/`L`/`lb`, `50` for `g`/`ml`/`oz`, `1` otherwise), duplicate items, move items across lists/warehouses/shelving via modal or drag-and-drop to sidebar lists, delete items with a 5-second Undo toast, and copy restock, list, or single-item text summaries.
- **Photos & JSON Backups:** Attach photos (compressed to WebP up to 640px and capped at `MAX_PHOTO_DATA_URL_LENGTH`) with a lightbox viewer, and export/import full warehouse JSON backups (`showOpenFilePicker` with file input fallback).

## Project Structure

- `index.html` — Application shell, sidebar, header, toolbar, fresh-start screen, offline indicator elements, modals, and toast container.
- `css/styles.css` — Global reset, scrollbar styling, unified LTR/RTL `<select>` chevron styling, swipe/drag card states, sync blink highlight animation, pulse animation, and modal backdrop.
- `js/app.js` — Application bootstrap, global `window` handler bindings, service worker registration, and event listeners.
- `js/config.js` — Embedded Firebase configuration (`EMBEDDED_FIREBASE_CONFIG`), `GLOBAL_SCHEMA_ID`, and `MAX_PHOTO_DATA_URL_LENGTH`.
- `js/state.js` — Reactive `state` and `uiState` stores, offline queue helpers (`enqueueOfflineOp`, `getOfflineQueueCount`, `pruneQueueForWarehouseDelete`), local mutation tracking (`markLocalMutation`), snapshot diff highlighting (`syncItemDiffHighlights`, `syncListDiffHighlights`), HTML escaping, invite URL/code helpers, and warehouse/location helpers.
- `js/i18n.js` — Multi-language dictionary (`en`, `he` RTL, `es`, `fr`, `ru`), `t()`, `formatText()`, `getLocalizedAuthError()`, and `applyTranslations()`.
- `js/render.js` — DOM rendering functions (`renderAll`, `renderWarehouseSelector`, `renderSidebarLists`, `renderHeaderInfo`, `renderLocationFilterDropdown`, `renderItems`, `renderShelvingManager`, `renderCustomFieldsManager`, `populateShelvingSelect`), auth/warehouse/DB connection UI states, warehouse-and-admin **Fields** button visibility, modals, and toasts.
- `js/actions.js` — User workflows, form submissions, draft state lifecycles (`shelvingDraft`, `customFieldsDraft`), schema-admin guards and toasts, validation rules, clipboard/JSON export/import, and persistence/sync orchestration.
- `js/db.js` — Firestore CRUD operations (`saveWarehouseDoc`, `updateWarehouseFields`, `deleteWarehouseWithData`, `saveSubcollectionDoc`, `deleteSubcollectionDoc`, `saveGlobalFieldsSchema`) with online/auth guards (`assertDbReady`) and `undefined` stripping.
- `js/firebase-sync.js` — Firebase Auth & Firestore real-time `onSnapshot` listeners (`attachUserCloudSync`, `attachActiveWarehouseSubcollections`), connection health checks (`verifyServerConnection`), invite join/leave/member-removal flows, and account deletion (`deleteUserAccountFromCloud`).
- `sw.js` — Service worker caching app shell assets (`CACHE_NAME = 'stockpulse-v1'`) and serving cached/network fallback responses.
<<<<<<< HEAD
- `manifest.webmanifest` & `icons/` — PWA manifest and full-bleed `#4f46e5` icon assets (`icon-*.png`, `icon-192-maskable.png`, `icon-512-maskable.png`, `icon.svg`).
=======
- `manifest.webmanifest` & `icons/` — PWA manifest and full-bleed `#4f46e5` icon assets (`icon-*.png`, `icon-192-maskable.png`, `icon-512-maskable.png`, `icon.svg`).
- `scripts/backup-firestore.mjs`, `scripts/backup-config.json`, `scripts/package.json`, `.github/workflows/daily-backup.yml` — Automated daily Firestore full database backup workflow with `backup_interval` and `max_capacity` guards.

## Automated Daily Database Backup (GitHub Actions)

The workflow in `.github/workflows/daily-backup.yml` runs daily (`02:00 UTC`) and can also be triggered manually via **workflow_dispatch**. It exports all Firestore root collections and nested subcollections (including `meta`, `warehouses`, `lists`, `items`, and `locations`) to `backups/stockpulse-backup-YYYY-MM-DD.json` and commits the snapshot back to the repository.

### Setup
1. In **Firebase Console → Project Settings → Service accounts**, generate a new private key JSON file.
2. In your GitHub repository **Settings → Secrets and variables → Actions**, create a repository secret named `FIREBASE_SERVICE_ACCOUNT` containing the full JSON contents of that key.

### Configuration (`scripts/backup-config.json`)
- `backup_interval_hours` (default: `24`) — Minimum hours between backups (compared against `backups/backup-meta.json`). Set to `0` to disable interval skipping.
- `interval_grace_minutes` (default: `45`) — Tolerance window for `>= 12h` intervals so minor GitHub Actions cron jitter does not skip a daily run.
- `max_capacity_mb` (default: `900`) — Maximum allowed serialized database size in MiB. If the database reaches or exceeds this threshold, the backup is skipped without writing or committing files.
- `backups_dir` (default: `"backups"`) — Target directory where backup JSON files and `backup-meta.json` are stored.
>>>>>>> origin/main
