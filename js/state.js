export const state = {
  warehouses: [],
  lists: [],
  items: [],
  locations: [],
  globalFields: [], // Application-level [{ id, name, type }]
  // #4: 'countAsc' | 'countDesc' | 'nameAsc' | 'nameDesc'
  shelfSortDir: localStorage.getItem('sp_shelf_sort') || 'nameAsc',
  activeWarehouseId: localStorage.getItem('sp_active_wh') || null,
  activeView: 'all', // 'all' | 'alerts' | listId
  currentUser: null,
  cloudListeners: []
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
    '\x26': '\x26amp;',
    '\x3c': '\x26lt;',
    '\x3e': '\x26gt;',
    '\x22': '\x26quot;',
    '\x27': '\x26#039;'
  };
  return String(str).replace(/[\x26\x3c\x3e\x22\x27]/g, ch => map[ch]);
}

export function getActiveWarehouse() {
  return state.warehouses.find(w => w.id === state.activeWarehouseId) || state.warehouses[0];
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