const { spawn } = require('node:child_process');
const electronPath = require('electron');

const electronProcess = spawn(electronPath, ['.'], {
  cwd: __dirname,
  detached: true,
  stdio: 'ignore',
  windowsHide: true
});

electronProcess.once('error', (error) => {
  console.error(`TimeSpan could not be launched: ${error.message}`);
  process.exitCode = 1;
});

electronProcess.once('spawn', () => {
  electronProcess.unref();
  console.log('TimeSpan launched. You can close PowerShell.');
});
