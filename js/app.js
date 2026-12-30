import { applyTranslations } from './i18n.js';
import { state, uiState, getActiveWarehouse } from './state.js';
import {
  initFirebase,
  signInWithGoogle,
  emailSignIn,
  sendPasswordReset,
  signOutFirebase
} from './firebase-sync.js';
import {
  checkEnvironmentWarnings,
  renderAll,
  renderItems,
  openModal,
  closeModal,
  toggleSidebar,
  setMoveItemToSameListCallback,
  setTodoUiSyncCallback,
  syncStickyToolbarOffset
} from './render.js';
import {
  setTodoLinkChangeCallback,
  syncTodoUiState,
  toggleMicrosoftTodoLink,
  handleMicrosoftOAuthCallback,
  openSendToTodoWizard,
  closeSendToTodoWizard,
  todoSetWarehouseFilter,
  todoToggleAlertSelection,
  todoSelectAllAlerts,
  todoClearAllAlerts,
  todoGoToStep2,
  todoBackToStep1,
  todoSetListFilter,
  todoRefreshTasks,
  todoOnComboInput,
  todoOnComboFocus,
  todoOnComboBlur,
  todoSelectTask,
  todoClearTask,
  todoExecuteReopen,
  todoRetryFailedItem
} from './todo-wizard.js';
import {
  changeLanguage,
  toggleFooterMenu,
  closeFooterMenu,
  copyAppUrl,
  deleteCurrentAccount,
  onDeleteAccountPasswordChanged,
  submitDeleteAccountForm,
  switchWarehouse,
  createNewWarehousePrompt,
  renameCurrentWarehousePrompt,
  onWarehouseNameInputChanged,
  submitWarehouseNameForm,
  openWarehouseModal,
  regenerateWarehouseKey,
  copyInviteLink,
  copyInviteCode,
  deleteCurrentWarehouse,
  leaveCurrentWarehouse,
  removeWarehouseMember,
  openJoinWarehouseModal,
  openCloudModal,
  triggerJoinFromModal,
  selectView,
  openListModal,
  saveListForm,
  deleteList,
  moveItemToSameWarehouseList,
  adjustItemQty,
  openItemModal,
  handlePhotoUpload,
  clearItemPhoto,
  saveItemForm,
  duplicateItem,
  openMoveModal,
  onMoveWarehouseChanged,
  confirmMoveItem,
  deleteItemWithUndo,
  clearSearch,
  openLightbox,
  openShelvingModal,
  onNewShelfInputChanged,
  onShelfSortChanged,
  addShelfPreset,
  renameShelfDraft,
  deleteShelfDraft,
  cancelShelvingChanges,
  saveShelvingChanges,
  openFieldsModal,
  addCustomField,
  removeCustomField,
  cancelCustomFieldsChanges,
  saveCustomFieldsChanges,
  copyRestockList,
  copyActiveList,
  copySingleItemGrocery,
  exportJsonBackup,
  triggerImportFilePicker,
  importJsonBackup
} from './actions.js';

const globalHandlers = {
  changeLanguage,
  toggleFooterMenu,
  closeFooterMenu,
  copyAppUrl,
  deleteCurrentAccount,
  onDeleteAccountPasswordChanged,
  submitDeleteAccountForm,
  switchWarehouse,
  createNewWarehousePrompt,
  renameCurrentWarehousePrompt,
  onWarehouseNameInputChanged,
  submitWarehouseNameForm,
  openWarehouseModal,
  regenerateWarehouseKey,
  copyInviteLink,
  copyInviteCode,
  deleteCurrentWarehouse,
  leaveCurrentWarehouse,
  removeWarehouseMember,
  openJoinWarehouseModal,
  openCloudModal,
  triggerJoinFromModal,
  selectView,
  openListModal,
  saveListForm,
  deleteList,
  adjustItemQty,
  openItemModal,
  handlePhotoUpload,
  handleCameraPhotoUpload: handlePhotoUpload,
  clearItemPhoto,
  saveItemForm,
  duplicateItem,
  openMoveModal,
  onMoveWarehouseChanged,
  confirmMoveItem,
  deleteItemWithUndo,
  clearSearch,
  openLightbox,
  openShelvingModal,
  onNewShelfInputChanged,
  onShelfSortChanged,
  addShelfPreset,
  renameShelfDraft,
  deleteShelfDraft,
  cancelShelvingChanges,
  saveShelvingChanges,
  openFieldsModal,
  addCustomField,
  removeCustomField,
  cancelCustomFieldsChanges,
  saveCustomFieldsChanges,
  copyRestockList,
  copyActiveList,
  copySingleItemGrocery,
  exportJsonBackup,
  triggerImportFilePicker,
  importJsonBackup,
  renderItems,
  openModal,
  closeModal,
  toggleSidebar,
  signInWithGoogle,
  emailSignIn,
  resetPassword: sendPasswordReset,
  signOutFirebase,
  toggleMicrosoftTodoLink,
  openSendToTodoWizard,
  closeSendToTodoWizard,
  todoSetWarehouseFilter,
  todoToggleAlertSelection,
  todoSelectAllAlerts,
  todoClearAllAlerts,
  todoGoToStep2,
  todoBackToStep1,
  todoSetListFilter,
  todoRefreshTasks,
  todoOnComboInput,
  todoOnComboFocus,
  todoOnComboBlur,
  todoSelectTask,
  todoClearTask,
  todoExecuteReopen,
  todoRetryFailedItem
};

Object.assign(window, globalHandlers);
setMoveItemToSameListCallback(moveItemToSameWarehouseList);
setTodoUiSyncCallback(syncTodoUiState);
setTodoLinkChangeCallback(() => renderAll());

const SW_RELOAD_GUARD_KEY = 'stockpulse_sw_reloaded';

function activateWaitingWorker(registration) {
  if (registration && registration.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    if (sessionStorage.getItem(SW_RELOAD_GUARD_KEY) === '1') {
      sessionStorage.removeItem(SW_RELOAD_GUARD_KEY);
      return;
    }
    refreshing = true;
    sessionStorage.setItem(SW_RELOAD_GUARD_KEY, '1');
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then((reg) => {
        reg.update().catch(() => {});

        if (reg.waiting && navigator.serviceWorker.controller) {
          activateWaitingWorker(reg);
        }

        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (!newWorker) return;

          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              activateWaitingWorker(reg);
            }
          });
        });
      })
      .catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
  });
}

function hasOpenModal() {
  return Boolean(document.querySelector('.modal-backdrop.flex, #lightboxModal.flex'));
}

function isSidebarOpen() {
  const bd = document.getElementById('sidebarBackdrop');
  return Boolean(bd && !bd.classList.contains('hidden'));
}

function isSwipeIgnoredTarget(target) {
  if (!target || !(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'button, a, input, select, textarea, label, [role="tab"], .warehouse-tabs-strip'
    )
  );
}

function resetStageTransform(stage) {
  if (!stage) return;
  stage.classList.remove('swiping');
  stage.style.transform = '';
  stage.style.opacity = '';
}

function bindWarehouseSwipeGesture() {
  const stage = document.getElementById('workspaceBody');
  if (!stage || stage.dataset.boundSwipe === '1') return;
  stage.dataset.boundSwipe = '1';

  let startX = 0;
  let startY = 0;
  let tracking = false;
  let isHorizontal = false;
  let deltaX = 0;

  stage.addEventListener('touchstart', (e) => {
    if (uiState.draggedItemId || hasOpenModal() || isSidebarOpen()) return;
    if (!state.currentUser || !Array.isArray(state.warehouses) || state.warehouses.length <= 1) return;
    if (isSwipeIgnoredTarget(e.target)) return;
    if (!e.touches || e.touches.length !== 1) return;

    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    deltaX = 0;
    tracking = true;
    isHorizontal = false;
  }, { passive: true });

  stage.addEventListener('touchmove', (e) => {
    if (!tracking || !e.touches || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;

    if (!isHorizontal) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.25) {
        isHorizontal = true;
        stage.classList.add('swiping');
      } else {
        tracking = false;
        return;
      }
    }

    if (e.cancelable) e.preventDefault();
    deltaX = dx;

    const stageWidth = stage.clientWidth || window.innerWidth || 360;
    const clamped = Math.max(-stageWidth * 0.45, Math.min(stageWidth * 0.45, deltaX));
    stage.style.transform = `translate3d(${clamped}px, 0, 0)`;
    stage.style.opacity = String(Math.max(0.72, 1 - Math.abs(clamped) / (stageWidth * 1.2)));
  }, { passive: false });

  const finishSwipe = async () => {
    if (!tracking) return;
    tracking = false;
    const wasHorizontal = isHorizontal;
    const finalDeltaX = deltaX;
    isHorizontal = false;
    deltaX = 0;

    resetStageTransform(stage);
    if (!wasHorizontal) return;

    const threshold = 64;
    if (Math.abs(finalDeltaX) < threshold) return;

    const warehouses = state.warehouses || [];
    const activeWh = getActiveWarehouse();
    if (!activeWh || warehouses.length <= 1) return;

    const currentIdx = warehouses.findIndex(w => w.id === activeWh.id);
    if (currentIdx < 0) return;

    const isRtl = document.documentElement.dir === 'rtl';
    const moveForward = isRtl ? finalDeltaX > 0 : finalDeltaX < 0;
    const nextIdx = moveForward
      ? (currentIdx + 1) % warehouses.length
      : (currentIdx - 1 + warehouses.length) % warehouses.length;

    const targetWh = warehouses[nextIdx];
    if (!targetWh || targetWh.id === activeWh.id) return;

    if (uiState.isSwitchingWarehouse) return;
    uiState.isSwitchingWarehouse = true;
    try {
      await switchWarehouse(targetWh.id);
    } finally {
      setTimeout(() => {
        uiState.isSwitchingWarehouse = false;
      }, 180);
    }
  };

  stage.addEventListener('touchend', finishSwipe, { passive: true });
  stage.addEventListener('touchcancel', () => {
    tracking = false;
    isHorizontal = false;
    deltaX = 0;
    resetStageTransform(stage);
  }, { passive: true });
}

function bindDirectListeners() {
  const loginBtn = document.getElementById('headerLoginBtn');
  if (loginBtn && !loginBtn.dataset.boundLoginClick) {
    loginBtn.dataset.boundLoginClick = '1';
    loginBtn.addEventListener('click', (e) => {
      e.preventDefault();
      openCloudModal();
    });
  }
  bindWarehouseSwipeGesture();
}

document.addEventListener('DOMContentLoaded', () => {
  Object.assign(window, globalHandlers);
  bindDirectListeners();
});

document.addEventListener('click', (e) => {
  const menu = document.getElementById('footerMoreMenu');
  const btn = document.getElementById('footerMenuBtn');
  if (menu && !menu.classList.contains('hidden')) {
    if (!menu.contains(e.target) && (!btn || !btn.contains(e.target))) {
      menu.classList.add('hidden');
    }
  }
});

function bootstrap() {
  Object.assign(window, globalHandlers);
  bindDirectListeners();
  registerServiceWorker();
  checkEnvironmentWarnings();
  applyTranslations();
  renderAll();
  window.addEventListener('resize', syncStickyToolbarOffset);
  handleMicrosoftOAuthCallback();
  initFirebase();
}

bootstrap();