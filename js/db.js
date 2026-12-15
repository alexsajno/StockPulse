import {
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

import { state, enqueueOfflineOp, persistCachedAppData } from './state.js';
import { firestore, handleDbConnectionFailure } from './firebase-sync.js';
import { updateDbConnectionUI } from './render.js';

const NETWORK_ERROR_CODES = new Set([
  'unavailable',
  'deadline-exceeded',
  'cancelled',
  'failed-precondition'
]);

function isNetworkLikeError(err) {
  return !navigator.onLine || Boolean(err && NETWORK_ERROR_CODES.has(err.code));
}

function isOfflineNow() {
  return !firestore || !state.isDbOnline || !navigator.onLine;
}

function assertSignedIn() {
  if (!state.currentUser) {
    throw new Error('User is not signed in.');
  }
}

function stripUndefined(obj) {
  const clean = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) clean[k] = v;
  }
  return clean;
}

export async function saveWarehouseDoc(wh) {
  assertSignedIn();
  const clean = stripUndefined(wh);
  if (isOfflineNow()) {
    enqueueOfflineOp({
      key: `wh:${clean.id}`,
      type: 'saveWarehouse',
      whId: clean.id,
      payload: clean,
      updatedAt: clean.updatedAt || Date.now()
    });
    updateDbConnectionUI();
    return clean;
  }
  try {
    await setDoc(doc(firestore, 'warehouses', clean.id), clean, { merge: true });
    persistCachedAppData();
    return clean;
  } catch (err) {
    if (isNetworkLikeError(err)) {
      enqueueOfflineOp({
        key: `wh:${clean.id}`,
        type: 'saveWarehouse',
        whId: clean.id,
        payload: clean,
        updatedAt: clean.updatedAt || Date.now()
      });
      handleDbConnectionFailure(err);
      return clean;
    }
    handleDbConnectionFailure(err);
    throw err;
  }
}

export async function updateWarehouseFields(whId, fields) {
  assertSignedIn();
  const clean = stripUndefined(fields);
  if (isOfflineNow()) {
    enqueueOfflineOp({
      key: `wh-fields:${whId}`,
      type: 'updateWarehouseFields',
      whId,
      fields: clean,
      updatedAt: clean.updatedAt || Date.now()
    });
    updateDbConnectionUI();
    return;
  }
  try {
    await updateDoc(doc(firestore, 'warehouses', whId), clean);
    persistCachedAppData();
  } catch (err) {
    if (isNetworkLikeError(err)) {
      enqueueOfflineOp({
        key: `wh-fields:${whId}`,
        type: 'updateWarehouseFields',
        whId,
        fields: clean,
        updatedAt: clean.updatedAt || Date.now()
      });
      handleDbConnectionFailure(err);
      return;
    }
    handleDbConnectionFailure(err);
    throw err;
  }
}

export async function deleteWarehouseWithData(whId) {
  assertSignedIn();
  if (isOfflineNow()) {
    enqueueOfflineOp({
      key: `wh:${whId}`,
      type: 'deleteWarehouse',
      whId,
      updatedAt: Date.now()
    });
    updateDbConnectionUI();
    return;
  }
  try {
    const subcols = ['lists', 'items', 'locations'];
    for (const sub of subcols) {
      const snap = await getDocs(collection(firestore, 'warehouses', whId, sub));
      if (!snap.empty) {
        const batch = writeBatch(firestore);
        snap.docs.forEach(d => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(firestore, 'warehouses', whId));
    persistCachedAppData();
  } catch (err) {
    if (isNetworkLikeError(err)) {
      enqueueOfflineOp({
        key: `wh:${whId}`,
        type: 'deleteWarehouse',
        whId,
        updatedAt: Date.now()
      });
      handleDbConnectionFailure(err);
      return;
    }
    handleDbConnectionFailure(err);
    throw err;
  }
}

export async function saveSubcollectionDoc(whId, subcol, docObj) {
  assertSignedIn();
  if (!whId || !docObj || !docObj.id) {
    throw new Error('Missing warehouse ID or document ID.');
  }
  const clean = stripUndefined(docObj);
  if (isOfflineNow()) {
    enqueueOfflineOp({
      key: `sub:${whId}:${subcol}:${clean.id}`,
      type: 'saveSubdoc',
      whId,
      subcol,
      docId: clean.id,
      payload: clean,
      updatedAt: clean.updatedAt || Date.now()
    });
    updateDbConnectionUI();
    return clean;
  }
  try {
    await setDoc(doc(firestore, 'warehouses', whId, subcol, clean.id), clean, { merge: true });
    persistCachedAppData();
    return clean;
  } catch (err) {
    if (isNetworkLikeError(err)) {
      enqueueOfflineOp({
        key: `sub:${whId}:${subcol}:${clean.id}`,
        type: 'saveSubdoc',
        whId,
        subcol,
        docId: clean.id,
        payload: clean,
        updatedAt: clean.updatedAt || Date.now()
      });
      handleDbConnectionFailure(err);
      return clean;
    }
    handleDbConnectionFailure(err);
    throw err;
  }
}

export async function deleteSubcollectionDoc(whId, subcol, docId) {
  assertSignedIn();
  if (!whId || !docId) {
    throw new Error('Missing warehouse ID or document ID.');
  }
  if (isOfflineNow()) {
    enqueueOfflineOp({
      key: `sub:${whId}:${subcol}:${docId}`,
      type: 'deleteSubdoc',
      whId,
      subcol,
      docId,
      updatedAt: Date.now()
    });
    updateDbConnectionUI();
    return;
  }
  try {
    await deleteDoc(doc(firestore, 'warehouses', whId, subcol, docId));
    persistCachedAppData();
  } catch (err) {
    if (isNetworkLikeError(err)) {
      enqueueOfflineOp({
        key: `sub:${whId}:${subcol}:${docId}`,
        type: 'deleteSubdoc',
        whId,
        subcol,
        docId,
        updatedAt: Date.now()
      });
      handleDbConnectionFailure(err);
      return;
    }
    handleDbConnectionFailure(err);
    throw err;
  }
}

export async function saveGlobalFieldsSchema(fields) {
  assertSignedIn();
  const payload = {
    fields: (fields || []).map(stripUndefined),
    updatedAt: Date.now()
  };
  if (isOfflineNow()) {
    enqueueOfflineOp({
      key: 'meta:globalFields',
      type: 'saveGlobalFields',
      payload,
      updatedAt: payload.updatedAt
    });
    updateDbConnectionUI();
    return;
  }
  try {
    await setDoc(doc(firestore, 'meta', 'globalFields'), payload, { merge: true });
    persistCachedAppData();
  } catch (err) {
    if (isNetworkLikeError(err)) {
      enqueueOfflineOp({
        key: 'meta:globalFields',
        type: 'saveGlobalFields',
        payload,
        updatedAt: payload.updatedAt
      });
      handleDbConnectionFailure(err);
      return;
    }
    handleDbConnectionFailure(err);
    throw err;
  }
}