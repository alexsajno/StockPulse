import { applyTranslations } from './i18n.js';
import { openDB, loadInitialData } from './db.js';
import {
  initFirebase,
  signInWithGoogle,
  emailSignIn,
  signOutFirebase,
  pushWarehouseToCloud,
  submitJoinWarehouse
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
  switchWarehouse,
  createNewWarehousePrompt,
  renameCurrentWarehousePrompt,
  onWarehouseNameInputChanged,
  submitWarehouseNameForm,
  openWarehouseModal,
  regenerateWarehouseKey,
  copyInviteCode,
  deleteCurrentWarehouse,
  openJoinWarehouseModal,
  openCloudModal,
  copyFirestoreRules,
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
  importJsonBackup,
} from './actions.js';

setMoveItemToSameListCallback(moveItemToSameWarehouseList);

// Expose handlers globally for inline HTML attributes
Object.assign(window, {
  changeLanguage,
  toggleFooterMenu,
  closeFooterMenu,
  copyAppUrl,
  switchWarehouse,
  createNewWarehousePrompt,
  renameCurrentWarehousePrompt,
  onWarehouseNameInputChanged,
  submitWarehouseNameForm,
  openWarehouseModal,
  regenerateWarehouseKey,
  copyInviteCode,
  deleteCurrentWarehouse,
  openJoinWarehouseModal,
  openCloudModal,
  copyFirestoreRules,
  selectView,
  openListModal,
  saveListForm,
  deleteList,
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
  importJsonBackup,
  renderItems,
  openModal,
  closeModal,
  toggleSidebar,
  signInWithGoogle,
  emailSignIn,
  signOutFirebase,
  pushWarehouseToCloud,
  submitJoinWarehouse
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

async function bootstrap() {
  checkEnvironmentWarnings();
  applyTranslations();
  await openDB();
  await loadInitialData();
  renderAll();
  initFirebase();
}

bootstrap();