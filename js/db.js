import { DB_NAME, DB_VERSION, GLOBAL_SCHEMA_ID } from './config.js';
import { state, uid, generateAccessKey, ensureValidActiveView } from './state.js';

let idb = null;

export function openLocalDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('warehouses')) db.createObjectStore('warehouses', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('lists')) db.createObjectStore('lists', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('locations')) db.createObjectStore('locations', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('schema')) db.createObjectStore('schema', { keyPath: 'scopeId' });
    };
    req.onsuccess = () => {
      idb = req.result;
      resolve(idb);
    };
    req.onerror = () => reject(req.error);
  });
}

export { openLocalDB as openDB };

export function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export function dbPut(storeName, obj) {
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(obj);
    tx.oncomplete = () => resolve(obj);
    tx.onerror = () => reject(tx.error);
  });
}

export function dbDelete(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadInitialData() {
  await openLocalDB();
  state.warehouses = await dbGetAll('warehouses');
  state.lists = await dbGetAll('lists');
  state.items = await dbGetAll('items');
  state.locations = await dbGetAll('locations');
  const schemaDocs = await dbGetAll('schema');

  const globalDoc = schemaDocs.find(s => s.scopeId === GLOBAL_SCHEMA_ID);
  if (globalDoc) {
    state.globalFields = globalDoc.fields || [];
  } else {
    const merged = [];
    const seenNames = new Set();
    schemaDocs.forEach(s => {
      (s.fields || []).forEach(f => {
        const key = (f.name || '').trim().toLowerCase();
        if (key && !seenNames.has(key)) {
          seenNames.add(key);
          merged.push({ id: f.id || uid('fld'), name: f.name, type: f.type || 'text' });
        }
      });
    });
    state.globalFields = merged;
    await dbPut('schema', { scopeId: GLOBAL_SCHEMA_ID, fields: state.globalFields });
  }

  if (state.warehouses.length === 0) {
    const whId = uid('wh');
    const defaultWh = {
      id: whId,
      name: 'Home Warehouse',
      accessKey: generateAccessKey(),
      cloudSynced: false,
      memberUids: [],
      memberEmails: [],
      updatedAt: Date.now()
    };
    const pantryId = uid('lst');
    const householdId = uid('lst');

    const defaultLists = [
      { id: pantryId, warehouseId: whId, name: 'Kitchen Pantry', updatedAt: Date.now() },
      { id: householdId, warehouseId: whId, name: 'Household & Cleaning', updatedAt: Date.now() }
    ];

    const defaultLocs = [
      { id: uid('loc'), warehouseId: whId, name: 'Pantry - Top Shelf' },
      { id: uid('loc'), warehouseId: whId, name: 'Kitchen - Fridge' },
      { id: uid('loc'), warehouseId: whId, name: 'Utility Cabinet' }
    ];

    const sampleItems = [
      {
        id: uid('itm'),
        warehouseId: whId,
        listId: pantryId,
        name: 'Olive Oil (Extra Virgin)',
        description: 'Cold pressed 750ml bottle',
        quantity: 1,
        unit: 'bottle',
        minQuantity: 1,
        location: 'Pantry - Top Shelf',
        photo: null,
        customValues: {},
        updatedAt: Date.now()
      },
      {
        id: uid('itm'),
        warehouseId: whId,
        listId: pantryId,
        name: 'Jasmine Rice',
        description: 'Long grain white rice',
        quantity: 2.5,
        unit: 'kg',
        minQuantity: 1,
        location: 'Pantry - Top Shelf',
        photo: null,
        customValues: {},
        updatedAt: Date.now()
      },
      {
        id: uid('itm'),
        warehouseId: whId,
        listId: householdId,
        name: 'Dishwasher Pods',
        description: 'All-in-one lemon scent',
        quantity: 4,
        unit: 'pcs',
        minQuantity: 6,
        location: 'Utility Cabinet',
        photo: null,
        customValues: {},
        updatedAt: Date.now()
      }
    ];

    await dbPut('warehouses', defaultWh);
    for (const l of defaultLists) await dbPut('lists', l);
    for (const loc of defaultLocs) await dbPut('locations', loc);
    for (const it of sampleItems) await dbPut('items', it);

    state.warehouses = [defaultWh];
    state.lists = defaultLists;
    state.locations = defaultLocs;
    state.items = sampleItems;
    state.activeWarehouseId = whId;
    localStorage.setItem('sp_active_wh', whId);
  }

  if (!state.activeWarehouseId || !state.warehouses.some(w => w.id === state.activeWarehouseId)) {
    state.activeWarehouseId = state.warehouses[0].id;
    localStorage.setItem('sp_active_wh', state.activeWarehouseId);
  }

  ensureValidActiveView();
}