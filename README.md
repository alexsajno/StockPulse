# StockPulse — Family & Home Inventory Manager

StockPulse is a multi-language (LTR & RTL), offline-first family and home inventory web application with optional cloud sync via Firebase (Firestore & Authentication) and JSON backup/restore.

## Core Capabilities

* **Multi-Warehouse & List Organization:** Switch between warehouses (e.g., Home Warehouse, Vacation Cabin, Office), create/rename/delete warehouses (keeping at least one), and organize items into custom inventory lists.
* **Smart Views, Filtering & Sorting:** View **Low-Stock Alerts** (`quantity <= minQuantity`), **All Items**, or individual lists. Filter by search text, shelving location, and stock status, and sort items by name, low-stock alerts, shelving, or recent updates.
* **Shelving Management:** Maintain shelving presets per warehouse with draft editing, item counts per shelf, deletion guards (preventing deletion of the last shelf or shelves holding items), and sorting options.
* **Global Custom Fields:** Define application-wide custom fields (`text`, `number`, `date`, `datetime`, `boolean`) with optional mandatory enforcement and duplicate-name protection.
* **Quantity Adjustments, Duplication & Transfers:** Increment/decrement quantities with unit-aware steps, duplicate items, move items across lists/warehouses/shelving via modal or drag-and-drop, and copy grocery/restock lists.
* **Photos & Backups:** Attach item photos with a lightbox viewer, export/import JSON backups, and sync shared warehouses across signed-in family members using a warehouse invite code (`warehouseId::accessKey`).

## Project Structure (Observed & Expected Modules)

* `index.html` — Application shell, sidebar, toolbar, modals, and toast container.
* `css/styles.css` — Global reset, scrollbar styling, unified LTR/RTL `<select>` chevron styling, swipe/drag card states, pulse animation, and modal backdrop.
* `js/app.js` — Application bootstrap and global window event bindings.
* `js/state.js` — Application state (`state`, `uiState`), HTML escaping, and warehouse/location helpers.
* `js/i18n.js` — Multi-language dictionary (`en`, `he`, `es`, `fr`, `ru`), `t()`, `formatText()`, RTL/LTR handling, and `applyTranslations()`.
* `js/render.js` — DOM rendering functions (`renderAll`, `renderItems`, `renderShelvingManager`, `renderCustomFieldsManager`, modals, toasts, drag/touch handlers).
* `js/actions.js` — User actions, form submissions, draft state workflows, validation rules, and persistence/sync orchestration.
* `js/storage.js` — Local persistence (e.g., IndexedDB `dbPut`, `GLOBAL_SCHEMA_ID`, backup export/import).
* `js/firebase.js` — Authentication and Firestore cloud sync helpers.