const { contextBridge, ipcRenderer } = require('electron');
const snapshotListeners = new Set();
const appIconListeners = new Set();

function removeSnapshotListener(listener) {
  ipcRenderer.removeListener('tracker:snapshot', listener);
  snapshotListeners.delete(listener);
}

window.addEventListener(
  'unload',
  () => {
    for (const listener of snapshotListeners) {
      ipcRenderer.removeListener('tracker:snapshot', listener);
    }
    snapshotListeners.clear();
    for (const listener of appIconListeners) {
      ipcRenderer.removeListener('tracker:app-icon', listener);
    }
    appIconListeners.clear();
  },
  { once: true }
);

contextBridge.exposeInMainWorld('trackerAPI', {
  getInitialState: () => ipcRenderer.invoke('tracker:get-initial-state'),
  togglePause: () => ipcRenderer.invoke('tracker:toggle-pause'),
  resetToday: () => ipcRenderer.invoke('tracker:reset-today'),
  clearActivity: () => ipcRenderer.invoke('tracker:clear-activity'),
  minimizeToTray: () => ipcRenderer.invoke('tracker:minimize-to-tray'),
  onSnapshot(callback) {
    if (typeof callback !== 'function') {
      throw new TypeError('Snapshot listener must be a function.');
    }

    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on('tracker:snapshot', listener);
    snapshotListeners.add(listener);
    let subscribed = true;
    return () => {
      if (subscribed) {
        subscribed = false;
        removeSnapshotListener(listener);
      }
    };
  },
  onAppIcon(callback) {
    if (typeof callback !== 'function') {
      throw new TypeError('App icon listener must be a function.');
    }

    const listener = (_event, appIcon) => callback(appIcon);
    ipcRenderer.on('tracker:app-icon', listener);
    appIconListeners.add(listener);
    let subscribed = true;
    return () => {
      if (subscribed) {
        subscribed = false;
        ipcRenderer.removeListener('tracker:app-icon', listener);
        appIconListeners.delete(listener);
      }
    };
  }
});
