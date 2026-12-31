import { OBSTACLES_PER_POINT, PRELOAD_AHEAD, REMOTE_QUEUE_LIMIT } from './config.js';

export const STATE_VERSION = 4;
export const PLAYER_X = 0.28;
export const PLAYER_HALF_W = 0.009;
export const GATE_HALF_W = 0.022;
export const PLAYER_RADIUS = 0.032;
export const GATE_COLORS = 3;

export const OBSTACLE_STYLE_BY_TYPE = Object.freeze({
  slowcar: 'cars',
  cones: 'ground',
  roadwork: 'gate',
  gantry: 'overhead',
  overpass: 'overhead',
});

// The slow-car convoy is a band of 2-3 side-view cars stacked in adjacent
// lanes. At the retracted phase the top lane is hidden, leaving two cars; at
// full extension all three lanes are present. The band's bottom is fixed and
// its top moves down, so the certified safe gap above never shrinks.
const CAR_LANE_HEIGHT = 0.045;
const CAR_LANE_GAP = 0.01;
export const CAR_CONVOY = Object.freeze({
  lanes: 3,
  carHeight: CAR_LANE_HEIGHT,
  gap: CAR_LANE_GAP,
  step: CAR_LANE_HEIGHT + CAR_LANE_GAP,
  totalHeight: 3 * CAR_LANE_HEIGHT + 2 * CAR_LANE_GAP,
});
export const OPPONENT_CAR_SCALE = 2.5;
export const OPPONENT_GATE_SCALE = 2;

export function carConvoyScale(gate) {
  return gate && gate.opponent === true && gate.type === 'slowcar'
    ? OPPONENT_CAR_SCALE
    : 1;
}

export function opponentObstacleScale(gate) {
  if (!gate || gate.opponent !== true) return 1;
  return gate.type === 'slowcar' ? OPPONENT_CAR_SCALE : OPPONENT_GATE_SCALE;
}

// Vertical "stretch" for each obstacle type. The movement always withdraws
// from the planned safe gap, so a player who follows the generated gap stays
// safe at every phase. The planned gap itself never gets narrower.
export const OBSTACLE_MOTION = Object.freeze({
  slowcar: Object.freeze({ amplitude: CAR_CONVOY.step, period: 2.4 }),
  cones: Object.freeze({ amplitude: 0.055, period: 1.9 }),
  roadwork: Object.freeze({ amplitude: 0.04, period: 2.7 }),
  gantry: Object.freeze({ amplitude: 0.07, period: 2.1 }),
  overpass: Object.freeze({ amplitude: 0, period: 1 }),
});

const OBSTACLE_TYPES = Object.keys(OBSTACLE_STYLE_BY_TYPE);

const EPSILON = 1e-9;
const SUBSTEP_SECONDS = 1 / 120;
const SAFETY_MARGIN = 0.012;
const MIN_OBSTACLE_BLOCK = 0.09;
const REMOTE_GAP_RATIO = 0.84;
const REMOTE_GAP_MIN = 0.125;
const INVISIBLE_MARGIN = 0.02;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function lerp(from, to, t) {
  return from + (to - from) * t;
}

function randomBetween(rng, min, max) {
  return min + (max - min) * rng();
}

/**
 * Difficulty parameters are derived from the score (one point per three
 * passed obstacles). Timing is measured in seconds, so the pacing stays
 * identical on 16:9 and ultrawide screens.
 */
export function difficultyFor(score) {
  const s = Math.max(0, Number.isFinite(Number(score)) ? Number(score) : 0);
  const slowRamp = clamp(s / 20, 0, 1);
  const fastRamp = clamp(s / 24, 0, 1);
  const spacingRamp = clamp(s / 18, 0, 1);
  return Object.freeze({
    crossTime: lerp(3.6, 2.6, slowRamp),
    verticalTime: lerp(2.15, 1.55, fastRamp),
    gapHalf: lerp(0.205, 0.15, slowRamp),
    spacing: lerp(1.95, 1.45, spacingRamp),
    minCenter: 0.27,
    maxCenter: 0.73,
  });
}

function clearanceSeconds(difficulty) {
  return (GATE_HALF_W + PLAYER_HALF_W) * difficulty.crossTime;
}

function gateCrossTime(gate, difficulty) {
  return Number.isFinite(gate.crossTime) && gate.crossTime > 0
    ? gate.crossTime
    : difficulty.crossTime;
}

/** Seconds of horizontal overlap between one obstacle and the player. */
function gateClearanceSeconds(gate, difficulty) {
  return (
    (GATE_HALF_W * opponentObstacleScale(gate) + PLAYER_HALF_W) *
    gateCrossTime(gate, difficulty)
  );
}

/**
 * Current vertical extent of an obstacle after applying its periodic stretch.
 * Ground hazards extend upward from the bottom and overhead hazards extend
 * downward from the top, so their boundary is the side facing the safe gap.
 * A gate's two blocks both retract away from the gap. The stretch is limited
 * so even legacy thin obstacles never vanish completely.
 */
export function gateEdgesAt(gate, elapsed) {
  let gapTop = gate.gapTop;
  let gapBottom = gate.gapBottom;
  const motion = OBSTACLE_MOTION[gate.type];
  if (
    !motion ||
    !(motion.amplitude > 0) ||
    !Number.isFinite(gate.seed) ||
    !Number.isFinite(elapsed)
  ) {
    return { gapTop, gapBottom };
  }
  const arrival = Number.isFinite(gate.arrival) ? gate.arrival : 0;
  const phase = ((elapsed - arrival) / motion.period) * Math.PI * 2 + gate.seed * Math.PI * 2;
  const stretch = motion.amplitude * (0.5 - 0.5 * Math.cos(phase));
  const topRoom = Math.max(0, gate.gapTop - MIN_OBSTACLE_BLOCK);
  const bottomRoom = Math.max(0, 1 - MIN_OBSTACLE_BLOCK - gate.gapBottom);
  const style = gate.style ?? OBSTACLE_STYLE_BY_TYPE[gate.type] ?? 'gate';
  if (style === 'ground') {
    gapBottom += Math.min(stretch, bottomRoom);
  } else if (style === 'overhead') {
    gapTop -= Math.min(stretch, topRoom);
  } else {
    gapTop -= Math.min(stretch, topRoom);
    gapBottom += Math.min(stretch, bottomRoom);
  }
  return { gapTop, gapBottom };
}

/**
 * Current vertical band of the slow-car convoy. `top` moves down by at most
 * one lane as the top car retracts, while `bottom` stays fixed. The nominal
 * safe gap above gate.gapBottom is therefore always safe.
 */
export function carConvoyAt(gate, elapsed) {
  const motion = OBSTACLE_MOTION.slowcar;
  const scale = carConvoyScale(gate);
  const arrival = Number.isFinite(gate.arrival) ? gate.arrival : 0;
  let stretch = 0;
  if (Number.isFinite(gate.seed) && Number.isFinite(elapsed)) {
    const phase = ((elapsed - arrival) / motion.period) * Math.PI * 2 + gate.seed * Math.PI * 2;
    stretch = motion.amplitude * scale * (0.5 - 0.5 * Math.cos(phase));
  }
  const bottom = Math.min(1, gate.gapBottom + CAR_CONVOY.totalHeight * scale);
  const top = Math.min(
    bottom,
    gate.gapBottom + Math.min(stretch, CAR_CONVOY.step * scale),
  );
  return { top, bottom, scale };
}

function safeCenterHalfWidth(gapHalf, difficulty) {
  const verticalSpeed = 1 / difficulty.verticalTime;
  const extra = verticalSpeed * clearanceSeconds(difficulty);
  return gapHalf - PLAYER_RADIUS - extra - SAFETY_MARGIN;
}

function expandReach(low, high, delta, verticalSpeed) {
  return [
    Math.max(PLAYER_RADIUS, low - verticalSpeed * delta),
    Math.min(1 - PLAYER_RADIUS, high + verticalSpeed * delta),
  ];
}

// A remote player may choose an exact obstacle type. Restrict the gap centre
// to the same bands that chooseObstacleType uses, so a car world obstacle can
// never be drawn as a different style at an incompatible corridor position.
function centerBoundsForType(type, gapHalf) {
  if (type === 'slowcar' || type === 'cones') {
    return [0, Math.min(0.44, 0.75 - gapHalf)];
  }
  if (type === 'roadwork') return [0.44 + 1e-6, 0.56 - 1e-6];
  if (type === 'gantry' || type === 'overpass') {
    return [Math.max(0.56, 0.25 + gapHalf), 1];
  }
  return null;
}

/**
 * Add one gate to a reachable interval. The returned low/high interval is the
 * set of positions still reachable immediately after crossing this gate.
 */
function buildGate({ arrival, reachLow, reachHigh, difficulty, rng, forcedType = null }) {
  // Opponent-added obstacles are deliberately harder than the random stream:
  // their safe gap is about 16% narrower at the same difficulty. Reachability
  // is still computed with this actual gap, so the generated route stays fair.
  const gapHalf = forcedType
    ? clamp(
        difficulty.gapHalf * REMOTE_GAP_RATIO + (rng() - 0.5) * 0.016,
        REMOTE_GAP_MIN,
        difficulty.gapHalf,
      )
    : clamp(
        difficulty.gapHalf + (rng() - 0.5) * 0.024,
        0.135,
        difficulty.gapHalf + 0.02,
      );
  const half = safeCenterHalfWidth(gapHalf, difficulty);
  if (half <= 0.02) return null;

  let centerLow = Math.max(difficulty.minCenter, reachLow - half);
  let centerHigh = Math.min(difficulty.maxCenter, reachHigh + half);
  if (forcedType) {
    const bounds = centerBoundsForType(forcedType, gapHalf);
    if (!bounds) return null;
    centerLow = Math.max(centerLow, bounds[0]);
    centerHigh = Math.min(centerHigh, bounds[1]);
  }
  if (centerLow > centerHigh + EPSILON) return null;

  let center = randomBetween(rng, centerLow, centerHigh);
  let nextLow = Math.max(reachLow, center - half);
  let nextHigh = Math.min(reachHigh, center + half);
  if (nextLow > nextHigh + EPSILON) {
    center = forcedType
      ? clamp((reachLow + reachHigh) / 2, centerLow, centerHigh)
      : clamp((reachLow + reachHigh) / 2, difficulty.minCenter, difficulty.maxCenter);
    nextLow = Math.max(reachLow, center - half);
    nextHigh = Math.min(reachHigh, center + half);
    if (nextLow > nextHigh + EPSILON) return null;
  }

  return {
    gate: {
      arrival,
      gapTop: center - gapHalf,
      gapBottom: center + gapHalf,
      gapHalf,
      colorIndex: 0,
      seed: rng(),
    },
    low: nextLow,
    high: nextHigh,
  };
}

/**
 * Pick an obstacle that suits the vertical position of this gap. Because y
 * grows downwards, a gap high in the corridor (small y) becomes a tall ground
 * hazard the player must fly over, a gap low in the corridor (large y) becomes
 * a deep overhead hazard the player must fly under, and a central gap becomes
 * a two-sided roadwork gate. One-sided obstacles therefore always take up a
 * substantial part of the corridor instead of being a thin strip.
 *
 * Every choice keeps the same planned reachable interval, so switching type
 * never invalidates the solvability guarantee.
 */
function chooseObstacleType(gate, rng, lastType) {
  const center = (gate.gapTop + gate.gapBottom) / 2;
  const groundHeight = 1 - gate.gapBottom;
  const overheadHeight = gate.gapTop;
  let candidates;
  if (center <= 0.44 && groundHeight >= 0.25) {
    candidates = ['slowcar', 'cones'];
  } else if (center >= 0.56 && overheadHeight >= 0.25) {
    candidates = ['gantry', 'overpass'];
  } else {
    candidates = ['roadwork'];
  }
  let pool = candidates;
  if (candidates.length > 1 && lastType && candidates.includes(lastType)) {
    const alternate = candidates.filter((type) => type !== lastType);
    if (alternate.length > 0) pool = alternate;
  }
  const type = pool[Math.floor(rng() * pool.length) % pool.length];
  return { type, style: OBSTACLE_STYLE_BY_TYPE[type] };
}

/**
 * Build an initial chain of upcoming obstacles. This is used at the start of a
 * run and by tests; normal gameplay keeps the chain topped up through
 * appendNextObstacle, one new obstacle after every one passed.
 */
export function generateObstacleChain({
  score = 0,
  startY = 0.44,
  count = PRELOAD_AHEAD,
  rng = Math.random,
} = {}) {
  const amount = Math.max(1, Math.floor(Number(count) || PRELOAD_AHEAD));
  let chain = null;
  for (let attempt = 0; attempt < 8 && !chain; attempt += 1) {
    const difficulty = difficultyFor(score);
    const verticalSpeed = 1 / difficulty.verticalTime;
    let low = clamp(Number.isFinite(startY) ? startY : 0.44, PLAYER_RADIUS, 1 - PLAYER_RADIUS);
    let high = low;
    let previousTime = 0;
    let time = (1.1 - PLAYER_X) * difficulty.crossTime + randomBetween(rng, 0.22, 0.45);
    const colorOffset = Math.floor(rng() * GATE_COLORS) % GATE_COLORS;
    const gates = [];
    let ok = true;
    let lastType = null;

    for (let index = 0; index < amount; index += 1) {
      if (index > 0) time += difficulty.spacing * randomBetween(rng, 0.9, 1.14);
      [low, high] = expandReach(low, high, time - previousTime, verticalSpeed);
      const built = buildGate({
        arrival: time,
        reachLow: low,
        reachHigh: high,
        difficulty,
        rng,
      });
      if (!built) {
        ok = false;
        break;
      }
      built.gate.colorIndex = (colorOffset + index) % GATE_COLORS;
      built.gate.crossTime = difficulty.crossTime;
      const typeInfo = chooseObstacleType(built.gate, rng, lastType);
      built.gate.type = typeInfo.type;
      built.gate.style = typeInfo.style;
      lastType = typeInfo.type;
      gates.push(built.gate);
      low = built.low;
      high = built.high;
      previousTime = time;
    }

    if (ok) chain = { difficulty, gates, colorOffset, lastType };
  }

  if (!chain) {
    // Deterministic emergency chain. The difficulty curve and reachability
    // tests never trigger this, but it keeps the round playable if a browser
    // gives an unusually pathological random source.
    const difficulty = difficultyFor(score);
    const center = clamp(startY, difficulty.minCenter, difficulty.maxCenter);
    const gapHalf = difficulty.gapHalf;
    let time = (1.1 - PLAYER_X) * difficulty.crossTime + 0.32;
    const gates = [];
    let lastType = null;
    for (let index = 0; index < amount; index += 1) {
      if (index > 0) time += difficulty.spacing;
      const gate = {
        arrival: time,
        gapTop: center - gapHalf,
        gapBottom: center + gapHalf,
        gapHalf,
        colorIndex: index % GATE_COLORS,
        seed: 0.5,
        crossTime: difficulty.crossTime,
      };
      const typeInfo = chooseObstacleType(gate, rng, lastType);
      gate.type = typeInfo.type;
      gate.style = typeInfo.style;
      lastType = gate.type;
      gates.push(gate);
    }
    chain = { difficulty, gates, colorOffset: 0, lastType };
  }
  return chain;
}

/**
 * Conservative interval reachability check for a planned obstacle chain.
 * This guarantees a hold/release path exists from startY through every gate.
 */
export function isChainSolvable({ startY, gates, difficulty }) {
  if (!Array.isArray(gates) || gates.length === 0) return false;
  let low = clamp(startY, PLAYER_RADIUS, 1 - PLAYER_RADIUS);
  let high = low;
  let previousTime = 0;
  const verticalSpeed = 1 / difficulty.verticalTime;

  for (const gate of gates) {
    if (!Number.isFinite(gate.arrival) || gate.arrival <= previousTime) return false;
    const delta = gate.arrival - previousTime;
    [low, high] = expandReach(low, high, delta, verticalSpeed);
    const clearance = gateClearanceSeconds(gate, difficulty);
    const half = gate.gapHalf - PLAYER_RADIUS - verticalSpeed * clearance - SAFETY_MARGIN;
    const center = (gate.gapTop + gate.gapBottom) / 2;
    low = Math.max(low, center - Math.max(0.01, half));
    high = Math.min(high, center + Math.max(0.01, half));
    if (low > high + EPSILON) return false;
    previousTime = gate.arrival;
  }
  return true;
}

export function createRound({ startY = 0.44, rng = Math.random } = {}) {
  const start = clamp(Number.isFinite(startY) ? startY : 0.44, PLAYER_RADIUS, 1 - PLAYER_RADIUS);
  const state = {
    version: STATE_VERSION,
    phase: 'playing',
    score: 0,
    stage: 1,
    stageProgress: 0,
    obstaclesCleared: 0,
    elapsed: 0,
    scroll: 0,
    hold: false,
    y: start,
    nextId: 1,
    colorCursor: 0,
    difficulty: difficultyFor(0),
    gates: [],
    passed: [],
    lastType: null,
    deathReason: null,
    deathY: null,
    deathGateId: null,
  };
  const chain = generateObstacleChain({
    score: 0,
    startY: start,
    count: PRELOAD_AHEAD,
    rng,
  });
  state.difficulty = chain.difficulty;
  state.lastType = chain.lastType;
  for (const gate of chain.gates) {
    state.gates.push({ ...gate, id: state.nextId++ });
  }
  state.colorCursor = (chain.colorOffset + chain.gates.length) % GATE_COLORS;
  return state;
}

export function setHold(state, hold) {
  if (!state) return;
  state.hold = Boolean(hold);
}

function projectQueueReach(state, currentY, gates = state.gates) {
  const difficulty = state.difficulty;
  const verticalSpeed = 1 / difficulty.verticalTime;
  let previousTime = state.elapsed;
  let low = clamp(currentY, PLAYER_RADIUS, 1 - PLAYER_RADIUS);
  let high = low;

  for (const gate of gates) {
    const delta = Math.max(0, gate.arrival - previousTime);
    [low, high] = expandReach(low, high, delta, verticalSpeed);
    const half = gatewaySafeHalf(gate, difficulty, gateClearanceSeconds(gate, difficulty));
    const center = (gate.gapTop + gate.gapBottom) / 2;
    low = Math.max(low, center - half);
    high = Math.min(high, center + half);
    if (low > high + EPSILON) {
      const middle = clamp((low + high) / 2, PLAYER_RADIUS, 1 - PLAYER_RADIUS);
      low = middle;
      high = middle;
    }
    previousTime = gate.arrival;
  }
  return { low, high, previousTime };
}

/**
 * Append one random gate at the queue tail. Starting from the player's
 * current position, the generator walks the still-upcoming queue first, so
 * the normal random gate always preserves a reachable route.
 */
function appendNextObstacle(state, currentY, rng) {
  if (state.gates.length === 0) return { ok: false, reason: 'inactive' };
  const difficulty = state.difficulty;
  const verticalSpeed = 1 / difficulty.verticalTime;
  const reach = projectQueueReach(state, currentY);
  const lastGate = state.gates[state.gates.length - 1];
  const arrival =
    lastGate.arrival + difficulty.spacing * randomBetween(rng, 0.9, 1.14);
  const [low, high] = expandReach(
    reach.low,
    reach.high,
    Math.max(0, arrival - reach.previousTime),
    verticalSpeed,
  );
  const built = buildGate({
    arrival,
    reachLow: low,
    reachHigh: high,
    difficulty,
    rng,
  });
  if (built) {
    const gate = built.gate;
    gate.colorIndex = state.colorCursor;
    gate.crossTime = difficulty.crossTime;
    const typeInfo = chooseObstacleType(gate, rng, state.lastType);
    gate.type = typeInfo.type;
    gate.style = typeInfo.style;
    gate.id = state.nextId++;
    state.lastType = gate.type;
    state.gates.push(gate);
    state.colorCursor = (state.colorCursor + 1) % GATE_COLORS;
    return { ok: true, gate };
  }

  const gapHalf = difficulty.gapHalf;
  const center = clamp((low + high) / 2, difficulty.minCenter, difficulty.maxCenter);
  const fallbackGate = {
    arrival,
    gapTop: center - gapHalf,
    gapBottom: center + gapHalf,
    gapHalf,
    colorIndex: state.colorCursor,
    seed: rng(),
    crossTime: difficulty.crossTime,
    type: 'roadwork',
    style: 'gate',
    id: state.nextId++,
  };
  state.gates.push(fallbackGate);
  state.lastType = 'roadwork';
  state.colorCursor = (state.colorCursor + 1) % GATE_COLORS;
  return { ok: true, gate: fallbackGate };
}

function gateXNorm(state, gate) {
  return (
    PLAYER_X +
    (gate.arrival - state.elapsed) / gateCrossTime(gate, state.difficulty)
  );
}

function gateIsInvisible(state, gate) {
  return (
    gateXNorm(state, gate) -
      GATE_HALF_W * opponentObstacleScale(gate) -
      INVISIBLE_MARGIN >
    1
  );
}

export function firstInvisibleGateIndex(state) {
  if (!state || !Array.isArray(state.gates)) return -1;
  return state.gates.findIndex((gate) => gateIsInvisible(state, gate));
}

function opponentInsertionArrival(state, scale) {
  return (
    state.elapsed +
    (1 + INVISIBLE_MARGIN + GATE_HALF_W * scale - PLAYER_X) *
      state.difficulty.crossTime
  );
}

function insertionColor(gates, index) {
  const before = index > 0 ? gates[index - 1].colorIndex : -1;
  const after = index < gates.length ? gates[index].colorIndex : -1;
  for (let color = 0; color < GATE_COLORS; color += 1) {
    if (color !== before && color !== after) return color;
  }
  return 0;
}

/**
 * Second-screen insertion: put the chosen obstacle in front of the first
 * gate that is still completely off-screen, then push the unseen suffix
 * just enough to fit. Existing visible obstacles never move. The inserted
 * gate is generated from the current reachable interval and the resulting
 * queue is re-checked as a whole, so the shortcut remains demonstrably fair.
 */
function insertOpponentObstacle(state, forcedType, rng) {
  const difficulty = state.difficulty;
  const verticalSpeed = 1 / difficulty.verticalTime;
  const gates = state.gates;
  const firstIndex = firstInvisibleGateIndex(state);
  if (firstIndex < 0) return { ok: false, reason: 'unavailable' };
  const firstInvisible = gates[firstIndex];
  const prefix = gates.slice(0, firstIndex);
  const reach = projectQueueReach(state, state.y, prefix);
  const scale = opponentObstacleScale({ opponent: true, type: forcedType });
  const baseArrival = Math.max(
    firstInvisible.arrival,
    opponentInsertionArrival(state, scale),
  );
  let built = null;
  let arrival = baseArrival;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (attempt > 0) arrival += difficulty.spacing * 0.85;
    const [low, high] = expandReach(
      reach.low,
      reach.high,
      Math.max(0, arrival - reach.previousTime),
      verticalSpeed,
    );
    const candidate = buildGate({
      arrival,
      reachLow: low,
      reachHigh: high,
      difficulty,
      rng,
      forcedType,
    });
    if (candidate) {
      built = candidate;
      break;
    }
  }
  if (!built) return { ok: false, reason: 'unavailable' };
  const colorIndex = insertionColor(gates, firstIndex);
  for (let gapAttempt = 0; gapAttempt < 5; gapAttempt += 1) {
    const extraGap = difficulty.spacing * (1 + gapAttempt * 0.4);
    const shift = arrival - firstInvisible.arrival + extraGap;
    const newGate = {
      ...built.gate,
      colorIndex,
      crossTime: difficulty.crossTime,
      type: forcedType,
      style: OBSTACLE_STYLE_BY_TYPE[forcedType],
      opponent: true,
      id: state.nextId,
    };
    const shifted = gates
      .slice(firstIndex)
      .map((gate) => ({ ...gate, arrival: gate.arrival + shift }));
    const candidateGates = [...prefix, newGate, ...shifted];
    if (
      isChainSolvable({
        startY: state.y,
        gates: candidateGates,
        difficulty,
      })
    ) {
      state.gates = candidateGates;
      state.nextId += 1;
      return { ok: true, gate: newGate };
    }
  }
  return { ok: false, reason: 'unavailable' };
}

/**
 * Second-screen action: insert a player-chosen obstacle in front of the
 * first still-invisible gate. The gap is still generated and certified by
 * the game, and the visible queue is left untouched.
 */
export function addObstacleToQueue(state, type, rng = Math.random) {
  if (
    !state ||
    state.phase !== 'playing' ||
    !Array.isArray(state.gates) ||
    state.gates.length === 0
  ) {
    return { ok: false, reason: 'inactive' };
  }
  if (!OBSTACLE_TYPES.includes(type)) return { ok: false, reason: 'invalid-type' };
  if (state.gates.length >= REMOTE_QUEUE_LIMIT) {
    return { ok: false, reason: 'queue-full' };
  }
  return insertOpponentObstacle(state, type, rng);
}

function gatewaySafeHalf(gate, difficulty, clearance) {
  const verticalSpeed = 1 / difficulty.verticalTime;
  return Math.max(
    0.01,
    gate.gapHalf - PLAYER_RADIUS - verticalSpeed * clearance - SAFETY_MARGIN,
  );
}

function crash(state, events, reason, y, gateId = null) {
  state.phase = 'ended';
  state.deathReason = reason;
  state.deathY = clamp(y, 0, 1);
  state.deathGateId = gateId;
  state.hold = false;
  events.push({
    type: 'crash',
    reason,
    gateId,
    score: state.score,
    stage: state.stage,
    obstaclesCleared: state.obstaclesCleared,
    stageProgress: state.stageProgress,
    y: state.deathY,
    x: PLAYER_X,
  });
}

/**
 * Advance one small chunk of game time with fixed 120 Hz substeps. Normal
 * play tops the future queue back up to four gates after each clearing. A
 * second-screen player may append gates above that baseline; those extra
 * gates occupy future top-up slots until the normal four-gate horizon returns.
 */
export function stepRound(state, dt, rng = Math.random) {
  const events = [];
  if (!state || state.phase !== 'playing') return events;
  const total = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.25);
  let remaining = total;
  let guard = 0;

  while (remaining > EPSILON && state.phase === 'playing' && guard < 1200) {
    guard += 1;
    const step = Math.min(SUBSTEP_SECONDS, remaining);
    remaining -= step;
    const difficulty = state.difficulty;
    const verticalSpeed = 1 / difficulty.verticalTime;
    state.elapsed += step;
    state.scroll += step / difficulty.crossTime;
    state.y += (state.hold ? -1 : 1) * verticalSpeed * step;
    // The corridor walls are soft limits: touching them is safe and simply
    // stops the player there. Only obstacle collisions end the round.
    state.y = clamp(state.y, PLAYER_RADIUS, 1 - PLAYER_RADIUS);

    let hitGate = null;
    for (const gate of state.gates) {
      const gateX = PLAYER_X + (gate.arrival - state.elapsed) / gateCrossTime(gate, difficulty);
      const overlapping =
        Math.abs(gateX - PLAYER_X) <=
        GATE_HALF_W * opponentObstacleScale(gate) + PLAYER_HALF_W + EPSILON;
      if (!overlapping) continue;
      let insideGap;
      if (gate.style === 'cars') {
        // Only the car body band is solid; the gap above is the certified
        // route and the space below the cars is also open.
        const convoy = carConvoyAt(gate, state.elapsed);
        insideGap =
          state.y <= convoy.top - PLAYER_RADIUS + EPSILON ||
          state.y >= convoy.bottom + PLAYER_RADIUS - EPSILON;
      } else {
        const edges = gateEdgesAt(gate, state.elapsed);
        if (gate.style === 'ground') {
          // Cone barriers sit at the bottom of the road: stay above them.
          insideGap = state.y <= edges.gapBottom - PLAYER_RADIUS + EPSILON;
        } else if (gate.style === 'overhead') {
          // Gantries / overpasses hang from the top: stay below them.
          insideGap = state.y >= edges.gapTop + PLAYER_RADIUS - EPSILON;
        } else {
          insideGap =
            state.y >= edges.gapTop + PLAYER_RADIUS - EPSILON &&
            state.y <= edges.gapBottom - PLAYER_RADIUS + EPSILON;
        }
      }
      if (!insideGap) {
        hitGate = gate;
        break;
      }
    }
    if (hitGate) {
      crash(state, events, 'gate', state.y, hitGate.id);
      break;
    }

    const cleared = state.gates.filter(
      (gate) => state.elapsed >= gate.arrival + gateClearanceSeconds(gate, difficulty),
    );
    if (cleared.length > 0) {
      const clearedIds = new Set(cleared.map((gate) => gate.id));
      state.gates = state.gates.filter((gate) => !clearedIds.has(gate.id));
      for (const gate of cleared) state.passed.push({ ...gate, passed: true });
      for (const gate of cleared) {
        state.obstaclesCleared += 1;
        state.stageProgress = state.obstaclesCleared % OBSTACLES_PER_POINT;
        const pointGained = state.stageProgress === 0;
        if (pointGained) {
          state.score += 1;
          state.stage = state.score + 1;
          state.difficulty = difficultyFor(state.score);
        }
        events.push({
          type: 'gateClear',
          gateId: gate.id,
          progress: state.stageProgress,
          pointGained,
          score: state.score,
          stage: state.stage,
          stageProgress: state.stageProgress,
          obstaclesCleared: state.obstaclesCleared,
          y: state.y,
          x: PLAYER_X,
          colorIndex: gate.colorIndex,
        });
        if (state.gates.length < PRELOAD_AHEAD) {
          appendNextObstacle(state, state.y, rng);
        }
      }
    }
    // Passed obstacles keep travelling left and are only dropped once they are
    // completely outside the viewport (including their side brackets).
    if (state.passed.length > 0) {
      state.passed = state.passed.filter(
        (gate) =>
          PLAYER_X + (gate.arrival - state.elapsed) / gateCrossTime(gate, difficulty) > -0.07,
      );
    }
  }
  return events;
}

export function serializeRound(state) {
  return JSON.parse(JSON.stringify(state));
}

function assertFiniteNumberSafe(value, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError('Invalid saved state');
  }
}

export function restoreRound(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.version !== STATE_VERSION || raw.phase !== 'playing') return null;
  try {
    assertFiniteNumberSafe(raw.score, 0, 1e9);
    assertFiniteNumberSafe(raw.stage, 1, 1e9);
    assertFiniteNumberSafe(raw.stageProgress, 0, OBSTACLES_PER_POINT - 1);
    assertFiniteNumberSafe(raw.obstaclesCleared, 0, 1e9);
    assertFiniteNumberSafe(raw.elapsed, 0, 1e9);
    assertFiniteNumberSafe(raw.scroll, 0, 1e9);
    assertFiniteNumberSafe(raw.y, PLAYER_RADIUS - 0.001, 1 - PLAYER_RADIUS + 0.001);
    if (!Number.isInteger(raw.score) || !Number.isInteger(raw.stage)) return null;
    if (raw.stage !== raw.score + 1) return null;
    if (!Number.isInteger(raw.obstaclesCleared)) return null;
    if (raw.score !== Math.floor(raw.obstaclesCleared / OBSTACLES_PER_POINT)) return null;
    if (raw.stageProgress !== raw.obstaclesCleared % OBSTACLES_PER_POINT) return null;
    if (!Array.isArray(raw.gates) || raw.gates.length < 1) return null;
    if (raw.gates.length > REMOTE_QUEUE_LIMIT) return null;
    if (!Array.isArray(raw.passed)) return null;
    if (raw.lastType !== null && !OBSTACLE_TYPES.includes(raw.lastType)) return null;
    if (!Number.isInteger(raw.nextId) || raw.nextId < 1) return null;
    if (!Number.isInteger(raw.colorCursor) || raw.colorCursor < 0 || raw.colorCursor >= GATE_COLORS) {
      return null;
    }
    const difficulty = raw.difficulty;
    if (!difficulty) return null;
    for (const key of ['crossTime', 'verticalTime', 'gapHalf', 'spacing']) {
      if (!Number.isFinite(difficulty[key]) || difficulty[key] <= 0) return null;
    }
    let previousArrival = -Infinity;
    for (const gate of raw.gates) {
      if (!usableGate(gate) || gate.arrival <= previousArrival) return null;
      previousArrival = gate.arrival;
    }
    for (const gate of raw.passed) {
      if (!usableGate(gate)) return null;
    }
    const state = JSON.parse(JSON.stringify(raw));
    state.hold = false;
    return state;
  } catch {
    return null;
  }
}

function usableGate(gate) {
  if (!gate || typeof gate !== 'object') return false;
  const { type, style, crossTime, arrival, gapTop, gapBottom, gapHalf, seed } = gate;
  return (
    typeof type === 'string' &&
    OBSTACLE_TYPES.includes(type) &&
    style === OBSTACLE_STYLE_BY_TYPE[type] &&
    Number.isFinite(crossTime) &&
    crossTime > 0 &&
    Number.isFinite(arrival) &&
    Number.isFinite(gapTop) &&
    Number.isFinite(gapBottom) &&
    Number.isFinite(gapHalf) &&
    Number.isFinite(seed) &&
    gapTop >= 0 &&
    gapBottom <= 1 &&
    gapTop < gapBottom &&
    (gate.opponent === undefined || typeof gate.opponent === 'boolean')
  );
}
