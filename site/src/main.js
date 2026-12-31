import { APP, OBSTACLES_PER_POINT } from './config.js';
import {
  CAR_CONVOY,
  PLAYER_RADIUS,
  PLAYER_X,
  addObstacleToQueue,
  createRound,
  restoreRound,
  serializeRound,
  setHold,
  stepRound,
} from './wave-core.js';
import { Renderer } from './renderer.js';
import { Sfx } from './audio.js';
import {
  publishDisplayState,
  publishObstacleResult,
  subscribeObstacleRequests,
} from './display-sync.js';
import {
  clearActive,
  hasSettings,
  loadActive,
  loadBest,
  loadSettings,
  saveActive,
  saveBest,
  saveSettings,
} from './storage.js';

const MAX_RESUME_AGE = 12 * 60 * 60 * 1000;
const HOLD_KEYS = ['Space', 'ArrowUp', 'KeyW'];
const OBSTACLE_NAMES = {
  slowcar: '慢车占道',
  cones: '施工路锥',
  roadwork: '施工围挡',
  gantry: '限高架',
  overpass: '高架桥底',
};
const byId = (id) => document.getElementById(id);

const els = {
  app: byId('app'),
  canvas: byId('scene'),
  lobby: byId('lobby'),
  hud: byId('hud'),
  holdHint: byId('holdHint'),
  scoreValue: byId('scoreValue'),
  stageLabel: byId('stageLabel'),
  pips: byId('pips'),
  progressText: byId('progressText'),
  pauseBtn: byId('pauseBtn'),
  fullscreenHudBtn: byId('fullscreenHudBtn'),
  startBtn: byId('startBtn'),
  bestLine: byId('bestLine'),
  resumeBanner: byId('resumeBanner'),
  resumeMeta: byId('resumeMeta'),
  fullscreenLobbyBtn: byId('fullscreenLobbyBtn'),
  settingsLobbyBtn: byId('settingsLobbyBtn'),
  countdown: byId('countdown'),
  countdownKicker: byId('countdownKicker'),
  countdownNum: byId('countdownNum'),
  countdownSub: byId('countdownSub'),
  pauseOverlay: byId('pauseOverlay'),
  pauseKicker: byId('pauseKicker'),
  pauseMeta: byId('pauseMeta'),
  resumeBtn: byId('resumeBtn'),
  restartBtn: byId('restartBtn'),
  endRoundBtn: byId('endRoundBtn'),
  settingsPauseBtn: byId('settingsPauseBtn'),
  settingsOverlay: byId('settingsOverlay'),
  settingsCloseBtn: byId('settingsCloseBtn'),
  settingsDoneBtn: byId('settingsDoneBtn'),
  creatorName: byId('creatorName'),
  creatorMeta: byId('creatorMeta'),
  soundToggle: byId('soundToggle'),
  calmToggle: byId('calmToggle'),
  gamepadStatus: byId('gamepadStatus'),
  gamepadChip: byId('gamepadChip'),
  fullscreenSettingsBtn: byId('fullscreenSettingsBtn'),
  resultOverlay: byId('resultOverlay'),
  resultTitle: byId('resultTitle'),
  resultScore: byId('resultScore'),
  resultSub: byId('resultSub'),
  resultBest: byId('resultBest'),
  resultRecord: byId('resultRecord'),
  againBtn: byId('againBtn'),
  resultHomeBtn: byId('resultHomeBtn'),
  rotateNotice: byId('rotateNotice'),
  toast: byId('toast'),
};
els.pipItems = Array.from(els.pips.querySelectorAll('.pip'));

const app = {
  ui: 'lobby',
  round: null,
  pauseReason: null,
  pauseContext: null,
  pauseBeforeOrientation: null,
  settings: { sound: true, calm: false },
  best: { score: 0, runs: 0 },
  countdown: 0,
  countdownKind: null,
  lastCount: null,
  settingsOpen: false,
  settingsReturnFocus: null,
  holdPointers: new Set(),
  keys: new Set(),
  gamepadHold: false,
  gamepadButtons: { a: false, b: false, start: false },
  padSignature: null,
  trail: [],
  lastScroll: 0,
  lastFrame: 0,
  saveClock: 0,
  hudCache: {},
  resizeScheduled: false,
  toastTimer: null,
  perf: {
    windowTime: 0,
    frames: 0,
    quality: 1,
    ignoreUntil: 0,
  },
};

const renderer = new Renderer(els.canvas);
const sfx = new Sfx();

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function isPortrait() {
  return window.innerWidth <= window.innerHeight;
}

function toast(message, duration = 3200) {
  window.clearTimeout(app.toastTimer);
  els.toast.textContent = message;
  els.toast.hidden = false;
  app.toastTimer = window.setTimeout(() => {
    els.toast.hidden = true;
  }, duration);
}

function updateBestLine() {
  if (app.best.score > 0) {
    els.bestLine.textContent = `本机最佳：${app.best.score} 关 ｜ 已试炼 ${app.best.runs} 次`;
  } else if (app.best.runs > 0) {
    els.bestLine.textContent = `本机最佳：还没有过关 ｜ 已试炼 ${app.best.runs} 次`;
  } else {
    els.bestLine.textContent = '本机最佳：还没有记录';
  }
}

function updateHud(force = false) {
  const round = app.round;
  if (!round) return;
  if (force) app.hudCache = {};
  const cache = app.hudCache;
  if (cache.score !== round.score) {
    cache.score = round.score;
    els.scoreValue.textContent = String(round.score);
  }
  if (cache.stage !== round.stage) {
    cache.stage = round.stage;
    els.stageLabel.textContent = `第 ${round.stage} 关`;
  }
  if (cache.progress !== round.stageProgress) {
    cache.progress = round.stageProgress;
    els.progressText.textContent = `本关障碍 ${round.stageProgress} / ${OBSTACLES_PER_POINT}`;
    els.pipItems.forEach((pip, index) => {
      pip.classList.toggle('is-lit', index < round.stageProgress);
    });
  }
}

function syncUi() {
  const { ui, round } = app;
  els.app.dataset.ui = ui;
  els.lobby.hidden = ui !== 'lobby';
  els.hud.hidden = !round || !['countdown', 'playing', 'paused', 'resuming'].includes(ui);
  els.holdHint.hidden = !round || !['countdown', 'playing', 'resuming'].includes(ui);
  els.pauseOverlay.hidden = !(
    ui === 'paused' &&
    (app.pauseReason === 'manual' || app.pauseReason === 'restore')
  );
  els.settingsOverlay.hidden = !app.settingsOpen;
  els.resultOverlay.hidden = ui !== 'ended';
  els.countdown.hidden = !(ui === 'countdown' || ui === 'resuming');
  els.rotateNotice.hidden = !isPortrait();
  els.pauseBtn.disabled = ui !== 'playing';
}

function getResumeCandidate() {
  let saved = null;
  try {
    saved = loadActive();
  } catch {
    return null;
  }
  if (!saved) return null;
  const age = Date.now() - saved.savedAt;
  if (age < 0 || age > MAX_RESUME_AGE) {
    clearActive();
    return null;
  }
  const state = restoreRound(saved.state);
  if (!state) {
    clearActive();
    return null;
  }
  return { state, savedAt: saved.savedAt };
}

function updateResumeBanner() {
  const candidate = getResumeCandidate();
  if (!candidate) {
    els.resumeBanner.hidden = true;
    return;
  }
  const s = candidate.state;
  els.resumeMeta.textContent = `已过关 ${s.score} 关 · 第 ${s.stage} 关 · 本关障碍 ${s.stageProgress} / ${OBSTACLES_PER_POINT}`;
  els.resumeBanner.hidden = false;
}

function updateSettingsUi() {
  els.soundToggle.checked = app.settings.sound !== false;
  els.calmToggle.checked = app.settings.calm === true;
  sfx.setEnabled(app.settings.sound !== false);
}

function saveActiveNow() {
  if (!app.round || app.round.phase !== 'playing') return;
  if (!['countdown', 'playing', 'resuming', 'paused'].includes(app.ui)) return;
  try {
    saveActive({ savedAt: Date.now(), state: serializeRound(app.round) });
  } catch {
    // Storage is optional; the game keeps working without it.
  }
}

function publishDisplay(statusOverride = null) {
  const round = app.round;
  if (!round) return false;
  let status = statusOverride;
  if (!status) {
    if (app.ui === 'playing') status = 'playing';
    else if (app.ui === 'paused') status = 'paused';
    else if (app.ui === 'ended') status = 'ended';
    else if (app.ui === 'countdown' || app.ui === 'resuming') status = 'countdown';
    else status = 'idle';
  }
  return publishDisplayState({
    status,
    obstaclesCleared: round.obstaclesCleared,
    score: round.score,
    stage: round.stage,
    stageProgress: round.stageProgress,
  });
}

const handledRemoteIds = new Set();

function handleRemoteObstacle(request) {
  if (!request || handledRemoteIds.has(request.id)) return;
  handledRemoteIds.add(request.id);
  let result;
  try {
    const active =
      app.round &&
      app.round.phase === 'playing' &&
      ['countdown', 'resuming', 'playing', 'paused'].includes(app.ui);
    result = active
      ? addObstacleToQueue(app.round, request.obstacleType)
      : { ok: false, reason: 'inactive' };
  } catch {
    result = { ok: false, reason: 'unavailable' };
  }
  publishObstacleResult({
    id: request.id,
    obstacleType: request.obstacleType,
    ok: result.ok,
    reason: result.reason ?? null,
  });
  if (result.ok) {
    toast(`对手投放：${OBSTACLE_NAMES[request.obstacleType] || '障碍'}`, 1800);
    saveActiveNow();
  }
}

function effectiveHold() {
  return app.holdPointers.size > 0 || app.keys.size > 0 || app.gamepadHold;
}

function syncHold() {
  if (!app.round) return;
  if (!['countdown', 'resuming', 'playing'].includes(app.ui)) {
    setHold(app.round, false);
    return;
  }
  setHold(app.round, effectiveHold());
}

function releaseHoldInputs() {
  for (const pointerId of app.holdPointers) {
    try {
      if (els.canvas.hasPointerCapture?.(pointerId)) {
        els.canvas.releasePointerCapture(pointerId);
      }
    } catch {
      // The pointer may already be gone.
    }
  }
  app.holdPointers.clear();
  app.keys.clear();
  app.gamepadHold = false;
  if (app.round) setHold(app.round, false);
}

function setActionLabels(active) {
  for (const button of [
    els.fullscreenLobbyBtn,
    els.fullscreenHudBtn,
    els.fullscreenSettingsBtn,
  ]) {
    if (!button) continue;
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', active ? '退出全屏' : '进入全屏');
    const label = button.querySelector('.btn-label');
    if (label) {
      if (button === els.fullscreenSettingsBtn) {
        label.textContent = active ? '退出全屏' : '进入全屏';
      } else {
        label.textContent = active ? '退出全屏' : '全屏';
      }
    }
  }
}

function focusCanvas() {
  try {
    els.canvas.focus({ preventScroll: true });
  } catch {
    // Canvas focus is a convenience for keyboard control.
  }
}

function beginCountdown(kind = 'start') {
  app.ui = kind === 'resume' ? 'resuming' : 'countdown';
  app.countdownKind = kind;
  app.countdown = 3;
  app.lastCount = null;
  els.countdownKicker.textContent = kind === 'resume' ? '继续破浪' : '准备破浪';
  els.countdownNum.textContent = '3';
  els.countdownNum.classList.remove('pop');
  els.countdownSub.textContent = '按住上升 · 松开下降';
  syncUi();
  syncHold();
  sfx.resume();
  focusCanvas();
  publishDisplay('countdown');
}

function replayCountPop() {
  els.countdownNum.classList.remove('pop');
  void els.countdownNum.offsetWidth;
  els.countdownNum.classList.add('pop');
}

function updateCountdown(dt) {
  if (app.ui !== 'countdown' && app.ui !== 'resuming') return;
  app.countdown -= dt;
  const shown = Math.max(1, Math.ceil(app.countdown));
  if (shown !== app.lastCount) {
    app.lastCount = shown;
    els.countdownNum.textContent = String(shown);
    replayCountPop();
    sfx.tick();
  }
  if (app.countdown <= 0) {
    app.ui = 'playing';
    app.countdownKind = null;
    app.lastCount = null;
    app.pauseReason = null;
    app.pauseContext = null;
    app.saveClock = 0;
    els.countdownNum.classList.remove('pop');
    syncHold();
    syncUi();
    sfx.resume();
    sfx.start();
    updateHud(true);
    focusCanvas();
    if (isPortrait()) handleOrientationChange();
    publishDisplay('playing');
  }
}

function preparePauseOverlay() {
  const round = app.round;
  if (!round) return;
  const restoring = app.pauseReason === 'restore';
  els.pauseKicker.textContent = restoring ? '上一局已恢复' : '试炼暂停中';
  els.resumeBtn.textContent = restoring ? '继续这一局' : '继续试炼';
  els.pauseMeta.textContent = `已过关 ${round.score} 关 · 第 ${round.stage} 关 · 本关障碍 ${round.stageProgress} / ${OBSTACLES_PER_POINT}`;
}

function pauseFor(reason) {
  if (!app.round || !['playing', 'countdown', 'resuming'].includes(app.ui)) return;
  app.pauseContext = app.ui;
  app.ui = 'paused';
  app.pauseReason = reason;
  releaseHoldInputs();
  if (reason === 'manual' || reason === 'restore') preparePauseOverlay();
  saveActiveNow();
  sfx.suspend();
  syncUi();
  publishDisplay('paused');
  if (reason === 'manual') {
    window.requestAnimationFrame(() => {
      if (app.ui === 'paused' && app.pauseReason === 'manual') {
        els.resumeBtn.focus({ preventScroll: true });
      }
    });
  }
}

function autoResumeFromPause() {
  if (!app.round || app.round.phase !== 'playing') return;
  const context = app.pauseContext || 'playing';
  let kind = 'resume';
  if (context === 'countdown') kind = app.countdownKind || 'start';
  app.pauseReason = null;
  app.pauseContext = null;
  sfx.unlock();
  beginCountdown(kind);
}

function resumeFromPause() {
  if (app.ui !== 'paused' || !app.round) return;
  if (app.pauseReason !== 'manual' && app.pauseReason !== 'restore') return;
  app.pauseReason = null;
  app.pauseContext = null;
  sfx.unlock();
  beginCountdown('resume');
}

function handleOrientationChange() {
  const portrait = isPortrait();
  if (portrait) {
    if (['playing', 'countdown', 'resuming'].includes(app.ui)) {
      pauseFor('orientation');
    } else if (
      app.ui === 'paused' &&
      (app.pauseReason === 'manual' || app.pauseReason === 'restore')
    ) {
      app.pauseBeforeOrientation = app.pauseReason;
      app.pauseReason = 'orientation';
      app.pauseContext = 'modal';
      syncUi();
    }
  } else if (app.ui === 'paused' && app.pauseReason === 'orientation') {
    if (app.pauseContext === 'modal') {
      app.pauseReason = app.pauseBeforeOrientation || 'manual';
      app.pauseContext = null;
      app.pauseBeforeOrientation = null;
      syncUi();
    } else {
      autoResumeFromPause();
    }
  } else {
    syncUi();
  }
}

function startRound() {
  sfx.unlock();
  app.settingsOpen = false;
  clearActive();
  releaseHoldInputs();
  app.round = createRound({ startY: 0.44 });
  app.pauseReason = null;
  app.pauseContext = null;
  app.pauseBeforeOrientation = null;
  app.saveClock = 0;
  app.hudCache = {};
  app.trail = [{ nx: PLAYER_X, ny: app.round.y }];
  app.lastScroll = app.round.scroll;
  updateHud(true);
  els.resumeBanner.hidden = true;
  beginCountdown('start');
  saveActiveNow();
}

function finishRound() {
  if (!app.round || app.ui === 'ended') return;
  const round = app.round;
  app.ui = 'ended';
  app.pauseReason = null;
  app.pauseContext = null;
  app.settingsOpen = false;
  releaseHoldInputs();
  clearActive();

  const newRecord = round.score > app.best.score;
  if (newRecord) app.best.score = round.score;
  app.best.runs += 1;
  saveBest(app.best);
  updateBestLine();

  els.resultTitle.textContent =
    round.score > 0 ? '理想同学破浪成功！' : '理想同学，再来一次';
  els.resultScore.textContent = String(round.score);
  const reasonText =
    round.deathReason === 'gate' ? '撞上了障碍' : '结束了本局';
  if (round.score === 0) {
    els.resultSub.textContent =
      round.deathReason === 'gate'
        ? '理想同学在第一关撞上了障碍，再来一次。'
        : '理想同学在第一关结束了本局，再来一次。';
  } else {
    els.resultSub.textContent = `第 ${round.stage} 关${reasonText}，理想同学已完整通过 ${round.score} 关。`;
  }
  els.resultBest.textContent = `${app.best.score} 关`;
  els.resultRecord.hidden = !(newRecord && round.score > 0);
  syncUi();
  publishDisplay('ended');
  window.requestAnimationFrame(() => {
    if (app.ui === 'ended') els.againBtn.focus({ preventScroll: true });
  });
}

function goHome() {
  publishDisplay('idle');
  clearActive();
  releaseHoldInputs();
  app.round = null;
  app.ui = 'lobby';
  app.pauseReason = null;
  app.pauseContext = null;
  app.pauseBeforeOrientation = null;
  app.settingsOpen = false;
  app.hudCache = {};
  app.trail = [];
  updateBestLine();
  updateResumeBanner();
  syncUi();
  window.requestAnimationFrame(() => {
    if (app.ui === 'lobby' && !isPortrait()) els.startBtn.focus({ preventScroll: true });
  });
}

function resumeSavedRound() {
  const candidate = getResumeCandidate();
  if (!candidate) {
    updateResumeBanner();
    toast('上一局已经找不到了，开一局新的吧。');
    return;
  }
  sfx.unlock();
  releaseHoldInputs();
  app.round = candidate.state;
  app.ui = 'paused';
  app.pauseReason = 'restore';
  app.pauseContext = null;
  app.hudCache = {};
  app.settingsOpen = false;
  app.trail = [{ nx: PLAYER_X, ny: app.round.y }];
  app.lastScroll = app.round.scroll;
  preparePauseOverlay();
  updateHud(true);
  syncUi();
  publishDisplay('paused');
  window.requestAnimationFrame(() => {
    if (app.ui === 'paused') els.resumeBtn.focus({ preventScroll: true });
  });
}

function restartCurrentRound() {
  startRound();
}

function endCurrentRound() {
  goHome();
  toast('本局已结束，下一局再破浪。', 2200);
}

function openSettings() {
  if (app.settingsOpen) return;
  app.settingsOpen = true;
  app.settingsReturnFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  updateSettingsUi();
  syncUi();
  window.requestAnimationFrame(() => {
    els.settingsCloseBtn.focus({ preventScroll: true });
  });
}

function closeSettings() {
  if (!app.settingsOpen) return;
  app.settingsOpen = false;
  syncUi();
  const fallback =
    app.ui === 'lobby'
      ? els.settingsLobbyBtn
      : app.ui === 'paused'
        ? els.settingsPauseBtn
        : els.againBtn;
  const target =
    app.settingsReturnFocus && app.settingsReturnFocus.offsetParent !== null
      ? app.settingsReturnFocus
      : fallback;
  app.settingsReturnFocus = null;
  window.requestAnimationFrame(() => {
    target?.focus?.({ preventScroll: true });
  });
}

function toggleSound() {
  app.settings.sound = els.soundToggle.checked;
  sfx.setEnabled(app.settings.sound);
  if (app.settings.sound) {
    sfx.unlock();
    sfx.ui();
  }
  saveSettings(app.settings);
}

function toggleCalm() {
  app.settings.calm = els.calmToggle.checked;
  saveSettings(app.settings);
  sfx.ui();
}

function getFullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

async function toggleFullscreen() {
  const current = getFullscreenElement();
  const root = document.documentElement;
  if (current) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (!exit) {
      toast('当前浏览器不支持退出全屏。');
      return;
    }
    try {
      await exit.call(document);
    } catch {
      toast('退出全屏没有成功，可以再试一次或按返回键退出。');
    }
    return;
  }
  const request = root.requestFullscreen || root.webkitRequestFullscreen;
  if (!request) {
    toast('当前浏览器不支持全屏，直接横屏即可正常游玩。');
    return;
  }
  try {
    await request.call(root, { navigationUI: 'hide' });
  } catch {
    toast('全屏没有开启，可能被浏览器限制；当前画面仍可正常游玩。');
  }
}

function onPointerDown(event) {
  if (!app.round || !['countdown', 'playing', 'resuming'].includes(app.ui)) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  app.holdPointers.add(event.pointerId);
  sfx.unlock();
  try {
    els.canvas.setPointerCapture(event.pointerId);
  } catch {
    // Pointer capture is optional.
  }
  syncHold();
  event.preventDefault();
}

function onPointerEnd(event) {
  if (!app.holdPointers.has(event.pointerId)) return;
  app.holdPointers.delete(event.pointerId);
  syncHold();
}

function onKeyDown(event) {
  if (event.key === 'Escape') {
    if (app.settingsOpen) {
      event.preventDefault();
      closeSettings();
      return;
    }
    if (
      app.ui === 'paused' &&
      (app.pauseReason === 'manual' || app.pauseReason === 'restore')
    ) {
      event.preventDefault();
      resumeFromPause();
      return;
    }
  }
  if (!HOLD_KEYS.includes(event.code)) return;
  if (!['countdown', 'playing', 'resuming'].includes(app.ui)) return;
  if (
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLSelectElement ||
    event.target instanceof HTMLTextAreaElement
  ) {
    return;
  }
  app.keys.add(event.code);
  syncHold();
  event.preventDefault();
}

function onKeyUp(event) {
  if (!app.keys.has(event.code)) return;
  app.keys.delete(event.code);
  syncHold();
}

function readGamepads() {
  if (typeof navigator.getGamepads !== 'function') {
    return { supported: false, pads: [] };
  }
  try {
    return {
      supported: true,
      pads: Array.from(navigator.getGamepads()).filter((pad) => pad && pad.connected),
    };
  } catch {
    return { supported: false, pads: [] };
  }
}

function updateGamepadStatus(standardCount, unknownCount, supported) {
  let text;
  let chip;
  if (!supported) {
    text = '当前浏览器未开放手柄信息 · 触屏可正常游玩';
    chip = '仅触屏';
  } else if (standardCount > 0) {
    text = `已连接 ${standardCount} 个标准手柄 · 按住 A / RT 或左摇杆向上，按 Start 开始或暂停`;
    chip = '已连接';
  } else if (unknownCount > 0) {
    text = '检测到未识别的手柄 · 请改用触屏，或连接标准映射蓝牙手柄';
    chip = '未识别';
  } else {
    text = '支持标准映射蓝牙手柄 · 触屏随时可玩';
    chip = '触屏优先';
  }
  els.gamepadStatus.textContent = text;
  els.gamepadChip.textContent = chip;
}

function pollGamepads() {
  const { supported, pads } = readGamepads();
  const standard = pads
    .filter((pad) => pad.mapping === 'standard')
    .sort((a, b) => a.index - b.index);
  const unknown = pads.filter((pad) => pad.mapping !== 'standard');
  const signature = `${supported}|${standard.length}|${unknown.length}`;
  if (signature !== app.padSignature) {
    app.padSignature = signature;
    updateGamepadStatus(standard.length, unknown.length, supported);
  }
  let ascend = false;
  let aDown = false;
  let bDown = false;
  let startDown = false;
  const pad = standard[0];
  if (pad) {
    const buttonPressed = (index) => pad.buttons?.[index]?.pressed === true;
    const axisUp = (pad.axes?.[1] || 0) < -0.35;
    aDown = buttonPressed(0);
    bDown = buttonPressed(1);
    startDown = buttonPressed(9);
    ascend = aDown || buttonPressed(7) || buttonPressed(12) || axisUp;
  }
  app.gamepadHold = ascend;
  if (app.round && ['countdown', 'resuming', 'playing'].includes(app.ui)) {
    syncHold();
  }

  const previous = app.gamepadButtons;
  const justA = aDown && !previous.a;
  const justB = bDown && !previous.b;
  const justStart = startDown && !previous.start;
  app.gamepadButtons = { a: aDown, b: bDown, start: startDown };
  if (justA || justB || justStart) {
    if (app.settingsOpen) {
      if (justB) closeSettings();
    } else if (app.ui === 'lobby') {
      if (justA || justStart) startRound();
    } else if (app.ui === 'ended') {
      if (justA || justStart) startRound();
      else if (justB) goHome();
    } else if (app.ui === 'paused') {
      if (app.pauseReason === 'manual' || app.pauseReason === 'restore') {
        if (justA || justStart) resumeFromPause();
      }
    } else if (app.ui === 'playing') {
      if (justStart) pauseFor('manual');
    } else if (app.ui === 'countdown' || app.ui === 'resuming') {
      if (justStart) pauseFor('manual');
    }
  }
}

function updateTrail() {
  if (!app.round) return;
  const round = app.round;
  const delta = round.scroll - app.lastScroll;
  if (delta > 0) {
    for (const point of app.trail) point.nx -= delta;
    app.lastScroll = round.scroll;
  }
  if (round.phase === 'playing') {
    app.trail.push({ nx: PLAYER_X, ny: round.y });
  }
  if (app.trail.length > 110) app.trail.splice(0, app.trail.length - 110);
  while (app.trail.length > 2 && app.trail[0].nx < -0.12) app.trail.shift();
  if (app.trail.length === 0) app.trail.push({ nx: PLAYER_X, ny: round.y });
}

function handleRoundEvents(events) {
  let crashed = false;
  let cleared = false;
  for (const event of events) {
    if (event.type === 'gateClear') {
      cleared = true;
      sfx.gate();
      renderer.emitGateClear(event.y);
      if (event.pointGained) {
        sfx.stage();
        renderer.emitStageClear(event.y);
      }
    } else if (event.type === 'crash') {
      sfx.crash();
      renderer.emitCrash(event.y);
      crashed = true;
    }
  }
  if (cleared) publishDisplay('playing');
  return crashed;
}

function updatePlaying(dt) {
  const round = app.round;
  if (!round || round.phase !== 'playing') return;
  pollGamepads();
  syncHold();
  const events = stepRound(round, dt);
  updateTrail();
  const crashed = handleRoundEvents(events);
  updateHud();
  if (!crashed) {
    app.saveClock += dt;
    if (app.saveClock >= 1) {
      app.saveClock = 0;
      saveActiveNow();
    }
  }
  if (crashed || round.phase === 'ended') finishRound();
}

/**
 * Low-end fallback: if the active scene stays below roughly 44 fps for a
 * 1.5 second window, lower the Canvas backing resolution one step. Rendering
 * resolution, not game logic, is reduced. A short grace period prevents one
 * slow startup frame or a visibility transition from triggering a drop.
 */
function watchFrameRate(rawDt) {
  const perf = app.perf;
  const now = performance.now();
  if (now < perf.ignoreUntil || document.hidden) return;
  if (app.ui !== 'playing' && app.ui !== 'lobby') {
    perf.windowTime = 0;
    perf.frames = 0;
    return;
  }
  if (!(rawDt > 0)) return;
  perf.windowTime += Math.min(rawDt, 0.12);
  perf.frames += 1;
  if (perf.windowTime < 1.5) return;
  const average = perf.windowTime / perf.frames;
  perf.windowTime = 0;
  perf.frames = 0;
  if (average > 0.0225 && perf.quality > 0.63) {
    perf.quality = Math.max(0.62, perf.quality - 0.14);
    renderer.setQuality(perf.quality);
    perf.ignoreUntil = now + 350;
  }
}

function frame(now) {
  const raw = (now - app.lastFrame) / 1000;
  app.lastFrame = now;
  const dt = clamp(Number.isFinite(raw) ? raw : 0, 0, 0.05);
  watchFrameRate(raw);
  pollGamepads();
  if (app.round && ['countdown', 'resuming', 'playing'].includes(app.ui)) {
    syncHold();
  }
  if (app.ui === 'countdown' || app.ui === 'resuming') {
    updateCountdown(dt);
  } else if (app.ui === 'playing') {
    updatePlaying(dt);
  }
  const renderDt = document.hidden || app.ui === 'paused' ? 0 : dt;
  renderer.render({
    ui: app.ui,
    round: app.round,
    dt: renderDt,
    trail: app.trail,
    calm: app.settings.calm,
  });
  window.requestAnimationFrame(frame);
}

function handleViewportResize() {
  if (app.resizeScheduled) return;
  app.resizeScheduled = true;
  window.requestAnimationFrame(() => {
    app.resizeScheduled = false;
    renderer.resize();
    handleOrientationChange();
  });
}

function handleVisibility() {
  if (document.hidden) {
    saveActiveNow();
    if (app.round && ['playing', 'countdown', 'resuming'].includes(app.ui)) {
      pauseFor('hidden');
    }
    sfx.suspend();
    return;
  }
  app.lastFrame = performance.now();
  if (app.ui === 'paused' && app.pauseReason === 'hidden') {
    if (isPortrait()) {
      app.pauseReason = 'orientation';
      syncUi();
    } else {
      autoResumeFromPause();
      return;
    }
  } else if (app.ui === 'paused' && app.pauseReason === 'orientation' && !isPortrait()) {
    if (app.pauseContext === 'modal') {
      app.pauseReason = app.pauseBeforeOrientation || 'manual';
      app.pauseContext = null;
      app.pauseBeforeOrientation = null;
      syncUi();
    } else {
      autoResumeFromPause();
      return;
    }
  } else if (app.ui === 'playing' || app.ui === 'countdown' || app.ui === 'resuming') {
    sfx.resume();
  }
  if (app.ui === 'paused') syncUi();
}

function trapFocus(event) {
  if (event.key !== 'Tab') return;
  const container = app.settingsOpen
    ? els.settingsOverlay.querySelector('.modal')
    : app.ui === 'paused' &&
        (app.pauseReason === 'manual' || app.pauseReason === 'restore')
      ? els.pauseOverlay.querySelector('.modal')
      : null;
  if (!container) return;
  const focusable = Array.from(
    container.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.offsetParent !== null && !element.hidden);
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey) {
    if (document.activeElement === first || !container.contains(document.activeElement)) {
      last.focus();
      event.preventDefault();
    }
  } else if (document.activeElement === last || !container.contains(document.activeElement)) {
    first.focus();
    event.preventDefault();
  }
}

function setupThemeSync() {
  if (!window.matchMedia) return;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = (event) => {
    renderer.setTheme(event.matches ? 'dark' : 'light');
  };
  if (media.addEventListener) media.addEventListener('change', onChange);
  else if (media.addListener) media.addListener(onChange);
}

function bindEvents() {
  els.startBtn.addEventListener('click', startRound);
  els.resumeBanner.addEventListener('click', resumeSavedRound);
  els.pauseBtn.addEventListener('click', () => pauseFor('manual'));
  els.resumeBtn.addEventListener('click', resumeFromPause);
  els.restartBtn.addEventListener('click', restartCurrentRound);
  els.endRoundBtn.addEventListener('click', endCurrentRound);
  els.againBtn.addEventListener('click', startRound);
  els.resultHomeBtn.addEventListener('click', goHome);

  els.settingsLobbyBtn.addEventListener('click', openSettings);
  els.settingsPauseBtn.addEventListener('click', openSettings);
  els.settingsCloseBtn.addEventListener('click', closeSettings);
  els.settingsDoneBtn.addEventListener('click', closeSettings);
  els.soundToggle.addEventListener('change', toggleSound);
  els.calmToggle.addEventListener('change', toggleCalm);
  els.settingsOverlay.addEventListener('click', (event) => {
    if (event.target === els.settingsOverlay) closeSettings();
  });

  for (const button of [
    els.fullscreenLobbyBtn,
    els.fullscreenHudBtn,
    els.fullscreenSettingsBtn,
  ]) {
    button.addEventListener('click', toggleFullscreen);
  }
  document.addEventListener('fullscreenchange', () => {
    setActionLabels(Boolean(getFullscreenElement()));
  });
  document.addEventListener('webkitfullscreenchange', () => {
    setActionLabels(Boolean(getFullscreenElement()));
  });

  els.canvas.addEventListener('pointerdown', onPointerDown);
  els.canvas.addEventListener('pointerup', onPointerEnd);
  els.canvas.addEventListener('pointercancel', onPointerEnd);
  els.canvas.addEventListener('lostpointercapture', onPointerEnd);
  document.addEventListener('contextmenu', (event) => {
    if (event.target === els.canvas) event.preventDefault();
  });
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => {
    releaseHoldInputs();
  });

  window.addEventListener('resize', handleViewportResize);
  window.addEventListener('orientationchange', () => {
    window.setTimeout(handleViewportResize, 120);
    window.setTimeout(handleViewportResize, 420);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', handleViewportResize);
  }
  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('pagehide', saveActiveNow);
  window.addEventListener('beforeunload', saveActiveNow);
  window.addEventListener('gamepadconnected', pollGamepads);
  window.addEventListener('gamepaddisconnected', pollGamepads);
  document.addEventListener('keydown', trapFocus);
}

function init() {
  els.creatorName.textContent = APP.creator;
  els.creatorMeta.textContent = `${APP.contest} · ${APP.track}`;
  app.settings = loadSettings();
  if (
    !hasSettings() &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    app.settings.calm = true;
  }
  app.best = loadBest();
  sfx.setEnabled(app.settings.sound);
  updateSettingsUi();
  updateBestLine();
  updateResumeBanner();
  setActionLabels(Boolean(getFullscreenElement()));
  pollGamepads();
  // Gamepad edges are normally read once per animation frame. On a device
  // that occasionally drops a frame, a quick button tap could fall entirely
  // between two frames. A lightweight timer keeps those taps; edge detection
  // is de-duplicated by app.gamepadButtons, so polling twice is harmless.
  window.setInterval(() => {
    if (!document.hidden) pollGamepads();
  }, 33);
  setupThemeSync();
  bindEvents();
  subscribeObstacleRequests(handleRemoteObstacle);
  syncUi();
  app.lastFrame = performance.now();
  app.perf.ignoreUntil = performance.now() + 1500;
  window.requestAnimationFrame(frame);

  if (new URLSearchParams(window.location.search).has('test')) {
    window.__waveTest = {
      renderer,
      snapshot() {
        const round = app.round;
        if (!round) return { ui: app.ui, best: { ...app.best } };
        return {
          ui: app.ui,
          phase: round.phase,
          score: round.score,
          stage: round.stage,
          stageProgress: round.stageProgress,
          obstaclesCleared: round.obstaclesCleared,
          gatesCount: round.gates.length,
          passedCount: round.passed.length,
          y: round.y,
          hold: round.hold,
          elapsed: round.elapsed,
          activeSaved: Boolean(loadActive()),
          gates: round.gates.map((gate) => ({
            arrival: gate.arrival,
            gapTop: gate.gapTop,
            gapBottom: gate.gapBottom,
            gapHalf: gate.gapHalf,
            type: gate.type,
            opponent: gate.opponent === true,
            style: gate.style,
            crossTime: gate.crossTime,
            cleared: gate.cleared,
          })),
          passedGates: round.passed.map((gate) => ({
            id: gate.id,
            arrival: gate.arrival,
            gapTop: gate.gapTop,
            gapBottom: gate.gapBottom,
            type: gate.type,
            opponent: gate.opponent === true,
            style: gate.style,
            crossTime: gate.crossTime,
          })),
          best: { ...app.best },
          quality: renderer.quality,
          renderScale: renderer.scale,
        };
      },
      setHold(value) {
        if (app.round) setHold(app.round, Boolean(value));
      },
      forceCrash() {
        const round = app.round;
        if (!round || round.phase !== 'playing' || app.ui !== 'playing') return;
        const gate = round.gates[0];
        if (!gate) return;
        // Test hook: place the next obstacle on the player and move the player
        // into its blocked vertical area, letting the normal collision code
        // end the round. Boundaries are no longer a way to end a round.
        gate.arrival = round.elapsed;
        if (gate.style === 'ground') {
          round.y = 1 - PLAYER_RADIUS;
        } else if (gate.style === 'cars') {
          round.y = gate.gapBottom + CAR_CONVOY.totalHeight * 0.5;
        } else {
          round.y = PLAYER_RADIUS;
        }
      },
      startRound: () => startRound(),
    };
  }
}

init();
