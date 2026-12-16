import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  deleteUser,
  reauthenticateWithPopup,
  reauthenticateWithCredential,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  setDoc,
  deleteDoc,
  getDocFromServer,
  getDocs,
  updateDoc,
  runTransaction,
  collection,
  query,
  where,
  onSnapshot,
  writeBatch,
  arrayUnion,
  arrayRemove
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

import { EMBEDDED_FIREBASE_CONFIG } from './config.js';
import { deleteWarehouseWithData } from './db.js';
import {
  state,
  uiState,
  getActiveWarehouse,
  clearActiveWarehouseSelection,
  ensureValidActiveView,
  resetAppDataState,
  extractJoinParamsFromCurrentUrl,
  clearJoinParamsFromCurrentUrl,
  parseInviteInput,
  syncItemDiffHighlights,
  syncListDiffHighlights,
  applyActiveSyncHighlightsToDom,
  markLocalMutation,
  hasRecentLocalMutation,
  enqueueOfflineOp,
  clearOfflineQueue,
  persistOfflineQueue,
  persistCachedAppData
} from './state.js';
import { isItemQtyAdjustInFlight } from './actions.js';
import { t, formatText, getLocalizedAuthError } from './i18n.js';
import {
  renderAll,
  renderItems,
  renderSidebarLists,
  updateAuthUI,
  updateDbConnectionUI,
  updateWarehouseBadgeUI,
  showToast,
  openModal,
  closeModal
} from './render.js';

let firebaseApp = null;
export let auth = null;
export let firestore = null;
let healthCheckTimer = null;
const subcollectionRetryState = new Map();
let activeFlushPromise = null;
let wasEverDisconnected = false;

const NETWORK_ERROR_CODES = new Set([
  'unavailable',
  'deadline-exceeded',
  'cancelled',
  'failed-precondition'
]);

const RETRY_DELAYS_MS = [400, 800, 1500, 2500];
const INITIAL_BOOT_TIMEOUT_MS = 4000;

function toTs(val) {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function ensureAuthReady() {
  if (auth) return true;
  if (!firebaseApp) {
    firebaseApp = initializeApp(EMBEDDED_FIREBASE_CONFIG);
  }
  auth = getAuth(firebaseApp);
  if (!firestore) {
    firestore = initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager()
      })
    });
  }
  return Boolean(auth);
}

function ensureAuthReady() {
  if (auth) return true;
  if (!firebaseApp) {
    firebaseApp = initializeApp(EMBEDDED_FIREBASE_CONFIG);
  }
  auth = getAuth(firebaseApp);
  if (!firestore) {
    firestore = initializeFirestore(firebaseApp, {
      localCache: memoryLocalCache()
    });
  }
  return Boolean(auth);
}

function clearAuthInputs({ includeEmail = false } = {}) {
  if (includeEmail) {
    const emailEl = document.getElementById('authEmail');
    if (emailEl) emailEl.value = '';
  }
  const passEl = document.getElementById('authPass');
  if (passEl) passEl.value = '';
}

function clearJoinWarehouseInput() {
  const inp = document.getElementById('joinInviteInput');
  if (inp) inp.value = '';
}

function renderWithHighlights() {
  renderAll();
  requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
}

function markInitialDataLoaded() {
  state.initialDataLoaded = true;
  ensureValidActiveView();
  renderWithHighlights();
}

function cleanupRemovedWarehouseMaps(validIdsSet) {
  if (uiState.prevItemSnapshots) {
    for (const key of uiState.prevItemSnapshots.keys()) {
      if (!validIdsSet.has(key)) uiState.prevItemSnapshots.delete(key);
    }
  }
  if (uiState.prevListSnapshots) {
    for (const key of uiState.prevListSnapshots.keys()) {
      if (!validIdsSet.has(key)) uiState.prevListSnapshots.delete(key);
    }
  }
  if (uiState.hydratedWarehouseIds) {
    for (const whId of uiState.hydratedWarehouseIds) {
      if (!validIdsSet.has(whId)) uiState.hydratedWarehouseIds.delete(whId);
    }
  }
}

function clearWarehouseRetryTimer(whId) {
  const entry = subcollectionRetryState.get(whId);
  if (entry?.timer) {
    clearTimeout(entry.timer);
  }
  subcollectionRetryState.delete(whId);
}

function scheduleSubcollectionRetry(whId, label, err) {
  if (err?.code === 'permission-denied') {
    const current = subcollectionRetryState.get(whId) || { timer: null, count: 0 };
    if (current.count < RETRY_DELAYS_MS.length) {
      const delay = RETRY_DELAYS_MS[current.count];
      if (current.timer) clearTimeout(current.timer);
      const timer = setTimeout(async () => {
        subcollectionRetryState.delete(whId);
        if (!auth?.currentUser || !firestore) return;
        if (!state.warehouses.some(w => w.id === whId)) return;
        try {
          await getDocFromServer(doc(firestore, 'warehouses', whId));
        } catch (_) {}
        if (auth?.currentUser && state.warehouses.some(w => w.id === whId)) {
          attachWarehouseSubcollections(whId, true);
        }
      }, delay);
      subcollectionRetryState.set(whId, { timer, count: current.count + 1 });
      return;
    }
  }
  console.error(`${label} snapshot error (${whId}):`, err);
  handleDbConnectionFailure(err);
}

function highlightParentListsForItems(prevWhItems, nextWhItems) {
  if (!prevWhItems || prevWhItems.length === 0) return;

  const prevById = new Map(prevWhItems.map(i => [i.id, i]));
  const nextById = new Map(nextWhItems.map(i => [i.id, i]));
  const affectedListIds = new Set();

  for (const [id, nextItem] of nextById.entries()) {
    const prevItem = prevById.get(id);
    const isNew = !prevItem;
    const isChanged = prevItem && (
      prevItem.name !== nextItem.name ||
      prevItem.listId !== nextItem.listId ||
      prevItem.location !== nextItem.location ||
      Number(prevItem.quantity ?? 0) !== Number(nextItem.quantity ?? 0) ||
      Number(prevItem.minQuantity ?? 0) !== Number(nextItem.minQuantity ?? 0) ||
      toTs(prevItem.updatedAt) !== toTs(nextItem.updatedAt)
    );

    if ((isNew || isChanged) && nextItem.listId) {
      const isLocalItemChange = hasRecentLocalMutation(id, nextItem.updatedAt);
      const isLocalListChange = hasRecentLocalMutation(nextItem.listId);

      if (!isLocalItemChange && !isLocalListChange) {
        affectedListIds.add(nextItem.listId);
      }
    }
  }

  if (affectedListIds.size === 0) return;

  for (const listId of affectedListIds) {
    uiState.highlightedListIds.add(listId);
    const key = `list:${listId}`;
    if (!uiState.highlightTimers.has(key)) {
      uiState.highlightStartedAt.set(listId, Date.now());
      const timer = setTimeout(() => {
        uiState.highlightTimers.delete(key);
        uiState.highlightStartedAt.delete(listId);
        uiState.highlightedListIds.delete(listId);
        renderSidebarLists();
        requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
      }, 2150);
      uiState.highlightTimers.set(key, timer);
    }
  }
}

async function replaySingleOfflineOp(op) {
  switch (op.type) {
    case 'saveWarehouse': {
      const opTs = toTs(op.updatedAt ?? op.payload?.updatedAt);
      markLocalMutation(op.whId, opTs);
      const ref = doc(firestore, 'warehouses', op.whId);
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists() && toTs(snap.data()?.updatedAt) > opTs) {
          return;
        }
        tx.set(ref, {
          ...op.payload,
          updatedAt: opTs || Date.now(),
          cloudSynced: true
        }, { merge: true });
      });
      break;
    }
    case 'updateWarehouseFields': {
      const opTs = toTs(op.updatedAt ?? op.fields?.updatedAt);
      markLocalMutation(op.whId, opTs);
      const ref = doc(firestore, 'warehouses', op.whId);
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        if (toTs(snap.data()?.updatedAt) > opTs) {
          return;
        }
        tx.update(ref, {
          ...op.fields,
          ...(opTs ? { updatedAt: opTs } : {})
        });
      });
      break;
    }
    case 'deleteWarehouse': {
      const subcols = ['lists', 'items', 'locations'];
      for (const sub of subcols) {
        const snap = await getDocs(collection(firestore, 'warehouses', op.whId, sub));
        if (!snap.empty) {
          const batch = writeBatch(firestore);
          snap.docs.forEach(d => batch.delete(d.ref));
          await batch.commit();
        }
      }
      await deleteDoc(doc(firestore, 'warehouses', op.whId));
      break;
    }
    case 'joinWarehouse': {
      markLocalMutation(op.whId);
      const whRef = doc(firestore, 'warehouses', op.whId);
      const updates = {
        memberUids: arrayUnion(op.userUid)
      };
      if (op.userEmail) {
        updates.memberEmails = arrayUnion(op.userEmail);
      }
      await updateDoc(whRef, updates);
      break;
    }
    case 'saveSubdoc': {
      const opTs = toTs(op.updatedAt ?? op.payload?.updatedAt);
      markLocalMutation(op.docId, opTs);
      if (op.payload?.listId) markLocalMutation(op.payload.listId, opTs);
      const ref = doc(firestore, 'warehouses', op.whId, op.subcol, op.docId);
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists() && toTs(snap.data()?.updatedAt) > opTs) {
          return;
        }
        tx.set(ref, {
          ...op.payload,
          ...(opTs ? { updatedAt: opTs } : {})
        }, { merge: true });
      });
      break;
    }
    case 'deleteSubdoc': {
      const opTs = toTs(op.updatedAt);
      markLocalMutation(op.docId, opTs);
      const ref = doc(firestore, 'warehouses', op.whId, op.subcol, op.docId);
      if (opTs > 0) {
        await runTransaction(firestore, async (tx) => {
          const snap = await tx.get(ref);
          if (snap.exists() && toTs(snap.data()?.updatedAt) > opTs) {
            return;
          }
          tx.delete(ref);
        });
      } else {
        await deleteDoc(ref);
      }
      break;
    }
    case 'saveGlobalFields': {
      const opTs = toTs(op.updatedAt ?? op.payload?.updatedAt);
      const ref = doc(firestore, 'meta', 'globalFields');
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists() && toTs(snap.data()?.updatedAt) > opTs) {
          return;
        }
        tx.set(ref, {
          ...op.payload,
          ...(opTs ? { updatedAt: opTs } : {})
        }, { merge: true });
      });
      break;
    }
    case 'leaveWarehouse': {
      const updates = {
        memberUids: arrayRemove(op.userUid)
      };
      if (op.userEmail) {
        updates.memberEmails = arrayRemove(op.userEmail);
      }
      await updateDoc(doc(firestore, 'warehouses', op.whId), updates);
      break;
    }
    case 'removeMember': {
      const opTs = toTs(op.updatedAt) || Date.now();
      markLocalMutation(op.whId, opTs);
      const ref = doc(firestore, 'warehouses', op.whId);
      await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        if (toTs(snap.data()?.updatedAt) > opTs) {
          return;
        }
        const updates = { updatedAt: opTs };
        if (op.memberUid) updates.memberUids = arrayRemove(op.memberUid);
        if (op.memberEmail) updates.memberEmails = arrayRemove(op.memberEmail);
        tx.update(ref, updates);
      });
      break;
    }
    default:
      break;
  }
}

async function runFlushOfflineQueueInternal() {
  const activeUser = auth?.currentUser || state.currentUser;
  if (!activeUser || !firestore || !navigator.onLine) return;
  if (!Array.isArray(uiState.pendingOfflineOps) || uiState.pendingOfflineOps.length === 0) return;

  const opsToReplay = [...uiState.pendingOfflineOps];
  const skippedWhIds = new Set();
  const remainingOps = [];
  let failedCount = 0;

<<<<<<< HEAD
  try {
    for (const op of opsToReplay) {
      if (op.whId && skippedWhIds.has(op.whId) && op.type !== 'leaveWarehouse') {
        continue;
      }
      try {
        await replaySingleOfflineOp(op);
        if (op.type === 'deleteWarehouse' && op.whId) {
          skippedWhIds.add(op.whId);
        }
      } catch (err) {
        if (!navigator.onLine || (err && NETWORK_ERROR_CODES.has(err.code))) {
          remainingOps.push(op);
          handleDbConnectionFailure(err);
          break;
        }
        console.error('Failed to replay offline op:', op, err);
        failedCount += 1;
=======
  for (const op of opsToReplay) {
    if (op.whId && skippedWhIds.has(op.whId) && op.type !== 'leaveWarehouse') {
      continue;
    }
    try {
      await replaySingleOfflineOp(op);
      if (op.type === 'deleteWarehouse' && op.whId) {
        skippedWhIds.add(op.whId);
>>>>>>> origin/main
      }
    } catch (err) {
      if (!navigator.onLine || (err && NETWORK_ERROR_CODES.has(err.code))) {
        remainingOps.push(op);
        handleDbConnectionFailure(err);
        break;
      }
      console.error('Failed to replay offline op:', op, err);
      failedCount += 1;
    }
<<<<<<< HEAD

    const newlyQueued = uiState.pendingOfflineOps.filter(
      existing => !opsToReplay.includes(existing)
    );
    uiState.pendingOfflineOps = [...remainingOps, ...newlyQueued].filter(
      existing => !(existing.whId && skippedWhIds.has(existing.whId) && existing.type !== 'leaveWarehouse')
    );
    updateDbConnectionUI();

    if (failedCount > 0) {
      showToast(formatText('offlineSyncPartialFailedMsg', { count: failedCount }), 'error');
    }
  } finally {
    isFlushingOfflineQueue = false;
=======
>>>>>>> origin/main
  }

  const newlyQueued = uiState.pendingOfflineOps.filter(
    existing => !opsToReplay.includes(existing)
  );
  uiState.pendingOfflineOps = [...remainingOps, ...newlyQueued].filter(
    existing => !(existing.whId && skippedWhIds.has(existing.whId) && existing.type !== 'leaveWarehouse')
  );
  persistOfflineQueue();
  persistCachedAppData();
  updateDbConnectionUI();

  if (failedCount > 0) {
    showToast(formatText('offlineSyncPartialFailedMsg', { count: failedCount }), 'error');
  }
}

export async function flushOfflineQueue() {
  if (activeFlushPromise) {
    return activeFlushPromise;
  }
  activeFlushPromise = runFlushOfflineQueueInternal().finally(() => {
    activeFlushPromise = null;
  });
  return activeFlushPromise;
}

export function setDbOnlineStatus(online) {
  const next = Boolean(online && navigator.onLine);
  const prev = state.isDbOnline;
  state.dbConnectionChecked = true;

  if (!next) {
    wasEverDisconnected = true;
  }

  state.isDbOnline = next;
  updateAuthUI();

  if (next && !prev && wasEverDisconnected) {
    showToast(t('dbConnectionRestoredMsg'), 'success');
  }
}

export function handleDbConnectionFailure(err) {
  if (!state.initialDataLoaded) {
    state.initialDataLoaded = true;
  }
  if (!navigator.onLine || (err && NETWORK_ERROR_CODES.has(err.code))) {
    setDbOnlineStatus(false);
  } else {
    state.dbConnectionChecked = true;
    updateAuthUI();
  }
}

export async function verifyServerConnection() {
  if (!navigator.onLine || !firestore) {
    setDbOnlineStatus(false);
    return false;
  }
  if (!state.currentUser) {
    setDbOnlineStatus(navigator.onLine);
    return navigator.onLine;
  }
  try {
    await getDocFromServer(doc(firestore, 'meta', 'schemaAdmins'));
    setDbOnlineStatus(true);
    return true;
  } catch (err) {
    if (err && err.code === 'permission-denied') {
      setDbOnlineStatus(true);
      return true;
    }
    console.warn('Firestore server connection check failed:', err);
    setDbOnlineStatus(false);
    return false;
  }
}

async function flushAndAttachCloudSync() {
  if (!state.currentUser) return;
  await flushOfflineQueue();
  attachUserCloudSync();
}

function startConnectionHealthMonitor() {
  if (healthCheckTimer) clearInterval(healthCheckTimer);

  window.addEventListener('online', async () => {
    const ok = await verifyServerConnection();
    if (state.currentUser && ok) {
      await flushAndAttachCloudSync();
    }
  });

  window.addEventListener('offline', () => {
    setDbOnlineStatus(false);
  });

  healthCheckTimer = setInterval(() => {
    if (!navigator.onLine) {
      setDbOnlineStatus(false);
    } else if (state.currentUser && !state.isDbOnline) {
      verifyServerConnection().then(async (ok) => {
        if (ok) {
          await flushAndAttachCloudSync();
        }
      });
    } else if (state.currentUser && uiState.pendingOfflineOps?.length > 0 && !activeFlushPromise) {
      flushOfflineQueue();
    }
  }, 5000);
}

export function initFirebase() {
  try {
    state.pendingJoinInvite = extractJoinParamsFromCurrentUrl();
    ensureAuthReady();

    if (!navigator.onLine) {
      state.dbConnectionChecked = true;
      wasEverDisconnected = true;
    }

    if ((state.warehouses?.length > 0) || (uiState.pendingOfflineOps?.length > 0)) {
      renderAll();
    }

    startConnectionHealthMonitor();

    onAuthStateChanged(auth, async (user) => {
      const hadAuthInitialized = state.authInitialized;
      const previousUserId = state.currentUser?.uid || null;
      const nextUserId = user?.uid || null;

      if (previousUserId !== nextUserId) {
        state.initialDataLoaded = false;
        if (nextUserId) {
          state.warehousesLoaded = false;
          clearActiveWarehouseSelection();
        }
      }

      state.currentUser = user;
      state.authInitialized = true;

      if (user) {
        updateAuthUI();
        const online = await verifyServerConnection();
        if (online) {
          await flushAndAttachCloudSync();
        } else {
          state.initialDataLoaded = true;
          renderAll();
        }
        if (state.pendingJoinInvite) {
          const pending = state.pendingJoinInvite;
          state.pendingJoinInvite = null;
          clearJoinParamsFromCurrentUrl();
          await joinWarehouseByIdAndKey(pending.warehouseId, pending.accessKey);
        }
      } else {
        detachAllCloudListeners();
        const hasCachedData = (state.warehouses?.length > 0) || (uiState.pendingOfflineOps?.length > 0);
        if (!hadAuthInitialized && hasCachedData) {
          resetAppDataState({ clearActiveWarehouse: false, preserveCache: true });
          state.isDbOnline = false;
          state.dbConnectionChecked = true;
          state.initialDataLoaded = true;
          renderAll();
        } else {
          resetAppDataState({ clearActiveWarehouse: true, preserveCache: false });
          state.isDbOnline = false;
          state.dbConnectionChecked = true;
          state.initialDataLoaded = true;
          renderAll();
        }
      }
    });
  } catch (err) {
    console.error('Firebase init error:', err);
    state.authInitialized = true;
    state.initialDataLoaded = true;
    setDbOnlineStatus(false);
    renderAll();
    showToast(formatText('firebaseInitWarningMsg', { error: err.message }), 'error');
  }
}

export async function signInWithGoogle() {
  if (!ensureAuthReady()) return;
  try {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
    clearAuthInputs({ includeEmail: true });
    closeModal('cloudModal');
    showToast(t('signedInGoogleMsg'), 'success');
  } catch (err) {
    console.error('Google sign-in error:', err);
    if (err.code === 'auth/unauthorized-domain') {
      const domain = window.location.hostname || 'file://';
      showToast(formatText('unauthorizedDomainError', { domain }), 'error');
    } else if (err.code === 'auth/network-request-failed') {
      showToast(getLocalizedAuthError(err, 'login') || err.message, 'error');
    } else if (err.code !== 'auth/popup-closed-by-user' && err.code !== 'auth/cancelled-popup-request') {
      showToast(err.message, 'error');
    }
  }
}

export async function emailSignIn(isRegister) {
  if (!ensureAuthReady()) return;
  const email = (document.getElementById('authEmail')?.value || '').trim();
  const pass = document.getElementById('authPass')?.value || '';
  if (!email || pass.length < 6) {
    showToast(t('invalidEmailOrPassError'), 'error');
    return;
  }
  try {
    if (isRegister) {
      await createUserWithEmailAndPassword(auth, email, pass);
      clearAuthInputs({ includeEmail: false });
      closeModal('cloudModal');
      showToast(t('accountCreatedSignedInMsg'), 'success');
    } else {
      await signInWithEmailAndPassword(auth, email, pass);
      clearAuthInputs({ includeEmail: false });
      closeModal('cloudModal');
      showToast(t('signedInMsg'), 'success');
    }
  } catch (err) {
    console.error('Email auth error:', err);
    showToast(getLocalizedAuthError(err, isRegister ? 'register' : 'login') || err.message, 'error');
  }
}

export async function sendPasswordReset() {
  if (!ensureAuthReady()) return;
  const emailInput = document.getElementById('authEmail');
  const email = (emailInput?.value || '').trim();
  if (!email || !email.includes('@')) {
    showToast(t('resetPasswordEnterEmailError'), 'error');
    emailInput?.focus();
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    showToast(formatText('resetPasswordSentMsg', { email }), 'success');
  } catch (err) {
    console.error('Password reset error:', err);
    showToast(getLocalizedAuthError(err, 'login') || err.message, 'error');
  }
}

export async function signOutFirebase() {
  if (!ensureAuthReady()) return;
  if (!state.isDbOnline || !navigator.onLine) {
    showToast(t('offlineActionBlockedError'), 'error');
    return;
  }
  detachAllCloudListeners();
  resetAppDataState({ clearActiveWarehouse: true, preserveCache: false });
  state.currentUser = null;
  state.isDbOnline = false;
  state.dbConnectionChecked = true;
  state.initialDataLoaded = true;
  clearAuthInputs({ includeEmail: true });
  clearJoinWarehouseInput();
  closeModal('cloudModal');
  renderAll();
  try {
    await signOut(auth);
  } catch (err) {
    console.error('Sign out error:', err);
  }
  showToast(t('signedOutMsg'), 'info');
}

function rebuildFlatWarehouseListeners() {
  const flat = [];
  for (const unsubs of uiState.warehouseSubListeners.values()) {
    if (Array.isArray(unsubs)) {
      flat.push(...unsubs);
    }
  }
  state.warehouseListeners = flat;
}

export function detachWarehouseListeners(whId = null) {
  if (whId) {
    clearWarehouseRetryTimer(whId);
    const unsubs = uiState.warehouseSubListeners.get(whId);
    if (Array.isArray(unsubs)) {
      unsubs.forEach(unsub => { try { unsub(); } catch (_) {} });
    }
    uiState.warehouseSubListeners.delete(whId);
    rebuildFlatWarehouseListeners();
    return;
  }

  for (const id of Array.from(subcollectionRetryState.keys())) {
    clearWarehouseRetryTimer(id);
  }
  for (const unsubs of uiState.warehouseSubListeners.values()) {
    if (Array.isArray(unsubs)) {
      unsubs.forEach(unsub => { try { unsub(); } catch (_) {} });
    }
  }
  uiState.warehouseSubListeners.clear();
  state.warehouseListeners.forEach(unsub => { try { unsub(); } catch (_) {} });
  state.warehouseListeners = [];
}

export function detachAllCloudListeners() {
  detachWarehouseListeners();
  state.globalListeners.forEach(unsub => { try { unsub(); } catch (_) {} });
  state.globalListeners = [];
}

function getPendingOpKeysSet() {
  return new Set((uiState.pendingOfflineOps || []).map(op => op.key).filter(Boolean));
}

async function hydrateActiveWarehouseData(userUid, userEmailLower, activeWh) {
  if (!firestore || !state.currentUser || !navigator.onLine) {
    markInitialDataLoaded();
    return;
  }

  try {
    const [adminsSnap, fieldsSnap] = await Promise.all([
      getDocFromServer(doc(firestore, 'meta', 'schemaAdmins')).catch(() => null),
      getDocFromServer(doc(firestore, 'meta', 'globalFields')).catch(() => null)
    ]);

    if (adminsSnap) {
      if (adminsSnap.exists() && Array.isArray(adminsSnap.data().adminEmails)) {
        const normalized = adminsSnap.data().adminEmails.map(e => String(e || '').trim().toLowerCase());
        state.isSchemaAdmin = Boolean(userEmailLower && normalized.includes(userEmailLower));
      } else {
        state.isSchemaAdmin = false;
      }
    }

    if (fieldsSnap && !getPendingOpKeysSet().has('meta:globalFields')) {
      state.globalFields = fieldsSnap.exists() ? (fieldsSnap.data().fields || []) : [];
    }
  } catch (_) {}

  if (activeWh && auth?.currentUser?.uid === userUid) {
    const whId = activeWh.id;
    try {
      const [listsSnap, itemsSnap, locsSnap] = await Promise.all([
        getDocs(collection(firestore, 'warehouses', whId, 'lists')).catch(() => null),
        getDocs(collection(firestore, 'warehouses', whId, 'items')).catch(() => null),
        getDocs(collection(firestore, 'warehouses', whId, 'locations')).catch(() => null)
      ]);

      if (auth?.currentUser?.uid === userUid) {
        if (listsSnap) {
          const remoteLists = listsSnap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }));
          state.lists = [
            ...state.lists.filter(l => l.warehouseId !== whId),
            ...mergePendingSubdocs(whId, 'lists', remoteLists)
          ];
        }
        if (itemsSnap) {
          const remoteItems = itemsSnap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }));
          state.items = [
            ...state.items.filter(i => i.warehouseId !== whId),
            ...mergePendingSubdocs(whId, 'items', remoteItems)
          ];
        }
        if (locsSnap) {
          const remoteLocs = locsSnap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }));
          state.locations = [
            ...state.locations.filter(loc => loc.warehouseId !== whId),
            ...mergePendingSubdocs(whId, 'locations', remoteLocs)
          ];
        }
        persistCachedAppData();
        uiState.hydratedWarehouseIds.add(whId);
      }
    } catch (err) {
      console.warn(`Initial hydration warning for warehouse ${whId}:`, err);
    }
  }

  markInitialDataLoaded();
}

function syncAllWarehouseSubcollections(whIds, forceReattach = false) {
  const targetIds = new Set(Array.isArray(whIds) ? whIds : []);

  for (const existingWhId of Array.from(uiState.warehouseSubListeners.keys())) {
    if (!targetIds.has(existingWhId)) {
      detachWarehouseListeners(existingWhId);
    }
  }

  for (const whId of targetIds) {
    if (forceReattach || !uiState.warehouseSubListeners.has(whId)) {
      attachWarehouseSubcollections(whId, forceReattach);
    }
  }

  rebuildFlatWarehouseListeners();
}

export function attachUserCloudSync() {
  detachAllCloudListeners();
  if (!state.currentUser || !firestore) {
    markInitialDataLoaded();
    setDbOnlineStatus(false);
    return;
  }

  const user = state.currentUser;
  const userEmailLower = (user.email || '').trim().toLowerCase();
  let initialHydrationStarted = false;

  const bootFallbackTimer = setTimeout(() => {
    if (!state.initialDataLoaded) {
      console.warn('Initial data load timed out — showing workspace.');
      markInitialDataLoaded();
    }
  }, INITIAL_BOOT_TIMEOUT_MS);

  const unsubAdmins = onSnapshot(
    doc(firestore, 'meta', 'schemaAdmins'),
    (snap) => {
      setDbOnlineStatus(true);
      if (snap.exists() && Array.isArray(snap.data().adminEmails)) {
        const normalized = snap.data().adminEmails.map(e => String(e || '').trim().toLowerCase());
        state.isSchemaAdmin = Boolean(userEmailLower && normalized.includes(userEmailLower));
      } else {
        state.isSchemaAdmin = false;
      }
      if (state.initialDataLoaded) {
        renderWithHighlights();
      }
    },
    (err) => {
      console.warn('schemaAdmins snapshot error:', err);
      state.isSchemaAdmin = false;
      handleDbConnectionFailure(err);
    }
  );

  const unsubGlobalFields = onSnapshot(
    doc(firestore, 'meta', 'globalFields'),
    (snap) => {
      setDbOnlineStatus(true);
      if (getPendingOpKeysSet().has('meta:globalFields')) return;
      state.globalFields = snap.exists() ? (snap.data().fields || []) : [];
      persistCachedAppData();
      if (state.initialDataLoaded) {
        renderItems();
        requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
      }
    },
    (err) => {
      console.warn('globalFields snapshot error:', err);
      handleDbConnectionFailure(err);
    }
  );

  const whQuery = query(
    collection(firestore, 'warehouses'),
    where('memberUids', 'array-contains', user.uid)
  );

  const unsubWarehouses = onSnapshot(
    whQuery,
    async (snap) => {
      setDbOnlineStatus(true);
      const pendingKeys = getPendingOpKeysSet();

      const remoteWarehouses = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      const byId = new Map(remoteWarehouses.map(w => [w.id, w]));

      for (const op of (uiState.pendingOfflineOps || [])) {
        if (op.type === 'saveWarehouse' && op.payload) {
          const remoteWh = byId.get(op.whId);
          const opTs = toTs(op.updatedAt ?? op.payload?.updatedAt);
          if (!remoteWh || opTs >= toTs(remoteWh.updatedAt)) {
            byId.set(op.whId, { ...(remoteWh || {}), ...op.payload, updatedAt: opTs || Date.now() });
          }
        } else if (op.type === 'updateWarehouseFields' && byId.has(op.whId)) {
          const cur = byId.get(op.whId);
          const opTs = toTs(op.updatedAt ?? op.fields?.updatedAt);
          if (opTs >= toTs(cur.updatedAt)) {
            byId.set(op.whId, { ...cur, ...op.fields, ...(opTs ? { updatedAt: opTs } : {}) });
          }
        } else if (op.type === 'deleteWarehouse' || op.type === 'leaveWarehouse') {
          byId.delete(op.whId);
        } else if (op.type === 'joinWarehouse' && byId.has(op.whId)) {
<<<<<<< HEAD
          const cur = byId.get(op.whId);
          const nextUids = new Set(Array.isArray(cur.memberUids) ? cur.memberUids : []);
          const nextEmails = new Set(Array.isArray(cur.memberEmails) ? cur.memberEmails : []);
          if (op.userUid) nextUids.add(op.userUid);
          if (op.userEmail) nextEmails.add(op.userEmail);
          byId.set(op.whId, {
            ...cur,
            memberUids: Array.from(nextUids),
            memberEmails: Array.from(nextEmails)
          });
        } else if (op.type === 'removeMember' && byId.has(op.whId)) {
=======
>>>>>>> origin/main
          const cur = byId.get(op.whId);
          const nextUids = new Set(Array.isArray(cur.memberUids) ? cur.memberUids : []);
          const nextEmails = new Set(Array.isArray(cur.memberEmails) ? cur.memberEmails : []);
          if (op.userUid) nextUids.add(op.userUid);
          if (op.userEmail) nextEmails.add(op.userEmail);
          byId.set(op.whId, {
            ...cur,
            memberUids: Array.from(nextUids),
            memberEmails: Array.from(nextEmails)
          });
        } else if (op.type === 'removeMember' && byId.has(op.whId)) {
          const cur = byId.get(op.whId);
          const opTs = toTs(op.updatedAt);
          if (opTs >= toTs(cur.updatedAt)) {
            byId.set(op.whId, {
              ...cur,
              updatedAt: opTs || cur.updatedAt,
              memberUids: Array.isArray(cur.memberUids) ? cur.memberUids.filter(u => u !== op.memberUid) : [],
              memberEmails: Array.isArray(cur.memberEmails) ? cur.memberEmails.filter(e => e !== op.memberEmail) : []
            });
          }
        }
      }

      state.warehouses = Array.from(byId.values()).sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' })
      );
      state.warehousesLoaded = true;

      const validWhIds = new Set(state.warehouses.map(w => w.id));
      cleanupRemovedWarehouseMaps(validWhIds);
      state.lists = state.lists.filter(l => validWhIds.has(l.warehouseId));
      state.items = state.items.filter(i => validWhIds.has(i.warehouseId));
      state.locations = state.locations.filter(loc => validWhIds.has(loc.warehouseId));
      persistCachedAppData();

      if (state.warehouses.length === 0 && pendingKeys.size === 0) {
        clearTimeout(bootFallbackTimer);
        clearActiveWarehouseSelection();
        detachWarehouseListeners();
        state.lists = [];
        state.items = [];
        state.locations = [];
        persistCachedAppData();
        markInitialDataLoaded();
        return;
      }

      const activeWh = getActiveWarehouse();
      syncAllWarehouseSubcollections(Array.from(validWhIds));

      if (!initialHydrationStarted) {
        initialHydrationStarted = true;
        try {
          await hydrateActiveWarehouseData(user.uid, userEmailLower, activeWh);
        } finally {
          clearTimeout(bootFallbackTimer);
          if (!state.initialDataLoaded) {
            markInitialDataLoaded();
          }
        }
      } else {
        clearTimeout(bootFallbackTimer);
        ensureValidActiveView();
        renderWithHighlights();
      }
    },
    (err) => {
      clearTimeout(bootFallbackTimer);
      console.error('Warehouses query snapshot error:', err);
      handleDbConnectionFailure(err);
    }
  );

  state.globalListeners.push(() => clearTimeout(bootFallbackTimer), unsubAdmins, unsubGlobalFields, unsubWarehouses);
}

function mergePendingSubdocs(whId, subcol, remoteDocs) {
  const map = new Map(remoteDocs.map(d => [d.id, d]));
  for (const op of (uiState.pendingOfflineOps || [])) {
    if (op.whId !== whId || op.subcol !== subcol) continue;
    if (op.type === 'saveSubdoc' && op.payload) {
      const remoteDoc = map.get(op.docId);
      const opTs = toTs(op.updatedAt ?? op.payload?.updatedAt);
      if (!remoteDoc || opTs >= toTs(remoteDoc.updatedAt)) {
        map.set(op.docId, { ...op.payload, warehouseId: whId, ...(opTs ? { updatedAt: opTs } : {}) });
      }
    } else if (op.type === 'deleteSubdoc') {
      const remoteDoc = map.get(op.docId);
      const opTs = toTs(op.updatedAt);
      if (!remoteDoc || opTs === 0 || opTs >= toTs(remoteDoc.updatedAt)) {
        map.delete(op.docId);
      }
    }
  }
  return Array.from(map.values());
}

export function attachWarehouseSubcollections(whId, isRetry = false) {
  if (!whId || !state.currentUser || !firestore) return;
  if (!state.warehouses.some(w => w.id === whId)) return;

  detachWarehouseListeners(whId);
  if (!isRetry) {
    clearWarehouseRetryTimer(whId);
  }

  const unsubLists = onSnapshot(
    collection(firestore, 'warehouses', whId, 'lists'),
    (snap) => {
      if (!auth?.currentUser || !state.warehouses.some(w => w.id === whId)) return;
      clearWarehouseRetryTimer(whId);
      setDbOnlineStatus(true);
      const remoteLists = snap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }));
      const nextWhLists = mergePendingSubdocs(whId, 'lists', remoteLists);
      state.lists = [
        ...state.lists.filter(l => l.warehouseId !== whId),
        ...nextWhLists
      ];
      persistCachedAppData();
      syncListDiffHighlights(nextWhLists, whId, () => {
        if (state.activeWarehouseId === whId && state.initialDataLoaded) {
          renderSidebarLists();
          requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
        }
      });
      if (!state.initialDataLoaded) return;
      if (state.activeWarehouseId === whId) {
        ensureValidActiveView();
        renderWithHighlights();
      } else {
        renderSidebarLists();
      }
    },
    (err) => {
      if (!auth?.currentUser || !state.warehouses.some(w => w.id === whId)) return;
      scheduleSubcollectionRetry(whId, 'Lists', err);
    }
  );

  const unsubItems = onSnapshot(
    collection(firestore, 'warehouses', whId, 'items'),
    (snap) => {
      if (!auth?.currentUser || !state.warehouses.some(w => w.id === whId)) return;
      clearWarehouseRetryTimer(whId);
      setDbOnlineStatus(true);
      const prevWhItems = state.items.filter(i => i.warehouseId === whId);
      const prevById = new Map(prevWhItems.map(i => [i.id, i]));
      const remoteItems = snap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }));
      const mergedItems = mergePendingSubdocs(whId, 'items', remoteItems);

      // Preserve in-flight local quantity adjustments so an earlier/in-flight
      // snapshot never rolls back rapid +/- clicks while the queue is draining.
      const nextWhItems = mergedItems.map((remoteOrPendingItem) => {
        const localItem = prevById.get(remoteOrPendingItem.id);
        if (
          localItem &&
          isItemQtyAdjustInFlight(remoteOrPendingItem.id) &&
          toTs(localItem.updatedAt) >= toTs(remoteOrPendingItem.updatedAt)
        ) {
          return { ...remoteOrPendingItem, ...localItem };
        }
        return remoteOrPendingItem;
      });

      state.items = [
        ...state.items.filter(i => i.warehouseId !== whId),
        ...nextWhItems
      ];
      persistCachedAppData();
      syncItemDiffHighlights(nextWhItems, whId, () => {
        if (state.activeWarehouseId === whId && state.initialDataLoaded) {
          renderItems();
          requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
        }
      });
      if (!state.initialDataLoaded) return;
      if (state.activeWarehouseId === whId) {
        highlightParentListsForItems(prevWhItems, nextWhItems);
        renderWithHighlights();
      } else {
        renderSidebarLists();
      }
    },
    (err) => {
      if (!auth?.currentUser || !state.warehouses.some(w => w.id === whId)) return;
      scheduleSubcollectionRetry(whId, 'Items', err);
    }
  );

  const unsubLocs = onSnapshot(
    collection(firestore, 'warehouses', whId, 'locations'),
    (snap) => {
      if (!auth?.currentUser || !state.warehouses.some(w => w.id === whId)) return;
      clearWarehouseRetryTimer(whId);
      setDbOnlineStatus(true);
      const remoteLocs = snap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }));
      const nextWhLocs = mergePendingSubdocs(whId, 'locations', remoteLocs);
      state.locations = [
        ...state.locations.filter(l => l.warehouseId !== whId),
        ...nextWhLocs
      ];
      persistCachedAppData();
      if (state.initialDataLoaded && state.activeWarehouseId === whId) {
        renderWithHighlights();
      }
    },
    (err) => {
      if (!auth?.currentUser || !state.warehouses.some(w => w.id === whId)) return;
      scheduleSubcollectionRetry(whId, 'Locations', err);
    }
  );

  uiState.warehouseSubListeners.set(whId, [unsubLists, unsubItems, unsubLocs]);
  rebuildFlatWarehouseListeners();
}

export function attachActiveWarehouseSubcollections(isRetry = false) {
  const wh = getActiveWarehouse();
  if (!state.currentUser || !firestore || !wh) {
    if (!wh && (!state.warehouses || state.warehouses.length === 0)) {
      detachWarehouseListeners();
      state.lists = [];
      state.items = [];
      state.locations = [];
      renderAll();
    }
    return;
  }

  state.activeWarehouseId = wh.id;
  localStorage.setItem('sp_active_wh', wh.id);

  if (!uiState.warehouseSubListeners.has(wh.id) || isRetry) {
    attachWarehouseSubcollections(wh.id, isRetry);
  } else {
    renderWithHighlights();
  }
}

export async function joinWarehouseByIdAndKey(whId, key, onJoinedSwitchWarehouse = null) {
  if (!state.currentUser) {
    state.pendingJoinInvite = { warehouseId: whId, accessKey: key };
    openModal('cloudModal');
    showToast(t('signInBeforeJoinMsg'), 'info');
    return false;
  }

  const user = state.currentUser;

  if (!firestore || !state.isDbOnline || !navigator.onLine) {
    const cachedWh = (state.warehouses || []).find(w => w.id === whId);
    if (!cachedWh) {
      showToast(t('offlineActionBlockedError'), 'error');
      return false;
    }
    if (cachedWh.accessKey !== key) {
      showToast(t('invalidAccessKeyError'), 'error');
      return false;
    }

    const memberUids = Array.isArray(cachedWh.memberUids) ? [...cachedWh.memberUids] : [];
    const memberEmails = Array.isArray(cachedWh.memberEmails) ? [...cachedWh.memberEmails] : [];
    if (!memberUids.includes(user.uid)) memberUids.push(user.uid);
    if (user.email && !memberEmails.includes(user.email)) memberEmails.push(user.email);

    cachedWh.memberUids = memberUids;
    cachedWh.memberEmails = memberEmails;
    cachedWh.updatedAt = Date.now();

    enqueueOfflineOp({
      key: `wh-join:${whId}`,
      type: 'joinWarehouse',
      whId,
      accessKey: key,
      userUid: user.uid,
      userEmail: user.email || '',
      updatedAt: cachedWh.updatedAt
    });

    state.activeWarehouseId = whId;
    localStorage.setItem('sp_active_wh', whId);
<<<<<<< HEAD
=======
    persistCachedAppData();
>>>>>>> origin/main
    updateDbConnectionUI();

    if (typeof onJoinedSwitchWarehouse === 'function') {
      await onJoinedSwitchWarehouse(whId);
    } else {
      renderAll();
    }

    showToast(formatText('unlockedAndJoinedMsg', { warehouse: cachedWh.name || whId }), 'success');
    return true;
  }

  try {
    const whRef = doc(firestore, 'warehouses', whId);
    const snap = await getDocFromServer(whRef);
    if (!snap.exists()) {
      showToast(t('warehouseNotFoundError'), 'error');
      return false;
    }

    const whData = snap.data();
    if (whData.accessKey !== key) {
      showToast(t('invalidAccessKeyError'), 'error');
      return false;
    }

    const alreadyMember = Array.isArray(whData.memberUids) && whData.memberUids.includes(user.uid);

    if (!alreadyMember) {
      await updateDoc(whRef, {
        memberUids: arrayUnion(user.uid),
        ...(user.email ? { memberEmails: arrayUnion(user.email) } : {})
      });
    }

    state.activeWarehouseId = whId;
    localStorage.setItem('sp_active_wh', whId);
    attachWarehouseSubcollections(whId);

    if (typeof onJoinedSwitchWarehouse === 'function') {
      await onJoinedSwitchWarehouse(whId);
    } else {
      renderWithHighlights();
    }

    showToast(formatText('unlockedAndJoinedMsg', { warehouse: whData.name || whId }), 'success');
    return true;
  } catch (err) {
    console.error('Join warehouse error:', err);
    handleDbConnectionFailure(err);
    showToast(formatText('joinFailedError', { error: err.message }), 'error');
    return false;
  }
}

export async function submitJoinWarehouse(onJoinedSwitchWarehouse) {
  const raw = document.getElementById('joinInviteInput')?.value || '';
  const parsed = parseInviteInput(raw);
  if (!parsed) {
    showToast(t('invalidInviteFormatError'), 'error');
    return;
  }

  const ok = await joinWarehouseByIdAndKey(parsed.warehouseId, parsed.accessKey, onJoinedSwitchWarehouse);
  if (ok) {
    clearJoinWarehouseInput();
    closeModal('joinWarehouseModal');
  }
}

export async function leaveSharedWarehouse(whId) {
  const user = state.currentUser;
  if (!user) return false;

  if (!firestore || !state.isDbOnline || !navigator.onLine) {
    enqueueOfflineOp({
      key: `wh:${whId}`,
      type: 'leaveWarehouse',
      whId,
      userUid: user.uid,
      userEmail: user.email || '',
      updatedAt: Date.now()
    });
    detachWarehouseListeners(whId);
    state.warehouses = state.warehouses.filter(w => w.id !== whId);
    state.lists = state.lists.filter(l => l.warehouseId !== whId);
    state.items = state.items.filter(i => i.warehouseId !== whId);
    state.locations = state.locations.filter(loc => loc.warehouseId !== whId);
    persistCachedAppData();
    ensureValidActiveView();
    renderAll();
    return true;
  }

  try {
    const whRef = doc(firestore, 'warehouses', whId);
    await updateDoc(whRef, {
      memberUids: arrayRemove(user.uid),
      ...(user.email ? { memberEmails: arrayRemove(user.email) } : {})
    });
    return true;
  } catch (err) {
    console.error('Leave warehouse failed:', err);
    handleDbConnectionFailure(err);
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
    return false;
  }
}

export async function removeWarehouseMemberFromCloud(whId, memberUid, memberEmail = '') {
  const user = state.currentUser;
  const wh = state.warehouses.find(w => w.id === whId);
  if (!user) return false;
  if (!wh || wh.ownerUid !== user.uid) {
    return false;
  }
  if (!memberUid && !memberEmail) return false;
  if (memberUid && memberUid === wh.ownerUid) return false;

  if (!firestore || !state.isDbOnline || !navigator.onLine) {
    const updatedAt = Date.now();
    enqueueOfflineOp({
      key: `wh-member:${whId}:${memberUid || memberEmail}`,
      type: 'removeMember',
      whId,
      memberUid: memberUid || '',
      memberEmail: memberEmail || '',
      updatedAt
    });
    if (memberUid && Array.isArray(wh.memberUids)) {
      wh.memberUids = wh.memberUids.filter(u => u !== memberUid);
    }
    if (memberEmail && Array.isArray(wh.memberEmails)) {
      wh.memberEmails = wh.memberEmails.filter(e => e !== memberEmail);
    }
    wh.updatedAt = updatedAt;
    persistCachedAppData();
    updateWarehouseBadgeUI();
    updateDbConnectionUI();
    return true;
  }

  try {
    const whRef = doc(firestore, 'warehouses', whId);
    const updatedAt = Date.now();
    const updates = { updatedAt };
    if (memberUid) {
      updates.memberUids = arrayRemove(memberUid);
    }
    if (memberEmail) {
      updates.memberEmails = arrayRemove(memberEmail);
    }

    markLocalMutation(whId, updatedAt);
    await updateDoc(whRef, updates);

    if (memberUid && Array.isArray(wh.memberUids)) {
      wh.memberUids = wh.memberUids.filter(u => u !== memberUid);
    }
    if (memberEmail && Array.isArray(wh.memberEmails)) {
      wh.memberEmails = wh.memberEmails.filter(e => e !== memberEmail);
    }
    persistCachedAppData();
    updateWarehouseBadgeUI();

    return true;
  } catch (err) {
    console.error('Remove warehouse member failed:', err);
    handleDbConnectionFailure(err);
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
    return false;
  }
}

async function fetchUserWarehousesFromServer(uidVal) {
  const snap = await getDocs(
    query(collection(firestore, 'warehouses'), where('memberUids', 'array-contains', uidVal))
  );
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export function getCurrentUserAuthProviders() {
  const user = auth?.currentUser || state.currentUser;
  const providers = Array.isArray(user?.providerData) ? user.providerData : [];
  return {
    hasPassword: providers.some(p => p.providerId === EmailAuthProvider.PROVIDER_ID),
    hasGoogle: providers.some(p => p.providerId === GoogleAuthProvider.PROVIDER_ID)
  };
}

export async function deleteUserAccountFromCloud(password = '') {
  const user = auth?.currentUser;
  if (!user) return { ok: false, reason: 'not-signed-in' };
  if (!navigator.onLine || !state.isDbOnline) {
    showToast(t('offlineActionBlockedError'), 'error');
    return { ok: false, reason: 'offline' };
  }

  const { hasPassword, hasGoogle } = getCurrentUserAuthProviders();

  try {
    if (hasPassword) {
      if (!password) {
        return { ok: false, reason: 'reauth-password-required' };
      }
      const cred = EmailAuthProvider.credential(user.email, password);
      await reauthenticateWithCredential(user, cred);
    } else if (hasGoogle) {
      await reauthenticateWithPopup(user, new GoogleAuthProvider());
    }
  } catch (reauthErr) {
    if (reauthErr?.code === 'auth/popup-closed-by-user' || reauthErr?.code === 'auth/cancelled-popup-request') {
      return { ok: false, reason: 'popup-closed' };
    }
    const localized = hasPassword ? getLocalizedAuthError(reauthErr, 'login') : null;
    return {
      ok: false,
      reason: 'reauth-failed',
      message: localized || reauthErr?.message || t('authLoginFailed')
    };
  }

  try {
    detachWarehouseListeners();

    if (firestore) {
      let candidateWarehouses = Array.isArray(state.warehouses) ? [...state.warehouses] : [];
      try {
        const serverWarehouses = await fetchUserWarehousesFromServer(user.uid);
        const byId = new Map(candidateWarehouses.map(w => [w.id, w]));
        for (const sw of serverWarehouses) {
          byId.set(sw.id, { ...(byId.get(sw.id) || {}), ...sw });
        }
        candidateWarehouses = Array.from(byId.values());
      } catch (err) {
        console.warn('[deleteUserAccountFromCloud] member warehouses query warning:', err);
      }

      const ownedIds = new Set(
        candidateWarehouses
          .filter(w => w.ownerUid === user.uid || (!w.ownerUid && Array.isArray(w.memberUids) && w.memberUids.includes(user.uid)))
          .map(w => w.id)
      );

      for (const whId of ownedIds) {
        await deleteWarehouseWithData(whId);
      }

      for (const wh of candidateWarehouses) {
        if (ownedIds.has(wh.id)) continue;
        try {
          await updateDoc(doc(firestore, 'warehouses', wh.id), {
            memberUids: arrayRemove(user.uid),
            ...(user.email ? { memberEmails: arrayRemove(user.email) } : {})
          });
        } catch (err) {
          console.warn(`[deleteUserAccountFromCloud] failed leaving member warehouse ${wh.id}:`, err);
        }
      }
    }

    clearOfflineQueue();
    detachAllCloudListeners();
    await deleteUser(user);
    resetAppDataState({ clearActiveWarehouse: true, preserveCache: false });
    state.currentUser = null;
    state.isDbOnline = false;
    state.dbConnectionChecked = true;
    state.initialDataLoaded = true;
    clearJoinWarehouseInput();
    updateAuthUI();
    renderAll();
    return { ok: true };
  } catch (err) {
    console.error('Delete account failed:', err);
    return {
      ok: false,
      reason: err?.code || 'error',
      message: err?.message || t('authLoginFailed')
    };
  }
}