# Feature Spec: Send to To Do Wizard (Stateless v1)

The general purpose of this feature is to synhronize between StockPulse to ToDo app on user demand.
The selected low stock alarms by the user, will be marked as not completed (unchecked) using a new wizard.
This feature requires connection to Microsoft ToDo Graph.

## 1. Strict Guardrails (Do Not Touch)
- **Do NOT modify existing UI or unrelated features** (warehouse views, alerts, restock logic, add/edit/delete item flows).
- **Do NOT change Firebase / Firestore schema** or write any new collections/fields (`taskId`, `todoLink`, `pendingRestocks`, etc.). This feature is **100% stateless**.
- **Do NOT refactor or overwrite existing CSS styles.** Reuse existing CSS classes/variables where possible; add only new, scoped classes for the wizard modal and entry button if needed.
- **No background sync, timers, or polling.** Everything runs strictly on demand when the user opens the wizard.
- **No creating new Microsoft To Do tasks.** The wizard only matches and reopens existing tasks.

---

## 2. Account Integration & Entry Point

### Profile / Account Modal — Link Microsoft To Do
- Add a **"Link Microsoft To Do"** button inside the Profile/Account modal positioned **between "Delete Account" and "Sign Out"**.
- Style the button in **Microsoft To Do blue** (matching the To Do app icon color).
- Uses the existing Microsoft account / OAuth setup.

### Sidebar Entry Point — To Do Icon Button
- Place a compact **Microsoft To Do icon button** directly to the **left of the `Account` button** in the top dark sidebar header.
- Set hover tooltip text to **`"Send to To Do"`**.
- **No alert count badge** on this button (counts are already shown below under `Low Stock Alerts`).
- **Visibility rules (hide the button completely if either is true):**
  1. The user's account is **not linked** to Microsoft To Do.
  2. The app is **offline / cannot sync** — use the exact same check used to hide the **Share** and **Join** buttons (check `render.js`).
- **Disabled state:** If linked and online, but there are **0** active low-stock alerts across all warehouses, keep the button visible and disabled.

---

## 3. Wizard Flow (3 Steps)

Modal title: **`Send to To Do`**
Horizontal stepper: `1. Select Alerts` → `2. Match Tasks` → `3. Done`

### Step 1: Select Alerts
- **Top bar:**
  - Warehouse filter dropdown (defaults to **`All Warehouses`**).
  - **`Select all`** button and **`Clear all`** button side by side.
- **Alert list (grouped by exact item name across warehouses):**
  - Merge identical item names across accessible warehouses and sum their `qty` and `minimum` totals so each product is matched only once in Step 2.
  - Each row is a single line with a checkbox:
    - `{name} - {totalQty} {unit} (minimum: {totalMin})  ({count} warehouse[s])`
    - Align the warehouse count in parentheses **to the left** (not right-aligned).
  - All items are pre-selected by default.
- **Footer:**
  - Left: `{selected}/{total} items selected` (e.g., `2/3 items selected`).
  - Right: **`Cancel`** and primary **`Next →`** button.

### Step 2: Match Tasks
- On entering Step 2, fetch the user's Microsoft To Do lists and tasks **once into memory** (no database persistence).
- **Top bar:**
  - **`List filter`** dropdown (defaults to `All Lists`).
  - **`Refresh`** button (re-fetches lists and tasks into memory).
- **Per-item matching rows:**
  - Header line: `{name} - {totalQty} {unit} (minimum: {totalMin})` with `({count} warehouse[s])` **left-aligned**.
  - **Searchable combobox (task name only):**
    - Show **only the task name** (no subtask counts or extra metadata).
    - Auto-match on load if an existing task title contains the item name (case-insensitive).
    - Filtering runs **in memory** instantly as the user types.
    - Include a **clear (`×`) button** when a task is selected.
  - **Implicit skip (no `Skip` button):**
    - Leaving the combobox empty or clicking `×` to clear the selection automatically skips that item when reopening.
  - **`Open in To Do ↗` button:**
    - Displayed next to the combobox when a task is selected so the user can open that exact task in Microsoft To Do to verify it.
  - **Status handling:**
    - `Completed` → will be reopened (`PATCH` with `status: "notStarted"`).
    - Already active (unchecked) → **left untouched silently** (no API call needed).
- **Footer:**
  - Left: **`← Back`**
  - Right: primary **`Reopen`** button (no extra `"X to reopen, Y active"` text).

### Step 3: Done Summary
- Execute parallel `PATCH` requests (`{ status: "notStarted" }`) **only** for matched `Completed` tasks.
- **Minimalist summary:**
  - Show **only the total count** of tasks reopened (e.g., `2 tasks reopened in To Do`).
  - Do **not** list individual reopened tasks.
  - Do **not** include any message about preserving subtasks or comments.
- **Error handling:**
  - Only show individual task rows/messages if one or more `PATCH` calls **fail** (with an inline **`Retry`** action on failed items). Successful updates remain reopened.
- **Footer:**
  - **`Close`** and **`Open To Do ↗`**.