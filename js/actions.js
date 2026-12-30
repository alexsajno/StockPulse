import { MAX_PHOTO_DATA_URL_LENGTH } from './config.js';
import {
  state,
  uiState,
  uid,
  generateAccessKey,
  escapeHtml,
  getActiveWarehouse,
  isWarehouseOwner,
  buildWarehouseShareUrl,
  ensureValidActiveView,
  markLocalMutation,
  persistCachedAppData
} from './state.js';
import { t, formatText, setCurrentLang, applyTranslations } from './i18n.js';
import {
  saveWarehouseDoc,
  updateWarehouseFields,
  deleteWarehouseWithData,
  saveSubcollectionDoc,
  deleteSubcollectionDoc,
  saveGlobalFieldsSchema
} from './db.js';
import {
  attachActiveWarehouseSubcollections,
  leaveSharedWarehouse,
  removeWarehouseMemberFromCloud,
  joinWarehouseByIdAndKey,
  submitJoinWarehouse,
  getCurrentUserAuthProviders,
  deleteUserAccountFromCloud,
  handleDbConnectionFailure
} from './firebase-sync.js';
import {
  renderAll,
  renderItems,
  renderShelvingManager,
  renderCustomFieldsManager,
  populateShelvingSelect,
  updateWarehouseBadgeUI,
  openModal,
  closeModal,
  toggleSidebar,
  showToast
} from './render.js';

let warehouseNameModalMode = 'create'; // 'create' | 'rename' | 'delete'
let pendingDeleteWarehouseId = null;
let customFieldsDraft = [];
let isDeletingAccount = false;
const qtyAdjustQueueByItem = new Map();

export function isItemQtyAdjustInFlight(itemId) {
  return Boolean(itemId && qtyAdjustQueueByItem.has(itemId));
}

function isOfflineNow() {
  return !state.isDbOnline || !navigator.onLine;
}

function requireSignedIn() {
  if (!state.currentUser) {
    openModal('cloudModal');
    showToast(t('signInRequiredMsg'), 'info');
    return false;
  }
  return true;
}

function requireOnlineAndSignedIn() {
  if (!requireSignedIn()) return false;
  if (isOfflineNow()) {
    handleDbConnectionFailure(new Error('offline'));
    showToast(t('offlineActionBlockedError'), 'error');
    return false;
  }
  return true;
}

function upsertLocalItem(itemObj) {
  const idx = state.items.findIndex(i => i.id === itemObj.id);
  if (idx >= 0) {
    state.items[idx] = { ...itemObj };
  } else {
    state.items.push({ ...itemObj });
  }
  persistCachedAppData();
}

function removeLocalItem(itemId) {
  state.items = state.items.filter(i => i.id !== itemId);
  persistCachedAppData();
}

function upsertLocalList(listObj) {
  const idx = state.lists.findIndex(l => l.id === listObj.id && l.warehouseId === listObj.warehouseId);
  if (idx >= 0) {
    state.lists[idx] = { ...listObj };
  } else {
    state.lists.push({ ...listObj });
  }
  persistCachedAppData();
}

function removeLocalList(whId, listId) {
  state.lists = state.lists.filter(l => !(l.id === listId && l.warehouseId === whId));
  state.items = state.items.filter(i => !(i.warehouseId === whId && i.listId === listId));
  persistCachedAppData();
}

function syncWarehouseSubcollectionsIfOnline() {
  if (!isOfflineNow()) {
    attachActiveWarehouseSubcollections();
  }
}

function syncWarehouseSubmitButtonState() {
  const input = document.getElementById('warehouseNameInput');
  const btn = document.getElementById('warehouseNameSubmitBtn');
  const wrapper = document.getElementById('warehouseNameSubmitWrapper');
  if (!input || !btn) return;
  const isEmpty = !input.value.trim();
  const tooltipText = isEmpty ? t('warehouseNameEmptyTooltip') : '';
  btn.disabled = isEmpty;
  btn.title = tooltipText;
  if (wrapper) wrapper.title = tooltipText;
}

function setWarehouseSubmitButtonMode(mode) {
  const btn = document.getElementById('warehouseNameSubmitBtn');
  if (!btn) return;

  if (mode === 'delete') {
    btn.textContent = t('deleteWarehouseConfirmBtn');
    btn.className = 'px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold transition';
  } else {
    btn.textContent = t('okBtn');
    btn.className = 'px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold transition';
  }
}

function configureWarehouseNameModal({ mode, title, promptText = '', value = '', placeholder = '' }) {
  warehouseNameModalMode = mode;

  const titleEl = document.getElementById('warehouseNameModalTitle');
  const promptEl = document.getElementById('warehouseNamePrompt');
  const input = document.getElementById('warehouseNameInput');
  const errEl = document.getElementById('warehouseNameError');

  if (titleEl) titleEl.textContent = title;
  if (promptEl) {
    promptEl.textContent = promptText;
    promptEl.classList.toggle('hidden', !promptText);
  }
  if (input) {
    input.value = value;
    input.placeholder = placeholder;
  }
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }

  setWarehouseSubmitButtonMode(mode);
  syncWarehouseSubmitButtonState();
  openModal('warehouseNameModal');
}

export function onWarehouseNameInputChanged() {
  const errEl = document.getElementById('warehouseNameError');
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
  syncWarehouseSubmitButtonState();
}

// ==================== LANGUAGE & MENU ====================
export function changeLanguage(lang) {
  setCurrentLang(lang);
  applyTranslations();
  renderAll();
}

export function toggleFooterMenu(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById('footerMoreMenu');
  if (menu) menu.classList.toggle('hidden');
}

export function closeFooterMenu() {
  const menu = document.getElementById('footerMoreMenu');
  if (menu) menu.classList.add('hidden');
}

export function copyAppUrl() {
  navigator.clipboard.writeText(window.location.href);
  showToast(t('appLinkCopiedMsg'), 'success');
}

// ==================== ACCOUNT ACTIONS ====================
function syncDeleteAccountSubmitState() {
  const { hasPassword } = getCurrentUserAuthProviders();
  const passInput = document.getElementById('deleteAccountPasswordInput');
  const submitBtn = document.getElementById('deleteAccountSubmitBtn');
  const cancelBtn = document.getElementById('deleteAccountCancelBtn');
  const wrapper = document.getElementById('deleteAccountSubmitWrapper');

  if (!submitBtn) return;

  if (isDeletingAccount) {
    submitBtn.disabled = true;
    if (cancelBtn) cancelBtn.disabled = true;
    if (passInput) passInput.disabled = true;
    return;
  }

  if (cancelBtn) cancelBtn.disabled = false;
  if (passInput) passInput.disabled = false;

  const isMissingPassword = Boolean(hasPassword && !(passInput?.value || ''));
  const tooltipText = isMissingPassword ? t('deleteAccountPasswordEmptyTooltip') : '';
  submitBtn.disabled = isMissingPassword;
  submitBtn.title = tooltipText;
  if (wrapper) wrapper.title = tooltipText;
}

export function onDeleteAccountPasswordChanged() {
  const errEl = document.getElementById('deleteAccountError');
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
  syncDeleteAccountSubmitState();
}

export function deleteCurrentAccount() {
  if (!requireOnlineAndSignedIn()) return;

  isDeletingAccount = false;
  const { hasPassword, hasGoogle } = getCurrentUserAuthProviders();

  const titleEl = document.getElementById('deleteAccountModalTitle');
  const promptEl = document.getElementById('deleteAccountPrompt');
  const googleNoteEl = document.getElementById('deleteAccountGoogleNote');
  const passwordGroup = document.getElementById('deleteAccountPasswordGroup');
  const passwordInput = document.getElementById('deleteAccountPasswordInput');
  const errEl = document.getElementById('deleteAccountError');
  const submitBtn = document.getElementById('deleteAccountSubmitBtn');

  if (titleEl) titleEl.textContent = t('deleteAccountTitle');
  if (promptEl) promptEl.textContent = t('deleteAccountConfirm');

  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }

  if (passwordInput) {
    passwordInput.value = '';
    passwordInput.required = hasPassword;
  }
  if (passwordGroup) {
    passwordGroup.classList.toggle('hidden', !hasPassword);
  }
  if (googleNoteEl) {
    const showGoogleNote = Boolean(!hasPassword && hasGoogle);
    googleNoteEl.textContent = t('deleteAccountGoogleReauthNote');
    googleNoteEl.classList.toggle('hidden', !showGoogleNote);
  }
  if (submitBtn) {
    submitBtn.textContent = !hasPassword && hasGoogle
      ? t('deleteAccountGoogleConfirmBtn')
      : t('deleteWarehouseConfirmBtn');
  }

  syncDeleteAccountSubmitState();
  openModal('deleteAccountModal');

  if (hasPassword) {
    setTimeout(() => passwordInput?.focus(), 0);
  }
}

export async function submitDeleteAccountForm(event) {
  event.preventDefault();
  if (isDeletingAccount) return;

  if (!state.currentUser) {
    closeModal('deleteAccountModal');
    openModal('cloudModal');
    showToast(t('signInRequiredMsg'), 'info');
    return;
  }
  if (isOfflineNow()) {
    handleDbConnectionFailure(new Error('offline'));
    showToast(t('offlineActionBlockedError'), 'error');
    return;
  }

  const { hasPassword } = getCurrentUserAuthProviders();
  const passwordInput = document.getElementById('deleteAccountPasswordInput');
  const errEl = document.getElementById('deleteAccountError');
  const password = passwordInput?.value || '';

  if (hasPassword && !password) {
    if (errEl) {
      errEl.textContent = t('deleteAccountPasswordEmptyTooltip');
      errEl.classList.remove('hidden');
    }
    syncDeleteAccountSubmitState();
    passwordInput?.focus();
    return;
  }

  isDeletingAccount = true;
  syncDeleteAccountSubmitState();

  try {
    const res = await deleteUserAccountFromCloud(hasPassword ? password : '');

    if (res.ok) {
      if (passwordInput) passwordInput.value = '';
      closeModal('deleteAccountModal');
      closeModal('cloudModal');
      showToast(t('accountDeletedMsg'), 'success');
      return;
    }

    if (res.reason !== 'popup-closed' && errEl) {
      errEl.textContent = res.message || t('authLoginFailed');
      errEl.classList.remove('hidden');
    }
    if (hasPassword && passwordInput) {
      passwordInput.focus();
      passwordInput.select();
    }
  } finally {
    isDeletingAccount = false;
    syncDeleteAccountSubmitState();
  }
}

// ==================== WAREHOUSE ACTIONS ====================
export async function switchWarehouse(whId) {
  if (!requireSignedIn()) return;
  if (!state.warehouses.some(w => w.id === whId)) return;
  state.activeWarehouseId = whId;
  localStorage.setItem('sp_active_wh', whId);
  ensureValidActiveView();
  syncWarehouseSubcollectionsIfOnline();
  renderAll();
}

export function createNewWarehousePrompt() {
  if (!requireSignedIn()) return;
  pendingDeleteWarehouseId = null;
  configureWarehouseNameModal({
    mode: 'create',
    title: t('newWarehouseTitle'),
    placeholder: t('warehouseNamePlaceholder')
  });
  const input = document.getElementById('warehouseNameInput');
  setTimeout(() => input?.focus(), 0);
}

export function renameCurrentWarehousePrompt() {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  if (!wh) return;
  if (!isWarehouseOwner(wh)) {
    showToast(t('ownerOnlyRenameError'), 'error');
    return;
  }

  pendingDeleteWarehouseId = null;
  configureWarehouseNameModal({
    mode: 'rename',
    title: t('renameWarehouseTitle'),
    value: wh.name || '',
    placeholder: t('warehouseNamePlaceholder')
  });
  const input = document.getElementById('warehouseNameInput');
  setTimeout(() => {
    input?.focus();
    input?.select();
  }, 0);
}

export async function submitWarehouseNameForm(event) {
  event.preventDefault();

  if (!requireSignedIn()) return;

  const input = document.getElementById('warehouseNameInput');
  const errEl = document.getElementById('warehouseNameError');
  const trimmedName = (input?.value || '').trim();

  if (!trimmedName) {
    syncWarehouseSubmitButtonState();
    input?.focus();
    return;
  }

  if (warehouseNameModalMode === 'delete') {
    const targetWh =
      (state.warehouses || []).find(w => w.id === pendingDeleteWarehouseId) || getActiveWarehouse();

    if (!targetWh) {
      pendingDeleteWarehouseId = null;
      closeModal('warehouseNameModal');
      return;
    }

    if (!isWarehouseOwner(targetWh)) {
      showToast(t('deleteWarehouseNotOwnerTooltip'), 'error');
      return;
    }

    const expectedName = (targetWh.name || '').trim();
    if (trimmedName !== expectedName) {
      if (errEl) {
        errEl.textContent = formatText('deleteWarehouseMismatchError', { warehouse: expectedName });
        errEl.classList.remove('hidden');
      }
      input?.focus();
      input?.select();
      return;
    }

    try {
      await deleteWarehouseWithData(targetWh.id);
      state.warehouses = state.warehouses.filter(w => w.id !== targetWh.id);
      state.lists = state.lists.filter(l => l.warehouseId !== targetWh.id);
      state.items = state.items.filter(i => i.warehouseId !== targetWh.id);
      state.locations = state.locations.filter(loc => loc.warehouseId !== targetWh.id);
      if (state.activeWarehouseId === targetWh.id) {
        state.activeWarehouseId = state.warehouses[0]?.id || null;
        if (state.activeWarehouseId) {
          localStorage.setItem('sp_active_wh', state.activeWarehouseId);
        } else {
          localStorage.removeItem('sp_active_wh');
        }
      }
      persistCachedAppData();
      ensureValidActiveView();
      syncWarehouseSubcollectionsIfOnline();
      renderAll();

      pendingDeleteWarehouseId = null;
      closeModal('warehouseNameModal');
      closeModal('warehouseModal');
      showToast(formatText('warehouseDeletedMsg', { warehouse: expectedName }), 'success');
    } catch (err) {
      showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
    }
    return;
  }

  const normalizedName = trimmedName.toLowerCase();
  const user = state.currentUser;

  if (warehouseNameModalMode === 'create') {
    const duplicateExists = (state.warehouses || []).some(
      w => (w.name || '').trim().toLowerCase() === normalizedName
    );
    if (duplicateExists) {
      if (errEl) {
        errEl.textContent = formatText('warehouseDuplicateError', { name: trimmedName });
        errEl.classList.remove('hidden');
      }
      input?.focus();
      return;
    }

    const whId = uid('wh');
    const nowTs = Date.now();
    const newWh = {
      id: whId,
      name: trimmedName,
      accessKey: generateAccessKey(),
      ownerUid: user.uid,
      memberUids: [user.uid],
      memberEmails: user.email ? [user.email] : [],
      cloudSynced: !isOfflineNow(),
      updatedAt: nowTs
    };
    const firstList = { id: uid('lst'), warehouseId: whId, name: t('defaultListName'), updatedAt: nowTs };
    const firstShelf = { id: uid('loc'), warehouseId: whId, name: t('defaultShelfName') };

    try {
      markLocalMutation(whId, nowTs);
      markLocalMutation(firstList.id, nowTs);
      await saveWarehouseDoc(newWh);
      await saveSubcollectionDoc(whId, 'lists', firstList);
      await saveSubcollectionDoc(whId, 'locations', firstShelf);

      if (!state.warehouses.some(w => w.id === whId)) {
        state.warehouses = [...(state.warehouses || []), newWh].sort((a, b) =>
          (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' })
        );
      }
      if (!state.lists.some(l => l.id === firstList.id)) state.lists.push(firstList);
      if (!state.locations.some(loc => loc.id === firstShelf.id)) state.locations.push(firstShelf);
      state.warehousesLoaded = true;
      state.activeWarehouseId = whId;
      localStorage.setItem('sp_active_wh', whId);
      persistCachedAppData();
      syncWarehouseSubcollectionsIfOnline();
      renderAll();

      closeModal('warehouseNameModal');
      showToast(formatText('warehouseCreatedMsg', { warehouse: trimmedName }), 'success');
    } catch (err) {
      showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
    }
    return;
  }

  const wh = getActiveWarehouse();
  if (!wh) {
    closeModal('warehouseNameModal');
    return;
  }
  if (!isWarehouseOwner(wh)) {
    showToast(t('ownerOnlyRenameError'), 'error');
    return;
  }
  if (trimmedName === wh.name) {
    closeModal('warehouseNameModal');
    return;
  }

  const duplicateExists = (state.warehouses || []).some(
    w => w.id !== wh.id && (w.name || '').trim().toLowerCase() === normalizedName
  );
  if (duplicateExists) {
    if (errEl) {
      errEl.textContent = formatText('warehouseDuplicateError', { name: trimmedName });
      errEl.classList.remove('hidden');
    }
    input?.focus();
    return;
  }

  try {
    const updatedAt = Date.now();
    markLocalMutation(wh.id, updatedAt);
    await updateWarehouseFields(wh.id, { name: trimmedName, updatedAt });
    wh.name = trimmedName;
    wh.updatedAt = updatedAt;
    persistCachedAppData();
    renderAll();
    closeModal('warehouseNameModal');
    showToast(t('warehouseRenamedMsg'), 'success');
  } catch (err) {
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
  }
}

export function openWarehouseModal() {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  if (!wh) return;

  const shareUrl = buildWarehouseShareUrl(wh.id, wh.accessKey);
  const urlInput = document.getElementById('whShareLinkInput');
  const codeInput = document.getElementById('whAccessKeyInput');
  const regenBtn = document.getElementById('regenerateKeyBtn');

  if (urlInput) urlInput.value = shareUrl;
  if (codeInput) codeInput.value = `${wh.id}::${wh.accessKey}`;
  if (regenBtn) {
    const canRegen = isWarehouseOwner(wh);
    regenBtn.disabled = !canRegen;
    regenBtn.classList.toggle('opacity-40', !canRegen);
    regenBtn.classList.toggle('cursor-not-allowed', !canRegen);
    regenBtn.title = canRegen ? t('regenerateKey') : t('ownerOnlyKeyError');
  }

  updateWarehouseBadgeUI();
  openModal('warehouseModal');
}

export async function regenerateWarehouseKey() {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  if (!wh) return;
  if (!isWarehouseOwner(wh)) {
    showToast(t('ownerOnlyKeyError'), 'error');
    return;
  }

  try {
    const nextKey = generateAccessKey();
    const updatedAt = Date.now();
    markLocalMutation(wh.id, updatedAt);
    await updateWarehouseFields(wh.id, { accessKey: nextKey, updatedAt });
    wh.accessKey = nextKey;
    wh.updatedAt = updatedAt;
    persistCachedAppData();
    const urlInput = document.getElementById('whShareLinkInput');
    const codeInput = document.getElementById('whAccessKeyInput');
    if (urlInput) urlInput.value = buildWarehouseShareUrl(wh.id, nextKey);
    if (codeInput) codeInput.value = `${wh.id}::${nextKey}`;
    showToast(t('newKeyGeneratedMsg'), 'success');
  } catch (err) {
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
  }
}

export function copyInviteLink() {
  const urlInput = document.getElementById('whShareLinkInput');
  const val = urlInput ? urlInput.value : '';
  if (!val) return;
  navigator.clipboard.writeText(val);
  showToast(t('inviteLinkCopiedMsg'), 'success');
}

export function copyInviteCode() {
  const val = document.getElementById('whAccessKeyInput')?.value || '';
  if (!val) return;
  navigator.clipboard.writeText(val);
  showToast(t('inviteCopiedMsg'), 'success');
}

export function deleteCurrentWarehouse() {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  if (!wh) return;

  if (!isWarehouseOwner(wh)) {
    showToast(t('deleteWarehouseNotOwnerTooltip'), 'error');
    return;
  }

  pendingDeleteWarehouseId = wh.id;
  configureWarehouseNameModal({
    mode: 'delete',
    title: t('deleteWarehouseTitle'),
    promptText: formatText('deleteWarehousePrompt', { warehouse: wh.name || '' }),
    value: '',
    placeholder: wh.name || t('warehouseNamePlaceholder')
  });
  const input = document.getElementById('warehouseNameInput');
  setTimeout(() => input?.focus(), 0);
}

export async function leaveCurrentWarehouse() {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  if (!wh || isWarehouseOwner(wh)) return;

  if (!confirm(formatText('leaveWarehouseConfirm', { warehouse: wh.name }))) return;

  const left = await leaveSharedWarehouse(wh.id);
  if (left) {
    closeModal('warehouseModal');
    showToast(formatText('leftWarehouseMsg', { warehouse: wh.name }), 'success');
  }
}

export async function removeWarehouseMember(memberUid, memberEmail = '') {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  if (!wh) return;

  if (!isWarehouseOwner(wh)) {
    showToast(t('ownerOnlyKeyError'), 'error');
    return;
  }

  if (!memberUid && !memberEmail) return;
  if (memberUid && (memberUid === wh.ownerUid || memberUid === state.currentUser?.uid)) return;

  const displayTarget = memberEmail || memberUid;
  if (!confirm(formatText('removeMemberConfirm', { member: displayTarget, warehouse: wh.name }))) {
    return;
  }

  const removed = await removeWarehouseMemberFromCloud(wh.id, memberUid, memberEmail);
  if (removed) {
    showToast(formatText('memberRemovedMsg', { member: displayTarget, warehouse: wh.name }), 'success');
  }
}

export function openJoinWarehouseModal() {
  if (!requireSignedIn()) return;
  openModal('joinWarehouseModal');
}

export function openCloudModal() {
  openModal('cloudModal');
}

export async function triggerJoinFromModal() {
  if (!requireSignedIn()) return;
  await submitJoinWarehouse(async (joinedWhId) => {
    state.activeWarehouseId = joinedWhId;
    localStorage.setItem('sp_active_wh', joinedWhId);
    persistCachedAppData();
    syncWarehouseSubcollectionsIfOnline();
    renderAll();
  });
}

// ==================== LISTS & NAVIGATION ====================
export function selectView(view) {
  state.activeView = view;
  toggleSidebar(false);
  renderAll();
}

export function openListModal(listId = null) {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  if (!wh) return;
  const existing = listId ? state.lists.find(l => l.id === listId && l.warehouseId === wh.id) : null;
  document.getElementById('listModalTitle').textContent = existing ? t('renameListTitle') : t('addList');
  document.getElementById('editListId').value = existing ? existing.id : '';
  document.getElementById('listNameInput').value = existing ? existing.name : '';
  openModal('listModal');
}

export async function saveListForm() {
  if (!requireSignedIn()) return;
  const name = document.getElementById('listNameInput').value.trim();
  const wh = getActiveWarehouse();
  const whId = wh?.id;
  if (!name || !whId) return;

  state.activeWarehouseId = whId;
  localStorage.setItem('sp_active_wh', whId);

  const editId = document.getElementById('editListId').value;

  try {
    if (editId) {
      const lst = state.lists.find(l => l.id === editId);
      if (lst) {
        const nowTs = Date.now();
        const updated = { ...lst, warehouseId: whId, name, updatedAt: nowTs };
        markLocalMutation(lst.id, nowTs);
        await saveSubcollectionDoc(whId, 'lists', updated);
        upsertLocalList(updated);
      }
    } else {
      const nowTs = Date.now();
      const newList = {
        id: uid('lst'),
        warehouseId: whId,
        name,
        updatedAt: nowTs
      };
      markLocalMutation(newList.id, nowTs);
      await saveSubcollectionDoc(whId, 'lists', newList);
      upsertLocalList(newList);
      state.activeView = newList.id;
    }

    if (isOfflineNow()) {
      renderAll();
    }
    closeModal('listModal');
    showToast(t('listSavedMsg'), 'success');
  } catch (err) {
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
  }
}

export async function deleteList(listId) {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  const whId = wh?.id;
  if (!whId) return;
  if (!confirm(t('deleteListConfirm'))) return;

  try {
    const nowTs = Date.now();
    markLocalMutation(listId, nowTs);
    const toRemove = state.items.filter(i => i.warehouseId === whId && i.listId === listId);
    for (const it of toRemove) {
      markLocalMutation(it.id, nowTs);
      await deleteSubcollectionDoc(whId, 'items', it.id);
    }
    await deleteSubcollectionDoc(whId, 'lists', listId);
    removeLocalList(whId, listId);
    ensureValidActiveView();
    renderAll();
    showToast(t('listDeletedMsg'), 'success');
  } catch (err) {
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
  }
}

// ==================== ITEM CRUD & DRAG/MOVE ====================
export async function moveItemToSameWarehouseList(itemId, targetListId) {
  if (!requireSignedIn()) return;
  const item = state.items.find(i => i.id === itemId);
  const targetList = state.lists.find(l => l.id === targetListId);
  if (!item || !targetList || item.listId === targetListId) return;

  try {
    const nowTs = Date.now();
    const updated = { ...item, listId: targetListId, updatedAt: nowTs };
    markLocalMutation(item.id, nowTs);
    markLocalMutation(targetListId, nowTs);
    await saveSubcollectionDoc(item.warehouseId, 'items', updated);
    upsertLocalItem(updated);
    if (isOfflineNow()) {
      renderAll();
    }
    showToast(formatText('movedItemToListMsg', { item: item.name, list: targetList.name }), 'success');
  } catch (err) {
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
  }
}

export async function adjustItemQty(itemId, delta) {
  if (!requireSignedIn()) return;
  const initialItem = state.items.find(i => i.id === itemId);
  if (!initialItem) return;

  const prevTask = qtyAdjustQueueByItem.get(itemId) || Promise.resolve();
  const nextTask = prevTask.catch(() => {}).then(async () => {
    const currentItem = state.items.find(i => i.id === itemId) || initialItem;
    const nextQty = Math.max(0, Math.round((Number(currentItem.quantity) + delta) * 1000) / 1000);
    const nowTs = Date.now();
    const updated = {
      ...currentItem,
      quantity: nextQty,
      updatedAt: nowTs
    };

    markLocalMutation(updated.id, nowTs);
    if (updated.listId) markLocalMutation(updated.listId, nowTs);
    upsertLocalItem(updated);
    renderItems();

    try {
      const saved = await saveSubcollectionDoc(updated.warehouseId, 'items', updated);
      const committedTs = Number(saved?.updatedAt) || nowTs;
      markLocalMutation(updated.id, committedTs);
      if (updated.listId) markLocalMutation(updated.listId, committedTs);
    } catch (err) {
      showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
    }
  });

  const trackedTask = nextTask.finally(() => {
    if (qtyAdjustQueueByItem.get(itemId) === trackedTask) {
      qtyAdjustQueueByItem.delete(itemId);
    }
  });

  qtyAdjustQueueByItem.set(itemId, trackedTask);
  return nextTask;
}

function resolveCustomFieldInputSpec(fieldType) {
  switch (fieldType) {
    case 'number':
      return { inputType: 'number', extraAttrs: 'step="any"' };
    case 'date':
      return { inputType: 'date', extraAttrs: '' };
    case 'datetime':
      return { inputType: 'datetime-local', extraAttrs: '' };
    case 'boolean':
      return { inputType: 'checkbox', extraAttrs: '' };
    default:
      return { inputType: 'text', extraAttrs: '' };
  }
}

export function openItemModal(itemId = null) {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  const whId = wh?.id;
  if (!whId) return;

  const whLists = state.lists
    .filter(l => l.warehouseId === whId)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }));

  const existing = itemId ? state.items.find(i => i.id === itemId) : null;
  const isEditing = Boolean(existing);
  const isGlobalAddView = !isEditing && (state.activeView === 'all' || state.activeView === 'alerts');
  const showListSelector = isEditing || isGlobalAddView;

  const fallbackListId = whLists[0]?.id || '';
  const targetListId = existing
    ? (existing.listId || fallbackListId)
    : (isGlobalAddView ? fallbackListId : (state.activeView || fallbackListId));

  document.getElementById('itemModalTitle').textContent = isEditing ? t('editItemTitle') : t('addItem');
  document.getElementById('itemId').value = existing ? existing.id : '';
  document.getElementById('itemHiddenListId').value = targetListId;

  const listSelectorGroup = document.getElementById('itemListSelectorGroup');
  const listSelect = document.getElementById('itemListSelect');
  if (listSelectorGroup && listSelect) {
    if (showListSelector) {
      listSelect.innerHTML = whLists.map(l =>
        `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)}</option>`
      ).join('');
      if (targetListId && whLists.some(l => l.id === targetListId)) {
        listSelect.value = targetListId;
      } else if (whLists.length > 0) {
        listSelect.value = whLists[0].id;
      }
      listSelectorGroup.classList.remove('hidden');
    } else {
      listSelect.innerHTML = '';
      listSelectorGroup.classList.add('hidden');
    }
  }

  document.getElementById('itemName').value = existing ? existing.name : '';

  const shelfSelect = document.getElementById('itemLocation');
  populateShelvingSelect(shelfSelect, whId, existing ? (existing.location || '') : '');

  document.getElementById('itemDesc').value = existing ? (existing.description || '') : '';
  document.getElementById('itemQty').value = existing ? existing.quantity : 1;
  document.getElementById('itemUnit').value = existing ? (existing.unit || 'pcs') : 'pcs';
  document.getElementById('itemMinQty').value = existing ? existing.minQuantity : 0;

  uiState.currentItemPhotoBase64 = existing ? (existing.photo || null) : null;
  const previewBox = document.getElementById('itemPhotoPreviewBox');
  if (uiState.currentItemPhotoBase64) {
    document.getElementById('itemPhotoPreview').src = uiState.currentItemPhotoBase64;
    previewBox.classList.remove('hidden');
  } else {
    previewBox.classList.add('hidden');
  }
  document.getElementById('itemPhotoInput').value = '';

  const schema = state.globalFields || [];
  const customContainer = document.getElementById('itemCustomFieldsContainer');
  customContainer.innerHTML = schema.map(f => {
    const isMandatory = Boolean(f.mandatory);

    if (f.type === 'boolean') {
      const checked = Boolean(existing && existing.customValues && existing.customValues[f.id] === true);
      return `
        <div class="pt-1">
          <label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              data-custom-field-id="${escapeHtml(f.id)}"
              ${checked ? 'checked' : ''}
              class="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <span>${escapeHtml(f.name)}</span>
          </label>
        </div>
      `;
    }

    const rawVal = existing && existing.customValues ? (existing.customValues[f.id] ?? '') : '';
    const val = f.type === 'datetime' && typeof rawVal === 'string' && rawVal.length >= 16
      ? rawVal.slice(0, 16)
      : rawVal;
    const { inputType, extraAttrs } = resolveCustomFieldInputSpec(f.type);
    return `
      <div>
        <label class="block text-xs font-semibold text-slate-700 mb-1">
          ${escapeHtml(f.name)}${isMandatory ? ' <span class="text-rose-600">*</span>' : ''}
        </label>
        <input
          type="${inputType}"
          ${extraAttrs}
          ${isMandatory ? 'required' : ''}
          data-custom-field-id="${escapeHtml(f.id)}"
          value="${escapeHtml(val)}"
          class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-brand-500"
        />
      </div>
    `;
  }).join('');

  openModal('itemModal');
}

export function handlePhotoUpload(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 640;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
        else { w = Math.round(w * maxDim / h); h = maxDim; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/webp', 0.72);
      if (dataUrl.length > MAX_PHOTO_DATA_URL_LENGTH) {
        showToast(t('photoTooLargeError'), 'error');
        return;
      }
      uiState.currentItemPhotoBase64 = dataUrl;
      document.getElementById('itemPhotoPreview').src = uiState.currentItemPhotoBase64;
      document.getElementById('itemPhotoPreviewBox').classList.remove('hidden');
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}

export function clearItemPhoto() {
  uiState.currentItemPhotoBase64 = null;
  document.getElementById('itemPhotoPreviewBox').classList.add('hidden');
  document.getElementById('itemPhotoInput').value = '';
}

export async function saveItemForm(e) {
  e.preventDefault();
  if (!requireSignedIn()) return;

  const wh = getActiveWarehouse();
  const whId = wh?.id;
  if (!whId) return;

  const existingId = document.getElementById('itemId').value;
  const existingItem = existingId ? state.items.find(i => i.id === existingId) : null;
  const shelfSelect = document.getElementById('itemLocation');
  const locName = shelfSelect.disabled ? '' : (shelfSelect.value || '').trim();

  const listSelectorGroup = document.getElementById('itemListSelectorGroup');
  const listSelect = document.getElementById('itemListSelect');
  const isSelectorVisible = Boolean(listSelectorGroup && !listSelectorGroup.classList.contains('hidden') && listSelect);

  let listId = isSelectorVisible
    ? listSelect.value
    : document.getElementById('itemHiddenListId').value;

  if (!listId) {
    const whLists = state.lists.filter(l => l.warehouseId === whId);
    listId = whLists[0]?.id || '';
  }

  const schema = state.globalFields || [];
  const customValues = {};

  for (const field of schema) {
    const inp = document.querySelector(`[data-custom-field-id="${CSS.escape(field.id)}"]`);

    if (field.type === 'boolean') {
      customValues[field.id] = Boolean(inp?.checked);
      continue;
    }

    const rawValue = inp ? inp.value : '';
    const trimmedValue = typeof rawValue === 'string' ? rawValue.trim() : String(rawValue ?? '').trim();

    if (field.mandatory && !trimmedValue) {
      showToast(formatText('customFieldRequiredError', { field: field.name }), 'error');
      inp?.focus();
      return;
    }

    if (trimmedValue !== '') {
      customValues[field.id] = rawValue;
    }
  }

  const photoVal = uiState.currentItemPhotoBase64 || null;
  if (photoVal && photoVal.length > MAX_PHOTO_DATA_URL_LENGTH) {
    showToast(t('photoTooLargeError'), 'error');
    return;
  }

  const nowTs = Date.now();
  const itemObj = {
    id: existingId || uid('itm'),
    warehouseId: whId,
    listId,
    name: document.getElementById('itemName').value.trim(),
    description: document.getElementById('itemDesc').value.trim(),
    quantity: Number(document.getElementById('itemQty').value) || 0,
    unit: document.getElementById('itemUnit').value || 'pcs',
    minQuantity: Number(document.getElementById('itemMinQty').value) || 0,
    location: locName,
    photo: photoVal,
    customValues,
    updatedAt: nowTs
  };

  try {
    markLocalMutation(itemObj.id, nowTs);
    if (listId) markLocalMutation(listId, nowTs);
    if (existingItem?.listId && existingItem.listId !== listId) {
      markLocalMutation(existingItem.listId, nowTs);
    }
    await saveSubcollectionDoc(whId, 'items', itemObj);
    upsertLocalItem(itemObj);
    if (isOfflineNow()) {
      renderAll();
    }
    closeModal('itemModal');
    showToast(existingId ? t('itemUpdatedMsg') : t('itemAddedMsg'), 'success');
  } catch (err) {
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
  }
}

export async function duplicateItem(itemId) {
  if (!requireSignedIn()) return;
  const orig = state.items.find(i => i.id === itemId);
  if (!orig) return;

  const nowTs = Date.now();
  const copy = {
    ...JSON.parse(JSON.stringify(orig)),
    id: uid('itm'),
    name: formatText('copiedItemName', { name: orig.name }),
    updatedAt: nowTs
  };

  try {
    markLocalMutation(copy.id, nowTs);
    if (copy.listId) markLocalMutation(copy.listId, nowTs);
    await saveSubcollectionDoc(copy.warehouseId, 'items', copy);
    upsertLocalItem(copy);
    if (isOfflineNow()) {
      renderAll();
    }
    showToast(t('itemDuplicatedMsg'), 'success');
  } catch (err) {
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
  }
}

export function openMoveModal(itemId) {
  if (!requireSignedIn()) return;
  const item = state.items.find(i => i.id === itemId);
  if (!item) return;
  uiState.movingItemId = itemId;

  const sourceList = state.lists.find(l => l.id === item.listId);
  const sourceListName = sourceList ? sourceList.name : t('defaultListFallbackName');
  document.getElementById('moveModalTitle').textContent = formatText('moveItemModalTitle', { list: sourceListName });
  document.getElementById('moveItemName').textContent = item.name;

  const whSel = document.getElementById('moveTargetWarehouseSelect');
  whSel.innerHTML = state.warehouses.map(w =>
    `<option value="${escapeHtml(w.id)}" ${w.id === item.warehouseId ? 'selected' : ''}>${escapeHtml(w.name)}</option>`
  ).join('');

  populateMoveListsAndShelves(item.warehouseId, item.listId, item.location || '');
  openModal('moveModal');
}

function populateMoveListsAndShelves(targetWhId, preferredListId = '', preferredShelfName = '') {
  const targetLists = state.lists.filter(l => l.warehouseId === targetWhId);
  const listSel = document.getElementById('moveTargetListSelect');
  listSel.innerHTML = targetLists.map(l =>
    `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)}</option>`
  ).join('');
  if (preferredListId && targetLists.some(l => l.id === preferredListId)) {
    listSel.value = preferredListId;
  } else if (targetLists.length > 0) {
    listSel.value = targetLists[0].id;
  }

  const shelfSel = document.getElementById('moveTargetShelvingSelect');
  populateShelvingSelect(shelfSel, targetWhId, preferredShelfName);
}

export function onMoveWarehouseChanged() {
  const item = state.items.find(i => i.id === uiState.movingItemId);
  const targetWhId = document.getElementById('moveTargetWarehouseSelect').value;
  populateMoveListsAndShelves(targetWhId, '', item ? (item.location || '') : '');
}

export async function confirmMoveItem() {
  if (!requireSignedIn()) return;
  const item = state.items.find(i => i.id === uiState.movingItemId);
  if (!item) {
    closeModal('moveModal');
    return;
  }

  const oldWhId = item.warehouseId;
  const targetWhId = document.getElementById('moveTargetWarehouseSelect').value;
  let targetListId = document.getElementById('moveTargetListSelect').value;
  const shelfSel = document.getElementById('moveTargetShelvingSelect');
  const targetShelf = shelfSel.disabled ? '' : (shelfSel.value || '');

  try {
    const nowTs = Date.now();
    let createdList = null;
    if (!targetListId) {
      createdList = {
        id: uid('lst'),
        warehouseId: targetWhId,
        name: t('defaultListName'),
        updatedAt: nowTs
      };
      markLocalMutation(createdList.id, nowTs);
      await saveSubcollectionDoc(targetWhId, 'lists', createdList);
      targetListId = createdList.id;
    }

    const movedItem = {
      ...item,
      warehouseId: targetWhId,
      listId: targetListId,
      location: targetShelf,
      updatedAt: nowTs
    };

    markLocalMutation(movedItem.id, nowTs);
    if (targetListId) markLocalMutation(targetListId, nowTs);
    await saveSubcollectionDoc(targetWhId, 'items', movedItem);

    if (oldWhId !== targetWhId) {
      try {
        markLocalMutation(item.id, nowTs);
        await deleteSubcollectionDoc(oldWhId, 'items', item.id);
      } catch (deleteErr) {
        try {
          await deleteSubcollectionDoc(targetWhId, 'items', movedItem.id);
        } catch (_) {}
        throw deleteErr;
      }
    }

    if (createdList) {
      upsertLocalList(createdList);
    }

    state.items = [
      ...state.items.filter(i => i.id !== movedItem.id),
      { ...movedItem }
    ];

    if (oldWhId !== targetWhId) {
      state.activeWarehouseId = targetWhId;
      localStorage.setItem('sp_active_wh', targetWhId);
      state.activeView = targetListId;
      syncWarehouseSubcollectionsIfOnline();
    }

    persistCachedAppData();
    closeModal('moveModal');
    renderAll();
    showToast(t('itemMovedMsg'), 'success');
  } catch (err) {
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
  }
}

export async function deleteItemWithUndo(itemId) {
  if (!requireSignedIn()) return;
  const item = state.items.find(i => i.id === itemId);
  if (!item) return;

  const deletedItem = { ...item };

  try {
    markLocalMutation(itemId, Date.now());
    await deleteSubcollectionDoc(deletedItem.warehouseId, 'items', itemId);
    removeLocalItem(itemId);
    if (isOfflineNow()) {
      renderAll();
    } else {
      renderItems();
    }
    uiState.lastDeletedItem = deletedItem;
  } catch (err) {
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
    return;
  }

  clearTimeout(uiState.undoTimer);
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'pointer-events-auto bg-slate-900 text-white px-4 py-3 rounded-xl shadow-xl flex items-center justify-between gap-4 text-sm';
  toast.innerHTML = `
    <span>${escapeHtml(t('itemDeletedMsg'))}: <strong>${escapeHtml(deletedItem.name)}</strong></span>
    <button type="button" id="undoDeleteBtn" class="px-3 py-1 rounded-lg bg-brand-500 hover:bg-brand-400 text-white font-bold text-xs">${escapeHtml(t('undoBtn'))}</button>
  `;
  container.innerHTML = '';
  container.appendChild(toast);

  const undoBtn = toast.querySelector('#undoDeleteBtn');
  if (undoBtn) {
    undoBtn.onclick = async () => {
      if (!uiState.lastDeletedItem) return;
      if (!requireSignedIn()) return;
      const nowTs = Date.now();
      const restored = { ...uiState.lastDeletedItem, updatedAt: nowTs };
      uiState.lastDeletedItem = null;
      try {
        markLocalMutation(restored.id, nowTs);
        if (restored.listId) markLocalMutation(restored.listId, nowTs);
        await saveSubcollectionDoc(restored.warehouseId, 'items', restored);
        upsertLocalItem(restored);
        if (isOfflineNow()) {
          renderAll();
        } else {
          renderItems();
        }
        toast.remove();
      } catch (err) {
        showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
      }
    };
  }

  uiState.undoTimer = setTimeout(() => {
    uiState.lastDeletedItem = null;
    toast.remove();
  }, 5000);
}

export function clearSearch() {
  const input = document.getElementById('searchInput');
  if (!input) return;
  input.value = '';
  renderItems();
  input.focus();
}

export function openLightbox(itemId) {
  const item = state.items.find(i => i.id === itemId);
  if (!item || !item.photo) return;
  document.getElementById('lightboxImg').src = item.photo;
  document.getElementById('lightboxCaption').textContent = item.name;
  openModal('lightboxModal');
}

// ==================== SHELVING LOCATIONS MANAGER ====================
export function openShelvingModal() {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  const whId = wh?.id;
  if (!whId) return;

  state.activeWarehouseId = whId;
  localStorage.setItem('sp_active_wh', whId);
  state.shelfSortDir = 'nameAsc';
  localStorage.setItem('sp_shelf_sort', 'nameAsc');

  uiState.shelvingDraft = state.locations
    .filter(l => l.warehouseId === whId)
    .map(l => ({
      id: l.id,
      warehouseId: l.warehouseId,
      name: l.name,
      originalName: l.name,
      isNew: false
    }));

  const inp = document.getElementById('newShelfInput');
  if (inp) inp.value = '';
  onNewShelfInputChanged();
  renderShelvingManager();
  openModal('shelvingModal');
}

export function onNewShelfInputChanged() {
  const inp = document.getElementById('newShelfInput');
  const btn = document.getElementById('addShelfBtn');
  if (!inp || !btn) return;
  btn.disabled = inp.value.trim().length === 0;
}

export function onShelfSortChanged(val) {
  state.shelfSortDir = val || 'nameAsc';
  localStorage.setItem('sp_shelf_sort', state.shelfSortDir);
  renderShelvingManager();
}

export function addShelfPreset() {
  const inp = document.getElementById('newShelfInput');
  const name = inp.value.trim();
  const wh = getActiveWarehouse();
  const whId = wh?.id;
  if (!name || !whId) return;

  if (uiState.shelvingDraft.some(l => l.name.trim().toLowerCase() === name.toLowerCase())) {
    showToast(t('shelfExistsMsg'), 'info');
    return;
  }

  uiState.shelvingDraft.push({
    id: uid('loc'),
    warehouseId: whId,
    name,
    originalName: undefined,
    isNew: true
  });

  inp.value = '';
  onNewShelfInputChanged();
  renderShelvingManager();
}

export function renameShelfDraft(locId, newName) {
  const loc = uiState.shelvingDraft.find(l => l.id === locId);
  if (!loc) return;
  loc.name = newName;
}

export function deleteShelfDraft(locId) {
  if ((uiState.shelvingDraft || []).length <= 1) {
    showToast(t('deleteShelfDisabledTooltip'), 'error');
    return;
  }
  const loc = uiState.shelvingDraft.find(l => l.id === locId);
  if (!loc) return;
  const matchName = loc.originalName !== undefined ? loc.originalName : loc.name;
  const itemsOnShelf = state.items.filter(i => i.warehouseId === loc.warehouseId && i.location === matchName);
  if (itemsOnShelf.length > 0) {
    showToast(formatText('shelfInUseError', { shelf: loc.name, count: itemsOnShelf.length }), 'error');
    return;
  }
  uiState.shelvingDraft = uiState.shelvingDraft.filter(l => l.id !== locId);
  renderShelvingManager();
}

export function cancelShelvingChanges() {
  uiState.shelvingDraft = [];
  closeModal('shelvingModal');
}

export async function saveShelvingChanges() {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  const whId = wh?.id;
  if (!whId) return;

  state.activeWarehouseId = whId;
  localStorage.setItem('sp_active_wh', whId);

  const sanitized = [];
  const seen = new Set();

  for (const draft of uiState.shelvingDraft) {
    const trimmed = (draft.name || '').trim();
    if (!trimmed) {
      showToast(t('emptyShelfNameError'), 'error');
      return;
    }
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) {
      showToast(formatText('duplicateShelfError', { shelf: trimmed }), 'error');
      return;
    }
    seen.add(lower);
    sanitized.push({ ...draft, name: trimmed });
  }

  try {
    const existingWhLocs = state.locations.filter(l => l.warehouseId === whId);
    const keptIds = new Set(sanitized.map(d => d.id));
    const nowTs = Date.now();

    for (const oldLoc of existingWhLocs) {
      if (!keptIds.has(oldLoc.id)) {
        await deleteSubcollectionDoc(whId, 'locations', oldLoc.id);
      }
    }

    for (const d of sanitized) {
      const locRecord = { id: d.id, warehouseId: whId, name: d.name };
      await saveSubcollectionDoc(whId, 'locations', locRecord);

      if (d.originalName !== undefined && d.originalName !== d.name) {
        const affected = state.items.filter(i => i.warehouseId === whId && i.location === d.originalName);
        for (const it of affected) {
          markLocalMutation(it.id, nowTs);
          if (it.listId) markLocalMutation(it.listId, nowTs);
          await saveSubcollectionDoc(whId, 'items', { ...it, location: d.name, updatedAt: nowTs });
        }
      }
    }

    state.locations = [
      ...state.locations.filter(l => l.warehouseId !== whId),
      ...sanitized.map(d => ({ id: d.id, warehouseId: whId, name: d.name }))
    ];
    for (const d of sanitized) {
      if (d.originalName !== undefined && d.originalName !== d.name) {
        state.items = state.items.map(i =>
          (i.warehouseId === whId && i.location === d.originalName)
            ? { ...i, location: d.name, updatedAt: nowTs }
            : i
        );
      }
    }
    persistCachedAppData();
    if (isOfflineNow()) {
      renderAll();
    }

    uiState.shelvingDraft = [];
    closeModal('shelvingModal');
    showToast(t('shelvingSavedMsg'), 'success');
  } catch (err) {
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
  }
}

// ==================== CUSTOM FIELDS (SCHEMA ADMINS ONLY) ====================
export function openFieldsModal() {
  if (!requireSignedIn()) return;
  const wh = getActiveWarehouse();
  if (!wh) return;
  if (!state.isSchemaAdmin) {
    showToast(t('schemaAdminOnlyError'), 'error');
    return;
  }

  customFieldsDraft = (state.globalFields || []).map(f => ({ ...f }));
  const nameInput = document.getElementById('newFieldName');
  const mandatoryInput = document.getElementById('newFieldMandatory');
  if (nameInput) nameInput.value = '';
  if (mandatoryInput) mandatoryInput.checked = false;
  renderCustomFieldsManager(customFieldsDraft);
  openModal('fieldsModal');
}

export function addCustomField() {
  if (!state.isSchemaAdmin) return;
  const nameInput = document.getElementById('newFieldName');
  const typeSelect = document.getElementById('newFieldType');
  const mandatoryInput = document.getElementById('newFieldMandatory');

  const name = (nameInput?.value || '').trim();
  const type = typeSelect?.value || 'text';
  const mandatory = Boolean(mandatoryInput?.checked);

  if (!name) return;

  const normalized = name.toLowerCase();
  if (customFieldsDraft.some(f => (f.name || '').trim().toLowerCase() === normalized)) {
    showToast(formatText('duplicateFieldError', { field: name }), 'error');
    nameInput?.focus();
    nameInput?.select();
    return;
  }

  customFieldsDraft.push({
    id: uid('fld'),
    name,
    type,
    mandatory,
    isDraftNew: true
  });

  if (nameInput) nameInput.value = '';
  if (mandatoryInput) mandatoryInput.checked = false;

  renderCustomFieldsManager(customFieldsDraft);
}

export function removeCustomField(fieldId) {
  if (!state.isSchemaAdmin) return;
  customFieldsDraft = customFieldsDraft.filter(f => f.id !== fieldId);
  renderCustomFieldsManager(customFieldsDraft);
}

export function cancelCustomFieldsChanges() {
  customFieldsDraft = [];
  closeModal('fieldsModal');
}

export async function saveCustomFieldsChanges() {
  if (!requireSignedIn()) return;
  if (!state.isSchemaAdmin) {
    showToast(t('schemaAdminOnlyError'), 'error');
    return;
  }

  const seenNames = new Set();
  for (const field of customFieldsDraft) {
    const trimmedName = (field.name || '').trim();
    if (!trimmedName) {
      showToast(t('emptyFieldNameError'), 'error');
      return;
    }
    const normalized = trimmedName.toLowerCase();
    if (seenNames.has(normalized)) {
      showToast(formatText('duplicateFieldError', { field: trimmedName }), 'error');
      return;
    }
    seenNames.add(normalized);
  }

  const previousFields = state.globalFields || [];
  const previousById = new Map(previousFields.map(f => [f.id, f]));

  const nextFields = customFieldsDraft.map(({ isDraftNew, ...field }) => ({
    ...field,
    name: field.name.trim(),
    mandatory: Boolean(field.mandatory)
  }));

  const removedFields = previousFields.filter(pf => !nextFields.some(nf => nf.id === pf.id));
  const newlyAddedFields = nextFields.filter(nf => !previousById.has(nf.id));

  try {
    await saveGlobalFieldsSchema(nextFields);
    state.globalFields = nextFields;
    customFieldsDraft = [];
    const nowTs = Date.now();

    for (const item of state.items) {
      let itemChanged = false;
      const nextCustomValues = { ...(item.customValues || {}) };

      for (const rem of removedFields) {
        if (Object.prototype.hasOwnProperty.call(nextCustomValues, rem.id)) {
          delete nextCustomValues[rem.id];
          itemChanged = true;
        }
      }

      for (const added of newlyAddedFields) {
        if (added.type === 'boolean' && nextCustomValues[added.id] === undefined) {
          nextCustomValues[added.id] = false;
          itemChanged = true;
        }
      }

      if (itemChanged) {
        const updatedItem = {
          ...item,
          customValues: nextCustomValues,
          updatedAt: nowTs
        };
        markLocalMutation(item.id, nowTs);
        if (item.listId) markLocalMutation(item.listId, nowTs);
        await saveSubcollectionDoc(item.warehouseId, 'items', updatedItem);
        upsertLocalItem(updatedItem);
      }
    }

    persistCachedAppData();

    if (newlyAddedFields.some(f => f.mandatory && f.type !== 'boolean') && state.items.length > 0) {
      const firstMandatory = newlyAddedFields.find(f => f.mandatory && f.type !== 'boolean');
      showToast(formatText('mandatoryFieldBackfillNotice', { field: firstMandatory.name }), 'info');
    }

    closeModal('fieldsModal');
    renderItems();
    showToast(t('fieldsSavedMsg'), 'success');
  } catch (err) {
    showToast(formatText('syncErrorMsg', { error: err.message }), 'error');
  }
}

// ==================== CLIPBOARD & BACKUP EXPORT/IMPORT ====================
function formatExportDate() {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatGroupedListText(items, { headerPrefix, warehouseName }) {
  const grouped = new Map();

  for (const item of items) {
    const listObj = state.lists.find(l => l.id === item.listId);
    const listName = listObj?.name || t('defaultListFallbackName');
    if (!grouped.has(listName)) {
      grouped.set(listName, []);
    }
    grouped.get(listName).push(item);
  }

  const lines = [`${headerPrefix} - ${formatExportDate()} - ${warehouseName}`];
  const lowLabel = t('exportLowSuffix');

  for (const [listName, listItems] of grouped) {
    lines.push('', `${listName}:`);
    for (const item of listItems) {
      const qty = Number(item.quantity) || 0;
      const minQty = Number(item.minQuantity) || 0;
      const unit = item.unit || 'pcs';
      const isLow = qty <= minQty;
      const lowSuffix = isLow ? ` (${lowLabel}: ${minQty})` : '';
      lines.push(`• ${item.name} - ${qty} ${unit}${lowSuffix}`);
    }
  }

  return lines.join('\n');
}

function formatClipboardItemLine(item) {
  const qty = Number(item.quantity) || 0;
  const minQty = Number(item.minQuantity) || 0;
  const unit = item.unit || 'pcs';
  const lowSuffix = qty <= minQty ? ` (${t('exportLowSuffix')}: ${minQty})` : '';
  return `• ${item.name} - ${qty} ${unit}${lowSuffix}`;
}

export function copyRestockList() {
  const wh = getActiveWarehouse();
  if (!wh) return;
  const lowItems = state.items.filter(
    i => i.warehouseId === wh.id && Number(i.quantity) <= Number(i.minQuantity)
  );
  if (lowItems.length === 0) {
    showToast(t('noLowStockMsg'), 'info');
    return;
  }
  const text = formatGroupedListText(lowItems, {
    headerPrefix: `${t('exportRestockHeader')}`,
    warehouseName: wh.name || ''
  });
  navigator.clipboard.writeText(text);
  showToast(t('copiedRestockMsg'), 'success');
}

export function copyActiveList() {
  const wh = getActiveWarehouse();
  if (!wh) return;
  let items = state.items.filter(i => i.warehouseId === wh.id);

  if (state.activeView === 'alerts') {
    items = items.filter(i => Number(i.quantity) <= Number(i.minQuantity));
  } else if (state.activeView !== 'all') {
    items = items.filter(i => i.listId === state.activeView);
  }

  if (items.length === 0) {
    showToast(t('noListItemsMsg'), 'info');
    return;
  }
  const text = formatGroupedListText(items, {
    headerPrefix: `${t('exportInventoryHeader')}`,
    warehouseName: wh.name || ''
  });
  navigator.clipboard.writeText(text);
  showToast(t('copiedListMsg'), 'success');
}

export function copySingleItemGrocery(itemId) {
  const item = state.items.find(i => i.id === itemId);
  if (!item) return;
  navigator.clipboard.writeText(formatClipboardItemLine(item));
  showToast(t('copiedItemMsg'), 'success');
}

export function exportJsonBackup() {
  const wh = getActiveWarehouse();
  if (!wh) return;
  const whId = wh.id;
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'StockPulse',
    lists: state.lists.filter(l => l.warehouseId === whId),
    items: state.items.filter(i => i.warehouseId === whId),
    locations: state.locations.filter(l => l.warehouseId === whId),
    globalFields: state.globalFields || []
  };
  const safeName = (wh.name || 'Warehouse').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const dateStr = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  triggerDownload(blob, `StockPulse-${safeName}-${dateStr}.json`);
  showToast(t('warehouseExportedMsg'), 'success');
}

export async function triggerImportFilePicker() {
  if (!requireSignedIn()) return;
  if (window.showOpenFilePicker) {
    try {
      const [fileHandle] = await window.showOpenFilePicker({
        multiple: false,
        excludeAcceptAllOption: true,
        types: [
          {
            description: 'JSON Files',
            accept: { 'application/json': ['.json'] }
          }
        ]
      });
      if (fileHandle) {
        const file = await fileHandle.getFile();
        await processImportedJsonFile(file);
      }
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }

  const inp = document.getElementById('directImportFileInput');
  if (inp) {
    inp.value = '';
    inp.click();
  }
}

export function importJsonBackup(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  processImportedJsonFile(file);
}

function processImportedJsonFile(file) {
  const reader = new FileReader();
  reader.onload = async (ev) => {
    if (!requireSignedIn()) return;
    const wh = getActiveWarehouse();
    if (!wh) {
      showToast(t('noWarehouseSelectedTitle'), 'error');
      return;
    }

    try {
      const data = JSON.parse(ev.target.result);
      if (!Array.isArray(data.items)) {
        showToast(t('invalidWarehouseFileError'), 'error');
        return;
      }

      const whName = wh.name || '';
      if (!confirm(formatText('importConfirmWarning', { warehouse: whName }))) {
        return;
      }

      const targetWhId = wh.id;
      const nowTs = Date.now();

      // 1. Merge Lists (reuse by exact trimmed name, create missing)
      const existingLists = state.lists.filter(l => l.warehouseId === targetWhId);
      const listByName = new Map(
        existingLists.map(l => [(l.name || '').trim(), l])
      );
      const importedListIdToTargetId = new Map();
      const addedLists = [];

      for (const l of (data.lists || [])) {
        const listName = (l.name || '').trim();
        if (!listName) continue;

        let targetList = listByName.get(listName);
        if (!targetList) {
          targetList = {
            ...l,
            id: uid('lst'),
            warehouseId: targetWhId,
            name: listName,
            updatedAt: nowTs
          };
          markLocalMutation(targetList.id, nowTs);
          await saveSubcollectionDoc(targetWhId, 'lists', targetList);
          listByName.set(listName, targetList);
          addedLists.push(targetList);
        }
        if (l.id) importedListIdToTargetId.set(l.id, targetList.id);
      }

      // Fallback list if an imported item has no matching listId
      const fallbackListId =
        existingLists[0]?.id ||
        addedLists[0]?.id ||
        '';

      // 2. Merge Locations / Shelving (reuse by exact trimmed name, create missing)
      const existingLocs = state.locations.filter(loc => loc.warehouseId === targetWhId);
      const locNameSet = new Set(
        existingLocs.map(loc => (loc.name || '').trim())
      );
      const addedLocs = [];

      for (const loc of (data.locations || [])) {
        const locName = (loc.name || '').trim();
        if (!locName || locNameSet.has(locName)) continue;

        const locDoc = {
          ...loc,
          id: uid('loc'),
          warehouseId: targetWhId,
          name: locName
        };
        await saveSubcollectionDoc(targetWhId, 'locations', locDoc);
        locNameSet.add(locName);
        addedLocs.push(locDoc);
      }

      // 3. Append Items (skip exact name matches)
      const existingItemNames = new Set(
        state.items
          .filter(i => i.warehouseId === targetWhId)
          .map(i => (i.name || '').trim())
      );

      const addedItems = [];
      let skippedCount = 0;

      for (const it of data.items) {
        const itemName = (it.name || '').trim();
        if (!itemName || existingItemNames.has(itemName)) {
          skippedCount++;
          continue;
        }

        const resolvedListId =
          importedListIdToTargetId.get(it.listId) || fallbackListId;

        const itemDoc = {
          ...it,
          id: uid('itm'),
          warehouseId: targetWhId,
          listId: resolvedListId,
          name: itemName,
          updatedAt: nowTs
        };

        markLocalMutation(itemDoc.id, nowTs);
        if (resolvedListId) markLocalMutation(resolvedListId, nowTs);
        await saveSubcollectionDoc(targetWhId, 'items', itemDoc);
        existingItemNames.add(itemName);
        addedItems.push(itemDoc);
      }

      // 4. Global Fields Schema (unchanged)
      const importedFields = data.globalFields || data.customFields;
      if (state.isSchemaAdmin && Array.isArray(importedFields)) {
        const existingMap = new Map((state.globalFields || []).map(f => [f.id, f]));
        importedFields.forEach(f => {
          if (f && f.name) {
            existingMap.set(f.id || uid('fld'), {
              id: f.id || uid('fld'),
              name: f.name,
              type: f.type || 'text',
              mandatory: Boolean(f.mandatory)
            });
          }
        });
        const mergedFields = Array.from(existingMap.values());
        await saveGlobalFieldsSchema(mergedFields);
        state.globalFields = mergedFields;
      }

      // 5. Local state update & UI refresh
      if (isOfflineNow()) {
        state.lists = [...state.lists, ...addedLists];
        state.locations = [...state.locations, ...addedLocs];
        state.items = [...state.items, ...addedItems];
      }

      persistCachedAppData();
      syncWarehouseSubcollectionsIfOnline();
      renderAll();

      const toastKey = skippedCount > 0 ? 'importItemsSkippedMsg' : 'importItemsSuccessMsg';
      showToast(
        formatText(toastKey, {
          count: addedItems.length,
          skipped: skippedCount,
          warehouse: whName
        }),
        'success'
      );
    } catch (err) {
      showToast(formatText('importFailedError', { error: err.message }), 'error');
    }
  };
  reader.readAsText(file);
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}