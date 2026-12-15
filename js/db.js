import {
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  writeBatch,
  runTransaction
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

function toTs(val) {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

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
  const incomingTs = toTs(clean.updatedAt) || Date.now();
  const payloadWithTs = { ...clean, updatedAt: incomingTs };

  if (isOfflineNow()) {
    enqueueOfflineOp({
      key: `wh:${clean.id}`,
      type: 'saveWarehouse',
      whId: clean.id,
      payload: payloadWithTs,
      updatedAt: incomingTs
    });
    updateDbConnectionUI();
    return payloadWithTs;
  }

  try {
    const ref = doc(firestore, 'warehouses', clean.id);
    await runTransaction(firestore, async (tx) => {
      const snap = await tx.get(ref);
      const existingTs = snap.exists() ? toTs(snap.data()?.updatedAt) : 0;
      if (snap.exists() && existingTs > incomingTs) {
        return;
      }
      tx.set(ref, payloadWithTs, { merge: true });
    });
    persistCachedAppData();
    return payloadWithTs;
  } catch (err) {
    if (isNetworkLikeError(err)) {
      enqueueOfflineOp({
        key: `wh:${clean.id}`,
        type: 'saveWarehouse',
        whId: clean.id,
        payload: payloadWithTs,
        updatedAt: incomingTs
      });
      handleDbConnectionFailure(err);
      return payloadWithTs;
    }
    handleDbConnectionFailure(err);
    throw err;
  }
}

export async function updateWarehouseFields(whId, fields) {
  assertSignedIn();
  const clean = stripUndefined(fields);
  const incomingTs = toTs(clean.updatedAt) || Date.now();
  const cleanWithTs = { ...clean, updatedAt: incomingTs };

  if (isOfflineNow()) {
    enqueueOfflineOp({
      key: `wh-fields:${whId}`,
      type: 'updateWarehouseFields',
      whId,
      fields: cleanWithTs,
      updatedAt: incomingTs
    });
    updateDbConnectionUI();
    return;
  }

  try {
    const ref = doc(firestore, 'warehouses', whId);
    await runTransaction(firestore, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const existingTs = toTs(snap.data()?.updatedAt);
      if (existingTs > incomingTs) {
        return;
      }
      tx.update(ref, cleanWithTs);
    });
    persistCachedAppData();
  } catch (err) {
    if (isNetworkLikeError(err)) {
      enqueueOfflineOp({
        key: `wh-fields:${whId}`,
        type: 'updateWarehouseFields',
        whId,
        fields: cleanWithTs,
        updatedAt: incomingTs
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
  const incomingTs = toTs(clean.updatedAt) || Date.now();
  const payloadWithTs = { ...clean, updatedAt: incomingTs };

  if (isOfflineNow()) {
    enqueueOfflineOp({
      key: `sub:${whId}:${subcol}:${clean.id}`,
      type: 'saveSubdoc',
      whId,
      subcol,
      docId: clean.id,
      payload: payloadWithTs,
      updatedAt: incomingTs
    });
    updateDbConnectionUI();
    return payloadWithTs;
  }

  try {
    const ref = doc(firestore, 'warehouses', whId, subcol, clean.id);
    await runTransaction(firestore, async (tx) => {
      const snap = await tx.get(ref);
      const existingTs = snap.exists() ? toTs(snap.data()?.updatedAt) : 0;
      if (snap.exists() && existingTs > incomingTs) {
        return;
      }
      tx.set(ref, payloadWithTs, { merge: true });
    });
    persistCachedAppData();
    return payloadWithTs;
  } catch (err) {
    if (isNetworkLikeError(err)) {
      enqueueOfflineOp({
        key: `sub:${whId}:${subcol}:${clean.id}`,
        type: 'saveSubdoc',
        whId,
        subcol,
        docId: clean.id,
        payload: payloadWithTs,
        updatedAt: incomingTs
      });
      handleDbConnectionFailure(err);
      return payloadWithTs;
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
  const updatedAt = Date.now();
  const payload = {
    fields: (fields || []).map(stripUndefined),
    updatedAt
  };

  if (isOfflineNow()) {
    enqueueOfflineOp({
      key: 'meta:globalFields',
      type: 'saveGlobalFields',
      payload,
      updatedAt
    });
    updateDbConnectionUI();
    return;
  }

  try {
    const ref = doc(firestore, 'meta', 'globalFields');
    await runTransaction(firestore, async (tx) => {
      const snap = await tx.get(ref);
      const existingTs = snap.exists() ? toTs(snap.data()?.updatedAt) : 0;
      if (snap.exists() && existingTs > updatedAt) {
        return;
      }
      tx.set(ref, payload, { merge: true });
    });
    persistCachedAppData();
  } catch (err) {
    if (isNetworkLikeError(err)) {
      enqueueOfflineOp({
        key: 'meta:globalFields',
        type: 'saveGlobalFields',
        payload,
        updatedAt
      });
      handleDbConnectionFailure(err);
      return;
    }
    handleDbConnectionFailure(err);
    throw err;
  }
}