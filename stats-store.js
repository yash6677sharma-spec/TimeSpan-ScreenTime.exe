const fs = require('node:fs');
const path = require('node:path');

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function createEmptyStats(date = localDateKey()) {
  return {
    date,
    apps: [],
    hourlyActiveSeconds: Array(24).fill(0),
    totals: {
      keystrokes: 0,
      clicks: 0,
      scrolls: 0
    }
  };
}

function isValidStats(value) {
  return Boolean(
    value &&
      typeof value === 'object' &&
      /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
      Array.isArray(value.apps) &&
      value.apps.every(
        (app) =>
          app &&
          typeof app.name === 'string' &&
          app.name.length > 0 &&
          Number.isFinite(app.seconds) &&
          app.seconds >= 0
      ) &&
      Array.isArray(value.hourlyActiveSeconds) &&
      value.hourlyActiveSeconds.length === 24 &&
      value.hourlyActiveSeconds.every(
        (seconds) => Number.isFinite(seconds) && seconds >= 0
      ) &&
      value.totals &&
      ['keystrokes', 'clicks', 'scrolls'].every(
        (key) => Number.isSafeInteger(value.totals[key]) && value.totals[key] >= 0
      )
  );
}

function loadStats(filePath, today = localDateKey()) {
  if (!fs.existsSync(filePath)) {
    return createEmptyStats(today);
  }

  const loaded = readStats(filePath);
  return loaded.date === today ? loaded : createEmptyStats(today);
}

function readStats(filePath) {
  const loaded = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!isValidStats(loaded)) {
    throw new Error('The saved stats file has an unsupported or invalid format.');
  }

  return loaded;
}

function saveStats(filePath, stats) {
  const temporaryPath = `${filePath}.tmp`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(temporaryPath, `${JSON.stringify(stats, null, 2)}\n`, 'utf8');
  fs.renameSync(temporaryPath, filePath);
}

function archiveStats(stats, archiveDirectory) {
  const archivePath = path.join(archiveDirectory, `${stats.date}.json`);
  saveStats(archivePath, stats);
  return archivePath;
}

function archiveStaleStats(filePath, archiveDirectory, today = localDateKey()) {
  if (!fs.existsSync(filePath)) {
    return false;
  }

  const saved = readStats(filePath);
  if (saved.date === today) {
    return false;
  }

  archiveStats(saved, archiveDirectory);
  return true;
}

function recordActiveSecond(stats, appName, hour) {
  const name = String(appName || 'Unknown app').trim() || 'Unknown app';
  const existing = stats.apps.find(
    (app) => app.name.toLocaleLowerCase() === name.toLocaleLowerCase()
  );

  if (existing) {
    existing.seconds += 1;
  } else {
    stats.apps.push({ name, seconds: 1 });
  }

  stats.hourlyActiveSeconds[hour] += 1;
}

function recordInput(stats, kind, count = 1) {
  const keys = {
    key: 'keystrokes',
    click: 'clicks',
    scroll: 'scrolls'
  };
  const totalKey = keys[kind];

  if (!totalKey || !Number.isSafeInteger(count) || count < 1) {
    return;
  }

  stats.totals[totalKey] += count;
}

module.exports = {
  createEmptyStats,
  isValidStats,
  archiveStats,
  archiveStaleStats,
  loadStats,
  localDateKey,
  recordActiveSecond,
  recordInput,
  saveStats
};
