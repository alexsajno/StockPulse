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
  memoryLocalCache,
  doc,
  getDocFromServer,
  getDocs,
  updateDoc,
  collection,
  query,
  where,
  onSnapshot,
  arrayUnion,
  arrayRemove
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

import { EMBEDDED_FIREBASE_CONFIG } from './config.js';
import { deleteWarehouseWithData } from './db.js';
import {
  state,
  uiState,
  getActiveWarehouse,
  ensureValidActiveView,
  resetAppDataState,
  extractJoinParamsFromCurrentUrl,
  clearJoinParamsFromCurrentUrl,
  parseInviteInput,
  syncItemDiffHighlights,
  syncListDiffHighlights,
  applyActiveSyncHighlightsToDom,
  markLocalMutation
} from './state.js';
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

const NETWORK_ERROR_CODES = new Set([
  'unavailable',
  'deadline-exceeded',
  'cancelled',
  'failed-precondition'
]);

function renderWithHighlights() {
  renderAll();
  requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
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
      (prevItem.updatedAt ?? 0) !== (nextItem.updatedAt ?? 0)
    );

    if ((isNew || isChanged) && nextItem.listId) {
      const now = Date.now();
      const itemExpiresAt = uiState.recentLocalMutations.get(String(id));
      const listExpiresAt = uiState.recentLocalMutations.get(String(nextItem.listId));
      const isLocalItemChange = typeof itemExpiresAt === 'number' && now <= itemExpiresAt;
      const isLocalListChange = typeof listExpiresAt === 'number' && now <= listExpiresAt;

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

export function setDbOnlineStatus(online) {
  const next = Boolean(online && navigator.onLine);
  if (state.isDbOnline !== next) {
    state.isDbOnline = next;
    updateDbConnectionUI();
  } else {
    updateDbConnectionUI();
  }
}

export function handleDbConnectionFailure(err) {
  if (!navigator.onLine || (err && NETWORK_ERROR_CODES.has(err.code))) {
    setDbOnlineStatus(false);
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

function startConnectionHealthMonitor() {
  if (healthCheckTimer) clearInterval(healthCheckTimer);

  window.addEventListener('online', async () => {
    await verifyServerConnection();
    if (state.currentUser && state.isDbOnline) {
      attachUserCloudSync();
    }
  });

  window.addEventListener('offline', () => {
    setDbOnlineStatus(false);
  });

  healthCheckTimer = setInterval(() => {
    if (!navigator.onLine) {
      setDbOnlineStatus(false);
    } else if (state.currentUser && !state.isDbOnline) {
      verifyServerConnection().then((ok) => {
        if (ok) attachUserCloudSync();
      });
    }
  }, 5000);
}

export function initFirebase() {
  try {
    state.pendingJoinInvite = extractJoinParamsFromCurrentUrl();
    firebaseApp = initializeApp(EMBEDDED_FIREBASE_CONFIG);
    auth = getAuth(firebaseApp);
    firestore = initializeFirestore(firebaseApp, {
      localCache: memoryLocalCache()
    });

    startConnectionHealthMonitor();

    onAuthStateChanged(auth, async (user) => {
      state.currentUser = user;
      state.authInitialized = true;

      if (user) {
        updateAuthUI();
        const online = await verifyServerConnection();
        if (online) {
          attachUserCloudSync();
        }
        if (state.pendingJoinInvite) {
          const pending = state.pendingJoinInvite;
          state.pendingJoinInvite = null;
          clearJoinParamsFromCurrentUrl();
          await joinWarehouseByIdAndKey(pending.warehouseId, pending.accessKey);
        }
      } else {
        detachAllCloudListeners();
        resetAppDataState();
        state.isDbOnline = false;
        renderAll();
      }
    });
  } catch (err) {
    console.error('Firebase init error:', err);
    setDbOnlineStatus(false);
    showToast(formatText('firebaseInitWarningMsg', { error: err.message }), 'error');
  }
}

export async function signInWithGoogle() {
  if (!auth) return;
  if (!navigator.onLine) {
    showToast(t('offlineActionBlockedError'), 'error');
    return;
  }
  try {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
    closeModal('cloudModal');
    showToast(t('signedInGoogleMsg'), 'success');
  } catch (err) {
    console.error(err);
    if (err.code === 'auth/unauthorized-domain') {
      const domain = window.location.hostname || 'file://';
      showToast(formatText('unauthorizedDomainError', { domain }), 'error');
    } else if (err.code !== 'auth/popup-closed-by-user') {
      showToast(err.message, 'error');
    }
  }
}

export async function emailSignIn(isRegister) {
  if (!auth) return;
  if (!navigator.onLine) {
    showToast(t('offlineActionBlockedError'), 'error');
    return;
  }
  const email = (document.getElementById('authEmail')?.value || '').trim();
  const pass = document.getElementById('authPass')?.value || '';
  if (!email || pass.length < 6) {
    showToast(t('invalidEmailOrPassError'), 'error');
    return;
  }
  try {
    if (isRegister) {
      await createUserWithEmailAndPassword(auth, email, pass);
      closeModal('cloudModal');
      showToast(t('accountCreatedSignedInMsg'), 'success');
    } else {
      await signInWithEmailAndPassword(auth, email, pass);
      closeModal('cloudModal');
      showToast(t('signedInMsg'), 'success');
    }
  } catch (err) {
    showToast(getLocalizedAuthError(err, isRegister ? 'register' : 'login') || err.message, 'error');
  }
}

export async function sendPasswordReset() {
  if (!auth) return;
  if (!navigator.onLine) {
    showToast(t('offlineActionBlockedError'), 'error');
    return;
  }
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
  if (!auth) return;
  detachAllCloudListeners();
  resetAppDataState();
  state.currentUser = null;
  state.isDbOnline = false;
  closeModal('cloudModal');
  renderAll();
  try {
    await signOut(auth);
  } catch (err) {
    console.error('Sign out error:', err);
  }
  showToast(t('signedOutMsg'), 'info');
}

export function detachWarehouseListeners() {
  state.warehouseListeners.forEach(unsub => { try { unsub(); } catch (_) {} });
  state.warehouseListeners = [];
}

export function detachAllCloudListeners() {
  detachWarehouseListeners();
  state.globalListeners.forEach(unsub => { try { unsub(); } catch (_) {} });
  state.globalListeners = [];
}

export function attachUserCloudSync() {
  detachAllCloudListeners();
  if (!state.currentUser || !firestore) {
    setDbOnlineStatus(false);
    return;
  }

  const user = state.currentUser;
  const userEmailLower = (user.email || '').trim().toLowerCase();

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
      renderWithHighlights();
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
      state.globalFields = snap.exists() ? (snap.data().fields || []) : [];
      renderItems();
      requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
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
    (snap) => {
      setDbOnlineStatus(true);
      const prevActiveId = state.activeWarehouseId;
      state.warehouses = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }));
      state.warehousesLoaded = true;

      const validWhIds = new Set(state.warehouses.map(w => w.id));
      cleanupRemovedWarehouseMaps(validWhIds);
      state.lists = state.lists.filter(l => validWhIds.has(l.warehouseId));
      state.items = state.items.filter(i => validWhIds.has(i.warehouseId));
      state.locations = state.locations.filter(loc => validWhIds.has(loc.warehouseId));

      if (state.warehouses.length === 0) {
        state.activeWarehouseId = null;
        localStorage.removeItem('sp_active_wh');
        detachWarehouseListeners();
        state.lists = [];
        state.items = [];
        state.locations = [];
        renderAll();
        return;
      }

      const activeWh = getActiveWarehouse();
      if (prevActiveId !== activeWh.id || state.warehouseListeners.length === 0) {
        attachActiveWarehouseSubcollections();
      } else {
        renderWithHighlights();
      }
    },
    (err) => {
      console.error('Warehouses query snapshot error:', err);
      handleDbConnectionFailure(err);
    }
  );

  state.globalListeners.push(unsubAdmins, unsubGlobalFields, unsubWarehouses);
}

export function attachActiveWarehouseSubcollections() {
  detachWarehouseListeners();
  const wh = getActiveWarehouse();
  if (!state.currentUser || !firestore || !wh) {
    state.lists = [];
    state.items = [];
    state.locations = [];
    renderAll();
    return;
  }

  const whId = wh.id;
  state.activeWarehouseId = whId;
  localStorage.setItem('sp_active_wh', whId);

  const unsubLists = onSnapshot(
    collection(firestore, 'warehouses', whId, 'lists'),
    (snap) => {
      if (!auth?.currentUser || state.activeWarehouseId !== whId) return;
      setDbOnlineStatus(true);
      const nextWhLists = snap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }));
      state.lists = [
        ...state.lists.filter(l => l.warehouseId !== whId),
        ...nextWhLists
      ];
      syncListDiffHighlights(nextWhLists, whId, () => {
        renderSidebarLists();
        requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
      });
      ensureValidActiveView();
      renderWithHighlights();
    },
    (err) => {
      if (!auth?.currentUser || state.activeWarehouseId !== whId) return;
      console.error('Lists snapshot error:', err);
      handleDbConnectionFailure(err);
    }
  );

  const unsubItems = onSnapshot(
    collection(firestore, 'warehouses', whId, 'items'),
    (snap) => {
      if (!auth?.currentUser || state.activeWarehouseId !== whId) return;
      setDbOnlineStatus(true);
      const prevWhItems = state.items.filter(i => i.warehouseId === whId);
      const nextWhItems = snap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }));
      state.items = [
        ...state.items.filter(i => i.warehouseId !== whId),
        ...nextWhItems
      ];
      syncItemDiffHighlights(nextWhItems, whId, () => {
        renderItems();
        requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
      });
      highlightParentListsForItems(prevWhItems, nextWhItems);
      renderWithHighlights();
    },
    (err) => {
      if (!auth?.currentUser || state.activeWarehouseId !== whId) return;
      console.error('Items snapshot error:', err);
      handleDbConnectionFailure(err);
    }
  );

  const unsubLocs = onSnapshot(
    collection(firestore, 'warehouses', whId, 'locations'),
    (snap) => {
      if (!auth?.currentUser || state.activeWarehouseId !== whId) return;
      setDbOnlineStatus(true);
      state.locations = [
        ...state.locations.filter(l => l.warehouseId !== whId),
        ...snap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }))
      ];
      renderWithHighlights();
    },
    (err) => {
      if (!auth?.currentUser || state.activeWarehouseId !== whId) return;
      console.error('Locations snapshot error:', err);
      handleDbConnectionFailure(err);
    }
  );

  state.warehouseListeners.push(unsubLists, unsubItems, unsubLocs);
}

export async function joinWarehouseByIdAndKey(whId, key, onJoinedSwitchWarehouse = null) {
  if (!state.currentUser) {
    state.pendingJoinInvite = { warehouseId: whId, accessKey: key };
    openModal('cloudModal');
    showToast(t('signInBeforeJoinMsg'), 'info');
    return false;
  }

  if (!state.isDbOnline || !navigator.onLine) {
    showToast(t('offlineActionBlockedError'), 'error');
    return false;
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

    const user = state.currentUser;
    const alreadyMember = Array.isArray(whData.memberUids) && whData.memberUids.includes(user.uid);

    if (!alreadyMember) {
      await updateDoc(whRef, {
        memberUids: arrayUnion(user.uid),
        ...(user.email ? { memberEmails: arrayUnion(user.email) } : {})
      });
    }

    state.activeWarehouseId = whId;
    localStorage.setItem('sp_active_wh', whId);

    if (typeof onJoinedSwitchWarehouse === 'function') {
      await onJoinedSwitchWarehouse(whId);
    } else {
      attachActiveWarehouseSubcollections();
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
    const inp = document.getElementById('joinInviteInput');
    if (inp) inp.value = '';
    closeModal('joinWarehouseModal');
  }
}

export async function leaveSharedWarehouse(whId) {
  const user = state.currentUser;
  if (!user || !firestore || !state.isDbOnline) {
    showToast(t('offlineActionBlockedError'), 'error');
    return false;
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
  if (!user || !firestore || !state.isDbOnline) {
    showToast(t('offlineActionBlockedError'), 'error');
    return false;
  }
  if (!wh || wh.ownerUid !== user.uid) {
    return false;
  }
  if (!memberUid && !memberEmail) return false;
  if (memberUid && memberUid === wh.ownerUid) return false;

  try {
    const whRef = doc(firestore, 'warehouses', whId);
    const updates = { updatedAt: Date.now() };
    if (memberUid) {
      updates.memberUids = arrayRemove(memberUid);
    }
    if (memberEmail) {
      updates.memberEmails = arrayRemove(memberEmail);
    }

    markLocalMutation(whId);
    await updateDoc(whRef, updates);

    if (memberUid && Array.isArray(wh.memberUids)) {
      wh.memberUids = wh.memberUids.filter(u => u !== memberUid);
    }
    if (memberEmail && Array.isArray(wh.memberEmails)) {
      wh.memberEmails = wh.memberEmails.filter(e => e !== memberEmail);
    }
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

export async function deleteUserAccountFromCloud(password = '') {
  const user = auth?.currentUser;
  if (!user) return { ok: false, reason: 'not-signed-in' };
  if (!navigator.onLine || !state.isDbOnline) {
    showToast(t('offlineActionBlockedError'), 'error');
    return { ok: false, reason: 'offline' };
  }

  const runDelete = async () => {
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

      const ownedWarehouses = candidateWarehouses.filter(w => w.ownerUid === user.uid);
      const ownedIds = new Set(ownedWarehouses.map(w => w.id));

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

    detachAllCloudListeners();
    await deleteUser(user);
    resetAppDataState();
    state.currentUser = null;
    state.isDbOnline = false;
    updateAuthUI();
    renderAll();
    return { ok: true };
  };

  try {
    return await runDelete();
  } catch (err) {
    if (err?.code === 'auth/requires-recent-login') {
      const hasGoogle = user.providerData.some(p => p.providerId === GoogleAuthProvider.PROVIDER_ID);
      const hasPassword = user.providerData.some(p => p.providerId === EmailAuthProvider.PROVIDER_ID);

      try {
        if (hasPassword && password) {
          const cred = EmailAuthProvider.credential(user.email, password);
          await reauthenticateWithCredential(user, cred);
          return await runDelete();
        }
        if (hasGoogle) {
          await reauthenticateWithPopup(user, new GoogleAuthProvider());
          return await runDelete();
        }
        return { ok: false, reason: 'reauth-password-required' };
      } catch (reauthErr) {
        if (reauthErr?.code !== 'auth/popup-closed-by-user') {
          showToast(reauthErr.message, 'error');
        }
        return { ok: false, reason: 'reauth-failed' };
      }
    }

    console.error('Delete account failed:', err);
    showToast(err.message, 'error');
    return { ok: false, reason: err?.code || 'error' };
  }
}