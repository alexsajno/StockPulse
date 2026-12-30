import {
  state,
  uiState,
  escapeHtml,
  getActiveWarehouse,
  isWarehouseOwner,
  getSortedWarehouseLocations,
  applyActiveSyncHighlightsToDom,
  getOfflineQueueCount
} from './state.js';
import { APP_VERSION } from './config.js';
import { t, formatText, applyTranslations } from './i18n.js';

let onMoveItemToSameListCallback = null;
let onTodoUiSyncCallback = null;
let toastDismissTimer = null;

const FIELD_TYPE_I18N_KEYS = {
  text: 'fieldTypeText',
  number: 'fieldTypeNumber',
  date: 'fieldTypeDate',
  datetime: 'fieldTypeDatetime',
  boolean: 'fieldTypeBoolean'
};

const UNIT_KEY_MAP = {
  pcs: 'unitPcs',
  unitPcs: 'unitPcs',
  kg: 'unitKg',
  unitKg: 'unitKg',
  g: 'unitG',
  unitG: 'unitG',
  L: 'unitL',
  l: 'unitL',
  unitL: 'unitL',
  ml: 'unitMl',
  unitMl: 'unitMl',
  oz: 'unitOz',
  unitOz: 'unitOz',
  lb: 'unitLb',
  unitLb: 'unitLb',
  pack: 'unitPack',
  unitPack: 'unitPack',
  box: 'unitBox',
  unitBox: 'unitBox',
  bottle: 'unitBottle',
  unitBottle: 'unitBottle',
  can: 'unitCan',
  unitCan: 'unitCan',
  jar: 'unitJar',
  unitJar: 'unitJar',
  bag: 'unitBag',
  unitBag: 'unitBag',
  roll: 'unitRoll',
  unitRoll: 'unitRoll'
};

function resolveUnitKey(unit) {
  if (!unit) return 'unitPcs';
  if (UNIT_KEY_MAP[unit]) return UNIT_KEY_MAP[unit];
  const lower = String(unit).trim().toLowerCase();
  return UNIT_KEY_MAP[lower] || null;
}

function formatItemUnit(unit) {
  const key = resolveUnitKey(unit);
  return key ? t(key) : String(unit);
}

function isBootSettled() {
  if (!state.authInitialized) return false;
  if (!state.currentUser) {
    return Boolean(state.dbConnectionChecked || !navigator.onLine);
  }
  if (!navigator.onLine) return true;
  return Boolean(state.dbConnectionChecked && state.initialDataLoaded);
}

export function setMoveItemToSameListCallback(fn) {
  onMoveItemToSameListCallback = fn;
}

export function setTodoUiSyncCallback(fn) {
  onTodoUiSyncCallback = fn;
}

export function checkEnvironmentWarnings() {
  const proto = window.location.protocol;
  const host = window.location.hostname;
  const banner = document.getElementById('environmentBanner');
  const text = document.getElementById('environmentBannerText');

  if (!banner || !text) return;

  if (proto === 'file:' || proto === 'content:') {
    text.innerHTML = t('envLocalFileWarning');
    banner.classList.remove('hidden');
  } else if (host.includes('googleusercontent.com') || host.includes('webcontainer')) {
    text.innerHTML = t('envSandboxWarning');
    banner.classList.remove('hidden');
  }
}

export function updateDbConnectionUI() {
  const online = Boolean(state.isDbOnline && navigator.onLine);
  const queueCount = getOfflineQueueCount();
  const dot = document.getElementById('cloudDot');
  const statusLabel = document.getElementById('cloudStatusLabel');
  const offlineOverlay = document.getElementById('dbOfflineOverlay');

  const statusText = online
    ? t('dbOnlineLabel')
    : formatText('dbOfflineQueueLabel', { count: queueCount });

  if (dot) {
    dot.className = `w-2 h-2 rounded-full inline-block shrink-0 ${online ? 'bg-emerald-400' : 'bg-rose-500'}`;
  }
  if (statusLabel) {
    statusLabel.textContent = statusText;
    statusLabel.className = `truncate font-medium ${online ? 'text-emerald-300' : 'text-rose-300'}`;
  }

  if (offlineOverlay) {
    offlineOverlay.classList.add('hidden');
    offlineOverlay.classList.remove('flex');
  }

  syncInteractiveControlsDisabledState();
}

function isUserSignedIn() {
  return Boolean(state.currentUser);
}

function hasActiveWarehouse() {
  const wh = getActiveWarehouse();
  return Boolean(wh && Array.isArray(state.warehouses) && state.warehouses.length > 0);
}

function canShowGlobalFields() {
  return hasActiveWarehouse() && Boolean(state.isSchemaAdmin);
}

function syncJoinWarehouseVisibility() {
  const isOnline = Boolean(isUserSignedIn() && state.isDbOnline && navigator.onLine);
  ['joinWarehouseBtn', 'freshStartJoinBtn'].forEach((id) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.classList.toggle('hidden', !isOnline);
    btn.disabled = !isOnline;
  });

  const shareBtn = document.getElementById('shareWarehouseBtn');
  if (shareBtn) {
    const hasWh = hasActiveWarehouse();
    const showShare = Boolean(hasWh && isOnline);
    shareBtn.classList.toggle('hidden', !showShare);
    shareBtn.disabled = !showShare;
  }
}

function syncWarehouseHeaderButtonsVisibility() {
  const showWarehouseButtons = hasActiveWarehouse();
  const selectors = [
    '[onclick*="openShelvingModal"]',
    '[onclick*="copyRestockList"]',
    '[onclick*="copyActiveList"]',
    '[onclick*="openItemModal"]'
  ];

  for (const sel of selectors) {
    document.querySelectorAll(`#headerActionsGroup ${sel}, #appHeader ${sel}`).forEach((el) => {
      if (el.id === 'manageFieldsBtn') return;
      el.classList.toggle('hidden', !showWarehouseButtons);
    });
  }

  const showFields = canShowGlobalFields();
  const fieldsBtn = document.getElementById('manageFieldsBtn');
  if (fieldsBtn) {
    fieldsBtn.classList.toggle('hidden', !showFields);
    fieldsBtn.disabled = !isUserSignedIn() || !showFields;
  }
}

function syncWarehouseSelectState() {
  const sel = document.getElementById('warehouseSelect');
  if (!sel) return;

  const signedIn = isUserSignedIn();
  const noWarehouse = !hasActiveWarehouse();
  const disabled = !signedIn || noWarehouse;

  sel.disabled = disabled;
  sel.classList.toggle('opacity-50', noWarehouse);
  sel.classList.toggle('cursor-not-allowed', noWarehouse);
}

function syncInteractiveControlsDisabledState() {
  const isOffline = !(state.isDbOnline && navigator.onLine);
  const signedIn = isUserSignedIn();
  const isSignedOut = !signedIn;
  const shouldDisableWorkspace = isSignedOut;

  const lockTargets = [
    document.getElementById('workspaceBody'),
    document.getElementById('sidebarLockedSections'),
    document.getElementById('sidebarTransferGroup'),
    document.getElementById('warehouseSwipeBar')
  ];

  lockTargets.forEach((el) => {
    if (!el) return;
    el.setAttribute('aria-disabled', String(shouldDisableWorkspace));
    el.classList.toggle('ui-locked', shouldDisableWorkspace);
  });

  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  if (mobileMenuBtn) {
    mobileMenuBtn.disabled = false;
    mobileMenuBtn.classList.remove('ui-locked', 'opacity-50', 'pointer-events-none');
  }

  const sidebarControls = document.querySelectorAll(
    '#sidebar select:not(#langMenuSelect), #sidebar button:not(#headerLoginBtn):not(#footerMenuBtn):not(#footerMoreMenu button), #sidebar input'
  );
  sidebarControls.forEach((el) => {
    if (shouldDisableWorkspace) {
      if (el.dataset.prevDisabled === undefined) {
        el.dataset.prevDisabled = el.disabled ? '1' : '0';
      }
      el.disabled = true;
    } else {
      if (el.dataset.prevDisabled !== undefined) {
        el.disabled = el.dataset.prevDisabled === '1';
        delete el.dataset.prevDisabled;
      } else {
        el.disabled = false;
      }
    }
  });

  syncJoinWarehouseVisibility();
  syncWarehouseSelectState();
  syncWarehouseHeaderButtonsVisibility();

  const langSelect = document.getElementById('langMenuSelect');
  if (langSelect) {
    langSelect.disabled = false;
  }

  const loginBtn = document.getElementById('headerLoginBtn');
  if (loginBtn) {
    loginBtn.disabled = false;
    loginBtn.classList.remove('ui-locked');
  }

  const signedOutHeroBtn = document.querySelector('#signedOutHeroBanner button');
  if (signedOutHeroBtn) {
    signedOutHeroBtn.disabled = false;
  }

  document.querySelectorAll('#cloudModal button, #cloudModal input, #cloudModal summary').forEach((el) => {
    const onclickAttr = el.getAttribute('onclick') || '';
    const isSignedInAccountDestructiveAction =
      onclickAttr.includes('signOutFirebase') ||
      onclickAttr.includes('deleteCurrentAccount');

    if (isOffline && signedIn && isSignedInAccountDestructiveAction) {
      el.disabled = true;
    } else if (el.id !== 'authEmail' && el.id !== 'authPass') {
      el.disabled = false;
    }
  });

  const showFields = canShowGlobalFields();
  const fieldsBtn = document.getElementById('manageFieldsBtn');
  if (fieldsBtn) {
    fieldsBtn.classList.toggle('hidden', !showFields);
    fieldsBtn.disabled = !signedIn || !showFields;
  }

  if (typeof onTodoUiSyncCallback === 'function') {
    onTodoUiSyncCallback({ signedIn, isOnline: Boolean(signedIn && state.isDbOnline && navigator.onLine) });
  }
}

export function updateAuthUI() {
  const user = state.currentUser;
  const settled = isBootSettled();
  const isSignedOut = settled && !user;
  const showSignedInShell = settled && Boolean(user);

  const bootLoader = document.getElementById('appBootLoader');
  const headerLoginBtn = document.getElementById('headerLoginBtn');
  const headerLoginLabel = document.getElementById('headerLoginLabel');
  const headerAvatar = document.getElementById('headerUserAvatar');
  const signedOutHeroBanner = document.getElementById('signedOutHeroBanner');
  const workspaceBody = document.getElementById('workspaceBody');
  const signedOutPanel = document.getElementById('signedOutPanel');
  const signedInPanel = document.getElementById('signedInPanel');
  const appHeader = document.getElementById('appHeader');
  const sidebar = document.getElementById('sidebar');

  if (bootLoader) {
    bootLoader.classList.toggle('hidden', settled);
    bootLoader.classList.toggle('flex', !settled);
  }

  if (sidebar) {
    sidebar.classList.toggle('hidden', !showSignedInShell);
  }

  if (appHeader) {
    appHeader.classList.toggle('hidden', !showSignedInShell);
  }

  if (signedOutHeroBanner) {
    signedOutHeroBanner.classList.toggle('hidden', !isSignedOut);
    signedOutHeroBanner.classList.toggle('flex', isSignedOut);
  }

  if (workspaceBody) {
    workspaceBody.classList.toggle('hidden', !showSignedInShell);
  }

  if (user) {
    if (headerLoginLabel) {
      headerLoginLabel.setAttribute('data-i18n', 'accountBtn');
      headerLoginLabel.textContent = t('accountBtn');
    }
    if (headerLoginBtn) {
      headerLoginBtn.title = user.displayName
        ? `${user.displayName} (${user.email || user.uid})`
        : (user.email || user.uid);
    }
    if (headerAvatar) {
      if (user.photoURL) {
        headerAvatar.innerHTML = `<img src="${escapeHtml(user.photoURL)}" class="w-4 h-4 rounded-full object-cover" />`;
      } else {
        headerAvatar.textContent = (user.email || 'U')[0].toUpperCase();
      }
    }

    if (signedOutPanel) signedOutPanel.classList.add('hidden');
    if (signedInPanel) signedInPanel.classList.remove('hidden');

    const nameEl = document.getElementById('signedInName');
    const emailEl = document.getElementById('signedInEmail');
    if (nameEl) {
      if (user.displayName) {
        nameEl.removeAttribute('data-i18n');
        nameEl.textContent = user.displayName;
      } else {
        nameEl.setAttribute('data-i18n', 'defaultMemberName');
        nameEl.textContent = t('defaultMemberName');
      }
    }
    if (emailEl) emailEl.textContent = user.email || user.uid;
  } else {
    if (headerLoginLabel) {
      headerLoginLabel.setAttribute('data-i18n', 'loginBtn');
      headerLoginLabel.textContent = t('loginBtn');
    }
    if (headerLoginBtn) {
      headerLoginBtn.title = t('loginBtn');
    }
    if (headerAvatar) {
      headerAvatar.innerHTML = `<svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg>`;
    }

    if (signedOutPanel) signedOutPanel.classList.remove('hidden');
    if (signedInPanel) signedInPanel.classList.add('hidden');
  }

  renderAppVersion();
  updateDbConnectionUI();
  updateWarehouseBadgeUI();
}

export function renderAppVersion() {
  const versionEl = document.getElementById('appVersionFooter');
  if (!versionEl) return;
  const normalized = String(APP_VERSION || '').trim();
  if (!normalized) {
    versionEl.textContent = '';
    return;
  }
  versionEl.textContent = normalized.startsWith('v') || normalized.startsWith('V')
    ? normalized
    : `v${normalized}`;
}

export function updateWarehouseBadgeUI() {
  const wh = getActiveWarehouse();
  const hasWh = Boolean(wh && Array.isArray(state.warehouses) && state.warehouses.length > 0);
  const badge = document.getElementById('warehouseSyncBadge');
  const modalTitle = document.querySelector('#warehouseModal h3');
  const roleLabel = document.getElementById('whModalRoleText');
  const membersHeading = document.getElementById('whModalMembersHeading');
  const membersList = document.getElementById('whModalMembersList');
  const leaveFooter = document.getElementById('leaveWarehouseFooter');

  if (!hasWh) {
    if (badge) {
      badge.textContent = '';
      badge.classList.add('hidden');
    }
    if (modalTitle) {
      modalTitle.setAttribute('data-i18n', 'shareWarehouseTooltip');
      modalTitle.textContent = t('shareWarehouseTooltip');
    }
    if (membersList) membersList.innerHTML = '';
    if (leaveFooter) leaveFooter.classList.add('hidden');
    return;
  }

  if (modalTitle) {
    modalTitle.removeAttribute('data-i18n');
    modalTitle.textContent = formatText('shareWarehouseTitle', { name: wh.name });
  }

  const owner = isWarehouseOwner(wh);

  if (badge) {
    badge.classList.remove('hidden');
    badge.textContent = owner ? t('ownerBadge') : t('memberBadge');
    badge.className = owner
      ? 'text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold'
      : 'text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-semibold';
  }

  if (roleLabel) {
    roleLabel.textContent = owner ? t('roleOwnerDesc') : t('roleMemberDesc');
  }

  if (leaveFooter) {
    leaveFooter.classList.toggle('hidden', owner);
  }

  const memberUids = Array.isArray(wh.memberUids) ? wh.memberUids : [];
  const memberEmails = Array.isArray(wh.memberEmails) ? wh.memberEmails : [];
  const count = memberUids.length || memberEmails.length;

  if (membersHeading) {
    const labelPrefix = formatText('sharedMembersText', { count, members: '' })
      .replace(/[:\s]+$/, '')
      .trim();
    membersHeading.textContent = labelPrefix;
  }

  if (membersList) {
    const hasAlignedUids = memberUids.length === memberEmails.length && memberUids.length > 0;

    if (memberEmails.length === 0 && memberUids.length === 0) {
      membersList.innerHTML = `
        <li class="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200/80 text-slate-500 font-medium shrink-0">
          <span class="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0"></span>
          <span class="truncate">${escapeHtml(t('authenticatedUsersLabel'))}</span>
        </li>
      `;
      return;
    }

    const rows = hasAlignedUids
      ? memberEmails.map((email, idx) => ({ uid: memberUids[idx], email }))
      : memberUids.map((uidVal, idx) => ({ uid: uidVal, email: memberEmails[idx] || uidVal }));

    membersList.innerHTML = rows
      .map(entry => {
        const isOwnerRow = Boolean(wh.ownerUid && entry.uid === wh.ownerUid);
        const canRemove = Boolean(owner && !isOwnerRow && (entry.uid || entry.email));

        return `
          <li class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200/80 text-slate-700 font-medium shrink-0">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-1.5 h-1.5 rounded-full ${isOwnerRow ? 'bg-emerald-500' : 'bg-indigo-500'} shrink-0"></span>
              <span class="truncate">${escapeHtml(entry.email)}</span>
            </div>
            ${canRemove ? `
              <button
                type="button"
                onclick="removeWarehouseMember('${escapeHtml(entry.uid || '')}', '${escapeHtml(entry.email || '')}')"
                class="px-2 py-0.5 rounded-md text-xs font-semibold text-rose-600 hover:bg-rose-50 shrink-0 transition"
                title="${escapeHtml(t('removeBtn'))}"
                aria-label="${escapeHtml(t('removeBtn'))}"
              >
                ${escapeHtml(t('removeBtn'))}
              </button>
            ` : ''}
          </li>
        `;
      })
      .join('');
  }
}

export function renderFreshStartState() {
  const freshStart = document.getElementById('freshStartScreen');
  const itemsGrid = document.getElementById('itemsGrid');
  const emptyState = document.getElementById('emptyState');

  const showFresh = Boolean(
    isUserSignedIn() &&
    state.warehousesLoaded &&
    state.warehouses.length === 0
  );

  if (freshStart) {
    freshStart.classList.toggle('hidden', !showFresh);
    freshStart.classList.toggle('flex', showFresh);
  }

  if (showFresh) {
    if (itemsGrid) itemsGrid.innerHTML = '';
    if (emptyState) {
      emptyState.classList.add('hidden');
      emptyState.classList.remove('flex');
    }
  }

  syncJoinWarehouseVisibility();
}

export function renderWarehouseSwipeTabs() {
  const bar = document.getElementById('warehouseSwipeBar');
  const tabsEl = document.getElementById('warehouseSwipeTabs');
  if (!bar || !tabsEl) return;

  const warehouses = Array.isArray(state.warehouses) ? state.warehouses : [];
  const activeWh = getActiveWarehouse();

  if (!isUserSignedIn() || warehouses.length <= 1 || !activeWh) {
    bar.classList.add('hidden');
    tabsEl.innerHTML = '';
    return;
  }

  bar.classList.remove('hidden');

  tabsEl.innerHTML = warehouses.map((wh) => {
    const isActive = wh.id === activeWh.id;
    const alertCount = state.items.filter(
      i => i.warehouseId === wh.id && Number(i.quantity) <= Number(i.minQuantity)
    ).length;

    return `
      <button
        type="button"
        role="tab"
        aria-selected="${isActive ? 'true' : 'false'}"
        data-wh-tab-id="${escapeHtml(wh.id)}"
        onclick="switchWarehouse('${escapeHtml(wh.id)}')"
        class="warehouse-tab-btn shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold leading-none transition ${
          isActive
            ? 'bg-brand-600 text-white shadow-sm'
            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
        }"
      >
        <span class="truncate max-w-[10rem] leading-none">${escapeHtml(wh.name)}</span>
        ${alertCount > 0 ? `
          <span class="warehouse-tab-badge inline-grid place-items-center min-w-[1.125rem] h-[1.125rem] px-1 rounded-full text-[10px] font-bold leading-none tabular-nums ${
            isActive ? 'bg-white text-rose-600' : 'bg-rose-500 text-white'
          }">${alertCount}</span>
        ` : ''}
      </button>
    `;
  }).join('');

  const activeTab = tabsEl.querySelector(`[data-wh-tab-id="${CSS.escape(activeWh.id)}"]`);
  if (activeTab) {
    activeTab.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }
}

export function syncStickyToolbarOffset() {
  const header = document.getElementById('appHeader');
  const bar = document.getElementById('searchFilterBar');
  if (!header || !bar) return;
  const h = header.classList.contains('hidden') ? 0 : Math.round(header.getBoundingClientRect().height);
  bar.style.top = `${h}px`;
}

export function renderAll() {
  renderAppVersion();
  renderWarehouseSelector();
  renderWarehouseSwipeTabs();
  renderSidebarLists();
  renderLocationFilterDropdown();
  renderHeaderInfo();
  renderFreshStartState();
  if (!(state.warehousesLoaded && state.warehouses.length === 0)) {
    renderItems();
  }
  syncInteractiveControlsDisabledState();
  requestAnimationFrame(syncStickyToolbarOffset);
}

export function renderWarehouseSelector() {
  const sel = document.getElementById('warehouseSelect');
  if (!sel) return;

  const warehouses = Array.isArray(state.warehouses) ? state.warehouses : [];
  const wh = getActiveWarehouse();
  const hasWh = Boolean(wh && warehouses.length > 0);

  const nameCounts = new Map();
  for (const w of warehouses) {
    const key = (w.name || '').trim().toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }

  sel.innerHTML = warehouses.map(w => {
    const key = (w.name || '').trim().toLowerCase();
    const hasDuplicateName = (nameCounts.get(key) || 0) > 1;
    const roleTag = hasDuplicateName
      ? ` (${isWarehouseOwner(w) ? t('ownerBadge') : t('memberBadge')})`
      : '';
    return `<option value="${escapeHtml(w.id)}">${escapeHtml(`${w.name}${roleTag}`)}</option>`;
  }).join('');

  if (hasWh) {
    sel.value = wh.id;
    if (sel.value !== wh.id && warehouses[0]) {
      sel.selectedIndex = 0;
    }
  } else {
    sel.value = '';
  }

  sel.disabled = !hasWh;
  sel.classList.toggle('opacity-50', !hasWh);
  sel.classList.toggle('cursor-not-allowed', !hasWh);

  const owner = isWarehouseOwner(wh);
  const canRename = Boolean(wh && owner);
  const renameBtn = document.getElementById('renameWarehouseBtn');
  if (renameBtn) {
    renameBtn.classList.toggle('hidden', !canRename);
    renameBtn.title = t('renameWarehouseTooltip');
  }

  const delBtn = document.getElementById('deleteWarehouseBtn');
  const canDelete = Boolean(wh && owner);

  if (delBtn) {
    delBtn.classList.toggle('hidden', !canDelete);
    delBtn.disabled = !canDelete;
  }

  syncJoinWarehouseVisibility();
  updateWarehouseBadgeUI();
}

export function renderSidebarLists() {
  const whId = state.activeWarehouseId;
  const whLists = state.lists
    .filter(l => l.warehouseId === whId)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }));
  const whItems = state.items.filter(i => i.warehouseId === whId);
  const lowItems = whItems.filter(i => Number(i.quantity) <= Number(i.minQuantity));

  document.getElementById('globalAlertCount').textContent = lowItems.length;
  document.getElementById('globalItemCount').textContent = whItems.length;

  const alertBtn = document.getElementById('navAllAlerts');
  const allBtn = document.getElementById('navAllItems');
  alertBtn.className = `w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${state.activeView === 'alerts' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`;
  allBtn.className = `w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${state.activeView === 'all' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`;

  const container = document.getElementById('listsContainer');
  container.innerHTML = whLists.map(lst => {
    const listItems = whItems.filter(i => i.listId === lst.id);
    const listAlerts = listItems.filter(i => Number(i.quantity) <= Number(i.minQuantity)).length;
    const isActive = state.activeView === lst.id;
    const blinkClass = uiState.highlightedListIds?.has(lst.id) ? 'sync-blink' : '';

    return `
      <div data-drop-list-id="${escapeHtml(lst.id)}" class="sidebar-list-drop ${blinkClass} group flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium cursor-pointer transition ${isActive ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}" onclick="selectView('${escapeHtml(lst.id)}')">
        <span class="truncate flex-1">${escapeHtml(lst.name)}</span>
        <div class="flex items-center gap-1.5 ms-2">
          ${listAlerts > 0 ? `<span class="px-1.5 py-0.2 text-[10px] font-bold rounded-full ${isActive ? 'bg-white text-rose-600' : 'bg-rose-500 text-white'}">${listAlerts}</span>` : ''}
          <span class="text-xs ${isActive ? 'text-indigo-200' : 'text-slate-400'}">${listItems.length}</span>
          <button onclick="event.stopPropagation(); openListModal('${escapeHtml(lst.id)}')" class="opacity-60 hover:opacity-100 p-1 rounded hover:bg-black/20" title="${escapeHtml(t('renameTooltip'))}" aria-label="${escapeHtml(t('renameTooltip'))}">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/></svg>
          </button>
          ${whLists.length > 1 ? `
          <button onclick="event.stopPropagation(); deleteList('${escapeHtml(lst.id)}')" class="opacity-60 hover:opacity-100 p-1 rounded hover:bg-rose-500/30 text-rose-300" title="${escapeHtml(t('deleteTooltip'))}" aria-label="${escapeHtml(t('deleteTooltip'))}">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
          </button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  attachSidebarDropTargets();
  requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
}

export function renderHeaderInfo() {
  const wh = getActiveWarehouse();
  const whTitleEl = document.getElementById('viewWarehouseTitle');
  const listSubEl = document.getElementById('viewListSubtitle');

  if (whTitleEl) {
    if (wh) {
      whTitleEl.removeAttribute('data-i18n');
      whTitleEl.textContent = wh.name;
    } else {
      whTitleEl.setAttribute('data-i18n', 'noWarehouseSelectedTitle');
      whTitleEl.textContent = t('noWarehouseSelectedTitle');
    }
  }

  if (listSubEl) {
    if (!wh) {
      listSubEl.textContent = t('createOrJoinPromptSubtitle');
    } else if (state.activeView === 'alerts') {
      listSubEl.textContent = t('allLowStock');
    } else if (state.activeView === 'all') {
      listSubEl.textContent = t('allWarehouseItems');
    } else {
      const lst = state.lists.find(l => l.id === state.activeView);
      listSubEl.textContent = lst ? lst.name : '';
    }
  }

  applyTranslations();
  renderAppVersion();
  syncWarehouseHeaderButtonsVisibility();
  updateAuthUI();
}

export function renderLocationFilterDropdown() {
  const whId = state.activeWarehouseId;
  const sel = document.getElementById('locationFilter');
  const prev = sel.value;
  const whLocs = getSortedWarehouseLocations(whId, 'asc');

  sel.innerHTML = `<option value="">${escapeHtml(t('allLocations'))}</option>` +
    whLocs.map(l => `<option value="${escapeHtml(l.name)}">${escapeHtml(l.name)}</option>`).join('');
  if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
}

function getUnitStep(unit) {
  const key = resolveUnitKey(unit);
  if (key === 'unitKg' || key === 'unitL' || key === 'unitLb') return 0.5;
  if (key === 'unitG' || key === 'unitMl' || key === 'unitOz') return 50;
  return 1;
}

export function renderItems() {
  if (!isUserSignedIn() || (state.warehousesLoaded && state.warehouses.length === 0)) {
    const grid = document.getElementById('itemsGrid');
    const empty = document.getElementById('emptyState');
    if (grid) grid.innerHTML = '';
    if (empty) {
      empty.classList.add('hidden');
      empty.classList.remove('flex');
    }
    return;
  }

  const whId = state.activeWarehouseId;
  const searchInputEl = document.getElementById('searchInput');
  const rawSearch = searchInputEl ? searchInputEl.value : '';
  const clearBtn = document.getElementById('searchClearBtn');
  if (clearBtn) {
    clearBtn.classList.toggle('hidden', rawSearch.length === 0);
  }
  const query = rawSearch.trim().toLowerCase();
  const locFilter = document.getElementById('locationFilter').value;
  const statusFilter = document.getElementById('statusFilter').value;
  const sortMode = document.getElementById('sortSelect').value;

  let items = state.items.filter(i => i.warehouseId === whId);

  if (state.activeView === 'alerts') {
    items = items.filter(i => Number(i.quantity) <= Number(i.minQuantity));
  } else if (state.activeView !== 'all') {
    items = items.filter(i => i.listId === state.activeView);
  }

  if (locFilter) {
    items = items.filter(i => (i.location || '') === locFilter);
  }

  if (statusFilter === 'low') {
    items = items.filter(i => Number(i.quantity) <= Number(i.minQuantity));
  } else if (statusFilter === 'ok') {
    items = items.filter(i => Number(i.quantity) > Number(i.minQuantity));
  }

  if (query) {
    items = items.filter(i => {
      const customStr = Object.values(i.customValues || {}).join(' ').toLowerCase();
      return (i.name || '').toLowerCase().includes(query) ||
             (i.description || '').toLowerCase().includes(query) ||
             (i.location || '').toLowerCase().includes(query) ||
             customStr.includes(query);
    });
  }

  items.sort((a, b) => {
    if (sortMode === 'alertFirst') {
      const aLow = Number(a.quantity) <= Number(a.minQuantity) ? 0 : 1;
      const bLow = Number(b.quantity) <= Number(b.minQuantity) ? 0 : 1;
      if (aLow !== bLow) return aLow - bLow;
      return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
    }
    if (sortMode === 'nameAsc') {
      return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
    }
    if (sortMode === 'nameDesc') {
      return (b.name || '').localeCompare(a.name || '', undefined, { sensitivity: 'base' });
    }
    if (sortMode === 'locationAsc') {
      return (a.location || 'zzz').localeCompare(b.location || 'zzz', undefined, { sensitivity: 'base' });
    }
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  const grid = document.getElementById('itemsGrid');
  const empty = document.getElementById('emptyState');

  if (items.length === 0) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    empty.classList.add('flex');
    return;
  }

  empty.classList.add('hidden');
  empty.classList.remove('flex');

  const customSchema = state.globalFields || [];

  grid.innerHTML = items.map(item => {
    const isLow = Number(item.quantity) <= Number(item.minQuantity);
    const listObj = state.lists.find(l => l.id === item.listId);
    const step = getUnitStep(item.unit || 'pcs');
    const blinkClass = uiState.highlightedItemIds?.has(item.id) ? 'sync-blink' : '';

    const customChips = customSchema
      .filter(f => {
        if (!item.customValues) return false;
        const val = item.customValues[f.id];
        if (f.type === 'boolean') return typeof val === 'boolean';
        return val !== undefined && val !== '';
      })
      .map(f => {
        const rawVal = item.customValues[f.id];
        const displayVal = f.type === 'boolean'
          ? (rawVal ? t('boolYes') : t('boolNo'))
          : String(rawVal);
        return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px]"><strong>${escapeHtml(f.name)}:</strong> ${escapeHtml(displayVal)}</span>`;
      })
      .join('');

    const missingMandatoryChips = customSchema
      .filter(f => {
        if (!f.mandatory || f.type === 'boolean') return false;
        const val = item.customValues ? item.customValues[f.id] : undefined;
        return val === undefined || val === null || String(val).trim() === '';
      })
      .map(f => `
        <button type="button" onclick="openItemModal('${escapeHtml(item.id)}')" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-semibold transition" title="${escapeHtml(t('editItemTooltip'))}">
          ⚠ ${escapeHtml(formatText('missingFieldBadge', { field: f.name }))}
        </button>
      `)
      .join('');

    return `
      <div class="swipe-wrapper shadow-sm border ${isLow ? 'border-rose-300 bg-rose-50/30' : 'border-slate-200 bg-white'}">
        <div draggable="true" class="swipe-card ${blinkClass} p-3.5 ${isLow ? 'bg-rose-50/40' : 'bg-white'} flex flex-col justify-between gap-3 h-full select-none" data-item-id="${escapeHtml(item.id)}">
          <div class="flex items-start gap-3">
            ${item.photo ? `
              <img src="${item.photo}" alt="${escapeHtml(item.name)}" onclick="openLightbox('${escapeHtml(item.id)}')" class="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0 cursor-zoom-in" />
            ` : `
              <div class="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                <svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/></svg>
              </div>
            `}

            <div class="min-w-0 flex-1">
              <div class="flex items-start justify-between gap-2">
                <h4 class="font-bold text-slate-900 text-sm sm:text-base leading-snug break-words">${escapeHtml(item.name)}</h4>
                ${isLow ? `<span class="alert-pulse shrink-0 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tracking-wide">${escapeHtml(t('lowStockBadge'))}</span>` : ''}
              </div>

              ${item.description ? `<p class="text-xs text-slate-500 mt-0.5 line-clamp-2">${escapeHtml(item.description)}</p>` : ''}

              <div class="flex flex-wrap items-center gap-1.5 mt-2">
                ${(state.activeView === 'all' || state.activeView === 'alerts') && listObj ? `
                  <span class="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-semibold">${escapeHtml(listObj.name)}</span>
                ` : ''}
                ${item.location ? `
                  <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium">
                    <svg class="w-3 h-3 text-slate-500" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/></svg>
                    ${escapeHtml(item.location)}
                  </span>
                ` : ''}
                ${customChips}
                ${missingMandatoryChips}
              </div>
            </div>
          </div>

          <div class="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-1.5 flex-wrap">
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="adjustItemQty('${escapeHtml(item.id)}', -${step})" class="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-95 font-bold text-base text-slate-700 flex items-center justify-center transition">−</button>
              <div class="px-1 text-center min-w-[3rem]">
                <div class="text-sm font-bold ${isLow ? 'text-rose-600' : 'text-slate-900'} whitespace-nowrap">${Number(item.quantity)} <span class="text-xs font-medium text-slate-500">${escapeHtml(formatItemUnit(item.unit))}</span></div>
                <div class="text-[10px] text-slate-400 whitespace-nowrap">${escapeHtml(t('minLabel'))}: ${Number(item.minQuantity)}</div>
              </div>
              <button type="button" onclick="adjustItemQty('${escapeHtml(item.id)}', ${step})" class="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-95 font-bold text-base text-slate-700 flex items-center justify-center transition">+</button>
            </div>

            <div class="flex items-center gap-1 shrink-0 flex-nowrap ms-auto">
              <button type="button" onclick="openItemModal('${escapeHtml(item.id)}')" title="${escapeHtml(t('editItemTooltip'))}" aria-label="${escapeHtml(t('editItemTooltip'))}" class="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-slate-100 shrink-0 transition">
                <svg class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
              </button>
              <button type="button" onclick="duplicateItem('${escapeHtml(item.id)}')" title="${escapeHtml(t('duplicateItemTooltip'))}" aria-label="${escapeHtml(t('duplicateItemTooltip'))}" class="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-slate-100 shrink-0 transition">
                <svg class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><rect x="4" y="4" width="12" height="12" rx="2"/></svg>
              </button>
              <button type="button" onclick="openMoveModal('${escapeHtml(item.id)}')" title="${escapeHtml(t('moveItemTooltip'))}" aria-label="${escapeHtml(t('moveItemTooltip'))}" class="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-slate-100 shrink-0 transition">
                <svg class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"/></svg>
              </button>
              <button type="button" onclick="copySingleItemGrocery('${escapeHtml(item.id)}')" title="${escapeHtml(t('copyItemTooltip'))}" aria-label="${escapeHtml(t('copyItemTooltip'))}" class="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-slate-100 shrink-0 transition">
                <svg class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3"/></svg>
              </button>
              <button type="button" onclick="deleteItemWithUndo('${escapeHtml(item.id)}')" title="${escapeHtml(t('deleteItemTooltip'))}" aria-label="${escapeHtml(t('deleteItemTooltip'))}" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 shrink-0 transition">
                <svg class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  attachSwipeAndDragHandlers();
  requestAnimationFrame(() => applyActiveSyncHighlightsToDom());
}

export function renderShelvingManager() {
  const whId = state.activeWarehouseId;
  const sortMode = state.shelfSortDir || 'nameAsc';
  const sortSelect = document.getElementById('shelfSortSelect');
  if (sortSelect) {
    sortSelect.value = sortMode;
  }

  const draftWithCounts = (uiState.shelvingDraft || []).map(loc => {
    const matchName = loc.originalName !== undefined ? loc.originalName : loc.name;
    const count = state.items.filter(i => i.warehouseId === whId && i.location === matchName).length;
    return { ...loc, count };
  });

  draftWithCounts.sort((a, b) => {
    if (sortMode === 'nameAsc') {
      return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
    }
    if (sortMode === 'nameDesc') {
      return (b.name || '').localeCompare(a.name || '', undefined, { sensitivity: 'base' });
    }
    if (a.count !== b.count) {
      return sortMode === 'countDesc' ? (b.count - a.count) : (a.count - b.count);
    }
    return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
  });

  const container = document.getElementById('shelvingListContainer');
  if (draftWithCounts.length === 0) {
    container.innerHTML = `<p class="text-xs text-slate-400 text-center py-4">${escapeHtml(t('noShelvingEmptyMsg'))}</p>`;
    return;
  }

  container.innerHTML = draftWithCounts.map(loc => {
    const hasItems = loc.count > 0;
    const isLastShelf = draftWithCounts.length <= 1;
    const isDeleteDisabled = hasItems || isLastShelf;
    const delTitle = isLastShelf
      ? t('deleteShelfDisabledTooltip')
      : (hasItems ? t('moveItemsFirstTooltip') : t('deleteShelfTooltip'));

    return `
      <div class="flex items-center gap-2 p-2 rounded-xl border border-slate-200 bg-slate-50">
        <input type="text" value="${escapeHtml(loc.name)}" oninput="renameShelfDraft('${escapeHtml(loc.id)}', this.value)" class="flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-sm font-medium focus:outline-none focus:border-brand-500" />
        <span class="px-2 py-0.5 rounded-full ${hasItems ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-700'} text-xs font-semibold shrink-0" title="${escapeHtml(t('itemsOnShelfTooltip'))}">${loc.count}</span>
        <button type="button" onclick="deleteShelfDraft('${escapeHtml(loc.id)}')" ${isDeleteDisabled ? 'disabled' : ''} class="p-1.5 rounded-lg text-xs font-semibold ${isDeleteDisabled ? 'text-slate-300 cursor-not-allowed' : 'text-rose-600 hover:bg-rose-50'} shrink-0" title="${escapeHtml(delTitle)}" aria-label="${escapeHtml(delTitle)}">×</button>
      </div>
    `;
  }).join('');
}

export function renderCustomFieldsManager(draftFields = null) {
  const fields = Array.isArray(draftFields) ? draftFields : (state.globalFields || []);
  const container = document.getElementById('customFieldsList');
  if (fields.length === 0) {
    container.innerHTML = `<p class="text-xs text-slate-400 text-center py-4">${escapeHtml(t('noCustomFieldsEmptyMsg'))}</p>`;
    return;
  }
  container.innerHTML = fields.map(f => {
    const i18nKey = FIELD_TYPE_I18N_KEYS[f.type];
    const typeLabel = i18nKey ? t(i18nKey) : f.type;
    return `
      <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50">
        <div class="min-w-0 flex flex-wrap items-center gap-1.5">
          <span class="text-sm font-semibold text-slate-800 truncate">${escapeHtml(f.name)}</span>
          <span class="px-2 py-0.5 rounded bg-slate-200 text-slate-600 text-[11px] font-medium shrink-0">${escapeHtml(typeLabel)}</span>
          ${f.mandatory ? `<span class="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[11px] font-semibold shrink-0">${escapeHtml(t('mandatoryBadge'))}</span>` : ''}
        </div>
        <button type="button" onclick="removeCustomField('${escapeHtml(f.id)}')" class="text-rose-600 hover:bg-rose-50 px-2 py-1 rounded-lg text-xs font-semibold shrink-0">${escapeHtml(t('removeBtn'))}</button>
      </div>
    `;
  }).join('');
}

export function populateShelvingSelect(selectEl, whId, preferredShelfName = '') {
  const shelves = getSortedWarehouseLocations(whId, 'asc');
  if (shelves.length === 0) {
    selectEl.innerHTML = `<option value="">${escapeHtml(t('noShelvingOption'))}</option>`;
    selectEl.value = '';
    selectEl.disabled = true;
    return;
  }
  selectEl.disabled = false;
  selectEl.innerHTML = shelves.map(s =>
    `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`
  ).join('');

  if (preferredShelfName && shelves.some(s => s.name === preferredShelfName)) {
    selectEl.value = preferredShelfName;
  } else {
    selectEl.value = shelves[0].name;
  }
}

function highlightSidebarDropTarget(listId) {
  document.querySelectorAll('.sidebar-list-drop').forEach(el => {
    if (listId && el.getAttribute('data-drop-list-id') === listId) {
      el.classList.add('drop-target-list');
    } else {
      el.classList.remove('drop-target-list');
    }
  });
}

function attachSidebarDropTargets() {
  document.querySelectorAll('.sidebar-list-drop').forEach(target => {
    const targetListId = target.getAttribute('data-drop-list-id');
    target.addEventListener('dragover', (e) => {
      if (!uiState.draggedItemId) return;
      const draggedItem = state.items.find(i => i.id === uiState.draggedItemId);
      if (!draggedItem || draggedItem.listId === targetListId) return;
      e.preventDefault();
      highlightSidebarDropTarget(targetListId);
    });
    target.addEventListener('dragleave', () => {
      target.classList.remove('drop-target-list');
    });
    target.addEventListener('drop', async (e) => {
      e.preventDefault();
      highlightSidebarDropTarget(null);
      const itemId = e.dataTransfer ? (e.dataTransfer.getData('text/plain') || uiState.draggedItemId) : uiState.draggedItemId;
      uiState.draggedItemId = null;
      const draggedItem = state.items.find(i => i.id === itemId);
      if (draggedItem && targetListId && draggedItem.listId !== targetListId && onMoveItemToSameListCallback) {
        await onMoveItemToSameListCallback(itemId, targetListId);
      }
    });
  });
}

function attachSwipeAndDragHandlers() {
  document.querySelectorAll('.swipe-card').forEach(card => {
    const itemId = card.getAttribute('data-item-id');

    card.addEventListener('dragstart', (e) => {
      uiState.draggedItemId = itemId;
      card.classList.add('dragging-item');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', itemId);
      }
    });

    card.addEventListener('dragend', () => {
      card.classList.remove('dragging-item');
      highlightSidebarDropTarget(null);
      uiState.draggedItemId = null;
    });
  });
}

function clearAuthFormInputs() {
  const emailEl = document.getElementById('authEmail');
  const passEl = document.getElementById('authPass');
  if (emailEl) emailEl.value = '';
  if (passEl) passEl.value = '';
}

function clearDeleteAccountFormInputs() {
  const passEl = document.getElementById('deleteAccountPasswordInput');
  const errEl = document.getElementById('deleteAccountError');
  if (passEl) passEl.value = '';
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
}

function clearJoinWarehouseFormInputs() {
  const inviteEl = document.getElementById('joinInviteInput');
  if (inviteEl) inviteEl.value = '';
}

function clearWarehouseNameFormInputs() {
  const nameEl = document.getElementById('warehouseNameInput');
  const errEl = document.getElementById('warehouseNameError');
  const submitBtn = document.getElementById('warehouseNameSubmitBtn');
  if (nameEl) nameEl.value = '';
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
  if (submitBtn) submitBtn.disabled = true;
}

function clearItemFileInputs() {
  const photoInput = document.getElementById('itemPhotoInput');
  const cameraInput = document.getElementById('itemCameraInput');
  if (photoInput) photoInput.value = '';
  if (cameraInput) cameraInput.value = '';
}

export function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  if (id === 'cloudModal') {
    clearAuthFormInputs();
  } else if (id === 'joinWarehouseModal') {
    clearJoinWarehouseFormInputs();
  } else if (id === 'warehouseNameModal') {
    clearWarehouseNameFormInputs();
  }
  el.classList.remove('hidden');
  el.classList.add('flex');
  syncInteractiveControlsDisabledState();
}

export function closeModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('hidden');
  el.classList.remove('flex');

  if (id === 'cloudModal') {
    clearAuthFormInputs();
    syncInteractiveControlsDisabledState();
  } else if (id === 'deleteAccountModal') {
    clearDeleteAccountFormInputs();
  } else if (id === 'joinWarehouseModal') {
    clearJoinWarehouseFormInputs();
  } else if (id === 'warehouseNameModal') {
    clearWarehouseNameFormInputs();
  } else if (id === 'itemModal') {
    clearItemFileInputs();
  }
}

export function toggleSidebar(open) {
  const sb = document.getElementById('sidebar');
  const bd = document.getElementById('sidebarBackdrop');
  const isRtl = document.documentElement.dir === 'rtl';
  if (open) {
    sb.classList.remove('-translate-x-full', 'rtl:translate-x-full');
    bd.classList.remove('hidden');
  } else {
    sb.classList.add(isRtl ? 'rtl:translate-x-full' : '-translate-x-full');
    bd.classList.add('hidden');
  }
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  if (toastDismissTimer) {
    clearTimeout(toastDismissTimer);
    toastDismissTimer = null;
  }

  container.innerHTML = '';

  const colors = {
    success: 'bg-emerald-700 text-white',
    error: 'bg-rose-700 text-white',
    info: 'bg-slate-900 text-white'
  };
  const div = document.createElement('div');
  div.className = `pointer-events-auto px-4 py-3 rounded-xl shadow-lg text-xs sm:text-sm font-medium ${colors[type] || colors.info}`;
  div.textContent = message;
  container.appendChild(div);

  toastDismissTimer = setTimeout(() => {
    div.remove();
    toastDismissTimer = null;
  }, 2000);
}