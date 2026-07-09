const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pomodoroAPI', {
  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (settings) => ipcRenderer.invoke('settings:set', settings),

  // Window
  toggleAlwaysOnTop: () => ipcRenderer.invoke('window:toggle-always-on-top'),

  // Notifications
  notify: (title, body) => ipcRenderer.invoke('notify', title, body),

  // Tray
  updateTray: (completedCount, state) => ipcRenderer.invoke('tray:update', completedCount, state),
});
