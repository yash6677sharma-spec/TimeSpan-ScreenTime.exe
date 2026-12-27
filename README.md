# TimeSpan

TimeSpan is a Windows desktop app that helps you understand how you spend time
on your computer. Use it to see which apps take your time, when you are active,
and general keyboard, mouse, and scroll totals. It never saves what you type.

![TimeSpan screen-time dashboard](assets/timespan-dashboard.png)

[Download the Windows installer](https://drive.google.com/file/d/1gqGp5XR4YMm7x8jn1Sf7L91FOOraCb7F/view?usp=drive_link)

## 📌 Features

- Tracks the active app and window, and groups active time by app and hour.
- Counts keyboard presses, mouse clicks, and scrolls without recording the
  characters or keys you type.
- Shows daily totals, an hourly screen-time chart, and a most-used apps list.
- Keeps a short activity stream with filters for windows, keyboard, mouse, and
  scroll events.
- Lets you pause tracking, reset today's totals, or minimize the dashboard to
  the system tray.
- Archives finished days and starts fresh automatically at midnight.
- Loads app icons from local executables and remembers their paths locally.

## 🧰 Tech Stack

- **Electron** for the Windows desktop app, main process, and secure window.
- **HTML, CSS, and vanilla JavaScript** for the dashboard and interactions.
- **Chart.js** for the hourly screen-time chart.
- **get-windows** to find the foreground app and window title.
- **uiohook-napi** to count keyboard, mouse-click, and scroll events.
- **Electron APIs and Node.js file system** for the system tray, local
  statistics files, app icons, and secure communication between the app and
  dashboard.
- **electron-builder with NSIS** to create the Windows installer.

## 🧩 How It Works

1. Electron starts the dashboard window and a TimeSpan icon in the system tray.
2. The main process checks which app is in front about once per second and
   adds active time to that app and hour.
3. The input hook counts key presses, clicks, and scrolls. It does not collect
   the text or key identities.
4. A small preload script passes only approved tracker data and actions between
   the main process and the dashboard.
5. The dashboard updates the totals, app list, activity stream, and hourly
   chart.
6. TimeSpan saves statistics on this computer about every 12 seconds. Saves
   are written safely, and older days are archived.

## 🔒 Privacy

- Tracking data stays in Electron's local `userData` folder; daily history is
  archived on this computer. TimeSpan does not send tracking data to a server.
- The app reads the active window's name and title to identify which app is in
  use. Window titles may contain private information.
- Input totals are stored, but typed characters and specific keys are not.
- The activity stream exists only in memory and is cleared when the app closes.
- App icon images are loaded locally and are not downloaded or saved.
- The **Yash** and **Source Code** links open GitHub only when clicked.

## ▶️ Run from Source

Install Node.js and npm, then run these commands from the project folder:

```powershell
npm install
npm run rebuild:native
npm start
```

`npm start` launches TimeSpan separately, so you can close PowerShell while the
app continues running in the tray. Closing the dashboard hides it; choose
**Open Dashboard** from the tray to show it again.

## 📦 Build a Windows Installer

Quit TimeSpan from the tray before rebuilding; a running app can keep its
native input module locked.

```powershell
npm install
npm run rebuild:native
npm run package:win
```

The installer is created at `release/TimeSpan-Setup-1.0.0.exe` and adds Start
Menu and desktop shortcuts. It is not code-signed, so Windows may show a
publisher warning. If the native module cannot compile, install Visual Studio
Build Tools with the **Desktop development with C++** workload and run the
rebuild command again.

## 🗂 Project Files

- `main.js` starts Electron, tracks the active app and input counts, and saves
  statistics.
- `preload.js` provides the dashboard with a small, guarded set of app
  commands and updates.
- `index.html` defines the dashboard structure; `style.css` controls its
  appearance.
- `renderer.js` updates the dashboard and chart.
- `stats-store.js` validates and saves today's statistics and daily history.
