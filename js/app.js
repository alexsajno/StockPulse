import { applyTranslations } from './i18n.js';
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
  setMoveItemToSameListCallback
} from './render.js';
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
  signOutFirebase
};

// Expose handlers immediately so inline HTML handlers are always defined
Object.assign(window, globalHandlers);
setMoveItemToSameListCallback(moveItemToSameWarehouseList);

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service worker registration failed:', err);
    });
  });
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
  initFirebase();
}

bootstrap();