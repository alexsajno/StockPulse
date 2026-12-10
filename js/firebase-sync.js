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
  memoryLocalCache,
  doc,
  getDoc,
  getDocFromServer,
  updateDoc,
  collection,
  query,
  where,
  onSnapshot,
  arrayUnion,
  arrayRemove
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

import { EMBEDDED_FIREBASE_CONFIG } from './config.js';
import {
  state,
  getActiveWarehouse,
  ensureValidActiveView,
  resetAppDataState,
  parseInviteInput,
  clearJoinParamsFromCurrentUrl
} from './state.js';
import { t, formatText } from './i18n.js';
import {
  renderAll,
  renderItems,
  updateAuthUI,
  updateDbConnectionUI,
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
    // Before sign-in, rely on browser online status for login screen availability
    setDbOnlineStatus(navigator.onLine);
    return navigator.onLine;
  }
  try {
    await getDocFromServer(doc(firestore, 'meta', 'schemaAdmins'));
    setDbOnlineStatus(true);
    return true;
  } catch (err) {
    if (err && err.code === 'permission-denied') {
      // Server responded (rules evaluated) -> DB connection itself is online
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
      }else {
        detachAllCloudListeners();
        resetAppDataState();
        state.isDbOnline = false;
        updateAuthUI();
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
    showToast(err.message, 'error');
  }
}

export async function signOutFirebase() {
  if (!auth) return;
  detachAllCloudListeners();
  await signOut(auth);
  closeModal('cloudModal');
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

  // 1. Listen to meta/schemaAdmins to determine if signed-in user can edit global custom fields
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
      renderAll();
    },
    (err) => {
      console.warn('schemaAdmins snapshot error:', err);
      state.isSchemaAdmin = false;
      handleDbConnectionFailure(err);
    }
  );

  // 2. Listen to meta/globalFields (application-wide custom fields)
  const unsubGlobalFields = onSnapshot(
    doc(firestore, 'meta', 'globalFields'),
    (snap) => {
      setDbOnlineStatus(true);
      state.globalFields = snap.exists() ? (snap.data().fields || []) : [];
      renderItems();
    },
    (err) => {
      console.warn('globalFields snapshot error:', err);
      handleDbConnectionFailure(err);
    }
  );

  // 3. Listen to all warehouses where current user is a member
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

      if (!state.activeWarehouseId || !state.warehouses.some(w => w.id === state.activeWarehouseId)) {
        state.activeWarehouseId = state.warehouses[0].id;
        localStorage.setItem('sp_active_wh', state.activeWarehouseId);
      }

      if (prevActiveId !== state.activeWarehouseId || state.warehouseListeners.length === 0) {
        attachActiveWarehouseSubcollections();
      } else {
        renderAll();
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

  const unsubLists = onSnapshot(
    collection(firestore, 'warehouses', whId, 'lists'),
    (snap) => {
      setDbOnlineStatus(true);
      state.lists = snap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }));
      ensureValidActiveView();
      renderAll();
    },
    (err) => {
      console.warn('Lists snapshot error:', err);
      handleDbConnectionFailure(err);
    }
  );

  const unsubItems = onSnapshot(
    collection(firestore, 'warehouses', whId, 'items'),
    (snap) => {
      setDbOnlineStatus(true);
      state.items = snap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }));
      renderAll();
    },
    (err) => {
      console.warn('Items snapshot error:', err);
      handleDbConnectionFailure(err);
    }
  );

  const unsubLocs = onSnapshot(
    collection(firestore, 'warehouses', whId, 'locations'),
    (snap) => {
      setDbOnlineStatus(true);
      state.locations = snap.docs.map(d => ({ id: d.id, ...d.data(), warehouseId: whId }));
      renderAll();
    },
    (err) => {
      console.warn('Locations snapshot error:', err);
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