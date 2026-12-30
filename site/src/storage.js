function readJson(storage, key, fallback) {
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function makeStore(storage) {
  return {
    loadSettings() {
      const raw = readJson(storage, 'wave-trial.settings.v1', null);
      if (!raw || typeof raw !== 'object') return { sound: true, calm: false };
      return {
        sound: raw.sound !== false,
        calm: raw.calm === true,
      };
    },
    saveSettings(settings) {
      return writeJson(storage, 'wave-trial.settings.v1', {
        sound: settings.sound !== false,
        calm: settings.calm === true,
      });
    },
    hasSettings() {
      try {
        return storage.getItem('wave-trial.settings.v1') !== null;
      } catch {
        return false;
      }
    },
    loadBest() {
      const raw = readJson(storage, 'wave-trial.best.v1', null);
      const value = Number(raw?.score);
      return {
        score: Number.isFinite(value) && value > 0 ? Math.floor(value) : 0,
        runs: Number.isFinite(Number(raw?.runs)) ? Math.max(0, Math.floor(Number(raw.runs))) : 0,
      };
    },
    saveBest(best) {
      return writeJson(storage, 'wave-trial.best.v1', {
        score: Math.max(0, Math.floor(Number(best.score) || 0)),
        runs: Math.max(0, Math.floor(Number(best.runs) || 0)),
      });
    },
    loadActive() {
      const raw = readJson(storage, 'wave-trial.active.v1', null);
      if (!raw || typeof raw !== 'object' || !raw.state) return null;
      if (!Number.isFinite(raw.savedAt)) return null;
      return raw;
    },
    saveActive(snapshot) {
      return writeJson(storage, 'wave-trial.active.v1', snapshot);
    },
    clearActive() {
      try {
        storage.removeItem('wave-trial.active.v1');
      } catch {
        // The game remains playable without storage.
      }
    },
  };
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

function browserStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const probe = '__wave_trial_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return window.localStorage;
    }
  } catch {
    // Fall through to memory storage.
  }
  return memoryStorage();
}

const store = makeStore(browserStorage());

export const loadSettings = store.loadSettings;
export const saveSettings = store.saveSettings;
export const hasSettings = store.hasSettings;
export const loadBest = store.loadBest;
export const saveBest = store.saveBest;
export const loadActive = store.loadActive;
export const saveActive = store.saveActive;
export const clearActive = store.clearActive;
