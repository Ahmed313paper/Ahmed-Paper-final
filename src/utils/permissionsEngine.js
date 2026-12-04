/**
 * Ahmed's Paper V3.0 — Local-First Storage & On-Demand Camera Inspector
 * Pure, safe permission helpers for Persistent Vault Storage and On-Demand Camera.
 * System push notifications and Notification.requestPermission() are intentionally removed
 * to keep Ahmed's Paper 100% private, offline-ready, and free of intrusive prompts.
 */

import {
  checkPersistentStorageStatus,
  requestPersistentVaultStorage,
} from './autoSaveEngine.js';

export async function inspectAppPermissions(env = {}) {
  const win = env.window ?? (typeof window !== 'undefined' ? window : null);
  const nav = env.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);

  const storageInfo = await checkPersistentStorageStatus(nav);
  const supportsFolderPicker = Boolean(win && typeof win.showDirectoryPicker === 'function');
  const hasNativeStorageBridge = Boolean(
    win && typeof win.__AHMED_PAPER_REQUEST_STORAGE_PERMISSION__ === 'function'
  );

  let cameraStatus = 'prompt';
  try {
    if (!nav?.mediaDevices?.getUserMedia) {
      cameraStatus = 'unsupported';
    } else if (nav?.permissions && typeof nav.permissions.query === 'function') {
      const res = await nav.permissions.query({ name: 'camera' });
      cameraStatus = res?.state || 'prompt';
    }
  } catch {
    cameraStatus = 'prompt';
  }

  return {
    storage: {
      supported: storageInfo.supported,
      persisted: storageInfo.persisted,
      supportsFolderPicker,
      hasNativeStorageBridge,
      granted: storageInfo.persisted,
    },
    camera: {
      status: cameraStatus,
      supported: cameraStatus !== 'unsupported',
      granted: cameraStatus === 'granted',
    },
  };
}

export async function requestStorageAndFilesPermission(env = {}) {
  const win = env.window ?? (typeof window !== 'undefined' ? window : null);
  const nav = env.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);

  let nativeGranted = false;
  try {
    if (typeof win?.__AHMED_PAPER_REQUEST_STORAGE_PERMISSION__ === 'function') {
      const res = await win.__AHMED_PAPER_REQUEST_STORAGE_PERMISSION__();
      nativeGranted = Boolean(res === true || res?.granted);
    }
  } catch {
    // ignore native bridge rejection
  }

  const persistResult = await requestPersistentVaultStorage(nav);
  return {
    persisted: Boolean(persistResult.persisted),
    nativeGranted,
    granted: Boolean(persistResult.persisted || nativeGranted),
  };
}
