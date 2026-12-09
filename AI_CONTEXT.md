# StockPulse — AI Context & Architecture Specification

## 1. App Goal & Domain Model
StockPulse is a family and home inventory manager built for fast everyday stock tracking across multiple physical spaces and shared household members.

* **Warehouse (`state.warehouses`, `state.activeWarehouseId`):** Top-level container (e.g., *Home Warehouse*). Supports create, rename, delete (disabled when `<= 1` warehouse remains), share/invite code (`warehouseId::accessKey`), join via invite code, and cloud sync status (`cloudSynced`, `memberUids`, `memberEmails`).
* **Inventory List (`state.lists`):** Scoped to a `warehouseId`. Supports create, rename, delete (when `> 1` list exists in the warehouse), and drag-and-drop item assignment.
* **Shelving / Location (`getSortedWarehouseLocations`, `uiState.shelvingDraft`):** Warehouse shelving locations used for filtering, item placement, and item movement.
* **Item (`state.items`):** Belongs to `warehouseId` and `listId`; has `name`, `description`, `quantity`, `unit` (`pcs`, `kg`, `g`, `L`, `ml`, `oz`, `lb`, `pack`, `box`, `bottle`, `can`, `jar`, `bag`, `roll`), `minQuantity`, optional `location`, optional `photo`, `customValues` (`Record<fieldId, value>`), and `updatedAt`.
* **Global Custom Fields (`state.globalFields`, persisted under `GLOBAL_SCHEMA_ID`):** Application-level field definitions (`id`, `name`, `type`, `mandatory`). Types in `index.html` and `render.js` are `text`, `number`, `date`, `datetime`, and `boolean`.

## 2. Separation of Concerns
Follow strict module boundaries when proposing or writing code:

1. **`index.html` (Declarative Markup & Modals):**
   * Holds static layout, `data-i18n` / `data-i18n-placeholder` / `data-i18n-title` attributes, form controls, and modal containers (`#itemModal`, `#moveModal`, `#listModal`, `#shelvingModal`, `#fieldsModal`, `#warehouseModal`, `#joinWarehouseModal`, `#cloudModal`, `#lightboxModal`, `#warehouseNameModal`).
   * Avoid embedding complex business logic or raw dynamic HTML templates in `index.html`.
   * Ensure flex rows with dynamic/localized text use `flex-wrap` / `min-w-0` / `shrink-0` so translated labels (such as Spanish `"Añadir"`) never overflow modal bounds.
2. **`css/styles.css` (Visual Styling, LTR/RTL & Motion):**
   * Owns base typography (`Inter`, `Heebo`), scrollbars, unified `<select>` custom chevron and `padding-inline-end: 2.25rem !important` with `[dir="rtl"]` / `html[dir="rtl"]` flip, swipe/drag classes, `alert-pulse`, and `modal-backdrop`.
   * Keep visual layout rules in CSS rather than scattering one-off overrides across JS or inline `<style>` tags.
3. **`render.js` (Pure-ish View Rendering & DOM Interaction):**
   * Reads `state`, `uiState`, `t()`, `formatText()`, and `escapeHtml()` to render views (`renderAll`, `renderWarehouseSelector`, `renderSidebarLists`, `renderHeaderInfo`, `renderLocationFilterDropdown`, `renderItems`, `renderShelvingManager`, `renderCustomFieldsManager`, `populateShelvingSelect`) and update auth/warehouse badges (`updateAuthUI`, `updateWarehouseBadgeUI`).
   * Always escape user-supplied strings with `escapeHtml(...)` when interpolating into HTML strings.
   * Always localize UI badges and labels via `t(...)` (including custom field types in `renderCustomFieldsManager`) rather than hardcoding English strings.
4. **`actions.js` (Workflows, Validation & State Mutations):**
   * Handles modal open/close/draft lifecycles, input validation, state updates, local DB writes (`dbPut`), and cloud sync (`syncGlobalFieldsToCloud`, `syncDocToCloudForWarehouse`, etc.).
   * Uses draft buffers (such as `customFieldsDraft` and `uiState.shelvingDraft`) so edits only commit and sync when the user explicitly saves.
5. **`i18n.js` (Localization & Directionality):**
   * Provides translations across `en`, `he` (RTL), `es`, `fr`, and `ru`, plus `t(key)`, `formatText(key, params)`, and `applyTranslations()`.
   * Any new user-facing string, error toast, badge, or placeholder must have keys across supported languages.
6. **`state.js`, `storage.js`, `firebase.js`, `app.js`:**
   * Keep state selectors/helpers in `state.js`, local storage/backup I/O in `storage.js`, Firebase auth/Firestore calls in `firebase.js`, and top-level initialization/window bindings in `app.js`.

## 3. Validations & Invariants
* **Custom Field Names (from `actions.js` update in session):**
  * Trim whitespace (`name.trim()`). Ignore empty input on quick-add (`if (!name) return;`), and block empty names on save with `emptyFieldNameError` toast.
  * Enforce **case-insensitive uniqueness** (`name.trim().toLowerCase()`) both when adding to `customFieldsDraft` and when validating before saving `saveCustomFieldsChanges()`. On duplicate, show `duplicateFieldError` toast (`error`) and focus/select `#newFieldName`.
  * Strip temporary draft flags (such as `isDraftNew`) before persisting `nextFields`.
* **Low-Stock Alert Rule (in `render.js`):**
  * An item is low-stock when `Number(item.quantity) <= Number(item.minQuantity)`.
* **Unit Step Increments (in `render.js`):**
  * `kg`, `L`, `lb` -> step `0.5`
  * `g`, `ml`, `oz` -> step `50`
  * All other units (including `pcs`) -> step `1`
* **Deletion & Structural Guards (in `render.js`):**
  * Cannot delete the last remaining warehouse (`state.warehouses.length <= 1`).
  * Cannot delete the last remaining list in a warehouse (`whLists.length <= 1`).
  * In shelving manager, deleting a shelf is disabled if it is the last shelf (`draftWithCounts.length <= 1`) or if it currently has items (`loc.count > 0`).
* **Mandatory Custom Fields on Cards (in `render.js`):**
  * Non-boolean custom fields marked `mandatory` that are empty/undefined/null on an item render a clickable warning chip (`missingFieldBadge`) opening that item in `#itemModal`.

## 4. Reference Code Snapshots (From Current Session)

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