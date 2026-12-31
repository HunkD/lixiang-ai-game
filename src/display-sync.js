const DISPLAY_STORAGE_KEY = 'wave-trial.display.v1';
const DISPLAY_CHANNEL_NAME = 'wave-trial-display-v1';
const DISPLAY_STATUSES = ['idle', 'countdown', 'playing', 'paused', 'ended'];

let displayChannel = null;
let displayChannelChecked = false;

function getDisplayChannel() {
  if (displayChannelChecked) return displayChannel;
  displayChannelChecked = true;
  try {
    if (typeof BroadcastChannel === 'function') {
      displayChannel = new BroadcastChannel(DISPLAY_CHANNEL_NAME);
    }
  } catch {
    displayChannel = null;
  }
  return displayChannel;
}

export function normalizeDisplayState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const status = DISPLAY_STATUSES.includes(raw.status) ? raw.status : null;
  const obstaclesCleared = Number(raw.obstaclesCleared);
  if (!status || !Number.isFinite(obstaclesCleared) || obstaclesCleared < 0) {
    return null;
  }
  const cleared = Math.floor(obstaclesCleared);
  const rawScore = Number(raw.score);
  const rawStage = Number(raw.stage);
  const rawProgress = Number(raw.stageProgress);
  const score = Math.max(
    0,
    Math.floor(Number.isFinite(rawScore) ? rawScore : cleared / 3),
  );
  const stage = Math.max(1, Math.floor(Number.isFinite(rawStage) ? rawStage : score + 1));
  const stageProgress = ((Number.isFinite(rawProgress) ? Math.floor(rawProgress) : cleared) % 3 + 3) % 3;
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : null;
  return {
    status,
    obstaclesCleared: cleared,
    score,
    stage,
    stageProgress,
    updatedAt,
  };
}

export function publishDisplayState(raw) {
  const state = normalizeDisplayState({ ...raw, updatedAt: Date.now() });
  if (!state) return false;
  try {
    window.localStorage.setItem(DISPLAY_STORAGE_KEY, JSON.stringify(state));
  } catch {
  }
  const channel = getDisplayChannel();
  if (channel) {
    try {
      channel.postMessage(state);
    } catch {
    }
  }
  return true;
}

export function readDisplayState() {
  try {
    const raw = window.localStorage.getItem(DISPLAY_STORAGE_KEY);
    return raw ? normalizeDisplayState(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function subscribeDisplayState(callback) {
  const deliver = (state) => {
    if (state) callback(state);
  };
  const onStorage = (event) => {
    if (event.key !== DISPLAY_STORAGE_KEY) return;
    try {
      deliver(normalizeDisplayState(JSON.parse(event.newValue)));
    } catch {
      deliver(readDisplayState());
    }
  };
  window.addEventListener('storage', onStorage);
  const channel = getDisplayChannel();
  const onMessage = (event) => deliver(normalizeDisplayState(event.data));
  if (channel) channel.addEventListener('message', onMessage);
  return () => {
    window.removeEventListener('storage', onStorage);
    if (channel) channel.removeEventListener('message', onMessage);
  };
}
