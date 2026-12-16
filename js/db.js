import {
  doc,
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
  'cancelled'
]);

const BATCH_DELETE_CHUNK_SIZE = 450;
const docWriteQueues = new Map();
const lastIssuedTsByKey = new Map();

function runWithDocLock(lockKey, fn) {
  const prev = docWriteQueues.get(lockKey) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const tracked = next.finally(() => {
    if (docWriteQueues.get(lockKey) === tracked) {
      docWriteQueues.delete(lockKey);
    }
  });
  docWriteQueues.set(lockKey, tracked);
  return next;
}

function toTs(val) {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function nextMonotonicTs(lockKey, preferredTs = 0) {
  const prev = lastIssuedTsByKey.get(lockKey) || 0;
  const candidate = Math.max(Date.now(), toTs(preferredTs), prev + 1);
  lastIssuedTsByKey.set(lockKey, candidate);
  return candidate;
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

function queueOfflineAndUpdateUi(op, err = null) {
  enqueueOfflineOp(op);
  if (err) {
    handleDbConnectionFailure(err);
  }
  updateDbConnectionUI();
}

export async function saveWarehouseDoc(wh) {
  assertSignedIn();
  const clean = stripUndefined(wh);
  const lockKey = `wh:${clean.id}`;
  const incomingTs = nextMonotonicTs(lockKey, clean.updatedAt);
  const payloadWithTs = { ...clean, updatedAt: incomingTs };

  if (isOfflineNow()) {
    queueOfflineAndUpdateUi({
      key: `wh:${clean.id}`,
      type: 'saveWarehouse',
      whId: clean.id,
      payload: payloadWithTs,
      updatedAt: incomingTs
    });
    return payloadWithTs;
  }

  return runWithDocLock(lockKey, async () => {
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
        queueOfflineAndUpdateUi({
          key: `wh:${clean.id}`,
          type: 'saveWarehouse',
          whId: clean.id,
          payload: payloadWithTs,
          updatedAt: incomingTs
        }, err);
        return payloadWithTs;
      }
      handleDbConnectionFailure(err);
      throw err;
    }
  });
}

export async function updateWarehouseFields(whId, fields) {
  assertSignedIn();
  const clean = stripUndefined(fields);
  const lockKey = `wh:${whId}`;
  const incomingTs = nextMonotonicTs(lockKey, clean.updatedAt);
  const cleanWithTs = { ...clean, updatedAt: incomingTs };

  if (isOfflineNow()) {
    queueOfflineAndUpdateUi({
      key: `wh-fields:${whId}`,
      type: 'updateWarehouseFields',
      whId,
      fields: cleanWithTs,
      updatedAt: incomingTs
    });
    return;
  }

  return runWithDocLock(lockKey, async () => {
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
        queueOfflineAndUpdateUi({
          key: `wh-fields:${whId}`,
          type: 'updateWarehouseFields',
          whId,
          fields: cleanWithTs,
          updatedAt: incomingTs
        }, err);
        return;
      }
      handleDbConnectionFailure(err);
      throw err;
    }
  });
}

export async function deleteWarehouseWithData(whId) {
  assertSignedIn();
  const lockKey = `wh:${whId}`;
  const opTs = nextMonotonicTs(lockKey);

  if (isOfflineNow()) {
    queueOfflineAndUpdateUi({
      key: `wh:${whId}`,
      type: 'deleteWarehouse',
      whId,
      updatedAt: opTs
    });
    return;
  }

  return runWithDocLock(lockKey, async () => {
    try {
      const subcols = ['lists', 'items', 'locations'];
      for (const sub of subcols) {
        const snap = await getDocs(collection(firestore, 'warehouses', whId, sub));
        for (let i = 0; i < snap.docs.length; i += BATCH_DELETE_CHUNK_SIZE) {
          const chunk = snap.docs.slice(i, i + BATCH_DELETE_CHUNK_SIZE);
          const batch = writeBatch(firestore);
          chunk.forEach(d => batch.delete(d.ref));
          await batch.commit();
        }
      }
      await deleteDoc(doc(firestore, 'warehouses', whId));
      persistCachedAppData();
    } catch (err) {
      if (isNetworkLikeError(err)) {
        queueOfflineAndUpdateUi({
          key: `wh:${whId}`,
          type: 'deleteWarehouse',
          whId,
          updatedAt: opTs
        }, err);
        return;
      }
      handleDbConnectionFailure(err);
      throw err;
    }
  });
}

export async function saveSubcollectionDoc(whId, subcol, docObj) {
  assertSignedIn();
  if (!whId || !docObj || !docObj.id) {
    throw new Error('Missing warehouse ID or document ID.');
  }
  const clean = stripUndefined(docObj);
  const lockKey = `sub:${whId}:${subcol}:${clean.id}`;
  const incomingTs = nextMonotonicTs(lockKey, clean.updatedAt);
  const payloadWithTs = { ...clean, updatedAt: incomingTs };

  if (isOfflineNow()) {
    queueOfflineAndUpdateUi({
      key: lockKey,
      type: 'saveSubdoc',
      whId,
      subcol,
      docId: clean.id,
      payload: payloadWithTs,
      updatedAt: incomingTs
    });
    return payloadWithTs;
  }

  return runWithDocLock(lockKey, async () => {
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
        queueOfflineAndUpdateUi({
          key: lockKey,
          type: 'saveSubdoc',
          whId,
          subcol,
          docId: clean.id,
          payload: payloadWithTs,
          updatedAt: incomingTs
        }, err);
        return payloadWithTs;
      }
      handleDbConnectionFailure(err);
      throw err;
    }
  });
}

export async function deleteSubcollectionDoc(whId, subcol, docId, updatedAt = 0) {
  assertSignedIn();
  if (!whId || !docId) {
    throw new Error('Missing warehouse ID or document ID.');
  }
  const lockKey = `sub:${whId}:${subcol}:${docId}`;
  const opTs = nextMonotonicTs(lockKey, updatedAt);

  if (isOfflineNow()) {
    queueOfflineAndUpdateUi({
      key: lockKey,
      type: 'deleteSubdoc',
      whId,
      subcol,
      docId,
      updatedAt: opTs
    });
    return;
  }

  return runWithDocLock(lockKey, async () => {
    try {
      const ref = doc(firestore, 'warehouses', whId, subcol, docId);
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const existingTs = toTs(snap.data()?.updatedAt);
        if (existingTs > opTs) {
          return;
        }
        tx.delete(ref);
      });
      persistCachedAppData();
    } catch (err) {
      if (isNetworkLikeError(err)) {
        queueOfflineAndUpdateUi({
          key: lockKey,
          type: 'deleteSubdoc',
          whId,
          subcol,
          docId,
          updatedAt: opTs
        }, err);
        return;
      }
      handleDbConnectionFailure(err);
      throw err;
    }
  });
}

export async function saveGlobalFieldsSchema(fields) {
  assertSignedIn();
  const lockKey = 'meta:globalFields';
  const updatedAt = nextMonotonicTs(lockKey);
  const payload = {
    fields: (fields || []).map(stripUndefined),
    updatedAt
  };

  if (isOfflineNow()) {
    queueOfflineAndUpdateUi({
      key: lockKey,
      type: 'saveGlobalFields',
      payload,
      updatedAt
    });
    return;
  }

  return runWithDocLock(lockKey, async () => {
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
        queueOfflineAndUpdateUi({
          key: lockKey,
          type: 'saveGlobalFields',
          payload,
          updatedAt
        }, err);
        return;
      }
      handleDbConnectionFailure(err);
      throw err;
    }
  });
}