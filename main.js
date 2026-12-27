const path = require('node:path');
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  nativeImage,
  powerMonitor,
  ipcMain,
  shell
} = require('electron');
const {
  createEmptyStats,
  archiveStats,
  archiveStaleStats,
  loadStats,
  localDateKey,
  recordActiveSecond,
  recordInput,
  saveStats
} = require('./stats-store');
const { loadAppPaths, saveAppPaths } = require('./app-icon-store');

const IDLE_AFTER_SECONDS = 120;
const TICK_MS = 1000;
const STATS_SAVE_DELAY_MS = 12_000;
const APP_PATH_SAVE_DELAY_MS = 1000;
const MAX_ACTIVITY_ITEMS = 250;
const MAX_CACHED_APP_ICONS = 128;
const APP_NAME = 'TimeSpan';
const APP_ID = 'com.timespan.tracker';
const DEVELOPER_PROFILE_URL = 'https://github.com/yash6677sharma-spec';
const SOURCE_CODE_URL = 'https://github.com/yash6677sharma-spec/TimeSpan-ScreenTime.exe';
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAARElEQVR4nGNgoAWw2PvjPzZMkWaiDCGkCK88sc7Eqg6X5saeH/9BmKAhI8AAdIOobwA+Qwg6nxRDSEqNNMkPRGkmFQAA0ZL28S1vNCoAAAAASUVORK5CYII=';

if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

let mainWindow = null;
let tray = null;
let activeWindowReader = null;
let openWindowsReader = null;
let currentWindow = null;
let currentWindowKey = '';
let stats = createEmptyStats();
let activity = [];
let paused = false;
let idle = false;
let inputRates = { key: 0, click: 0, scroll: 0 };
let trackingError = '';
let inputHookError = '';
let persistenceError = '';
let lastTickAt = Date.now();
let activeTimeRemainderMs = 0;
let hookStarted = false;
let hookListenersRegistered = false;
let appIsQuitting = false;
let statsDirty = false;
let statsWriteBlocked = false;
let statsLoadFailed = false;
let statsSaveTimer = null;
let appPathSaveTimer = null;
let trackingInterval = null;
let tickInProgress = false;
const appIconCache = new Map();
const pendingAppIcons = new Map();
const appPathCache = new Map();
let appPathsDirty = false;
let uIOhook = null;

try {
  ({ uIOhook } = require('uiohook-napi'));
} catch (error) {
  inputHookError = `Input counting could not load: ${error.message}`;
  console.error(inputHookError);
}

const statsPath = () => path.join(app.getPath('userData'), 'stats.json');
const historyPath = () => path.join(app.getPath('userData'), 'history');
const appPathsPath = () => path.join(app.getPath('userData'), 'app-paths.json');

function getCachedAppIcons() {
  return Object.fromEntries(
    [...appIconCache.values()].map(({ appName, dataUrl }) => [appName, dataUrl])
  );
}

function flushAppPaths() {
  if (appPathSaveTimer !== null) {
    clearTimeout(appPathSaveTimer);
    appPathSaveTimer = null;
  }
  if (!appPathsDirty) {
    return true;
  }

  try {
    const savedPaths = [...appPathCache.values()].map(({ appName, path: appPath }) => [
      appName,
      appPath
    ]);
    saveAppPaths(appPathsPath(), savedPaths);
    appPathsDirty = false;
    return true;
  } catch (error) {
    console.error(`Could not save app icon paths: ${error.message}`);
    if (!appIsQuitting) {
      appPathSaveTimer = setTimeout(flushAppPaths, APP_PATH_SAVE_DELAY_MS);
    }
    return false;
  }
}

function markAppPathsDirty() {
  appPathsDirty = true;
  if (appPathSaveTimer === null && !appIsQuitting) {
    appPathSaveTimer = setTimeout(flushAppPaths, APP_PATH_SAVE_DELAY_MS);
  }
}

function cacheAppIcon(appName, appPath) {
  if (!appPath || appIsQuitting) {
    return;
  }

  const appKey = appName.toLocaleLowerCase();
  const cachedPath = appPathCache.get(appKey);
  if (cachedPath?.path !== appPath) {
    appPathCache.delete(appKey);
    appPathCache.set(appKey, { appName, path: appPath });
    while (appPathCache.size > MAX_CACHED_APP_ICONS) {
      const oldestAppKey = appPathCache.keys().next().value;
      appPathCache.delete(oldestAppKey);
      appIconCache.delete(oldestAppKey);
    }
    markAppPathsDirty();
  }

  const cachedIcon = appIconCache.get(appKey);
  if (cachedIcon?.path === appPath) {
    return;
  }

  let iconPromise = pendingAppIcons.get(appPath);
  if (!iconPromise) {
    iconPromise = app
      .getFileIcon(appPath, { size: 'normal' })
      .then((image) => (image.isEmpty() ? '' : image.toDataURL()))
      .catch((error) => {
        console.error(`Could not load the icon for ${appName}: ${error.message}`);
        return '';
      })
      .finally(() => {
        if (pendingAppIcons.get(appPath) === iconPromise) {
          pendingAppIcons.delete(appPath);
        }
      });
    pendingAppIcons.set(appPath, iconPromise);
  }

  iconPromise.then((dataUrl) => {
    if (appIsQuitting || appPathCache.get(appKey)?.path !== appPath) {
      return;
    }

    appIconCache.delete(appKey);
    appIconCache.set(appKey, { appName, path: appPath, dataUrl });
    while (appIconCache.size > MAX_CACHED_APP_ICONS) {
      const oldestAppKey = appIconCache.keys().next().value;
      appIconCache.delete(oldestAppKey);
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('tracker:app-icon', { appName, dataUrl });
    }
  });
}

function addActivity(kind, text) {
  activity.unshift({
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    kind,
    text,
    time: new Date().toISOString()
  });
  activity = activity.slice(0, MAX_ACTIVITY_ITEMS);
}

function getSnapshot() {
  return {
    stats: JSON.parse(JSON.stringify(stats)),
    activity: [...activity],
    currentWindow: currentWindow ? { ...currentWindow } : null,
    rates: { ...inputRates },
    paused,
    idle,
    trackingError: inputHookError || trackingError,
    persistenceError
  };
}

function sendSnapshot() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tracker:snapshot', getSnapshot());
  }
}

function scheduleStatsSave() {
  if (
    !statsDirty ||
    statsWriteBlocked ||
    appIsQuitting ||
    statsSaveTimer !== null
  ) {
    return;
  }

  statsSaveTimer = setTimeout(() => {
    statsSaveTimer = null;
    flushStats();
  }, STATS_SAVE_DELAY_MS);
}

function markStatsDirty() {
  statsDirty = true;
  scheduleStatsSave();
}

function flushStats() {
  if (statsSaveTimer !== null) {
    clearTimeout(statsSaveTimer);
    statsSaveTimer = null;
  }
  if (!statsDirty || statsWriteBlocked) {
    return !statsWriteBlocked;
  }

  try {
    saveStats(statsPath(), stats);
    statsDirty = false;
    persistenceError = '';
    return true;
  } catch (error) {
    persistenceError = `Could not save today's stats: ${error.message}`;
    console.error(persistenceError);
    scheduleStatsSave();
    return false;
  }
}

function setTrayMenu() {
  if (!tray) {
    return;
  }

  const appName = currentWindow?.appName || 'Desktop / System';
  tray.setToolTip(`${APP_NAME} — ${paused ? 'Paused' : idle ? 'Idle' : 'Tracking'}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Current top app: ${appName}`, enabled: false },
      { type: 'separator' },
      { label: 'Open Dashboard', click: showWindow },
      {
        label: paused ? 'Resume Tracking' : 'Pause Tracking',
        click: togglePaused
      },
      { type: 'separator' },
      { label: 'Quit', click: quitApp }
    ])
  );
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function setPaused(nextPaused) {
  if (paused === nextPaused) {
    return;
  }

  paused = nextPaused;
  activeTimeRemainderMs = 0;
  if (paused) {
    stopInputHook();
    addActivity('system', 'Tracking paused');
  } else {
    startInputHook();
    addActivity('system', 'Tracking resumed');
  }
  setTrayMenu();
  sendSnapshot();
}

function togglePaused() {
  setPaused(!paused);
}

function startInputHook() {
  if (hookStarted || paused || !uIOhook) {
    return;
  }

  try {
    if (!hookListenersRegistered) {
      uIOhook.on('keydown', () => {
        recordInput(stats, 'key');
        inputRates.key += 1;
        markStatsDirty();
      });
      uIOhook.on('mousedown', () => {
        recordInput(stats, 'click');
        inputRates.click += 1;
        markStatsDirty();
      });
      uIOhook.on('wheel', () => {
        recordInput(stats, 'scroll');
        inputRates.scroll += 1;
        markStatsDirty();
      });
      hookListenersRegistered = true;
    }
    uIOhook.start();
    hookStarted = true;
    inputHookError = '';
  } catch (error) {
    inputHookError = `Input counting is unavailable: ${error.message}`;
    console.error(inputHookError);
  }
}

function stopInputHook() {
  if (!hookStarted || !uIOhook) {
    return;
  }

  try {
    uIOhook.stop();
  } catch (error) {
    inputHookError = `Could not stop input counting cleanly: ${error.message}`;
    console.error(inputHookError);
  } finally {
    hookStarted = false;
  }
}

function resetToday() {
  stats = createEmptyStats();
  statsWriteBlocked = false;
  statsLoadFailed = false;
  persistenceError = '';
  markStatsDirty();
  flushStats();
  activity = [];
  addActivity('system', 'Today’s stats were reset');
  sendSnapshot();
}

function rolloverStats(today) {
  if (statsLoadFailed) {
    stats = createEmptyStats(today);
  } else {
    try {
      archiveStats(stats, historyPath());
    } catch (error) {
      statsWriteBlocked = true;
      persistenceError = `Could not archive ${stats.date}: ${error.message}`;
      console.error(persistenceError);
      return false;
    }

    stats = createEmptyStats(today);
    statsWriteBlocked = false;
    persistenceError = '';
  }

  activeTimeRemainderMs = 0;
  activity = [];
  addActivity('system', 'A new day started; today’s counters are fresh');
  markStatsDirty();
  flushStats();
  return true;
}

async function pollActiveWindow() {
  if (paused || appIsQuitting || !activeWindowReader) {
    return;
  }

  try {
    const windowInfo = await activeWindowReader();
    if (appIsQuitting) {
      return;
    }

    if (!windowInfo) {
      currentWindow = null;
      currentWindowKey = '';
      trackingError = '';
      return;
    }

    const appName = String(windowInfo.owner?.name || '').trim() || 'Desktop / System';
    const title = String(windowInfo.title || '').trim() || 'Desktop / System';
    const appPath = String(windowInfo.owner?.path || '').trim();
    const nextKey = `${appName}\u0000${title}`;
    currentWindow = { appName, title };
    if (appPath) {
      cacheAppIcon(appName, appPath);
    }
    trackingError = '';

    if (nextKey !== currentWindowKey) {
      currentWindowKey = nextKey;
      addActivity('window', `${appName} — ${title}`);
      setTrayMenu();
    }
  } catch (error) {
    currentWindow = null;
    currentWindowKey = '';
    trackingError = `Window tracking is unavailable: ${error.message}`;
    console.error(trackingError);
  }
}

async function tick() {
  if (tickInProgress || appIsQuitting) {
    return;
  }
  tickInProgress = true;

  try {
    await updateTick();
  } finally {
    tickInProgress = false;
  }
}

async function updateTick() {
  const now = Date.now();
  const elapsedMs = Math.max(0, Math.min(5000, now - lastTickAt));
  lastTickAt = now;

  const today = localDateKey();
  if (stats.date !== today) {
    if (!rolloverStats(today)) {
      const ratesForSnapshot = { ...inputRates };
      inputRates = { key: 0, click: 0, scroll: 0 };
      sendSnapshotWithRates(ratesForSnapshot);
      return;
    }
  }

  if (!paused) {
    await pollActiveWindow();
    if (appIsQuitting) {
      return;
    }
    idle = powerMonitor.getSystemIdleTime() > IDLE_AFTER_SECONDS;

    if (!idle && currentWindow) {
      activeTimeRemainderMs += elapsedMs;
      const wholeSeconds = Math.floor(activeTimeRemainderMs / 1000);
      activeTimeRemainderMs %= 1000;
      for (let second = 0; second < wholeSeconds; second += 1) {
        recordActiveSecond(stats, currentWindow.appName, new Date().getHours());
      }
      if (wholeSeconds > 0) {
        markStatsDirty();
      }
    } else {
      activeTimeRemainderMs = 0;
    }
  } else {
    activeTimeRemainderMs = 0;
  }

  if (inputRates.key > 0) {
    addActivity('keyboard', `${inputRates.key} keystroke${inputRates.key === 1 ? '' : 's'}`);
  }
  if (inputRates.click > 0) {
    addActivity('mouse', `${inputRates.click} mouse click${inputRates.click === 1 ? '' : 's'}`);
  }
  if (inputRates.scroll > 0) {
    addActivity('scroll', `${inputRates.scroll} scroll event${inputRates.scroll === 1 ? '' : 's'}`);
  }

  const ratesForSnapshot = { ...inputRates };
  inputRates = { key: 0, click: 0, scroll: 0 };
  setTrayMenu();
  sendSnapshotWithRates(ratesForSnapshot);
}

function sendSnapshotWithRates(rates) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tracker:snapshot', {
      ...getSnapshot(),
      rates
    });
  }
}

function loadCachedAppIconsForTopApps() {
  const topApps = [...stats.apps]
    .sort((first, second) => second.seconds - first.seconds)
    .slice(0, 8);

  for (const trackedApp of topApps) {
    const cachedPath = appPathCache.get(trackedApp.name.toLocaleLowerCase());
    if (cachedPath) {
      cacheAppIcon(trackedApp.name, cachedPath.path);
    }
  }
}

async function discoverOpenTrackedAppIcons() {
  if (!openWindowsReader) {
    return;
  }

  const trackedApps = new Map(
    [...stats.apps]
      .sort((first, second) => second.seconds - first.seconds)
      .slice(0, 8)
      .map((trackedApp) => [trackedApp.name.toLocaleLowerCase(), trackedApp.name])
  );
  if (trackedApps.size === 0) {
    return;
  }

  try {
    const windows = await openWindowsReader();
    const appPaths = new Map();
    for (const windowInfo of windows) {
      const appName = String(windowInfo.owner?.name || '').trim();
      const appPath = String(windowInfo.owner?.path || '').trim();
      const appKey = appName.toLocaleLowerCase();
      if (trackedApps.has(appKey) && appPath && !appPaths.has(appKey)) {
        appPaths.set(appKey, { appName: trackedApps.get(appKey), appPath });
      }
    }

    for (const { appName, appPath } of appPaths.values()) {
      cacheAppIcon(appName, appPath);
    }
  } catch (error) {
    console.error(`Could not discover icons for open apps: ${error.message}`);
  }
}

function createWindow() {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'timespan.ico')
    : path.join(__dirname, 'assets', 'timespan.ico');
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 780,
    minHeight: 680,
    title: APP_NAME,
    icon: iconPath,
    backgroundColor: '#050607',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.removeMenu();
  mainWindow.setMenuBarVisibility(false);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url === DEVELOPER_PROFILE_URL || url === SOURCE_CODE_URL) {
      shell.openExternal(url).catch((error) => {
        console.error(`Could not open external TimeSpan link: ${error.message}`);
      });
    }
    return { action: 'deny' };
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    sendSnapshot();
  });
  mainWindow.on('close', (event) => {
    if (!appIsQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  const image = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL);
  tray = new Tray(image);
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
  setTrayMenu();
}

function quitApp() {
  appIsQuitting = true;
  app.quit();
}

ipcMain.handle('tracker:get-initial-state', () => ({
  ...getSnapshot(),
  appIcons: getCachedAppIcons()
}));
ipcMain.handle('tracker:toggle-pause', () => {
  togglePaused();
  return getSnapshot();
});
ipcMain.handle('tracker:reset-today', () => {
  resetToday();
  return getSnapshot();
});
ipcMain.handle('tracker:clear-activity', () => {
  activity = [];
  sendSnapshot();
});
ipcMain.handle('tracker:minimize-to-tray', () => {
  mainWindow?.hide();
});

function cleanupTracking() {
  appIsQuitting = true;
  if (trackingInterval !== null) {
    clearInterval(trackingInterval);
    trackingInterval = null;
  }
  if (statsSaveTimer !== null) {
    clearTimeout(statsSaveTimer);
    statsSaveTimer = null;
  }
  if (appPathSaveTimer !== null) {
    clearTimeout(appPathSaveTimer);
    appPathSaveTimer = null;
  }
  stopInputHook();
  flushStats();
  flushAppPaths();
}

app.on('before-quit', cleanupTracking);
app.on('will-quit', cleanupTracking);

app.whenReady().then(async () => {
  try {
    for (const [appName, appPath] of loadAppPaths(appPathsPath())) {
      appPathCache.set(appName.toLocaleLowerCase(), { appName, path: appPath });
    }
  } catch (error) {
    console.error(`Saved app icon paths could not be loaded: ${error.message}`);
  }

  try {
    const today = localDateKey();
    const archivedStaleStats = archiveStaleStats(statsPath(), historyPath(), today);
    stats = loadStats(statsPath(), today);
    if (archivedStaleStats) {
      markStatsDirty();
      flushStats();
    }
  } catch (error) {
    persistenceError = `Saved stats could not be loaded or archived: ${error.message}`;
    console.error(persistenceError);
    statsLoadFailed = true;
    statsWriteBlocked = true;
    stats = createEmptyStats(localDateKey());
  }

  try {
    ({ activeWindow: activeWindowReader, openWindows: openWindowsReader } =
      await import('get-windows'));
  } catch (error) {
    trackingError = `Window tracking could not start: ${error.message}`;
    console.error(trackingError);
  }

  loadCachedAppIconsForTopApps();
  Menu.setApplicationMenu(null);
  createWindow();
  createTray();
  discoverOpenTrackedAppIcons();
  startInputHook();
  trackingInterval = setInterval(() => {
    tick().catch((error) => {
      if (appIsQuitting) {
        return;
      }
      trackingError = `Tracking update failed: ${error.message}`;
      console.error(trackingError);
      sendSnapshot();
    });
  }, TICK_MS);
  await tick();
});

app.on('activate', showWindow);
app.on('window-all-closed', () => {
  // TimeSpan intentionally stays alive in the system tray.
});
