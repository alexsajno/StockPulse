import {
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

import { state } from './state.js';
import { firestore, handleDbConnectionFailure } from './firebase-sync.js';

function assertDbReady() {
  if (!state.currentUser || !firestore || !state.isDbOnline || !navigator.onLine) {
    throw new Error('Database connection is offline.');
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
  assertDbReady();
  try {
    await setDoc(doc(firestore, 'warehouses', wh.id), stripUndefined(wh), { merge: true });
    return wh;
  } catch (err) {
    handleDbConnectionFailure(err);
    throw err;
  }
}

export async function updateWarehouseFields(whId, fields) {
  assertDbReady();
  try {
    await updateDoc(doc(firestore, 'warehouses', whId), stripUndefined(fields));
  } catch (err) {
    handleDbConnectionFailure(err);
    throw err;
  }
}

export async function deleteWarehouseWithData(whId) {
  assertDbReady();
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
  } catch (err) {
    handleDbConnectionFailure(err);
    throw err;
  }
}

export async function saveSubcollectionDoc(whId, subcol, docObj) {
  assertDbReady();
  if (!whId || !docObj || !docObj.id) {
    throw new Error('Missing warehouse ID or document ID.');
  }
  try {
    await setDoc(doc(firestore, 'warehouses', whId, subcol, docObj.id), stripUndefined(docObj), { merge: true });
    return docObj;
  } catch (err) {
    handleDbConnectionFailure(err);
    throw err;
  }
}

export async function deleteSubcollectionDoc(whId, subcol, docId) {
  assertDbReady();
  if (!whId || !docId) {
    throw new Error('Missing warehouse ID or document ID.');
  }
  try {
    await deleteDoc(doc(firestore, 'warehouses', whId, subcol, docId));
  } catch (err) {
    handleDbConnectionFailure(err);
    throw err;
  }
}

export async function saveGlobalFieldsSchema(fields) {
  assertDbReady();
  try {
    await setDoc(doc(firestore, 'meta', 'globalFields'), {
      fields: (fields || []).map(stripUndefined),
      updatedAt: Date.now()
    }, { merge: true });
  } catch (err) {
    handleDbConnectionFailure(err);
    throw err;
  }
}