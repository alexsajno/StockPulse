import { state, escapeHtml, getActiveWarehouse } from './state.js';
import { MICROSOFT_TODO_CONFIG } from './config.js';
import { t, formatText } from './i18n.js';
import { openModal, closeModal, showToast } from './render.js';

const MS_TODO_SESSION_KEY = 'sp_ms_todo_session_v1';
const MS_TODO_PKCE_KEY = 'sp_ms_todo_pkce_v1';
const MS_TODO_HOME_URL = 'https://to-do.live.com/tasks/';
const GRAPH_BASE_URL = 'https://graph.microsoft.com/v1.0';
const GRAPH_CONCURRENCY = 3;
const GRAPH_MAX_429_RETRIES = 2;

const UNIT_KEY_MAP = {
  pcs: 'unitPcs',
  kg: 'unitKg',
  g: 'unitG',
  L: 'unitL',
  l: 'unitL',
  ml: 'unitMl',
  oz: 'unitOz',
  lb: 'unitLb',
  pack: 'unitPack',
  box: 'unitBox',
  bottle: 'unitBottle',
  can: 'unitCan',
  jar: 'unitJar',
  bag: 'unitBag',
  roll: 'unitRoll'
};

const wizardState = {
  step: 1,
  warehouseFilter: 'all',
  selectedKeys: new Set(),
  selectionInitialized: false,
  selectedItems: [],
  lists: [],
  tasks: [],
  listFilter: 'all',
  loadingTasks: false,
  loadError: null,
  matches: {}, // { [itemName]: { taskId, listId, title, status, query, openMenu } }
  reopening: false,
  reopenedCount: 0,
  results: [], // [{ key, name, title, status: 'reopened'|'alreadyOpen'|'unmatched'|'failed', taskId, listId, error }]
  failedItems: [], // [{ key, name, taskId, listId, title, error }]
  retryingKeys: new Set()
};

let onLinkChangeCallback = null;

export function setTodoLinkChangeCallback(fn) {
  onLinkChangeCallback = fn;
}

function notifyLinkChanged() {
  if (typeof onLinkChangeCallback === 'function') {
    onLinkChangeCallback();
  }
}

export function syncTodoUiState({ signedIn, isOnline } = {}) {
  const effectiveOnline =
    typeof isOnline === 'boolean'
      ? isOnline
      : Boolean(state.currentUser && state.isDbOnline && navigator.onLine);
  const linked = isMicrosoftTodoLinked();
  const expired = !linked && hasExpiredTodoSession();

  const entryBtn = document.getElementById('sendToTodoBtn');
  if (entryBtn) {
    const visible = Boolean(linked && effectiveOnline);
    entryBtn.classList.toggle('hidden', !visible);
    if (visible) {
      const alertCount = getGlobalLowStockAlertCount();
      entryBtn.disabled = alertCount === 0;
    } else {
      entryBtn.disabled = true;
    }
  }

  const linkBtn = document.getElementById('linkMicrosoftTodoBtn');
  if (linkBtn) {
    const key = linked
      ? 'unlinkMicrosoftTodoBtn'
      : expired
        ? 'reconnectMicrosoftTodoBtn'
        : 'linkMicrosoftTodoBtn';
    linkBtn.setAttribute('data-i18n', key);
    linkBtn.textContent = t(key);
    linkBtn.classList.toggle('todo-linked', linked);
    linkBtn.disabled = signedIn === false;
  }
}

function readRawStoredSession() {
  try {
    const raw = localStorage.getItem(MS_TODO_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.accessToken || !parsed.expiresAt) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function hasExpiredTodoSession() {
  const parsed = readRawStoredSession();
  if (!parsed) return false;
  return Date.now() >= Number(parsed.expiresAt) - 30000;
}

function readStoredSession() {
  const parsed = readRawStoredSession();
  if (!parsed) return null;
  if (Date.now() >= Number(parsed.expiresAt) - 30000) {
    return null;
  }
  return parsed;
}

function writeStoredSession(session) {
  try {
    localStorage.setItem(MS_TODO_SESSION_KEY, JSON.stringify(session));
  } catch (_) {}
}

export function clearMicrosoftTodoSession() {
  try {
    localStorage.removeItem(MS_TODO_SESSION_KEY);
    sessionStorage.removeItem(MS_TODO_SESSION_KEY);
    sessionStorage.removeItem(MS_TODO_PKCE_KEY);
  } catch (_) {}
  notifyLinkChanged();
}

export function isMicrosoftTodoLinked() {
  return Boolean(readStoredSession());
}

function getAccessToken() {
  const session = readStoredSession();
  return session ? session.accessToken : null;
}

function getRedirectUri() {
  return `${window.location.origin}${window.location.pathname}`;
}

function getMicrosoftTenant() {
  return String(MICROSOFT_TODO_CONFIG?.tenant || 'common').trim() || 'common';
}

function getMicrosoftScopes() {
  const scopes =
    Array.isArray(MICROSOFT_TODO_CONFIG?.scopes) && MICROSOFT_TODO_CONFIG.scopes.length > 0
      ? MICROSOFT_TODO_CONFIG.scopes
      : ['Tasks.ReadWrite'];
  return scopes.join(' ');
}

function base64UrlEncode(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function generatePkcePair() {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const verifier = base64UrlEncode(randomBytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge };
}

function generateOAuthState() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function toggleMicrosoftTodoLink() {
  if (isMicrosoftTodoLinked()) {
    clearMicrosoftTodoSession();
    showToast(t('todoUnlinkedMsg'), 'info');
    return;
  }

  const clientId = String(MICROSOFT_TODO_CONFIG?.clientId || '').trim();
  if (!clientId) {
    showToast(t('todoConfigMissingMsg'), 'error');
    return;
  }

  try {
    const { verifier, challenge } = await generatePkcePair();
    const oauthState = generateOAuthState();
    const redirectUri = getRedirectUri();
    sessionStorage.setItem(
      MS_TODO_PKCE_KEY,
      JSON.stringify({ verifier, state: oauthState, redirectUri, createdAt: Date.now() })
    );

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope: getMicrosoftScopes(),
      state: oauthState,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account'
    });

    window.location.assign(
      `https://login.microsoftonline.com/${encodeURIComponent(getMicrosoftTenant())}/oauth2/v2.0/authorize?${params.toString()}`
    );
  } catch (err) {
    console.error('Microsoft To Do OAuth start failed:', err);
    showToast(formatText('todoAuthErrorMsg', { error: err?.message || String(err) }), 'error');
  }
}

export async function handleMicrosoftOAuthCallback() {
  let params;
  try {
    params = new URLSearchParams(window.location.search);
  } catch (_) {
    return;
  }

  const code = params.get('code');
  const returnedState = params.get('state');
  const error = params.get('error');
  const errorDesc = params.get('error_description');

  if (!code && !error) return;

  let pkceRaw = null;
  try {
    pkceRaw = sessionStorage.getItem(MS_TODO_PKCE_KEY);
  } catch (_) {}
  if (!pkceRaw) return;

  let pkce;
  try {
    pkce = JSON.parse(pkceRaw);
    sessionStorage.removeItem(MS_TODO_PKCE_KEY);
  } catch (_) {
    return;
  }

  if (!returnedState || returnedState !== pkce.state) {
    return;
  }

  try {
    const cleanUrl = new URL(window.location.href);
    ['code', 'state', 'session_state', 'error', 'error_description'].forEach((k) => {
      cleanUrl.searchParams.delete(k);
    });
    window.history.replaceState({}, document.title, cleanUrl.toString());
  } catch (_) {}

  if (error) {
    showToast(formatText('todoAuthErrorMsg', { error: errorDesc || error }), 'error');
    return;
  }

  const clientId = String(MICROSOFT_TODO_CONFIG?.clientId || '').trim();
  if (!clientId) {
    showToast(t('todoConfigMissingMsg'), 'error');
    return;
  }

  try {
    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: pkce.redirectUri || getRedirectUri(),
      code_verifier: pkce.verifier,
      scope: getMicrosoftScopes()
    });

    const res = await fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(getMicrosoftTenant())}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString()
      }
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || data.error || `HTTP ${res.status}`);
    }

    const expiresInSec = Number(data.expires_in) || 3600;
    writeStoredSession({
      accessToken: data.access_token,
      expiresAt: Date.now() + expiresInSec * 1000
    });

    notifyLinkChanged();
    showToast(t('todoLinkedMsg'), 'success');
  } catch (err) {
    console.error('Microsoft To Do token exchange failed:', err);
    showToast(formatText('todoAuthErrorMsg', { error: err?.message || String(err) }), 'error');
  }
}

function roundQty(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Number(num.toFixed(4));
}

export function groupLowStockAlerts(items, warehouses, warehouseFilter = 'all') {
  const whIds = new Set((Array.isArray(warehouses) ? warehouses : []).map((w) => w.id));
  const grouped = new Map();

  for (const item of Array.isArray(items) ? items : []) {
    if (!item || !item.warehouseId || !whIds.has(item.warehouseId)) continue;
    if (warehouseFilter !== 'all' && item.warehouseId !== warehouseFilter) continue;

    const qty = Number(item.quantity ?? 0);
    const min = Number(item.minQuantity ?? 0);
    if (qty > min) continue;

    const exactName = String(item.name || '').trim();
    if (!exactName) continue;

    let entry = grouped.get(exactName);
    if (!entry) {
      entry = {
        key: exactName,
        name: exactName,
        totalQty: 0,
        totalMin: 0,
        unit: item.unit || 'pcs',
        warehouseIds: new Set()
      };
      grouped.set(exactName, entry);
    }

    entry.totalQty += qty;
    entry.totalMin += min;
    entry.warehouseIds.add(item.warehouseId);
  }

  return Array.from(grouped.values())
    .map((entry) => ({
      key: entry.key,
      name: entry.name,
      totalQty: roundQty(entry.totalQty),
      totalMin: roundQty(entry.totalMin),
      unit: entry.unit,
      warehouseCount: entry.warehouseIds.size
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

export function getGlobalLowStockAlertCount() {
  return groupLowStockAlerts(state.items, state.warehouses, 'all').length;
}

export function autoMatchTaskForItem(itemName, tasks) {
  const needle = String(itemName || '').trim().toLowerCase();
  if (!needle || !Array.isArray(tasks) || tasks.length === 0) return null;

  const candidates = tasks.filter((task) =>
    String(task?.title || '').toLowerCase().includes(needle)
  );
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aTitle = String(a.title || '').trim().toLowerCase();
    const bTitle = String(b.title || '').trim().toLowerCase();
    const aExact = aTitle === needle ? 0 : 1;
    const bExact = bTitle === needle ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;

    const aCompleted = a.status === 'completed' ? 0 : 1;
    const bCompleted = b.status === 'completed' ? 0 : 1;
    if (aCompleted !== bCompleted) return aCompleted - bCompleted;

    if (aTitle.length !== bTitle.length) return aTitle.length - bTitle.length;
    return aTitle.localeCompare(bTitle);
  });

  return candidates[0];
}

function formatLocalizedUnit(unit) {
  const key = UNIT_KEY_MAP[unit] || UNIT_KEY_MAP[String(unit || '').trim().toLowerCase()];
  return key ? t(key) : String(unit || '');
}

function formatWarehouseCountLabel(count) {
  return count === 1
    ? formatText('todoWarehouseCountOne', { count })
    : formatText('todoWarehouseCountMany', { count });
}

function formatAlertSummaryHtml(item) {
  const unitLabel = formatLocalizedUnit(item.unit);
  const mainLine = formatText('todoAlertLine', {
    name: item.name,
    qty: item.totalQty,
    unit: unitLabel,
    min: item.totalMin
  });
  const countLabel = formatWarehouseCountLabel(item.warehouseCount);
  return `
    <span class="text-sm font-medium text-slate-900 break-words">${escapeHtml(mainLine)}</span>
    <span class="text-xs text-slate-500 whitespace-nowrap">${escapeHtml(countLabel)}</span>
  `;
}

function buildTaskWebUrl(listId, taskId) {
  if (!taskId) return MS_TODO_HOME_URL;
  if (listId) {
    return `https://to-do.live.com/tasks/id/${encodeURIComponent(listId)}/${encodeURIComponent(taskId)}/details`;
  }
  return `https://to-do.live.com/tasks/id/${encodeURIComponent(taskId)}/details`;
}

function buildTaskOpenUrl(listId, taskId) {
  const webUrl = buildTaskWebUrl(listId, taskId);
  const isAndroid =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
  if (!isAndroid || !taskId) {
    return webUrl;
  }
  const pathPart = webUrl.replace(/^https:\/\//i, '');
  return `intent://${pathPart}#Intent;scheme=https;package=com.microsoft.todos;S.browser_fallback_url=${encodeURIComponent(webUrl)};end`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function graphFetchJson(url, options = {}, retryCount = 0) {
  const token = getAccessToken();
  if (!token) {
    const err = new Error(t('todoSessionExpiredMsg'));
    err.code = 'auth';
    throw err;
  }

  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  if (res.status === 401) {
    clearMicrosoftTodoSession();
    const err = new Error(t('todoSessionExpiredMsg'));
    err.code = 'auth';
    throw err;
  }

  if (res.status === 429 && retryCount < GRAPH_MAX_429_RETRIES) {
    const retryAfterSec = Number(res.headers.get('Retry-After'));
    const delayMs =
      Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(retryAfterSec * 1000, 30000)
        : (retryCount + 1) * 1500;
    await sleep(delayMs);
    return graphFetchJson(url, options, retryCount + 1);
  }

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error?.message) message = data.error.message;
    } catch (_) {}
    throw new Error(message);
  }

  if (res.status === 204) return null;
  return res.json();
}

async function fetchAllPaged(initialUrl) {
  const results = [];
  let nextUrl = initialUrl;
  while (nextUrl) {
    const data = await graphFetchJson(nextUrl, { method: 'GET' });
    if (Array.isArray(data?.value)) {
      results.push(...data.value);
    }
    nextUrl = data?.['@odata.nextLink'] || null;
  }
  return results;
}

async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => runWorker()
  );
  await Promise.all(workers);
  return results;
}

async function fetchTodoListsAndTasks() {
  const lists = await fetchAllPaged(`${GRAPH_BASE_URL}/me/todo/lists`);
  const sortedLists = lists
    .map((l) => ({ id: l.id, displayName: String(l.displayName || '') }))
    .sort((a, b) =>
      a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' })
    );

  const taskArrays = await runWithConcurrency(
    sortedLists,
    GRAPH_CONCURRENCY,
    async (list) => {
      const url = `${GRAPH_BASE_URL}/me/todo/lists/${encodeURIComponent(list.id)}/tasks?$top=100`;
      const items = await fetchAllPaged(url);
      return items.map((task) => ({
        id: task.id,
        listId: list.id,
        title: String(task.title || ''),
        status: String(task.status || 'notStarted')
      }));
    }
  );

  return {
    lists: sortedLists,
    tasks: taskArrays.flat()
  };
}

async function reopenTodoTask(listId, taskId) {
  await graphFetchJson(
    `${GRAPH_BASE_URL}/me/todo/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status: 'notStarted' })
    }
  );
}

function getFilteredTasks() {
  if (wizardState.listFilter === 'all') return wizardState.tasks;
  return wizardState.tasks.filter((task) => task.listId === wizardState.listFilter);
}

function applyAutoMatches({ preserveExisting = true } = {}) {
  const availableTasks = getFilteredTasks();
  for (const item of wizardState.selectedItems) {
    const existing = wizardState.matches[item.key];
    if (preserveExisting && existing && existing.touched) {
      continue;
    }
    const matched = autoMatchTaskForItem(item.name, availableTasks);
    if (matched) {
      wizardState.matches[item.key] = {
        taskId: matched.id,
        listId: matched.listId,
        title: matched.title,
        status: matched.status,
        query: matched.title,
        openMenu: false,
        touched: false
      };
    } else if (!preserveExisting || !existing) {
      wizardState.matches[item.key] = {
        taskId: null,
        listId: null,
        title: '',
        status: null,
        query: '',
        openMenu: false,
        touched: false
      };
    }
  }
}

async function loadTasksForStep2({ preserveExisting = true } = {}) {
  wizardState.loadingTasks = true;
  wizardState.loadError = null;
  renderTodoWizard();

  try {
    const { lists, tasks } = await fetchTodoListsAndTasks();
    wizardState.lists = lists;
    wizardState.tasks = tasks;
    if (wizardState.listFilter !== 'all' && !lists.some((l) => l.id === wizardState.listFilter)) {
      wizardState.listFilter = 'all';
    }
    applyAutoMatches({ preserveExisting });
  } catch (err) {
    console.error('Failed to fetch Microsoft To Do tasks:', err);
    wizardState.loadError = err?.message || String(err);
    if (err?.code === 'auth') {
      showToast(err.message, 'error');
      closeSendToTodoWizard();
      return;
    }
  } finally {
    wizardState.loadingTasks = false;
    renderTodoWizard();
  }
}

export function openSendToTodoWizard() {
  if (!state.currentUser || !state.isDbOnline || !navigator.onLine) {
    return;
  }
  if (!isMicrosoftTodoLinked()) {
    showToast(t('todoNotLinkedMsg'), 'info');
    return;
  }
  const allAlerts = groupLowStockAlerts(state.items, state.warehouses, 'all');
  if (allAlerts.length === 0) {
    return;
  }

  const activeWh = getActiveWarehouse();
  const defaultWhFilter = activeWh ? activeWh.id : 'all';
  const defaultAlerts = groupLowStockAlerts(state.items, state.warehouses, defaultWhFilter);

  wizardState.step = 1;
  wizardState.warehouseFilter = defaultWhFilter;
  wizardState.selectedKeys = new Set(defaultAlerts.map((a) => a.key));
  wizardState.selectionInitialized = true;
  wizardState.selectedItems = [];
  wizardState.lists = [];
  wizardState.tasks = [];
  wizardState.listFilter = 'all';
  wizardState.loadingTasks = false;
  wizardState.loadError = null;
  wizardState.matches = {};
  wizardState.reopening = false;
  wizardState.reopenedCount = 0;
  wizardState.results = [];
  wizardState.failedItems = [];
  wizardState.retryingKeys = new Set();

  renderTodoWizard();
  openModal('sendToTodoModal');
}

export function closeSendToTodoWizard() {
  closeModal('sendToTodoModal');
}

export function todoSetWarehouseFilter(value) {
  wizardState.warehouseFilter = value || 'all';
  const filtered = groupLowStockAlerts(state.items, state.warehouses, wizardState.warehouseFilter);
  const validKeys = new Set(filtered.map((a) => a.key));
  const nextSelected = new Set();
  for (const key of wizardState.selectedKeys) {
    if (validKeys.has(key)) nextSelected.add(key);
  }
  if (!wizardState.selectionInitialized) {
    filtered.forEach((a) => nextSelected.add(a.key));
    wizardState.selectionInitialized = true;
  }
  wizardState.selectedKeys = nextSelected;
  renderTodoWizard();
}

export function todoToggleAlertSelection(index, checked) {
  const alerts = groupLowStockAlerts(state.items, state.warehouses, wizardState.warehouseFilter);
  const item = alerts[index];
  if (!item) return;
  if (checked) {
    wizardState.selectedKeys.add(item.key);
  } else {
    wizardState.selectedKeys.delete(item.key);
  }
  renderTodoWizard();
}

export function todoSelectAllAlerts() {
  const alerts = groupLowStockAlerts(state.items, state.warehouses, wizardState.warehouseFilter);
  wizardState.selectedKeys = new Set(alerts.map((a) => a.key));
  renderTodoWizard();
}

export function todoClearAllAlerts() {
  wizardState.selectedKeys = new Set();
  renderTodoWizard();
}

export async function todoGoToStep2() {
  const alerts = groupLowStockAlerts(state.items, state.warehouses, wizardState.warehouseFilter);
  const selected = alerts.filter((a) => wizardState.selectedKeys.has(a.key));
  if (selected.length === 0) return;

  wizardState.selectedItems = selected;
  wizardState.step = 2;
  wizardState.matches = {};
  await loadTasksForStep2({ preserveExisting: false });
}

export function todoBackToStep1() {
  wizardState.step = 1;
  renderTodoWizard();
}

export function todoSetListFilter(listId) {
  wizardState.listFilter = listId || 'all';
  renderTodoWizard();
}

export async function todoRefreshTasks() {
  if (wizardState.loadingTasks) return;
  await loadTasksForStep2({ preserveExisting: true });
}

function getComboboxMatches(query) {
  const q = String(query || '').trim().toLowerCase();
  const pool = getFilteredTasks();
  if (!q) return pool;
  return pool.filter((task) => task.title.toLowerCase().includes(q));
}

function renderComboboxDropdownHtml(index, itemKey) {
  const match = wizardState.matches[itemKey];
  if (!match || !match.openMenu) return '';

  const options = getComboboxMatches(match.query);
  if (options.length === 0) {
    return `<div class="todo-combo-menu"><div class="px-3 py-2 text-xs text-slate-500">${escapeHtml(t('todoNoMatchingTasks'))}</div></div>`;
  }

  return `
    <div class="todo-combo-menu">
      ${options
        .map(
          (task) => `
            <button
              type="button"
              class="todo-combo-option ${match.taskId === task.id ? 'is-selected' : ''}"
              onmousedown="event.preventDefault()"
              onclick="todoSelectTask(${index}, '${escapeHtml(task.id).replace(/'/g, "\\'")}', '${escapeHtml(task.listId).replace(/'/g, "\\'")}')"
            >${escapeHtml(task.title)}</button>
          `
        )
        .join('')}
    </div>
  `;
}

export function todoOnComboInput(index, value) {
  const item = wizardState.selectedItems[index];
  if (!item) return;
  const current = wizardState.matches[item.key] || {};
  wizardState.matches[item.key] = {
    taskId: null,
    listId: null,
    title: '',
    status: null,
    query: value,
    openMenu: true,
    touched: true
  };

  // Update only dropdown and clear/open controls to keep input focus intact
  const menuHost = document.getElementById(`todoComboMenu-${index}`);
  if (menuHost) menuHost.innerHTML = renderComboboxDropdownHtml(index, item.key);
  const clearBtn = document.getElementById(`todoComboClear-${index}`);
  if (clearBtn) clearBtn.classList.toggle('hidden', !value && !current.taskId);

  const openBtn = document.getElementById(`todoOpenTask-${index}`);
  if (openBtn) {
    openBtn.removeAttribute('href');
    openBtn.setAttribute('aria-disabled', 'true');
    openBtn.setAttribute('tabindex', '-1');
    openBtn.classList.add('opacity-50', 'pointer-events-none');
  }
}

export function todoOnComboFocus(index) {
  const item = wizardState.selectedItems[index];
  if (!item) return;
  if (!wizardState.matches[item.key]) {
    wizardState.matches[item.key] = {
      taskId: null,
      listId: null,
      title: '',
      status: null,
      query: '',
      openMenu: true,
      touched: false
    };
  } else {
    wizardState.matches[item.key].openMenu = true;
  }
  const menuHost = document.getElementById(`todoComboMenu-${index}`);
  if (menuHost) menuHost.innerHTML = renderComboboxDropdownHtml(index, item.key);
}

export function todoOnComboBlur(index) {
  const item = wizardState.selectedItems[index];
  if (!item) return;
  setTimeout(() => {
    const match = wizardState.matches[item.key];
    if (!match) return;
    match.openMenu = false;
    const menuHost = document.getElementById(`todoComboMenu-${index}`);
    if (menuHost) menuHost.innerHTML = '';
  }, 150);
}

export function todoSelectTask(index, taskId, listId) {
  const item = wizardState.selectedItems[index];
  if (!item) return;
  const task = wizardState.tasks.find((tk) => tk.id === taskId && tk.listId === listId);
  if (!task) return;

  wizardState.matches[item.key] = {
    taskId: task.id,
    listId: task.listId,
    title: task.title,
    status: task.status,
    query: task.title,
    openMenu: false,
    touched: true
  };
  renderTodoWizard();
}

export function todoClearTask(index) {
  const item = wizardState.selectedItems[index];
  if (!item) return;
  wizardState.matches[item.key] = {
    taskId: null,
    listId: null,
    title: '',
    status: null,
    query: '',
    openMenu: false,
    touched: true
  };
  renderTodoWizard();
}

export async function todoExecuteReopen() {
  if (wizardState.reopening) return;
  if (getMissingMatchCount() > 0) return;

  const toReopen = [];
  const resultsList = [];

  for (const item of wizardState.selectedItems) {
    const match = wizardState.matches[item.key];
    if (!match || !match.taskId || !match.listId) {
      resultsList.push({
        key: item.key,
        name: item.name,
        title: '',
        taskId: null,
        listId: null,
        status: 'unmatched',
        error: t('todoUnmatchedReason')
      });
      continue;
    }
    if (match.status !== 'completed') {
      resultsList.push({
        key: item.key,
        name: item.name,
        title: match.title,
        taskId: match.taskId,
        listId: match.listId,
        status: 'alreadyOpen',
        error: ''
      });
      continue;
    }
    toReopen.push({
      key: item.key,
      name: item.name,
      taskId: match.taskId,
      listId: match.listId,
      title: match.title
    });
    resultsList.push({
      key: item.key,
      name: item.name,
      title: match.title,
      taskId: match.taskId,
      listId: match.listId,
      status: 'pending',
      error: ''
    });
  }

  wizardState.step = 3;
  wizardState.reopening = true;
  wizardState.reopenedCount = 0;
  wizardState.results = resultsList;
  wizardState.failedItems = [];
  wizardState.retryingKeys = new Set();
  renderTodoWizard();

  if (toReopen.length === 0) {
    wizardState.reopening = false;
    renderTodoWizard();
    return;
  }

  const patchOutcomes = await Promise.allSettled(
    toReopen.map((entry) => reopenTodoTask(entry.listId, entry.taskId))
  );

  let reopenedCount = 0;
  const failed = [];

  patchOutcomes.forEach((result, i) => {
    const entry = toReopen[i];
    const row = wizardState.results.find((r) => r.key === entry.key);
    if (result.status === 'fulfilled') {
      reopenedCount += 1;
      if (row) {
        row.status = 'reopened';
        row.error = '';
      }
      const cached = wizardState.tasks.find(
        (tk) => tk.id === entry.taskId && tk.listId === entry.listId
      );
      if (cached) cached.status = 'notStarted';
    } else {
      const errorMsg = result.reason?.message || String(result.reason || 'Error');
      if (row) {
        row.status = 'failed';
        row.error = errorMsg;
      }
      failed.push({
        ...entry,
        error: errorMsg
      });
    }
  });

  wizardState.reopenedCount = reopenedCount;
  wizardState.failedItems = failed;
  wizardState.reopening = false;
  renderTodoWizard();
}

export async function todoRetryFailedItem(index) {
  const entry = wizardState.failedItems[index];
  if (!entry || wizardState.retryingKeys.has(entry.key)) return;

  wizardState.retryingKeys.add(entry.key);
  renderTodoWizard();

  try {
    await reopenTodoTask(entry.listId, entry.taskId);
    wizardState.reopenedCount += 1;
    wizardState.failedItems = wizardState.failedItems.filter((f) => f.key !== entry.key);
    const row = wizardState.results.find((r) => r.key === entry.key);
    if (row) {
      row.status = 'reopened';
      row.error = '';
    }
    const cached = wizardState.tasks.find(
      (tk) => tk.id === entry.taskId && tk.listId === entry.listId
    );
    if (cached) cached.status = 'notStarted';
  } catch (err) {
    const errorMsg = err?.message || String(err);
    const target = wizardState.failedItems.find((f) => f.key === entry.key);
    if (target) target.error = errorMsg;
    const row = wizardState.results.find((r) => r.key === entry.key);
    if (row) row.error = errorMsg;
  } finally {
    wizardState.retryingKeys.delete(entry.key);
    renderTodoWizard();
  }
}

function renderStepper() {
  const el = document.getElementById('todoWizardStepper');
  if (!el) return;

  const steps = [
    { num: 1, label: t('todoStep1Label') },
    { num: 2, label: t('todoStep2Label') },
    { num: 3, label: t('todoStep3Label') }
  ];

  el.innerHTML = steps
    .map((s, idx) => {
      const cls =
        wizardState.step === s.num
          ? 'is-active'
          : wizardState.step > s.num
            ? 'is-done'
            : '';
      const sep = idx < steps.length - 1 ? `<span class="todo-step-sep">→</span>` : '';
      return `<span class="todo-step-pill ${cls}">${escapeHtml(s.label)}</span>${sep}`;
    })
    .join('');
}

function renderStep1(bodyEl, footerEl) {
  const activeWh = getActiveWarehouse();
  const alerts = groupLowStockAlerts(state.items, state.warehouses, wizardState.warehouseFilter);
  const selectedCount = alerts.filter((a) => wizardState.selectedKeys.has(a.key)).length;

  const whOptions = [
    `<option value="all" ${wizardState.warehouseFilter === 'all' ? 'selected' : ''}>${escapeHtml(t('todoAllWarehouses'))}</option>`,
    ...(activeWh
      ? [
          `<option value="${escapeHtml(activeWh.id)}" ${wizardState.warehouseFilter === activeWh.id ? 'selected' : ''}>${escapeHtml(activeWh.name)}</option>`
        ]
      : [])
  ].join('');

  const listHtml =
    alerts.length === 0
      ? `<div class="py-10 text-center text-sm text-slate-500">${escapeHtml(t('todoNoAlertsInFilter'))}</div>`
      : alerts
          .map((item, idx) => {
            const checked = wizardState.selectedKeys.has(item.key);
            return `
              <label class="todo-alert-row">
                <input
                  type="checkbox"
                  ${checked ? 'checked' : ''}
                  onchange="todoToggleAlertSelection(${idx}, this.checked)"
                  class="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 shrink-0"
                />
                <div class="flex flex-wrap items-center gap-2 min-w-0 flex-1 text-start">
                  ${formatAlertSummaryHtml(item)}
                </div>
              </label>
            `;
          })
          .join('');

  bodyEl.innerHTML = `
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <select
          aria-label="${escapeHtml(t('todoAllWarehouses'))}"
          onchange="todoSetWarehouseFilter(this.value)"
          class="flex-1 min-w-[10rem] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:border-brand-500"
        >${whOptions}</select>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" onclick="todoSelectAllAlerts()" class="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700">${escapeHtml(t('todoSelectAll'))}</button>
          <button type="button" onclick="todoClearAllAlerts()" class="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700">${escapeHtml(t('todoClearAll'))}</button>
        </div>
      </div>
      <div class="space-y-2">${listHtml}</div>
    </div>
  `;

  footerEl.innerHTML = `
    <span class="text-xs font-semibold text-slate-600">${escapeHtml(formatText('todoItemsSelectedCount', { selected: selectedCount, total: alerts.length }))}</span>
    <div class="flex items-center gap-2">
      <button type="button" onclick="closeSendToTodoWizard()" class="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700">${escapeHtml(t('cancelBtn'))}</button>
      <button type="button" onclick="todoGoToStep2()" ${selectedCount === 0 ? 'disabled' : ''} class="todo-primary-btn">${escapeHtml(t('todoNextBtn'))}</button>
    </div>
  `;
}

function renderStep2(bodyEl, footerEl) {
  const listOptions = [
    `<option value="all" ${wizardState.listFilter === 'all' ? 'selected' : ''}>${escapeHtml(t('todoAllLists'))}</option>`,
    ...wizardState.lists.map(
      (list) =>
        `<option value="${escapeHtml(list.id)}" ${wizardState.listFilter === list.id ? 'selected' : ''}>${escapeHtml(list.displayName)}</option>`
    )
  ].join('');

  let contentHtml = '';
  if (wizardState.loadingTasks) {
    contentHtml = `
      <div class="py-10 flex flex-col items-center gap-3 text-center">
        <div class="w-8 h-8 rounded-full border-4 border-brand-200 border-t-brand-600 animate-spin"></div>
        <p class="text-sm text-slate-600">${escapeHtml(t('todoLoadingTasks'))}</p>
      </div>
    `;
  } else if (wizardState.loadError) {
    contentHtml = `
      <div class="p-4 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-700">
        ${escapeHtml(formatText('todoLoadTasksError', { error: wizardState.loadError }))}
      </div>
    `;
  } else {
    contentHtml = `
      <div class="space-y-2.5">
        ${wizardState.selectedItems
          .map((item, idx) => {
            const match = wizardState.matches[item.key] || {
              taskId: null,
              listId: null,
              title: '',
              status: null,
              query: '',
              openMenu: false
            };
            const hasSelection = Boolean(match.taskId);
            const showClear = Boolean(hasSelection || match.query);
            const openHrefAttr = hasSelection
              ? `href="${escapeHtml(buildTaskOpenUrl(match.listId, match.taskId))}"`
              : '';
            const openDisabledAttrs = hasSelection
              ? ''
              : 'aria-disabled="true" tabindex="-1"';
            const openDisabledClass = hasSelection
              ? ''
              : 'opacity-50 pointer-events-none';
            return `
              <div class="todo-match-card space-y-2">
                <div class="flex flex-wrap items-center gap-2 text-start">
                  ${formatAlertSummaryHtml(item)}
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <div class="todo-combo-wrap">
                    <input
                      type="text"
                      value="${escapeHtml(match.query || '')}"
                      placeholder="${escapeHtml(t('todoSearchTaskPlaceholder'))}"
                      oninput="todoOnComboInput(${idx}, this.value)"
                      onfocus="todoOnComboFocus(${idx})"
                      onblur="todoOnComboBlur(${idx})"
                      class="todo-combo-input"
                      autocomplete="off"
                    />
                    <button
                      id="todoComboClear-${idx}"
                      type="button"
                      onclick="todoClearTask(${idx})"
                      aria-label="${escapeHtml(t('todoClearTaskAria'))}"
                      class="todo-combo-clear ${showClear ? '' : 'hidden'}"
                    >×</button>
                    <div id="todoComboMenu-${idx}">${renderComboboxDropdownHtml(idx, item.key)}</div>
                  </div>
                  <a
                    id="todoOpenTask-${idx}"
                    ${openHrefAttr}
                    ${openDisabledAttrs}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="todo-open-link ${openDisabledClass}"
                  >${escapeHtml(t('todoOpenInTodoBtn'))}</a>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  bodyEl.innerHTML = `
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <select
          aria-label="${escapeHtml(t('todoListFilterLabel'))}"
          onchange="todoSetListFilter(this.value)"
          ${wizardState.loadingTasks ? 'disabled' : ''}
          class="flex-1 min-w-[10rem] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:border-brand-500"
        >${listOptions}</select>
        <button
          type="button"
          onclick="todoRefreshTasks()"
          ${wizardState.loadingTasks ? 'disabled' : ''}
          class="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0 disabled:opacity-50"
        >${escapeHtml(t('todoRefreshBtn'))}</button>
      </div>
      ${contentHtml}
    </div>
  `;

  footerEl.innerHTML = `
    <button type="button" onclick="todoBackToStep1()" class="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700">${escapeHtml(t('todoBackBtn'))}</button>
    <button type="button" onclick="todoExecuteReopen()" ${wizardState.loadingTasks ? 'disabled' : ''} class="todo-primary-btn">${escapeHtml(t('todoReopenBtn'))}</button>
  `;
}

function renderStep3(bodyEl, footerEl) {
  if (wizardState.reopening) {
    bodyEl.innerHTML = `
      <div class="py-12 flex flex-col items-center gap-3 text-center">
        <div class="w-9 h-9 rounded-full border-4 border-brand-200 border-t-brand-600 animate-spin"></div>
        <p class="text-sm font-medium text-slate-700">${escapeHtml(t('todoReopeningProgress'))}</p>
      </div>
    `;
    footerEl.innerHTML = `<span></span>`;
    return;
  }

  const summaryText =
    wizardState.reopenedCount === 1
      ? formatText('todoReopenedSummaryOne', { count: wizardState.reopenedCount })
      : formatText('todoReopenedSummaryMany', { count: wizardState.reopenedCount });

  const statusMeta = {
    reopened: {
      label: t('todoStatusReopened'),
      cls: 'bg-emerald-50 border-emerald-200',
      badge: 'bg-emerald-100 text-emerald-800'
    },
    alreadyOpen: {
      label: t('todoStatusAlreadyOpen'),
      cls: 'bg-indigo-50 border-indigo-200',
      badge: 'bg-indigo-100 text-indigo-800'
    },
    unmatched: {
      label: t('todoStatusUnmatched'),
      cls: 'bg-amber-50 border-amber-200',
      badge: 'bg-amber-100 text-amber-800'
    },
    failed: {
      label: t('todoStatusFailed'),
      cls: 'bg-rose-50 border-rose-200',
      badge: 'bg-rose-100 text-rose-800'
    }
  };

  const rows = Array.isArray(wizardState.results) ? wizardState.results : [];
  const breakdownHtml =
    rows.length === 0
      ? ''
      : `
        <div class="mt-4 space-y-2 text-start">
          ${rows
            .map((entry) => {
              const meta = statusMeta[entry.status] || statusMeta.unmatched;
              const failIdx =
                entry.status === 'failed'
                  ? wizardState.failedItems.findIndex((f) => f.key === entry.key)
                  : -1;
              const retrying = wizardState.retryingKeys.has(entry.key);
              const detailText = entry.error
                ? `<p class="text-xs text-slate-600 break-words mt-0.5">${escapeHtml(entry.error)}</p>`
                : entry.title && entry.title !== entry.name
                  ? `<p class="text-xs text-slate-500 break-words mt-0.5">${escapeHtml(entry.title)}</p>`
                  : '';
              return `
                <div class="p-3 rounded-xl border ${meta.cls} flex items-center justify-between gap-3">
                  <div class="min-w-0 flex-1 text-start">
                    <div class="flex flex-wrap items-center gap-2">
                      <p class="text-sm font-semibold text-slate-900 break-words">${escapeHtml(entry.name)}</p>
                      <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${meta.badge} whitespace-nowrap">${escapeHtml(meta.label)}</span>
                    </div>
                    ${detailText}
                  </div>
                  ${
                    entry.status === 'failed' && failIdx >= 0
                      ? `<button
                          type="button"
                          onclick="todoRetryFailedItem(${failIdx})"
                          ${retrying ? 'disabled' : ''}
                          class="px-3 py-1.5 rounded-lg border border-rose-300 bg-white hover:bg-rose-100 text-xs font-semibold text-rose-700 shrink-0 disabled:opacity-50"
                        >${escapeHtml(t('todoRetryBtn'))}</button>`
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  bodyEl.innerHTML = `
    <div class="py-4 text-center space-y-2">
      <div class="w-12 h-12 mx-auto rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
        <svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/>
        </svg>
      </div>
      <h4 class="text-base font-bold text-slate-900">${escapeHtml(t('todoDoneSummaryTitle'))}</h4>
      <p class="text-sm font-semibold text-slate-700">${escapeHtml(summaryText)}</p>
      ${breakdownHtml}
    </div>
  `;

  footerEl.innerHTML = `
    <button type="button" onclick="closeSendToTodoWizard()" class="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700">${escapeHtml(t('closeBtn'))}</button>
    <a href="${MS_TODO_HOME_URL}" target="_blank" rel="noopener noreferrer" class="todo-open-link">${escapeHtml(t('todoOpenAppBtn'))}</a>
  `;
}

export function renderTodoWizard() {
  const bodyEl = document.getElementById('todoWizardBody');
  const footerEl = document.getElementById('todoWizardFooter');
  if (!bodyEl || !footerEl) return;

  renderStepper();

  if (wizardState.step === 1) {
    renderStep1(bodyEl, footerEl);
  } else if (wizardState.step === 2) {
    renderStep2(bodyEl, footerEl);
  } else {
    renderStep3(bodyEl, footerEl);
  }
}