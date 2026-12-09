import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  onSnapshot,
  arrayUnion,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

import { EMBEDDED_FIREBASE_CONFIG, GLOBAL_SCHEMA_ID } from './config.js';
import { state, getActiveWarehouse, ensureValidActiveView } from './state.js';
import { t, formatText } from './i18n.js';
import { dbPut } from './db.js';
import {
  renderAll,
  renderItems,
  renderWarehouseSelector,
  updateAuthUI,
  updateWarehouseBadgeUI,
  showToast,
  openModal,
  closeModal
} from './render.js';

let firebaseApp = null;
export let auth = null;
export let firestore = null;

export function initFirebase() {
  try {
    firebaseApp = initializeApp(EMBEDDED_FIREBASE_CONFIG);
    auth = getAuth(firebaseApp);
    firestore = initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });

    onAuthStateChanged(auth, async (user) => {
      state.currentUser = user;
      updateAuthUI();
      if (user) {
        attachWarehouseCloudSync();
      } else {
        detachCloudListeners();
      }
    });
  } catch (err) {
    console.error('Firebase init error:', err);
    showToast(formatText('firebaseInitWarningMsg', { error: err.message }), 'error');
  }
}

export async function signInWithGoogle() {
  if (!auth) return;
  try {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
    showToast(t('signedInGoogleMsg'), 'success');
  } catch (err) {
    console.error(err);
    if (err.code === 'auth/unauthorized-domain') {
      const domain = window.location.hostname || 'file://';
      showToast(formatText('unauthorizedDomainError', { domain }), 'error');
    } else {
      showToast(err.message, 'error');
    }
  }
}

export async function emailSignIn(isRegister) {
  const email = document.getElementById('authEmail').value.trim();
  const pass = document.getElementById('authPass').value;
  if (!email || pass.length < 6) {
    showToast(t('invalidEmailOrPassError'), 'error');
    return;
  }
  try {
    if (isRegister) {
      await createUserWithEmailAndPassword(auth, email, pass);
      showToast(t('accountCreatedSignedInMsg'), 'success');
    } else {
      await signInWithEmailAndPassword(auth, email, pass);
      showToast(t('signedInMsg'), 'success');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

export async function signOutFirebase() {
  if (!auth) return;
  await signOut(auth);
  showToast(t('signedOutMsg'), 'info');
}

export function detachCloudListeners() {
  state.cloudListeners.forEach(unsub => { try { unsub(); } catch (_) {} });
  state.cloudListeners = [];
}

export function attachWarehouseCloudSync() {
  detachCloudListeners();
  if (!state.currentUser || !firestore) {
    updateWarehouseBadgeUI();
    return;
  }

  const unsubGlobalFields = onSnapshot(doc(firestore, 'meta', 'globalFields'), async (snap) => {
    if (snap.exists()) {
      const fields = snap.data().fields || [];
      state.globalFields = fields;
      await dbPut('schema', { scopeId: GLOBAL_SCHEMA_ID, fields });
      renderItems();
    }
  }, (err) => console.warn('Global fields snapshot error:', err));
  state.cloudListeners.push(unsubGlobalFields);

  const wh = getActiveWarehouse();
  if (!wh || !wh.cloudSynced) {
    updateWarehouseBadgeUI();
    return;
  }

  const whId = wh.id;

  const unsubWh = onSnapshot(doc(firestore, 'warehouses', whId), async (snap) => {
    if (snap.exists()) {
      const data = snap.data();
      data.cloudSynced = true;
      const idx = state.warehouses.findIndex(w => w.id === whId);
      if (idx >= 0) state.warehouses[idx] = { ...state.warehouses[idx], ...data };
      await dbPut('warehouses', state.warehouses[idx]);
      renderWarehouseSelector();
      updateWarehouseBadgeUI();
    }
  }, (err) => console.warn('Warehouse snapshot error:', err));

  const unsubLists = onSnapshot(collection(firestore, 'warehouses', whId, 'lists'), async (snap) => {
    const cloudLists = [];
    for (const d of snap.docs) {
      const item = d.data();
      cloudLists.push(item);
      await dbPut('lists', item);
    }
    state.lists = [
      ...state.lists.filter(l => l.warehouseId !== whId),
      ...cloudLists
    ];
    ensureValidActiveView();
    renderAll();
  });

  const unsubItems = onSnapshot(collection(firestore, 'warehouses', whId, 'items'), async (snap) => {
    const cloudItems = [];
    for (const d of snap.docs) {
      const item = d.data();
      cloudItems.push(item);
      await dbPut('items', item);
    }
    state.items = [
      ...state.items.filter(i => i.warehouseId !== whId),
      ...cloudItems
    ];
    renderAll();
  });

  const unsubLocs = onSnapshot(collection(firestore, 'warehouses', whId, 'locations'), async (snap) => {
    const cloudLocs = [];
    for (const d of snap.docs) {
      const loc = d.data();
      cloudLocs.push(loc);
      await dbPut('locations', loc);
    }
    state.locations = [
      ...state.locations.filter(l => l.warehouseId !== whId),
      ...cloudLocs
    ];
    renderAll();
  });

  state.cloudListeners.push(unsubWh, unsubLists, unsubItems, unsubLocs);
  updateWarehouseBadgeUI();
}

export async function pushSingleWarehouseDataToCloud(whId) {
  if (!state.currentUser || !firestore) return;
  const wh = state.warehouses.find(w => w.id === whId);
  if (!wh) return;

  const user = state.currentUser;
  const memberUids = Array.from(new Set([...(wh.memberUids || []), user.uid]));
  const memberEmails = Array.from(new Set([...(wh.memberEmails || []), user.email].filter(Boolean)));
  wh.ownerUid = wh.ownerUid || user.uid;
  wh.memberUids = memberUids;
  wh.memberEmails = memberEmails;
  wh.cloudSynced = true;
  wh.updatedAt = Date.now();

  await dbPut('warehouses', wh);
  await setDoc(doc(firestore, 'warehouses', wh.id), {
    id: wh.id,
    name: wh.name,
    accessKey: wh.accessKey,
    ownerUid: wh.ownerUid,
    memberUids: wh.memberUids,
    memberEmails: wh.memberEmails,
    updatedAt: wh.updatedAt
  }, { merge: true });

  const batch = writeBatch(firestore);
  const whLists = state.lists.filter(l => l.warehouseId === wh.id);
  const whItems = state.items.filter(i => i.warehouseId === wh.id);
  const whLocs = state.locations.filter(l => l.warehouseId === wh.id);

  whLists.forEach(l => batch.set(doc(firestore, 'warehouses', wh.id, 'lists', l.id), l));
  whItems.forEach(i => batch.set(doc(firestore, 'warehouses', wh.id, 'items', i.id), i));
  whLocs.forEach(loc => batch.set(doc(firestore, 'warehouses', wh.id, 'locations', loc.id), loc));
  batch.set(doc(firestore, 'meta', 'globalFields'), { fields: state.globalFields || [] });

  await batch.commit();
}

export async function pushWarehouseToCloud() {
  if (!state.currentUser) {
    openModal('cloudModal');
    showToast(t('signInBeforeSyncMsg'), 'info');
    return;
  }
  const wh = getActiveWarehouse();
  if (!wh) return;

  try {
    await pushSingleWarehouseDataToCloud(wh.id);
    attachWarehouseCloudSync();
    showToast(t('warehouseSyncedMsg'), 'success');
  } catch (err) {
    console.error(err);
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
  }
}

export async function syncDocToCloudForWarehouse(whId, subcol, docId, data) {
  if (!state.currentUser || !firestore || !whId) return;
  const wh = state.warehouses.find(w => w.id === whId);
  if (!wh || !wh.cloudSynced) return;
  try {
    await setDoc(doc(firestore, 'warehouses', whId, subcol, docId), data, { merge: true });
  } catch (err) {
    console.warn('Background cloud write failed:', err);
  }
}

export async function deleteDocFromCloudForWarehouse(whId, subcol, docId) {
  if (!state.currentUser || !firestore || !whId) return;
  const wh = state.warehouses.find(w => w.id === whId);
  if (!wh || !wh.cloudSynced) return;
  try {
    await deleteDoc(doc(firestore, 'warehouses', whId, subcol, docId));
  } catch (err) {
    console.warn('Background cloud delete failed:', err);
  }
}

export async function syncGlobalFieldsToCloud() {
  if (!state.currentUser || !firestore) return;
  try {
    await setDoc(doc(firestore, 'meta', 'globalFields'), { fields: state.globalFields || [] }, { merge: true });
  } catch (err) {
    console.warn('Global fields cloud write failed:', err);
  }
}

export async function updateWarehouseDocInCloud(whId, fields) {
  if (!state.currentUser || !firestore) return;
  await updateDoc(doc(firestore, 'warehouses', whId), fields);
}

export async function submitJoinWarehouse(onJoinedSwitchWarehouse) {
  if (!state.currentUser) {
    closeModal('joinWarehouseModal');
    openModal('cloudModal');
    showToast(t('signInBeforeJoinMsg'), 'info');
    return;
  }
  const raw = document.getElementById('joinInviteInput').value.trim();
  if (!raw.includes('::')) {
    showToast(t('invalidInviteFormatError'), 'error');
    return;
  }
  const [whId, key] = raw.split('::').map(s => s.trim());
  if (!whId || !key) {
    showToast(t('missingIdOrKeyError'), 'error');
    return;
  }

  try {
    const whRef = doc(firestore, 'warehouses', whId);
    const snap = await getDoc(whRef);
    if (!snap.exists()) {
      showToast(t('warehouseNotFoundError'), 'error');
      return;
    }
    const whData = snap.data();
    if (whData.accessKey !== key) {
      showToast(t('invalidAccessKeyError'), 'error');
      return;
    }

    const user = state.currentUser;
    await updateDoc(whRef, {
      memberUids: arrayUnion(user.uid),
      ...(user.email ? { memberEmails: arrayUnion(user.email) } : {})
    });

    const joinedWh = {
      ...whData,
      memberUids: Array.from(new Set([...(whData.memberUids || []), user.uid])),
      memberEmails: Array.from(new Set([...(whData.memberEmails || []), user.email].filter(Boolean))),
      cloudSynced: true
    };

    await dbPut('warehouses', joinedWh);
    const existingIdx = state.warehouses.findIndex(w => w.id === joinedWh.id);
    if (existingIdx >= 0) state.warehouses[existingIdx] = joinedWh;
    else state.warehouses.push(joinedWh);

    document.getElementById('joinInviteInput').value = '';
    closeModal('joinWarehouseModal');
    await onJoinedSwitchWarehouse(joinedWh.id);
    showToast(formatText('unlockedAndJoinedMsg', { warehouse: joinedWh.name }), 'success');
  } catch (err) {
    console.error(err);
    showToast(formatText('joinFailedError', { error: err.message }), 'error');
  }
}