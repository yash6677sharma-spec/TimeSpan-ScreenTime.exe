const fs = require('node:fs');
const path = require('node:path');

function isValidAppPaths(value) {
  return Boolean(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.entries(value).every(
        ([name, executablePath]) =>
          name.trim().length > 0 &&
          typeof executablePath === 'string' &&
          path.isAbsolute(executablePath)
      )
  );
}

function loadAppPaths(filePath) {
  if (!fs.existsSync(filePath)) {
    return new Map();
  }

  const appPaths = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!isValidAppPaths(appPaths)) {
    throw new Error('The saved app icon paths file has an unsupported or invalid format.');
  }

  return new Map(Object.entries(appPaths));
}

function saveAppPaths(filePath, appPaths) {
  const serializedPaths = Object.fromEntries(appPaths);
  if (!isValidAppPaths(serializedPaths)) {
    throw new Error('App icon paths must map non-empty app names to absolute paths.');
  }

  const temporaryPath = `${filePath}.tmp`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(temporaryPath, `${JSON.stringify(serializedPaths, null, 2)}\n`, 'utf8');
  fs.renameSync(temporaryPath, filePath);
}

module.exports = {
  isValidAppPaths,
  loadAppPaths,
  saveAppPaths
};
