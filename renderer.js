const byId = (id) => document.getElementById(id);
const filters = byId('activity-filters');
const appList = byId('apps-list');
const activityList = byId('activity-list');
const toast = byId('toast');

let latestSnapshot = null;
let selectedFilter = 'all';
let chart = null;
let toastTimer = null;
let lastActivityRenderKey = null;
let unsubscribeSnapshots = null;
let unsubscribeAppIcons = null;
const appIcons = new Map();

const hourLabels = Array.from({ length: 24 }, (_, hour) => {
  const date = new Date();
  date.setHours(hour, 0, 0, 0);
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).format(date);
});

function formatNumber(value) {
  return new Intl.NumberFormat().format(value || 0);
}

function formatDuration(seconds) {
  const totalSeconds = Math.max(0, Math.floor(seconds || 0));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m ${remainingSeconds}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${remainingSeconds}s`;
  }
  return `${remainingSeconds}s`;
}

function formatActiveTotal(seconds) {
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m active today` : `${minutes}m active today`;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2600);
}

function setupChart() {
  const context = byId('hourly-chart').getContext('2d');
  chart = new Chart(context, {
    type: 'bar',
    data: {
      labels: hourLabels,
      datasets: [
        {
          label: 'Active minutes',
          data: Array(24).fill(0),
          backgroundColor: '#B7F36B',
          hoverBackgroundColor: '#76D8F4',
          borderRadius: 5,
          borderSkipped: false,
          maxBarThickness: 25
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 350 },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#171A1D',
          borderColor: '#3A4148',
          borderWidth: 1,
          titleColor: '#F4F5F6',
          bodyColor: '#D5DBE0',
          padding: 11,
          displayColors: false,
          callbacks: {
            label: (context) => `${context.parsed.y.toFixed(1)} active minutes`
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: '#A3A9AF',
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 12,
            font: { size: 9 }
          }
        },
        y: {
          beginAtZero: true,
          border: { display: false },
          grid: { color: 'rgba(255, 255, 255, 0.09)', drawTicks: false },
          ticks: {
            color: '#A3A9AF',
            padding: 8,
            precision: 0,
            font: { size: 9 }
          }
        }
      }
    }
  });
}

function updateChart(stats) {
  const seconds = stats.hourlyActiveSeconds || Array(24).fill(0);
  const totalSeconds = seconds.reduce((sum, value) => sum + value, 0);
  chart.data.datasets[0].data = seconds.map((value) => value / 60);
  chart.update('none');
  byId('active-time-total').textContent = formatActiveTotal(totalSeconds);
}

function renderApps(stats) {
  const apps = [...(stats.apps || [])].sort((a, b) => b.seconds - a.seconds);
  const totalSeconds = apps.reduce((sum, app) => sum + app.seconds, 0);
  byId('app-count').textContent = `${apps.length} ${apps.length === 1 ? 'app' : 'apps'}`;
  appList.replaceChildren();

  if (apps.length === 0) {
    appList.append(createEmptyState(
      '◷',
      'Your app list is getting ready',
      'Use your computer for a little while and your apps will show up here.'
    ));
    return;
  }

  apps.slice(0, 8).forEach((app, index) => {
    const share = totalSeconds > 0 ? (app.seconds / totalSeconds) * 100 : 0;
    const row = document.createElement('div');
    row.className = 'app-row';

    const nameWrap = document.createElement('div');
    nameWrap.className = 'app-name-wrap';
    const rank = document.createElement('span');
    rank.className = 'app-rank';
    rank.textContent = String(index + 1).padStart(2, '0');
    const iconDataUrl = appIcons.get(app.name.toLocaleLowerCase());
    const appIcon = document.createElement(iconDataUrl ? 'img' : 'span');
    appIcon.className = iconDataUrl ? 'app-icon' : 'app-icon-fallback';
    appIcon.setAttribute('aria-hidden', 'true');
    if (iconDataUrl) {
      appIcon.src = iconDataUrl;
      appIcon.width = 34;
      appIcon.height = 34;
      appIcon.alt = '';
      appIcon.loading = 'lazy';
      appIcon.addEventListener(
        'error',
        () => {
          const fallback = createAppIconFallback(app.name);
          appIcon.replaceWith(fallback);
        },
        { once: true }
      );
    } else {
      appIcon.textContent = app.name.slice(0, 1).toLocaleUpperCase();
    }
    const name = document.createElement('span');
    name.className = 'app-name';
    name.textContent = app.name;
    name.title = app.name;
    nameWrap.append(rank, appIcon, name);

    const duration = document.createElement('span');
    duration.className = 'app-time';
    duration.textContent = formatDuration(app.seconds);

    const progress = document.createElement('progress');
    progress.className = 'app-progress';
    progress.max = 100;
    progress.value = share;
    progress.setAttribute('aria-label', `${app.name}: ${share.toFixed(1)} percent of active time`);

    const shareLabel = document.createElement('span');
    shareLabel.className = 'app-share';
    shareLabel.textContent = `${share.toFixed(1)}% of tracked app time`;
    row.append(nameWrap, duration, progress, shareLabel);
    appList.append(row);
  });
}

function createAppIconFallback(appName) {
  const fallback = document.createElement('span');
  fallback.className = 'app-icon-fallback';
  fallback.setAttribute('aria-hidden', 'true');
  fallback.textContent = appName.slice(0, 1).toLocaleUpperCase();
  return fallback;
}

function createEmptyState(iconText, heading, message) {
  const container = document.createElement('div');
  container.className = 'empty-state';
  const icon = document.createElement('span');
  icon.className = 'empty-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = iconText;
  const title = document.createElement('strong');
  title.textContent = heading;
  const body = document.createElement('span');
  body.textContent = message;
  container.append(icon, title, body);
  return container;
}

function renderActivity(items) {
  const query = byId('activity-search').value.trim().toLocaleLowerCase();
  const activityIds = items.map((item) => item.id).join('\u001f');
  const renderKey = `${activityIds}\u0000${selectedFilter}\u0000${query}`;
  if (renderKey === lastActivityRenderKey) {
    return;
  }
  lastActivityRenderKey = renderKey;

  const visibleItems = items.filter((item) => {
    const matchesFilter = selectedFilter === 'all' || item.kind === selectedFilter;
    const matchesSearch = !query || item.text.toLocaleLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });

  activityList.replaceChildren();
  if (visibleItems.length === 0) {
    const message = items.length === 0
      ? 'When you switch apps or use your keyboard, a tiny summary appears here.'
      : 'Try another filter or search word to find an event.';
    activityList.append(createEmptyState('✦', 'Nothing to show just yet', message));
    activityList.lastElementChild.classList.add('activity-empty');
    return;
  }

  visibleItems.slice(0, 100).forEach((item) => {
    const row = document.createElement('div');
    row.className = 'activity-row';

    const time = document.createElement('time');
    time.className = 'activity-time';
    const date = new Date(item.time);
    time.dateTime = date.toISOString();
    time.textContent = new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(date);

    const kind = document.createElement('span');
    kind.className = `activity-kind kind-${item.kind}`;
    kind.textContent = item.kind === 'keyboard' ? 'KEY' : item.kind.toUpperCase();

    const text = document.createElement('span');
    text.className = 'activity-text';
    text.textContent = item.text;
    text.title = item.text;
    row.append(time, kind, text);
    activityList.append(row);
  });
}

function renderSnapshot(snapshot) {
  latestSnapshot = snapshot;
  const { stats, rates, currentWindow } = snapshot;
  byId('active-app').textContent = currentWindow?.appName || 'No active window';
  byId('active-title').textContent = currentWindow?.title || 'Switch to an app to start tracking';

  byId('keystrokes-total').textContent = formatNumber(stats.totals.keystrokes);
  byId('clicks-total').textContent = formatNumber(stats.totals.clicks);
  byId('scrolls-total').textContent = formatNumber(stats.totals.scrolls);
  byId('keystrokes-rate').textContent = `${rates.key} / sec`;
  byId('clicks-rate').textContent = `${rates.click} / sec`;
  byId('scrolls-rate').textContent = `${rates.scroll} / sec`;

  const badge = byId('tracking-badge');
  let state = 'live';
  let label = 'Live tracking';
  if (snapshot.paused) {
    state = 'paused';
    label = 'Tracking paused';
  } else if (snapshot.idle) {
    state = 'idle';
    label = 'You seem away';
  } else if (snapshot.trackingError) {
    state = 'error';
    label = 'Needs attention';
  }
  badge.dataset.state = state;
  byId('tracking-label').textContent = label;

  const warning = snapshot.persistenceError || snapshot.trackingError;
  byId('save-status').textContent = warning || 'Saved on this computer';
  byId('save-status').classList.toggle('has-warning', Boolean(warning));

  const today = new Date();
  byId('today-label').textContent = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  }).format(today);

  updateChart(stats);
  renderApps(stats);
  renderActivity(snapshot.activity);
}

function setFilter(button) {
  selectedFilter = button.dataset.filter;
  for (const tab of filters.querySelectorAll('.filter-tab')) {
    const selected = tab === button;
    tab.classList.toggle('is-selected', selected);
    tab.setAttribute('aria-selected', String(selected));
  }
  if (latestSnapshot) {
    renderActivity(latestSnapshot.activity);
  }
}

byId('minimize-button').addEventListener('click', () => {
  window.trackerAPI.minimizeToTray();
});

byId('reset-button').addEventListener('click', async () => {
  const accepted = window.confirm(
    'Reset all of today’s app time and input counts? This cannot be undone.'
  );
  if (!accepted) {
    return;
  }
  renderSnapshot(await window.trackerAPI.resetToday());
  showToast('Today’s counters were reset.');
});

byId('clear-log-button').addEventListener('click', async () => {
  await window.trackerAPI.clearActivity();
  if (latestSnapshot) {
    latestSnapshot.activity = [];
    renderActivity([]);
  }
  showToast('The activity list was cleared. Your totals were not changed.');
});

filters.addEventListener('click', (event) => {
  const button = event.target.closest('.filter-tab');
  if (button) {
    setFilter(button);
  }
});

byId('activity-search').addEventListener('input', () => {
  if (latestSnapshot) {
    renderActivity(latestSnapshot.activity);
  }
});

async function start() {
  if (typeof Chart === 'undefined') {
    throw new Error('Chart.js could not be loaded from the local installation.');
  }
  setupChart();
  unsubscribeSnapshots = window.trackerAPI.onSnapshot(renderSnapshot);
  unsubscribeAppIcons = window.trackerAPI.onAppIcon((appIcon) => {
    if (!appIcon || typeof appIcon !== 'object') {
      return;
    }
    const { appName, dataUrl } = appIcon;
    if (typeof appName !== 'string' || typeof dataUrl !== 'string') {
      return;
    }
    if (dataUrl) {
      appIcons.set(appName.toLocaleLowerCase(), dataUrl);
    } else {
      appIcons.delete(appName.toLocaleLowerCase());
    }
    if (latestSnapshot) {
      renderApps(latestSnapshot.stats);
    }
  });
  const initialState = await window.trackerAPI.getInitialState();
  for (const [appName, dataUrl] of Object.entries(initialState.appIcons || {})) {
    if (dataUrl) {
      appIcons.set(appName.toLocaleLowerCase(), dataUrl);
    }
  }
  renderSnapshot(initialState);
}

window.addEventListener(
  'pagehide',
  () => {
    unsubscribeSnapshots?.();
    unsubscribeAppIcons?.();
    chart?.destroy();
    clearTimeout(toastTimer);
  },
  { once: true }
);

start().catch((error) => {
  console.error('TimeSpan dashboard failed to start:', error);
  showToast(`Dashboard could not start: ${error.message}`);
});
