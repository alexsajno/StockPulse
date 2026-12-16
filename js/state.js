const OFFLINE_QUEUE_STORAGE_KEY = 'sp_pending_offline_ops_v1';
const CACHED_DATA_STORAGE_KEY = 'sp_cached_data_v1';

function readStorageJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (_) {
    return fallback;
  }
}

function writeStorageJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (_) {}
}

function removeStorageKey(key) {
  try {
    localStorage.removeItem(key);
  } catch (_) {}
}

function toOpTs(op) {
  const n = Number(op?.updatedAt ?? op?.payload?.updatedAt ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function toTs(val) {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

const initialCachedData = readStorageJson(CACHED_DATA_STORAGE_KEY, null);
const initialOfflineOps = readStorageJson(OFFLINE_QUEUE_STORAGE_KEY, []);

export const state = {
  warehouses: Array.isArray(initialCachedData?.warehouses) ? initialCachedData.warehouses : [],
  lists: Array.isArray(initialCachedData?.lists) ? initialCachedData.lists : [],
  items: Array.isArray(initialCachedData?.items) ? initialCachedData.items : [],
  locations: Array.isArray(initialCachedData?.locations) ? initialCachedData.locations : [],
  globalFields: Array.isArray(initialCachedData?.globalFields) ? initialCachedData.globalFields : [], // Application-level [{ id, name, type, mandatory }]
  shelfSortDir: localStorage.getItem('sp_shelf_sort') || 'nameAsc',
  activeWarehouseId: localStorage.getItem('sp_active_wh') || null,
  activeView: 'all', // 'all' | 'alerts' | listId
  currentUser: null,
  authInitialized: false,
  dbConnectionChecked: false,
  isDbOnline: false,
  isSchemaAdmin: false,
  warehousesLoaded: Boolean(Array.isArray(initialCachedData?.warehouses) && initialCachedData.warehouses.length > 0),
  initialDataLoaded: false,
  pendingJoinInvite: null, // { warehouseId, accessKey } parsed from URL ?join=&key=
  globalListeners: [],
  warehouseListeners: []
};

export const uiState = {
  lastDeletedItem: null,
  undoTimer: null,
  currentItemPhotoBase64: null,
  movingItemId: null,
  draggedItemId: null,
  shelvingDraft: [], // [{ id, warehouseId, name, originalName, isNew }]
  prevItemSnapshots: null, // Map<whId, Map<itemId, signature>>
  prevListSnapshots: null, // Map<whId, Map<listId, signature>>
  highlightedItemIds: new Set(),
  highlightedListIds: new Set(),
  highlightStartedAt: new Map(), // Map<id, timestampMs>
  highlightTimers: new Map(),
<<<<<<< HEAD
  recentLocalMutations: new Map(), // Map<id, expiresAtMs>
  pendingOfflineOps: [] // Array<{ key, type, whId, subcol?, docId?, payload?, fields?, memberUid?, memberEmail?, userUid?, userEmail?, accessKey?, createdOffline?, updatedAt }>
=======
  recentLocalMutations: new Map(), // Map<id, { expiresAt: number, minUpdatedAt: number }>
  warehouseSubListeners: new Map(), // Map<whId, Array<() => void>>
  hydratedWarehouseIds: new Set(), // Set<whId> hydrated on login / fetch
  pendingOfflineOps: Array.isArray(initialOfflineOps) ? initialOfflineOps : [] // Array<{ key, type, whId, subcol?, docId?, payload?, fields?, memberUid?, memberEmail?, userUid?, userEmail?, accessKey?, createdOffline?, updatedAt }>
>>>>>>> origin/main
};

const HIGHLIGHT_DURATION_MS = 2150;
const LOCAL_MUTATION_TTL_MS = 8000;
const LOCAL_MUTATION_TS_TOLERANCE_MS = 50;

export function persistOfflineQueue() {
  writeStorageJson(OFFLINE_QUEUE_STORAGE_KEY, Array.isArray(uiState.pendingOfflineOps) ? uiState.pendingOfflineOps : []);
}

export function persistCachedAppData() {
  writeStorageJson(CACHED_DATA_STORAGE_KEY, {
    warehouses: state.warehouses || [],
    lists: state.lists || [],
    items: state.items || [],
    locations: state.locations || [],
    globalFields: state.globalFields || [],
    updatedAt: Date.now()
  });
}

export function clearPersistedCachedAppData() {
  removeStorageKey(CACHED_DATA_STORAGE_KEY);
}

export function clearActiveWarehouseSelection() {
  state.activeWarehouseId = null;
  try {
    localStorage.removeItem('sp_active_wh');
  } catch (_) {}
}

export function getOfflineQueueCount() {
  return Array.isArray(uiState.pendingOfflineOps) ? uiState.pendingOfflineOps.length : 0;
}

export function pruneQueueForWarehouseDelete(whId) {
  if (!Array.isArray(uiState.pendingOfflineOps) || !whId) return { hadUnsyncedCreate: false };

  const existingCreate = uiState.pendingOfflineOps.find(
    op => op.whId === whId && op.type === 'saveWarehouse' && op.payload?.cloudSynced === false
  );
  const hadUnsyncedCreate = Boolean(existingCreate);

  uiState.pendingOfflineOps = uiState.pendingOfflineOps.filter(op => {
    if (op.whId !== whId) return true;
    if (op.type === 'leaveWarehouse') return true;
    return false;
  });

<<<<<<< HEAD
=======
  persistOfflineQueue();
>>>>>>> origin/main
  return { hadUnsyncedCreate };
}

export function enqueueOfflineOp(op) {
  if (!Array.isArray(uiState.pendingOfflineOps)) {
    uiState.pendingOfflineOps = [];
  }
  const entry = {
    ...op,
    updatedAt: op.updatedAt || Date.now()
  };
  const nextTs = toOpTs(entry);

  if (entry.type === 'deleteWarehouse' && entry.whId) {
    const { hadUnsyncedCreate } = pruneQueueForWarehouseDelete(entry.whId);
    if (entry.key) {
      uiState.pendingOfflineOps = uiState.pendingOfflineOps.filter(existing => existing.key !== entry.key);
    }
    if (hadUnsyncedCreate) {
      persistOfflineQueue();
      persistCachedAppData();
      return;
    }
    uiState.pendingOfflineOps.push(entry);
    persistOfflineQueue();
    persistCachedAppData();
    return;
  }

  if (entry.type === 'deleteSubdoc' && entry.key) {
    const existingIdx = uiState.pendingOfflineOps.findIndex(existing => existing.key === entry.key);
    if (existingIdx >= 0) {
      const existingOp = uiState.pendingOfflineOps[existingIdx];
      if (toOpTs(existingOp) > nextTs) {
        return;
      }
      uiState.pendingOfflineOps.splice(existingIdx, 1);
      if (existingOp.type === 'saveSubdoc' && existingOp.createdOffline) {
        persistOfflineQueue();
        persistCachedAppData();
        return;
      }
    }
    uiState.pendingOfflineOps.push(entry);
    persistOfflineQueue();
    persistCachedAppData();
    return;
  }

  if (entry.type === 'deleteWarehouse' && entry.whId) {
    const { hadUnsyncedCreate } = pruneQueueForWarehouseDelete(entry.whId);
    if (entry.key) {
      uiState.pendingOfflineOps = uiState.pendingOfflineOps.filter(existing => existing.key !== entry.key);
    }
    if (hadUnsyncedCreate) {
      // Warehouse was created offline and never synced to Firestore; drop both create and delete
      return;
    }
    uiState.pendingOfflineOps.push(entry);
    return;
  }

  if (entry.type === 'deleteSubdoc' && entry.key) {
    const existingIdx = uiState.pendingOfflineOps.findIndex(existing => existing.key === entry.key);
    if (existingIdx >= 0) {
      const existingOp = uiState.pendingOfflineOps[existingIdx];
      uiState.pendingOfflineOps.splice(existingIdx, 1);
      if (existingOp.type === 'saveSubdoc' && existingOp.createdOffline) {
        // Created and deleted while offline before ever reaching Firestore
        return;
      }
    }
    uiState.pendingOfflineOps.push(entry);
    return;
  }

  if (entry.key) {
    const idx = uiState.pendingOfflineOps.findIndex(existing => existing.key === entry.key);
    if (idx >= 0) {
      const prev = uiState.pendingOfflineOps[idx];
<<<<<<< HEAD
=======
      if (toOpTs(prev) > nextTs) {
        return;
      }
>>>>>>> origin/main
      if (entry.type === 'saveSubdoc' && prev.type === 'saveSubdoc' && prev.createdOffline) {
        entry.createdOffline = true;
      }
      uiState.pendingOfflineOps.splice(idx, 1);
    }
  }
  uiState.pendingOfflineOps.push(entry);
  persistOfflineQueue();
  persistCachedAppData();
}

export function clearOfflineQueue() {
  uiState.pendingOfflineOps = [];
  persistOfflineQueue();
}

export function markLocalMutation(id, updatedAt = Date.now()) {
  if (!id) return;
  const key = String(id);
  const now = Date.now();
  const ts = toTs(updatedAt) || now;
  const prev = uiState.recentLocalMutations.get(key);
  const nextMinTs = prev && typeof prev === 'object'
    ? Math.max(toTs(prev.minUpdatedAt), ts)
    : ts;

  uiState.recentLocalMutations.set(key, {
    expiresAt: Math.max(now, nextMinTs) + LOCAL_MUTATION_TTL_MS,
    minUpdatedAt: nextMinTs
  });
}

export function hasRecentLocalMutation(id, entityUpdatedAt = 0) {
  if (!id) return false;
  const key = String(id);
  const entry = uiState.recentLocalMutations.get(key);
  if (!entry) return false;

  const now = Date.now();
  const expiresAt = typeof entry === 'object' ? toTs(entry.expiresAt) : toTs(entry);
  if (now > expiresAt) {
    uiState.recentLocalMutations.delete(key);
    return false;
  }

  if (typeof entry === 'object' && toTs(entry.minUpdatedAt) > 0 && toTs(entityUpdatedAt) > 0) {
    return toTs(entityUpdatedAt) <= toTs(entry.minUpdatedAt) + LOCAL_MUTATION_TS_TOLERANCE_MS;
  }

  return true;
}

function getItemDiffSignature(item) {
  return JSON.stringify({
    name: item.name ?? '',
    description: item.description ?? '',
    listId: item.listId ?? '',
    location: item.location ?? '',
    quantity: Number(item.quantity ?? 0),
    unit: item.unit ?? 'pcs',
    minQuantity: Number(item.minQuantity ?? 0),
    photo: item.photo ?? '',
    customValues: item.customValues ?? {},
    updatedAt: item.updatedAt ?? 0
  });
}

function getListDiffSignature(list) {
  return JSON.stringify({
    name: list.name ?? '',
    updatedAt: list.updatedAt ?? 0
  });
}

function replayBlinkOnElement(el, id) {
  if (!el) return;
  const startedAt = uiState.highlightStartedAt.get(id) || Date.now();
  const elapsedMs = Math.max(0, Date.now() - startedAt);
  el.classList.remove('sync-blink');
  el.style.animationDelay = '';
  void el.offsetWidth;
  if (elapsedMs > 0) {
    el.style.animationDelay = `-${elapsedMs}ms`;
  }
  el.classList.add('sync-blink');
}

export function applyActiveSyncHighlightsToDom() {
  for (const id of uiState.highlightedItemIds) {
    const card = document.querySelector(`.swipe-card[data-item-id="${CSS.escape(id)}"]`);
    replayBlinkOnElement(card, id);
  }
  for (const id of uiState.highlightedListIds) {
    const row = document.querySelector(`.sidebar-list-drop[data-drop-list-id="${CSS.escape(id)}"]`);
    replayBlinkOnElement(row, id);
  }
}

function scheduleHighlightClear(key, idSet, onExpire) {
  if (uiState.highlightTimers.has(key)) return;
  const id = key.includes(':') ? key.slice(key.indexOf(':') + 1) : key;
  uiState.highlightStartedAt.set(id, Date.now());

  const timer = setTimeout(() => {
    uiState.highlightTimers.delete(key);
    uiState.highlightStartedAt.delete(id);
    idSet.delete(id);
    if (typeof onExpire === 'function') {
      onExpire();
    }
  }, HIGHLIGHT_DURATION_MS);

  uiState.highlightTimers.set(key, timer);
}

export function syncItemDiffHighlights(nextItemsForWarehouse, whId, onExpire) {
  const nextMap = new Map();
  for (const item of nextItemsForWarehouse) {
    nextMap.set(item.id, getItemDiffSignature(item));
  }

  if (!uiState.prevItemSnapshots) {
    uiState.prevItemSnapshots = new Map();
  }
  if (!uiState.prevItemSnapshots.has(whId)) {
    uiState.prevItemSnapshots.set(whId, nextMap);
    return;
  }

  const prevMap = uiState.prevItemSnapshots.get(whId);
  const nextItemsById = new Map(nextItemsForWarehouse.map(i => [i.id, i]));
  let hasChanges = false;

  for (const [id, sig] of nextMap.entries()) {
    const prevSig = prevMap.get(id);
    if (prevSig === undefined || prevSig !== sig) {
      const nextItem = nextItemsById.get(id);
      if (hasRecentLocalMutation(id, nextItem?.updatedAt)) {
        continue;
      }
      uiState.highlightedItemIds.add(id);
      scheduleHighlightClear(`item:${id}`, uiState.highlightedItemIds, onExpire);
      hasChanges = true;
    }
  }

  uiState.prevItemSnapshots.set(whId, nextMap);
  if (hasChanges) {
    requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
  }
}

export function syncListDiffHighlights(nextListsForWarehouse, whId, onExpire) {
  const nextMap = new Map();
  for (const lst of nextListsForWarehouse) {
    nextMap.set(lst.id, getListDiffSignature(lst));
  }

  if (!uiState.prevListSnapshots) {
    uiState.prevListSnapshots = new Map();
  }
  if (!uiState.prevListSnapshots.has(whId)) {
    uiState.prevListSnapshots.set(whId, nextMap);
    return;
  }

  const prevMap = uiState.prevListSnapshots.get(whId);
  const nextListsById = new Map(nextListsForWarehouse.map(l => [l.id, l]));
  let hasChanges = false;

  for (const [id, sig] of nextMap.entries()) {
    const prevSig = prevMap.get(id);
    if (prevSig === undefined || prevSig !== sig) {
      const nextList = nextListsById.get(id);
      if (hasRecentLocalMutation(id, nextList?.updatedAt)) {
        continue;
      }
      uiState.highlightedListIds.add(id);
      scheduleHighlightClear(`list:${id}`, uiState.highlightedListIds, onExpire);
      hasChanges = true;
    }
  }

  uiState.prevListSnapshots.set(whId, nextMap);
  if (hasChanges) {
    requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
  }
}

export function clearDiffTracking() {
  for (const timer of uiState.highlightTimers.values()) {
    clearTimeout(timer);
  }
  uiState.highlightTimers.clear();
  uiState.highlightStartedAt.clear();
  uiState.highlightedItemIds.clear();
  uiState.highlightedListIds.clear();
  uiState.recentLocalMutations.clear();
  uiState.prevItemSnapshots = null;
  uiState.prevListSnapshots = null;
}

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function generateAccessKey() {
  const part1 = Math.random().toString(36).substring(2, 6).toUpperCase();
  const part2 = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `SP-${part1}-${part2}`;
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };
  return String(str).replace(/[&<>"']/g, ch => map[ch]);
}

export function getActiveWarehouse() {
  if (!Array.isArray(state.warehouses) || !state.warehouses.length) return null;
  if (!state.activeWarehouseId) {
    const first = state.warehouses[0];
    state.activeWarehouseId = first.id;
    try {
      localStorage.setItem('sp_active_wh', first.id);
    } catch (_) {}
    return first;
  }
  const matched = state.warehouses.find(w => w.id === state.activeWarehouseId);
  const active = matched || state.warehouses[0];
  if (active && state.activeWarehouseId !== active.id) {
    state.activeWarehouseId = active.id;
    try {
      localStorage.setItem('sp_active_wh', active.id);
    } catch (_) {}
  }
  return active;
}

export function isWarehouseOwner(wh = getActiveWarehouse()) {
  if (!wh || !state.currentUser) return false;
  return wh.ownerUid === state.currentUser.uid;
}

export function buildWarehouseShareUrl(whId, accessKey) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('join', whId);
  url.searchParams.set('key', accessKey);
  return url.toString();
}

export function parseInviteInput(rawInput) {
  const raw = (rawInput || '').trim();
  if (!raw) return null;

  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.includes('join=')) {
    try {
      const url = new URL(raw, window.location.origin);
      const warehouseId = (url.searchParams.get('join') || '').trim();
      const accessKey = (url.searchParams.get('key') || '').trim();
      if (warehouseId && accessKey) {
        return { warehouseId, accessKey };
      }
    } catch (_) {}
  }

  if (raw.includes('::')) {
    const [warehouseId, accessKey] = raw.split('::').map(s => s.trim());
    if (warehouseId && accessKey) {
      return { warehouseId, accessKey };
    }
  }

  return null;
}

export function extractJoinParamsFromCurrentUrl() {
  try {
    const url = new URL(window.location.href);
    const warehouseId = (url.searchParams.get('join') || '').trim();
    const accessKey = (url.searchParams.get('key') || '').trim();
    if (warehouseId && accessKey) {
      return { warehouseId, accessKey };
    }
  } catch (_) {}
  return null;
}

export function clearJoinParamsFromCurrentUrl() {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('join') || url.searchParams.has('key')) {
      url.searchParams.delete('join');
      url.searchParams.delete('key');
      window.history.replaceState({}, document.title, url.toString());
    }
  } catch (_) {}
}

export function getSortedWarehouseLocations(whId, dir = 'asc') {
  return state.locations
    .filter(l => l.warehouseId === whId)
    .sort((a, b) => {
      const cmp = (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
      return dir === 'desc' ? -cmp : cmp;
    });
}

export function ensureValidActiveView() {
  const wh = getActiveWarehouse();
  const whId = wh ? wh.id : state.activeWarehouseId;
  const whLists = state.lists.filter(l => l.warehouseId === whId);
  if (state.activeView !== 'all' && state.activeView !== 'alerts') {
    if (!whLists.some(l => l.id === state.activeView)) {
      state.activeView = whLists.length ? whLists[0].id : 'all';
    }
  }
}

export function resetAppDataState({ clearActiveWarehouse = false, preserveCache = false } = {}) {
  clearDiffTracking();
  if (!preserveCache) {
    clearOfflineQueue();
    clearPersistedCachedAppData();
  }
  uiState.warehouseSubListeners.clear();
  uiState.hydratedWarehouseIds.clear();
  if (!preserveCache) {
    state.warehouses = [];
    state.lists = [];
    state.items = [];
    state.locations = [];
    state.globalFields = [];
    state.warehousesLoaded = false;
  }
  state.isSchemaAdmin = false;
  state.initialDataLoaded = false;
  state.activeView = 'all';
  if (clearActiveWarehouse && !preserveCache) {
    clearActiveWarehouseSelection();
  }
}