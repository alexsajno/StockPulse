# StockPulse — AI Context & Architecture Specification

## 1. App Goal & Domain Model
StockPulse is a multi-language (LTR & RTL) family and home inventory manager backed by Firebase Authentication and Cloud Firestore with real-time synchronization, offline operation queuing, and JSON warehouse import/export.

- **Warehouse (`state.warehouses`, `state.activeWarehouseId`):** Top-level container stored in Firestore `warehouses/{whId}` with `name`, `accessKey`, `ownerUid`, `memberUids`, `memberEmails`, `cloudSynced`, and `updatedAt`. Sorted by name (`localeCompare` with `sensitivity: 'base'`). Supports create (via modal), rename (owner-only), delete (owner-only), leave (non-owner member), member removal (owner-only), and invite sharing via URL (`?join=<whId>&key=<accessKey>`) or `warehouseId::accessKey`.
- **Inventory List (`state.lists`):** Scoped to a `warehouseId` and stored in `warehouses/{whId}/lists/{listId}` (`name`, `updatedAt`). Displayed sorted alphabetically by `name` in the sidebar and item list selector. Supports create, rename, delete, and drag-and-drop item assignment.
- **Shelving / Location (`state.locations`, `getSortedWarehouseLocations`, `uiState.shelvingDraft`):** Scoped to a `warehouseId` and stored in `warehouses/{whId}/locations/{locId}` (`name`). Managed via draft buffer (`uiState.shelvingDraft`) with sorting (`nameAsc`, `nameDesc`, `countAsc`, `countDesc`) persisted in `sp_shelf_sort`.
- **Item (`state.items`):** Scoped to `warehouseId` and `listId` and stored in `warehouses/{whId}/items/{itemId}`; has `name`, `description`, `quantity`, `unit` (`pcs`, `kg`, `g`, `L`, `ml`, `oz`, `lb`, `pack`, `box`, `bottle`, `can`, `jar`, `bag`, `roll`), `minQuantity`, `location`, `photo` (WebP data URL up to `MAX_PHOTO_DATA_URL_LENGTH` = `350000`), `customValues` (`Record<fieldId, value>`), and `updatedAt`.
- **Global Custom Fields (`state.globalFields`, `meta/globalFields`, `GLOBAL_SCHEMA_ID`):** Application-level field definitions (`id`, `name`, `type`, `mandatory`) synced from Firestore `meta/globalFields` and editable only when `state.isSchemaAdmin` is `true` (determined from `meta/schemaAdmins.adminEmails`). Supported types: `text`, `number`, `date`, `datetime`, `boolean`. The **Fields** header button (`#manageFieldsBtn`) is shown only when a warehouse is active and `state.isSchemaAdmin` is `true`.

## 2. Separation of Concerns
Follow strict module boundaries when proposing or writing code:

1. **`index.html` (Declarative Markup & Modals):**
  - Holds static layout, `data-i18n` / `data-i18n-placeholder` / `data-i18n-title` attributes, form controls, `#freshStartScreen`, `#dbOfflineOverlay`, modals (`#itemModal`, `#moveModal`, `#listModal`, `#shelvingModal`, `#fieldsModal`, `#warehouseModal`, `#joinWarehouseModal`, `#cloudModal`, `#lightboxModal`, `#warehouseNameModal`, `#deleteAccountModal`), and `#toastContainer`.
  - Avoid embedding complex business logic or raw dynamic HTML templates in `index.html`.
  - Ensure flex rows with dynamic/localized text use `flex-wrap` / `min-w-0` / `shrink-0` so translated labels (such as Spanish `"Añadir"`) never overflow modal bounds.
2. **`css/styles.css` (Visual Styling, LTR/RTL & Motion):**
  - Owns base typography (`Inter`, `Heebo`), scrollbars, unified `<select>` custom chevron and `padding-inline-end: 2.25rem !important` with `html[dir="rtl"]` flip, swipe/drag classes (`.swipe-wrapper`, `.swipe-bg`, `.swipe-card`, `.dragging-item`, `.drop-target-list`), `.sync-blink` highlight animation, `.alert-pulse`, and `.modal-backdrop`.
  - Keep visual layout rules in CSS rather than scattering one-off overrides across JS or inline `<style>` tags.
3. **`js/render.js` (View Rendering, UI Lock State & DOM Interaction):**
  - Reads `state`, `uiState`, `t()`, `formatText()`, and `escapeHtml()` to render views (`renderAll`, `renderWarehouseSelector`, `renderSidebarLists`, `renderHeaderInfo`, `renderLocationFilterDropdown`, `renderItems`, `renderShelvingManager`, `renderCustomFieldsManager`, `populateShelvingSelect`, `renderFreshStartState`) and update connection/auth/warehouse UI (`updateDbConnectionUI`, `syncInteractiveControlsDisabledState`, `syncWarehouseHeaderButtonsVisibility`, `updateAuthUI`, `updateWarehouseBadgeUI`, `openModal`, `closeModal`, `toggleSidebar`, `showToast`).
  - Controls `#manageFieldsBtn` visibility via `canShowGlobalFields()` (`hasActiveWarehouse() && Boolean(state.isSchemaAdmin)`).
  - Always escape user-supplied strings with `escapeHtml(...)` when interpolating into HTML strings.
  - Always localize UI badges and labels via `t(...)` (including custom field types in `renderCustomFieldsManager`) rather than hardcoding English strings.
4. **`js/actions.js` (Workflows, Validation & State Mutations):**
  - Handles modal open/close/draft lifecycles, auth/online guards (`requireSignedIn`, `requireOnlineAndSignedIn`), schema-admin guards (`state.isSchemaAdmin` with `schemaAdminOnlyError` toast in `openFieldsModal` and `saveCustomFieldsChanges`), input validation, local state updates (`upsertLocalItem`, `removeLocalItem`, `upsertLocalList`, `removeLocalList`), Firestore persistence (`db.js`), and cloud/sync helpers (`firebase-sync.js`).
  - Uses draft buffers (`uiState.shelvingDraft` and `customFieldsDraft`) so edits only commit and sync when saved.
5. **`js/i18n.js` (Localization & Directionality):**
  - Provides translations across `en`, `he` (RTL, `dir="rtl"`), `es`, `fr`, and `ru`, plus `t(key)`, `formatText(key, params)`, `getLocalizedAuthError(err, mode)`, and `applyTranslations()`.
  - Any new user-facing string, error toast, badge, or placeholder must have keys across supported languages.
6. **`js/state.js`, `js/db.js`, `js/firebase-sync.js`, `js/config.js`, `js/app.js`:**
  - `js/state.js`: Holds `state` and `uiState`, offline queue management (`uiState.pendingOfflineOps`, `enqueueOfflineOp`, `getOfflineQueueCount`, `pruneQueueForWarehouseDelete`, `clearOfflineQueue`), local mutation suppression (`markLocalMutation`), snapshot diff highlight tracking (`syncItemDiffHighlights`, `syncListDiffHighlights`, `applyActiveSyncHighlightsToDom`, `clearDiffTracking`), `uid`, `generateAccessKey`, `escapeHtml`, `getActiveWarehouse`, `isWarehouseOwner`, `buildWarehouseShareUrl`, `parseInviteInput`, URL `?join=&key=` extraction/clearing, `getSortedWarehouseLocations`, `ensureValidActiveView`, and `resetAppDataState`.
  - `js/db.js`: Provides Firestore write/delete helpers (`saveWarehouseDoc`, `updateWarehouseFields`, `deleteWarehouseWithData`, `saveSubcollectionDoc`, `deleteSubcollectionDoc`, `saveGlobalFieldsSchema`), stripping `undefined` properties and queuing or forwarding network errors via `handleDbConnectionFailure`.
  - `js/firebase-sync.js`: Initializes Firebase Auth and Firestore (`memoryLocalCache()`), monitors connectivity (`verifyServerConnection` against `meta/schemaAdmins`, `online`/`offline` events, health checks), flushes queued offline operations on reconnect, manages `onSnapshot` listeners (`globalListeners` and `warehouseListeners`), triggers remote change highlights, handles invite join/leave/member removal, and deletes accounts (`deleteUserAccountFromCloud`) with reauthentication support.
  - `js/config.js`: Holds `EMBEDDED_FIREBASE_CONFIG`, `GLOBAL_SCHEMA_ID`, and `MAX_PHOTO_DATA_URL_LENGTH`.
  - `js/app.js`: Binds global handlers onto `window`, registers `./sw.js`, sets the sidebar drag-move callback (`setMoveItemToSameListCallback`), and runs `bootstrap()`.

## 3. Validations & Invariants
- **Auth, Offline Queue & UI Lock Guard:**
  - Signed-out users have workspace and sidebar controls locked (`ui-locked` via `syncInteractiveControlsDisabledState()`), while sign-in and language controls remain enabled.
  - When signed in and offline (`!(state.isDbOnline && navigator.onLine)`), `#dbOfflineOverlay` remains hidden and the main workspace stays usable: standard inventory/warehouse mutations update local state, call `renderAll()`, and enqueue operations into `uiState.pendingOfflineOps` (with coalescing per entity key and cleanup on delete via `pruneQueueForWarehouseDelete`), while destructive account actions (`signOutFirebase`, `deleteCurrentAccount`) are disabled until online.
- **Remote Change Highlight Suppression:**
  - Local mutations call `markLocalMutation(id)` with a 5-second TTL (`LOCAL_MUTATION_TTL_MS = 5000`) so the originating client does not self-highlight its own changes during snapshot echo, while remote updates trigger `.sync-blink` highlights (`HIGHLIGHT_DURATION_MS = 2150`) on affected items and parent lists.
- **Warehouse & Member Rules:**
  - Warehouse creation and renaming check for trimmed, case-insensitive name duplicates among `state.warehouses`.
  - Only the warehouse owner (`isWarehouseOwner(wh)`) can rename, regenerate the access key, delete the warehouse, remove members, or overwrite an existing warehouse on import. Non-owners can leave a shared warehouse (`leaveSharedWarehouse`).
- **Global Custom Fields Access & Schema Sync:**
  - `#manageFieldsBtn` is displayed only when `hasActiveWarehouse() && Boolean(state.isSchemaAdmin)`.
  - `openFieldsModal()` requires a signed-in user, an active warehouse, and `state.isSchemaAdmin === true`; if `state.isSchemaAdmin` is false, it blocks access and shows `showToast(t('schemaAdminOnlyError'), 'error')`.
  - Trim field names (`name.trim()`), ignore empty input on quick-add (`if (!name) return;`), and block empty names on save with `emptyFieldNameError` toast.
  - Enforce **case-insensitive uniqueness** (`name.trim().toLowerCase()`) both when adding to `customFieldsDraft` and when validating before saving `saveCustomFieldsChanges()`. On duplicate, show `duplicateFieldError` toast (`error`) and focus/select `#newFieldName`.
  - Strip temporary draft flags (`isDraftNew`) before persisting `nextFields` to `meta/globalFields`.
  - On `saveCustomFieldsChanges()`, remove deleted field IDs from item `customValues`, default new `boolean` fields to `false` on items, and show `mandatoryFieldBackfillNotice` when a new non-boolean mandatory field is added while items exist.
- **Low-Stock Alert Rule:**
  - An item is low-stock when `Number(item.quantity) <= Number(item.minQuantity)`.
- **Unit Step Increments:**
  - `kg`, `L`, `lb` -> step `0.5`
  - `g`, `ml`, `oz` -> step `50`
  - All other units (including `pcs`) -> step `1`
- **Shelving & List Structural Guards:**
  - In shelving manager, deleting a shelf is blocked if it is the last shelf (`draftWithCounts.length <= 1`) or if items reference it (`count > 0`). Renaming a shelf updates `item.location` on matching items in that warehouse on save.
- **Mandatory Custom Fields on Cards:**
  - Non-boolean custom fields marked `mandatory` that are empty/undefined/null on an item render a clickable warning chip (`missingFieldBadge`) opening that item in `#itemModal`.

## 4. Reference Code Snapshots (From Latest Shared Files)

### `css/styles.css`
```css
* {
  box-sizing: border-box;
  -webkit-tap-highlight-color: transparent;
}

body {
  font-family: 'Inter', 'Heebo', system-ui, sans-serif;
  background-color: #f8fafc;
  color: #0f172a;
}

::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

::-webkit-scrollbar-track {
  background: transparent;
}

::-webkit-scrollbar-thumb {
  background: #cbd5e1;
  border-radius: 9999px;
}

::-webkit-scrollbar-thumb:hover {
  background: #94a3b8;
}

/* Unified dropdown arrow & spacing for ALL comboboxes (LTR & RTL) */
select {
  appearance: none;
  -webkit-appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='[http://www.w3.org/2000/svg](http://www.w3.org/2000/svg)' fill='none' viewBox='0 0 24 24' stroke='%2394a3b8' stroke-width='2.2'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' d='M19 9l-7 7-7-7'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-size: 1rem 1rem;
  background-position: right 0.7rem center;
  padding-inline-end: 2.25rem !important;
}

html[dir="rtl"] select {
  background-position: left 0.7rem center;
}

/* Swipe-to-delete card container */
.swipe-wrapper {
  position: relative;
  overflow: hidden;
  border-radius: 0.875rem;
}

.swipe-bg {
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, #ef4444, #dc2626);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 0 1.25rem;
  color: white;
  font-weight: 600;
  font-size: 0.875rem;
  gap: 0.5rem;
  border-radius: 0.875rem;
}

[dir="rtl"] .swipe-bg {
  justify-content: flex-start;
}

.swipe-card {
  position: relative;
  z-index: 1;
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}

.swipe-card.swiping {
  transition: none;
}

.swipe-card.dragging-item {
  opacity: 0.7;
  box-shadow: 0 14px 28px rgba(15, 23, 42, 0.22);
  transform: scale(1.02);
  z-index: 30;
}

.drop-target-list {
  outline: 2px dashed #34d399;
  background-color: rgba(16, 185, 129, 0.18) !important;
}

@keyframes softPulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.65; }
}

.alert-pulse {
  animation: softPulse 2.2s infinite ease-in-out;
}

.modal-backdrop {
  background-color: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(3px);
}
```

## 5. Native Android App (`android/` — `android` Branch Only)

The native Android port lives under `android/` (`com.stockpulse.app`, Kotlin 2.0.20, Jetpack Compose Material 3, Gradle 8.8, `minSdk = 24`, `targetSdk = 35`, `versionName = "1.0.6"`):

- **`data/AppConfig.kt`:** Exact Firebase credentials (initialized programmatically via `FirebaseOptions.Builder()`, no `google-services.json` required), `APP_VERSION`, `GLOBAL_SCHEMA_ID`, `MAX_PHOTO_DATA_URL_LENGTH`, `unitStep()`, and `MicrosoftTodo` config (`CLIENT_ID = "2af7cf9a-6f9a-41fe-aef4-60b69d7d2102"`, `REDIRECT_URI = "stockpulse://oauth/callback"`).
- **`data/Models.kt`:** Immutable domain models (`Warehouse`, `InventoryList`, `ShelvingLocation`, `InventoryItem`, `CustomField`, `OfflineOp`, `GroupedAlert`, `TodoList`, `TodoTask`, `AppLanguage`) and `IdUtils` (ID/key generation, invite parsing/URL building).
- **`data/I18n.kt`:** Generated directly from `js/i18n.js` (323 keys × 5 languages: `en`, `he` RTL, `es`, `fr`, `ru`).
- **`data/OfflineStore.kt`:** `SharedPreferences` cache for `warehouses`, `lists`, `items`, `locations`, `globalFields`, and coalesced `pendingOfflineOps`.
- **`data/FirebaseRepository.kt`:** Programmatic Firebase init, Auth (Email/Password, register, password reset, delete w/ reauth), real-time Firestore `addSnapshotListener`s, offline queue replay, warehouse invite/leave/member removal.
- **`data/TodoGraphClient.kt`:** Stateless Microsoft OAuth 2.0 PKCE + Graph `/me/todo/lists` (with `@odata.nextLink` pagination) and `PATCH { status: "notStarted" }`, plus `groupLowStockAlerts()` and `autoMatchTaskForItem()`. Access tokens live in memory only.
- **`data/PhotoUtils.kt`:** Bitmap WebP lossy compression under `MAX_PHOTO_DATA_URL_LENGTH` (`350000`) and base64 data URL decoding.
- **`viewmodel/StockPulseViewModel.kt`:** Central `StateFlow<MainUiState>` coordinating connectivity monitoring, auth, sync highlights, CRUD, offline queue, shelving/custom field drafts, JSON import/export, and the 3-step Send to To Do wizard.
- **`ui/`:** `theme/Theme.kt`, `StockPulseApp.kt`, `SidebarContent.kt`, `MainWorkspace.kt` (`HorizontalPager` warehouse swipe + `SwipeToDismissBox` delete w/ Undo), `Modals.kt`, and `SendToTodoDialog.kt`.