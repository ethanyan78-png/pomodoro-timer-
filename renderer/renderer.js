// ──────────────────────────────────────────
// 番茄钟 - Renderer Script
// ──────────────────────────────────────────

// ── Constants ──
const CIRCUMFERENCE = 2 * Math.PI * 90; // ~565.486

const STATE_LABELS = {
  idle: '就绪',
  working: '专注',
  shortBreak: '短休息',
  longBreak: '长休息',
  paused: '已暂停',
};

// ── State ──
let state = 'idle';          // idle | working | shortBreak | longBreak | paused
let prevState = null;        // state to resume to after unpause
let settings = {};
let completedToday = 0;
let totalCompleted = 0;
let currentSession = 0;      // 0-3, which work session in current cycle
let remainingSeconds = 0;
let totalSeconds = 0;
let targetEndTime = null;    // Date.now() + remainingMs — drift-proof
let timerInterval = null;
let isRunning = false;

// ── DOM Refs ──
const $timerText = document.getElementById('timerText');
const $progressRing = document.getElementById('progressRing');
const $phaseLabel = document.getElementById('phaseLabel');
const $btnStart = document.getElementById('btnStart');
const $btnPause = document.getElementById('btnPause');
const $btnReset = document.getElementById('btnReset');
const $btnAlwaysOnTop = document.getElementById('btnAlwaysOnTop');
const $btnSettings = document.getElementById('btnSettings');
const $sessionDots = document.getElementById('sessionDots');
const $sessionText = document.getElementById('sessionText');
const $completedInfo = document.getElementById('completedInfo');
const $settingsOverlay = document.getElementById('settingsOverlay');

// ── Audio (Web Audio API — no external files) ──
let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  return audioCtx;
}

function playBeep(frequency, duration, type = 'sine') {
  try {
    const ctx = getAudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + duration);
  } catch (e) { /* audio not critical */ }
}

function playWorkCompleteSound() {
  // Three ascending beeps
  playBeep(660, 0.2);
  setTimeout(() => playBeep(880, 0.2), 250);
  setTimeout(() => playBeep(1100, 0.3), 500);
}

function playBreakCompleteSound() {
  // Two lower beeps
  playBeep(440, 0.25);
  setTimeout(() => playBeep(550, 0.35), 300);
}

// ── Notifications ──
async function sendNotification(title, body) {
  try {
    await window.pomodoroAPI.notify(title, body);
  } catch (e) { /* silent */ }
}

function showToast(message) {
  let toast = document.querySelector('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toast._timeout);
  toast._timeout = setTimeout(() => toast.classList.remove('show'), 2000);
}

// ── Timer Engine ──
function updateDisplay() {
  if (!isRunning && state !== 'paused') return;

  if (targetEndTime) {
    const now = Date.now();
    const remainingMs = Math.max(0, targetEndTime - now);
    remainingSeconds = Math.ceil(remainingMs / 1000);

    if (remainingMs <= 0) {
      // Timer complete!
      onTimerComplete();
      return;
    }
  }

  renderTime();
  renderProgress();
}

function startTimer(seconds) {
  totalSeconds = seconds;
  remainingSeconds = seconds;
  targetEndTime = Date.now() + seconds * 1000;
  isRunning = true;

  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(updateDisplay, 100); // 100ms refresh for smooth ring

  updateDisplay();
}

function pauseTimer() {
  isRunning = false;
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  // Save exact remaining time
  if (targetEndTime) {
    remainingSeconds = Math.max(0, Math.ceil((targetEndTime - Date.now()) / 1000));
    targetEndTime = null;
  }
}

function resumeTimer() {
  if (remainingSeconds <= 0) return;
  totalSeconds = remainingSeconds;
  targetEndTime = Date.now() + remainingSeconds * 1000;
  isRunning = true;

  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(updateDisplay, 100);

  updateDisplay();
}

function resetTimer() {
  isRunning = false;
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  targetEndTime = null;
  remainingSeconds = 0;
  totalSeconds = 0;
}

// ── Render ──
function renderTime() {
  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  $timerText.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function renderProgress() {
  if (totalSeconds <= 0) {
    $progressRing.style.strokeDashoffset = '0';
    return;
  }
  const progress = remainingSeconds / totalSeconds;
  const offset = CIRCUMFERENCE * (1 - progress);
  $progressRing.style.strokeDashoffset = String(offset);
}

function updateUIForState(newState) {
  // Phase label
  $phaseLabel.textContent = STATE_LABELS[newState] || '';

  // Clear all state classes
  $phaseLabel.className = 'phase-label';
  $progressRing.className = 'progress-ring-fill';

  // Apply state-specific classes
  if (newState === 'working' || newState === 'paused' && prevState === 'working') {
    $phaseLabel.classList.add('working');
    $progressRing.classList.add('working');
  } else if (newState === 'shortBreak' || newState === 'paused' && prevState === 'shortBreak') {
    $phaseLabel.classList.add('shortBreak');
    $progressRing.classList.add('shortBreak');
  } else if (newState === 'longBreak' || newState === 'paused' && prevState === 'longBreak') {
    $phaseLabel.classList.add('longBreak');
    $progressRing.classList.add('longBreak');
  }

  // Buttons
  if (newState === 'idle') {
    $btnStart.disabled = false;
    $btnPause.disabled = true;
    $btnStart.textContent = '开始';
  } else if (newState === 'paused') {
    $btnStart.disabled = false;
    $btnPause.disabled = true;
    $btnStart.textContent = '继续';
  } else {
    $btnStart.disabled = true;
    $btnPause.disabled = false;
    $btnStart.textContent = '开始';
  }
}

function updateSessionDots() {
  const dots = $sessionDots.querySelectorAll('.dot');
  dots.forEach((dot, i) => {
    dot.className = 'dot';
    if (i < currentSession) {
      dot.classList.add('completed');
    } else if (i === currentSession && state === 'working') {
      dot.classList.add('active');
    }
  });
  $sessionText.textContent = `第 ${currentSession + 1} 轮`;
}

function updateCompletedInfo() {
  $completedInfo.innerHTML = `今日完成: <strong>${completedToday}</strong> 个 🍅  |  总计: ${totalCompleted}`;
}

// ── Timer Complete Handler ──
async function onTimerComplete() {
  isRunning = false;
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  targetEndTime = null;
  remainingSeconds = 0;
  renderTime();
  renderProgress();

  if (state === 'working') {
    // Work session completed!
    completedToday++;
    totalCompleted++;
    currentSession++;

    playWorkCompleteSound();
    await sendNotification('🍅 番茄完成！', `太棒了！已完成 ${completedToday} 个番茄。休息一下吧~`);

    // Update tray
    updateTray();

    // Check if we need a long break
    if (currentSession >= settings.sessionsBeforeLongBreak) {
      currentSession = 0;
      transitionTo('longBreak');
    } else {
      transitionTo('shortBreak');
    }

    updateCompletedInfo();
    updateSessionDots();
    saveStats();

    // Auto-start break
    if (settings.autoStartBreaks !== false) {
      setTimeout(() => {
        if (state === 'shortBreak' || state === 'longBreak') {
          startCurrentPhase();
        }
      }, 1500);
    }
  } else if (state === 'shortBreak' || state === 'longBreak') {
    // Break completed!
    playBreakCompleteSound();
    await sendNotification('☕ 休息结束！', '准备开始下一个番茄吧！');

    transitionTo('idle');
    updateTray();

    // Auto-start work
    if (settings.autoStartPomodoros !== false) {
      setTimeout(() => {
        if (state === 'idle') {
          startWorking();
        }
      }, 1500);
    }
  }
}

// ── State Transitions ──
function transitionTo(newState) {
  state = newState;
  updateUIForState(newState);

  if (newState === 'idle') {
    resetTimer();
    $progressRing.style.strokeDashoffset = '0';
    $timerText.textContent = formatDuration(settings.workDuration * 60);
    updateSessionDots();
    updateTray();
  }
}

function startWorking() {
  state = 'working';
  prevState = null;
  const duration = settings.workDuration * 60;
  updateUIForState('working');
  updateSessionDots();
  updateTray();
  startTimer(duration);
}

function startCurrentPhase() {
  let duration;
  if (state === 'shortBreak') {
    duration = settings.shortBreakDuration * 60;
  } else if (state === 'longBreak') {
    duration = settings.longBreakDuration * 60;
  } else {
    return;
  }
  updateUIForState(state);
  updateTray();
  startTimer(duration);
}

function formatDuration(totalSec) {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ── Tray Update ──
async function updateTray() {
  try {
    await window.pomodoroAPI.updateTray(totalCompleted, state);
  } catch (e) { /* silent */ }
}

// ── Settings Persistence ──
async function loadSettings() {
  try {
    settings = await window.pomodoroAPI.getSettings();
  } catch (e) {
    // Fallback defaults
    settings = {
      workDuration: 25,
      shortBreakDuration: 5,
      longBreakDuration: 15,
      sessionsBeforeLongBreak: 4,
      alwaysOnTop: false,
      autoStartBreaks: true,
      autoStartPomodoros: true,
    };
  }

  // Apply settings to form
  document.getElementById('setWorkDuration').value = settings.workDuration;
  document.getElementById('setShortBreak').value = settings.shortBreakDuration;
  document.getElementById('setLongBreak').value = settings.longBreakDuration;
  document.getElementById('setLongBreakInterval').value = settings.sessionsBeforeLongBreak;
  document.getElementById('setAutoStart').checked = settings.autoStartBreaks !== false;

  // Apply always-on-top button state
  if (settings.alwaysOnTop) {
    $btnAlwaysOnTop.classList.add('active');
  }

  // Update timer display for current settings
  $timerText.textContent = formatDuration(settings.workDuration * 60);
}

async function saveSettingsToMain() {
  settings.workDuration = parseInt(document.getElementById('setWorkDuration').value) || 25;
  settings.shortBreakDuration = parseInt(document.getElementById('setShortBreak').value) || 5;
  settings.longBreakDuration = parseInt(document.getElementById('setLongBreak').value) || 15;
  settings.sessionsBeforeLongBreak = parseInt(document.getElementById('setLongBreakInterval').value) || 4;
  settings.autoStartBreaks = document.getElementById('setAutoStart').checked;
  settings.autoStartPomodoros = document.getElementById('setAutoStart').checked;

  try {
    await window.pomodoroAPI.setSettings(settings);
  } catch (e) { /* silent */ }

  // Reset timer to reflect new settings
  if (state === 'idle') {
    $timerText.textContent = formatDuration(settings.workDuration * 60);
  }
  currentSession = 0;
  updateSessionDots();
}

// ── Stats Persistence (localStorage) ──
function loadStats() {
  try {
    const saved = JSON.parse(localStorage.getItem('pomodoro-stats') || '{}');
    const today = new Date().toDateString();
    if (saved.date === today) {
      completedToday = saved.completedToday || 0;
    } else {
      completedToday = 0;
    }
    totalCompleted = saved.totalCompleted || 0;
  } catch (e) {
    completedToday = 0;
    totalCompleted = 0;
  }
  updateCompletedInfo();
}

function saveStats() {
  try {
    localStorage.setItem('pomodoro-stats', JSON.stringify({
      date: new Date().toDateString(),
      completedToday,
      totalCompleted,
    }));
  } catch (e) { /* silent */ }
}

// ── Event Handlers ──
$btnStart.addEventListener('click', () => {
  // Initialize audio context on user interaction (browser autoplay policy)
  getAudioContext();

  if (state === 'idle') {
    startWorking();
  } else if (state === 'paused') {
    state = prevState || 'working';
    prevState = null;
    updateUIForState(state);
    updateTray();
    resumeTimer();
  }
});

$btnPause.addEventListener('click', () => {
  if (state === 'working' || state === 'shortBreak' || state === 'longBreak') {
    prevState = state;
    state = 'paused';
    pauseTimer();
    updateUIForState('paused');
    updateTray();
  }
});

$btnReset.addEventListener('click', () => {
  resetTimer();
  transitionTo('idle');
  $progressRing.style.strokeDashoffset = '0';
  $timerText.textContent = formatDuration(settings.workDuration * 60);
  updateTray();
});

$btnAlwaysOnTop.addEventListener('click', async () => {
  try {
    const newValue = await window.pomodoroAPI.toggleAlwaysOnTop();
    if (newValue) {
      $btnAlwaysOnTop.classList.add('active');
      showToast('窗口置顶已开启');
    } else {
      $btnAlwaysOnTop.classList.remove('active');
      showToast('窗口置顶已关闭');
    }
    settings.alwaysOnTop = newValue;
  } catch (e) { /* silent */ }
});

// ── Settings Panel ──
$btnSettings.addEventListener('click', () => {
  // Populate form with current settings
  document.getElementById('setWorkDuration').value = settings.workDuration;
  document.getElementById('setShortBreak').value = settings.shortBreakDuration;
  document.getElementById('setLongBreak').value = settings.longBreakDuration;
  document.getElementById('setLongBreakInterval').value = settings.sessionsBeforeLongBreak;
  document.getElementById('setAutoStart').checked = settings.autoStartBreaks !== false;
  $settingsOverlay.classList.remove('hidden');
});

document.getElementById('btnSaveSettings').addEventListener('click', async () => {
  await saveSettingsToMain();
  $settingsOverlay.classList.add('hidden');
  showToast('设置已保存 ✓');
});

document.getElementById('btnCloseSettings').addEventListener('click', () => {
  $settingsOverlay.classList.add('hidden');
});

// Close overlay on backdrop click
$settingsOverlay.addEventListener('click', (e) => {
  if (e.target === $settingsOverlay) {
    $settingsOverlay.classList.add('hidden');
  }
});

// ── Keyboard Shortcuts ──
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return; // Don't capture when typing in inputs

  switch (e.code) {
    case 'Space':
      e.preventDefault();
      if (state === 'idle') {
        getAudioContext();
        startWorking();
      } else if (state === 'paused') {
        $btnStart.click();
      } else {
        $btnPause.click();
      }
      break;
    case 'KeyR':
      if (!e.ctrlKey && !e.metaKey) {
        $btnReset.click();
      }
      break;
    case 'Escape':
      $settingsOverlay.classList.add('hidden');
      break;
  }
});

// ── Init ──
async function init() {
  loadStats();
  await loadSettings();
  updateUIForState('idle');
  updateSessionDots();
  updateTray();

  $timerText.textContent = formatDuration(settings.workDuration * 60);
  $progressRing.style.strokeDashoffset = '0';
}

init();

console.log('🍅 番茄钟已就绪！');
console.log('  空格键: 开始/暂停');
console.log('  R 键: 重置');
console.log('  点击 X: 最小化到系统托盘');
