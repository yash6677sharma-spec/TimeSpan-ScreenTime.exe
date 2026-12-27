# TimeSpan

TimeSpan is a small Windows desktop dashboard that helps you see how you spend
time on your computer. It keeps its statistics on your computer and shows them
in a dark dashboard.

![TimeSpan dashboard screenshot](assets/timespan-dashboard.png)

## Download

[Download the Windows installer from Google Drive](https://drive.google.com/file/d/14lP0_kWNkq_wDwv3wE2F1SIYPCbQSQ_Q/view?usp=drive_link)

## Privacy in plain words

- TimeSpan counts key presses, mouse clicks, and scrolls. It never saves which
  letters or keys you pressed.
- It reads the name and title of the window in front of you so it can show the
  app you are using. Window titles can contain private words, so be mindful of
  that when sharing a screenshot.
- Daily totals are saved in Electron's local `userData` folder in `stats.json`.
  Past days are archived as `history/YYYY-MM-DD.json`. The activity list is
  only kept in memory and disappears when the app closes.
- Nothing is sent to a server. The chart library is installed with the app and
  runs locally.
- The app pauses its screen-time counter after two minutes without computer
  input. You can also pause it from the dashboard or tray menu.
- App icons are read from local app executables. TimeSpan saves executable
  paths for its most-used apps in `app-paths.json` so it can restore their icons
  next time; icon images are not downloaded or saved. At startup, it checks
  currently open tracked apps. Other apps get their icon the next time they
  become active.

## Start the app

You need Node.js and npm. In PowerShell, from this folder, run:

```powershell
npm install
npm run rebuild:native
npm start
```

`npm start` launches TimeSpan separately from PowerShell. After it says it has
launched, you can close the terminal and the app will keep running in the tray.

## Build a Windows installer

To make an installer for another Windows computer, run:

```powershell
npm install
npm run rebuild:native
npm run package:win
```

Quit TimeSpan from the tray before rebuilding. Closing its window only hides
the app, and a running instance can keep the native module locked.

The installer is written to `release/TimeSpan-Setup-1.0.0.exe`. It creates
Start Menu and desktop shortcuts, so the person installing it does not need
Node.js, npm, or PowerShell to open TimeSpan. The installer is not code-signed,
so Windows may display a publisher warning.

`uiohook-napi` contains a small native part. The rebuild command prepares it for
the exact Electron version installed here. If Windows says it cannot compile
the native part, install the Visual Studio Build Tools with the **Desktop
development with C++** workload, then run the rebuild command again.

## The pieces (kid-friendly tour)

- `package.json` is the shopping list: it tells npm which building blocks to
  download.
- `main.js` is the app's backstage manager. It checks the active window, counts
  input events, saves the totals, and runs the tray icon.
- `preload.js` is a tiny, guarded doorway between the backstage manager and the
  dashboard. The dashboard does not get permission to control the whole
  computer.
- `index.html` is the dashboard's page structure: headings, cards, chart, and
  activity list.
- `style.css` paints that page with the dark theme and makes it fit smaller
  windows.
- `renderer.js` updates the numbers, chart, app ranking, and filters.
- `stats-store.js` is the little notebook for today's totals and checks that a
  saved notebook still has the right shape.

## Using TimeSpan

Closing the dashboard hides it in the Windows system tray; it does not quit.
Choose **Open Dashboard** to bring it back. Use **Pause Tracking** in the tray
menu or the **Reset today** button in the dashboard when you want to stop or
clear the counters. **Clear log** clears only the on-screen activity list; it
does not clear your totals.

The hourly chart keeps seconds in its local data and displays those seconds as
minutes, so short sessions are not rounded away. Changed totals are saved about
every 12 seconds and flushed immediately when you reset or quit. Each save
stages `stats.json.tmp` and renames it into place.

At midnight, TimeSpan archives the finished day's totals and starts a clean
`stats.json` for the new day. If TimeSpan was closed overnight, it archives the
older saved day when it next starts.
