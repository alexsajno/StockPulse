export const state = {
  warehouses: [],
  lists: [],
  items: [],
  locations: [],
  globalFields: [], // Application-level [{ id, name, type, mandatory }]
  shelfSortDir: localStorage.getItem('sp_shelf_sort') || 'nameAsc',
  activeWarehouseId: localStorage.getItem('sp_active_wh') || null,
  activeView: 'all', // 'all' | 'alerts' | listId
  currentUser: null,
  authInitialized: false,
  isDbOnline: false,
  isSchemaAdmin: false,
  warehousesLoaded: false,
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
  shelvingDraft: [] // [{ id, warehouseId, name, originalName, isNew }]
};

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
  if (!state.warehouses.length) return null;
  return state.warehouses.find(w => w.id === state.activeWarehouseId) || state.warehouses[0];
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

  // Support full share URLs (?join=<whId>&key=<accessKey>)
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.includes('join=')) {
    try {
      const url = new URL(raw, window.location.origin);
      const warehouseId = (url.searchParams.get('join') || '').trim();
      const accessKey = (url.searchParams.get('key') || '').trim();
      if (warehouseId && accessKey) {
        return { warehouseId, accessKey };
      }
    } catch (_) {
      // Fall through to legacy delimiter check
    }
  }

  // Also support legacy warehouseId::accessKey format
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
  const whLists = state.lists.filter(l => l.warehouseId === state.activeWarehouseId);
  if (state.activeView !== 'all' && state.activeView !== 'alerts') {
    if (!whLists.some(l => l.id === state.activeView)) {
      state.activeView = whLists.length ? whLists[0].id : 'all';
    }
  }
}

export function resetAppDataState() {
  state.warehouses = [];
  state.lists = [];
  state.items = [];
  state.locations = [];
  state.globalFields = [];
  state.isSchemaAdmin = false;
  state.warehousesLoaded = false;
  state.activeView = 'all';
}