const DISPLAY_STORAGE_KEY = 'wave-trial.display.v1';
const DISPLAY_CHANNEL_NAME = 'wave-trial-display-v1';
const CONTROL_CHANNEL_NAME = 'wave-trial-control-v1';
const REQUEST_STORAGE_KEY = 'wave-trial.control.request.v1';
const RESULT_STORAGE_KEY = 'wave-trial.control.result.v1';
const DISPLAY_STATUSES = ['idle', 'countdown', 'playing', 'paused', 'ended'];
export const REMOTE_OBSTACLE_TYPES = Object.freeze([
  'slowcar',
  'cones',
  'roadwork',
  'gantry',
  'overpass',
]);
const REMOTE_RESULT_REASONS = ['inactive', 'invalid-type', 'queue-full', 'unavailable'];

let displayChannel = null;
let displayChannelChecked = false;
let controlChannel = null;
let controlChannelChecked = false;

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

function getControlChannel() {
  if (controlChannelChecked) return controlChannel;
  controlChannelChecked = true;
  try {
    if (typeof BroadcastChannel === 'function') {
      controlChannel = new BroadcastChannel(CONTROL_CHANNEL_NAME);
    }
  } catch {
    controlChannel = null;
  }
  return controlChannel;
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

export function normalizeObstacleRequest(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || raw.id.length < 1 || raw.id.length > 80) return null;
  if (!REMOTE_OBSTACLE_TYPES.includes(raw.obstacleType)) return null;
  const sentAt = Number(raw.sentAt);
  if (!Number.isFinite(sentAt)) return null;
  return { id: raw.id, obstacleType: raw.obstacleType, sentAt };
}

export function normalizeObstacleResult(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || raw.id.length < 1 || raw.id.length > 80) return null;
  if (!REMOTE_OBSTACLE_TYPES.includes(raw.obstacleType)) return null;
  const at = Number(raw.at);
  if (!Number.isFinite(at)) return null;
  const ok = raw.ok === true;
  const reason = ok
    ? null
    : REMOTE_RESULT_REASONS.includes(raw.reason)
      ? raw.reason
      : 'unavailable';
  return { id: raw.id, obstacleType: raw.obstacleType, ok, reason, at };
}

function readStored(key, normalize) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? normalize(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeStored(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
  }
}

function broadcastControl(kind, value) {
  const channel = getControlChannel();
  if (!channel) return;
  try {
    channel.postMessage({ kind, value });
  } catch {
  }
}

export function sendObstacleRequest(obstacleType) {
  if (!REMOTE_OBSTACLE_TYPES.includes(obstacleType)) return null;
  const request = normalizeObstacleRequest({
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    obstacleType,
    sentAt: Date.now(),
  });
  if (!request) return null;
  writeStored(REQUEST_STORAGE_KEY, request);
  broadcastControl('request', request);
  return request;
}

export function publishObstacleResult(raw) {
  const result = normalizeObstacleResult({ ...raw, at: raw?.at ?? Date.now() });
  if (!result) return false;
  writeStored(RESULT_STORAGE_KEY, result);
  broadcastControl('result', result);
  return true;
}

function subscribeControl(kind, key, normalize, callback) {
  const seen = new Set();
  const initial = readStored(key, normalize);
  if (initial) seen.add(initial.id);
  const deliver = (raw) => {
    const value = normalize(raw);
    if (!value || seen.has(value.id)) return;
    seen.add(value.id);
    callback(value);
  };
  const onStorage = (event) => {
    if (event.key !== key || !event.newValue) return;
    try {
      deliver(JSON.parse(event.newValue));
    } catch {
    }
  };
  window.addEventListener('storage', onStorage);
  const channel = getControlChannel();
  const onMessage = (event) => {
    if (!event.data || event.data.kind !== kind) return;
    deliver(event.data.value);
  };
  if (channel) channel.addEventListener('message', onMessage);
  const timer = window.setInterval(() => {
    const value = readStored(key, normalize);
    if (value) deliver(value);
  }, 300);
  return () => {
    window.removeEventListener('storage', onStorage);
    if (channel) channel.removeEventListener('message', onMessage);
    window.clearInterval(timer);
  };
}

export function subscribeObstacleRequests(callback) {
  return subscribeControl(
    'request',
    REQUEST_STORAGE_KEY,
    normalizeObstacleRequest,
    callback,
  );
}

export function subscribeObstacleResults(callback) {
  return subscribeControl(
    'result',
    RESULT_STORAGE_KEY,
    normalizeObstacleResult,
    callback,
  );
}
