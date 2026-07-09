const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, nativeImage } = require('electron');
const path = require('path');

let mainWindow = null;
let tray = null;
let isQuitting = false;
let settings = {
  workDuration: 25,
  shortBreakDuration: 5,
  longBreakDuration: 15,
  sessionsBeforeLongBreak: 4,
  alwaysOnTop: false,
};

// ── Settings persistence via simple JSON file ──
const fs = require('fs');
const settingsPath = path.join(app.getPath('userData'), 'pomodoro-settings.json');

function loadSettings() {
  try {
    if (fs.existsSync(settingsPath)) {
      const data = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
      settings = { ...settings, ...data };
    }
  } catch (e) { /* keep defaults */ }
}

function saveSettings() {
  try {
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf-8');
  } catch (e) { /* silent */ }
}

// ── Tray icon (generate programmatically) ──
function createTrayIcon() {
  // Create a 32x32 red circle icon for the tray
  const size = 32;
  const canvas = Buffer.alloc(size * size * 4);
  const cx = size / 2, cy = size / 2, r = 13;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = x - cx, dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < r) {
        // Tomato-like red-orange gradient
        const t = dist / r;
        canvas[idx] = 255;     // R
        canvas[idx + 1] = Math.floor(70 + 40 * (1 - t)); // G
        canvas[idx + 2] = Math.floor(30 + 20 * (1 - t)); // B
        canvas[idx + 3] = 255; // A
      } else if (dist < r + 1.5) {
        // Anti-aliased edge
        const alpha = Math.max(0, Math.min(255, Math.floor((r + 1.5 - dist) / 1.5 * 255)));
        canvas[idx] = 255;
        canvas[idx + 1] = 70;
        canvas[idx + 2] = 30;
        canvas[idx + 3] = alpha;
      }
    }
  }
  return nativeImage.createFromBuffer(Buffer.from(canvas), { width: size, height: size });
}

// ── Tray setup ──
function setupTray() {
  const icon = createTrayIcon();
  tray = new Tray(icon);
  tray.setToolTip('番茄钟 - 就绪');

  updateTrayMenu(0, 'idle');

  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function updateTrayMenu(completedCount, state) {
  if (!tray) return;

  const stateLabels = {
    idle: '就绪',
    working: '工作中',
    shortBreak: '短休',
    longBreak: '长休',
    paused: '已暂停',
  };

  const label = stateLabels[state] || '就绪';
  tray.setToolTip(`番茄钟 - ${label} | 已完成 ${completedCount} 个番茄`);

  const contextMenu = Menu.buildFromTemplate([
    {
      label: `番茄钟 - ${label}`,
      enabled: false,
    },
    {
      label: `已完成: ${completedCount} 个 🍅`,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: '显示窗口',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
}

// ── Window creation ──
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 400,
    height: 560,
    minWidth: 340,
    minHeight: 480,
    resizable: true,
    frame: true,
    title: '番茄钟',
    autoHideMenuBar: true,
    backgroundColor: '#1a1a2e',
    icon: createTrayIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Minimize to tray instead of closing
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  // Apply saved always-on-top preference
  if (settings.alwaysOnTop) {
    mainWindow.setAlwaysOnTop(true);
  }
}

// ── IPC Handlers ──
function setupIPC() {
  // Settings
  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:set', (_event, newSettings) => {
    settings = { ...settings, ...newSettings };
    saveSettings();

    // Apply always-on-top immediately
    if (mainWindow && newSettings.alwaysOnTop !== undefined) {
      mainWindow.setAlwaysOnTop(newSettings.alwaysOnTop);
    }

    return settings;
  });

  // Always-on-top toggle
  ipcMain.handle('window:toggle-always-on-top', () => {
    if (mainWindow) {
      const newValue = !mainWindow.isAlwaysOnTop();
      mainWindow.setAlwaysOnTop(newValue);
      settings.alwaysOnTop = newValue;
      saveSettings();
      return newValue;
    }
    return false;
  });

  // Notifications
  ipcMain.handle('notify', (_event, title, body) => {
    if (Notification.isSupported()) {
      const notification = new Notification({ title, body, icon: createTrayIcon() });
      notification.on('click', () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      });
      notification.show();
    }
  });

  // Tray updates (called from renderer)
  ipcMain.handle('tray:update', (_event, completedCount, state) => {
    updateTrayMenu(completedCount, state);
  });
}

// ── App lifecycle ──
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    loadSettings();
    createWindow();
    setupTray();
    setupIPC();
  });

  app.on('window-all-closed', () => {
    // Don't quit on Windows — stay in tray
  });

  app.on('before-quit', () => {
    isQuitting = true;
    saveSettings();
  });

  app.on('activate', () => {
    if (mainWindow) {
      mainWindow.show();
    }
  });
}
