import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CAR_CONVOY,
  GATE_COLORS,
  GATE_HALF_W,
  OBSTACLE_MOTION,
  OBSTACLE_STYLE_BY_TYPE,
  OPPONENT_CAR_SCALE,
  OPPONENT_GATE_SCALE,
  PLAYER_HALF_W,
  PLAYER_RADIUS,
  PLAYER_X,
  addObstacleToQueue,
  createRound,
  difficultyFor,
  firstInvisibleGateIndex,
  carConvoyAt,
  carConvoyScale,
  gateEdgesAt,
  generateObstacleChain,
  isChainSolvable,
  opponentObstacleScale,
  restoreRound,
  serializeRound,
  setHold,
  stepRound,
} from '../site/src/wave-core.js';
import {
  OBSTACLES_PER_POINT,
  PRELOAD_AHEAD,
  REMOTE_QUEUE_LIMIT,
} from '../site/src/config.js';

function mulberry32(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextGate(state) {
  return state.gates[0] ?? null;
}

function putPlayerJustBefore(state, gate, remainingFraction = 0.55) {
  const window = (GATE_HALF_W + PLAYER_HALF_W) * gate.crossTime;
  state.elapsed = gate.arrival - window * remainingFraction;
  state.scroll = state.elapsed / gate.crossTime;
  return window;
}

function steerAt(gate, state) {
  setHold(state, state.y > (gate.gapTop + gate.gapBottom) / 2 + 0.002);
}

function runBot(seed, maxPoints) {
  const rng = mulberry32(seed);
  const state = createRound({ rng });
  let guard = 0;
  while (state.phase === 'playing' && state.score < maxPoints && guard < 400000) {
    guard += 1;
    const gate = nextGate(state);
    if (!gate) break;
    const desired = (gate.gapTop + gate.gapBottom) / 2;
    setHold(state, state.y > desired + 0.002);
    stepRound(state, 1 / 120, rng);
  }
  return { state, guard };
}

test('start always preloads four future obstacles and the first three use all gate colors', () => {
  assert.equal(PRELOAD_AHEAD, 4);
  assert.equal(OBSTACLES_PER_POINT, 3);
  for (const score of [0, 1, 2, 5, 12, 24, 40]) {
    for (let seed = 0; seed < 16; seed += 1) {
      const rng = mulberry32(seed * 997 + score * 31 + 7);
      const startY = 0.3 + rng() * 0.4;
      const chain = generateObstacleChain({ score, startY, count: PRELOAD_AHEAD, rng });
      assert.equal(chain.gates.length, PRELOAD_AHEAD);
      assert.equal('portal' in chain, false);
      for (let index = 0; index < chain.gates.length; index += 1) {
        const gate = chain.gates[index];
        assert.ok(gate.gapTop > 0 && gate.gapTop < gate.gapBottom && gate.gapBottom < 1);
        assert.ok(gate.gapHalf > 0.13);
        assert.ok(gate.colorIndex >= 0 && gate.colorIndex < GATE_COLORS);
        assert.ok(gate.type in OBSTACLE_STYLE_BY_TYPE);
        assert.equal(gate.style, OBSTACLE_STYLE_BY_TYPE[gate.type]);
        assert.equal(gate.crossTime, chain.difficulty.crossTime);
        if (index > 0) assert.ok(gate.arrival > chain.gates[index - 1].arrival);
      }
      assert.deepEqual(
        new Set(chain.gates.slice(0, 3).map((gate) => gate.colorIndex)).size,
        3,
      );
    }
  }
});

test('generated obstacles cover all car-world types with matching collision styles', () => {
  const types = new Set();
  const styles = new Set();
  for (const score of [0, 1, 2, 5, 12, 24, 40]) {
    for (let seed = 0; seed < 16; seed += 1) {
      const rng = mulberry32(seed * 613 + score * 149 + 11);
      const startY = 0.3 + rng() * 0.4;
      const chain = generateObstacleChain({
        score,
        startY,
        count: PRELOAD_AHEAD + 4,
        rng,
      });
      for (const gate of chain.gates) {
        assert.ok(gate.type in OBSTACLE_STYLE_BY_TYPE, `unknown type ${gate.type}`);
        assert.equal(gate.style, OBSTACLE_STYLE_BY_TYPE[gate.type]);
        const center = (gate.gapTop + gate.gapBottom) / 2;
        if (gate.style === 'cars') {
          assert.equal(gate.type, 'slowcar');
          assert.ok(center <= 0.44 + 1e-6, `slow-car convoy at ${center}`);
          assert.ok(gate.gapBottom + CAR_CONVOY.totalHeight <= 1 + 1e-9);
        } else if (gate.style === 'ground') {
          assert.equal(gate.type, 'cones');
          assert.ok(center <= 0.44 + 1e-6, `ground hazard at ${center}`);
          assert.ok(1 - gate.gapBottom >= 0.3, 'ground hazards must be tall');
        } else if (gate.style === 'overhead') {
          assert.ok(center >= 0.56 - 1e-6, `overhead hazard at ${center}`);
          assert.ok(gate.gapTop >= 0.3, 'overhead hazards must be tall');
        } else {
          assert.ok(center > 0.44 - 1e-6 && center < 0.56 + 1e-6, `roadwork at ${center}`);
        }
        types.add(gate.type);
        styles.add(gate.style);
      }
      assert.equal(chain.lastType, chain.gates[chain.gates.length - 1].type);
    }
  }
  for (const type of ['slowcar', 'cones', 'roadwork', 'gantry', 'overpass']) {
    assert.ok(types.has(type), `expected to encounter ${type}`);
  }
  assert.deepEqual([...styles].sort(), ['cars', 'gate', 'ground', 'overhead']);
});

test('generated obstacle chains are reachable across the whole difficulty curve', () => {
  let checked = 0;
  for (const score of [0, 1, 2, 3, 5, 8, 12, 18, 24, 35, 60, 100]) {
    for (let seed = 0; seed < 40; seed += 1) {
      const rng = mulberry32(seed * 7919 + score * 101 + 3);
      const startY = PLAYER_RADIUS + 0.005 + rng() * (1 - 2 * PLAYER_RADIUS - 0.01);
      const chain = generateObstacleChain({
        score,
        startY,
        count: PRELOAD_AHEAD + 2,
        rng,
      });
      assert.equal(
        isChainSolvable({ startY, gates: chain.gates, difficulty: chain.difficulty }),
        true,
        `score ${score}, seed ${seed}`,
      );
      checked += 1;
    }
  }
  assert.equal(checked, 12 * 40);
});

test('difficulty never gets easier as the score climbs', () => {
  let previous = difficultyFor(0);
  for (let score = 1; score <= 40; score += 1) {
    const current = difficultyFor(score);
    assert.ok(current.crossTime <= previous.crossTime);
    assert.ok(current.verticalTime <= previous.verticalTime);
    assert.ok(current.gapHalf <= previous.gapHalf);
    assert.ok(current.spacing <= previous.spacing);
    previous = current;
  }
});

test('cones, roadwork and gantries stretch without closing planned gaps', () => {
  const cases = [
    { type: 'cones', style: 'ground', gapTop: 0.18, gapBottom: 0.5, moving: ['gapBottom'] },
    {
      type: 'roadwork',
      style: 'gate',
      gapTop: 0.3,
      gapBottom: 0.7,
      moving: ['gapTop', 'gapBottom'],
    },
    { type: 'gantry', style: 'overhead', gapTop: 0.5, gapBottom: 0.88, moving: ['gapTop'] },
    { type: 'overpass', style: 'overhead', gapTop: 0.5, gapBottom: 0.88, moving: [] },
  ];
  for (const item of cases) {
    const { moving, ...geometry } = item;
    const motion = OBSTACLE_MOTION[item.type];
    const gate = { ...geometry, arrival: 7, seed: 0.37 };
    const ranges = {
      gapTop: [Infinity, -Infinity],
      gapBottom: [Infinity, -Infinity],
    };
    for (let index = 0; index <= 120; index += 1) {
      const edges = gateEdgesAt(gate, gate.arrival + (motion.period * index) / 120);
      if (gate.style === 'ground') {
        assert.equal(edges.gapTop, gate.gapTop);
        assert.ok(edges.gapBottom >= gate.gapBottom - 1e-9);
      } else if (gate.style === 'overhead') {
        assert.equal(edges.gapBottom, gate.gapBottom);
        assert.ok(edges.gapTop <= gate.gapTop + 1e-9);
      } else {
        assert.ok(edges.gapTop <= gate.gapTop + 1e-9);
        assert.ok(edges.gapBottom >= gate.gapBottom - 1e-9);
      }
      for (const key of ['gapTop', 'gapBottom']) {
        ranges[key][0] = Math.min(ranges[key][0], edges[key]);
        ranges[key][1] = Math.max(ranges[key][1], edges[key]);
      }
    }
    for (const key of ['gapTop', 'gapBottom']) {
      const span = ranges[key][1] - ranges[key][0];
      if (motion.amplitude > 0 && moving.includes(key)) {
        assert.ok(
          span > motion.amplitude * 0.9,
          `${item.type} ${key} should visibly stretch`,
        );
      } else {
        assert.ok(span < 1e-9, `${item.type} ${key} should stay put`);
      }
    }
  }
  assert.equal(OBSTACLE_MOTION.overpass.amplitude, 0);
});

test('slow-car convoy shows 2–3 stacked side-view cars without closing the safe gap', () => {
  assert.equal(CAR_CONVOY.lanes, 3);
  assert.equal(
    CAR_CONVOY.totalHeight,
    3 * CAR_CONVOY.carHeight + 2 * CAR_CONVOY.gap,
  );
  assert.equal(OBSTACLE_MOTION.slowcar.amplitude, CAR_CONVOY.step);

  const gate = {
    type: 'slowcar',
    style: 'cars',
    seed: 0.37,
    arrival: 7,
    gapTop: 0.2,
    gapBottom: 0.48,
    gapHalf: 0.14,
  };
  const motion = OBSTACLE_MOTION.slowcar;
  let minTop = Infinity;
  let maxTop = -Infinity;
  let minHeight = Infinity;
  let maxHeight = -Infinity;
  for (let index = 0; index <= 120; index += 1) {
    const band = carConvoyAt(gate, gate.arrival + (motion.period * index) / 120);
    assert.ok(band.top >= gate.gapBottom - 1e-9, 'the car band never enters the certified gap');
    assert.ok(band.bottom <= 1 + 1e-9);
    assert.ok(
      Math.abs(band.bottom - (gate.gapBottom + CAR_CONVOY.totalHeight)) < 1e-9,
      'the bottom of the convoy stays fixed',
    );
    minTop = Math.min(minTop, band.top);
    maxTop = Math.max(maxTop, band.top);
    minHeight = Math.min(minHeight, band.bottom - band.top);
    maxHeight = Math.max(maxHeight, band.bottom - band.top);
  }
  assert.ok(maxTop - minTop > CAR_CONVOY.step * 0.9, 'the top lane visibly extends and retracts');
  assert.ok(
    Math.abs(maxHeight - CAR_CONVOY.totalHeight) < CAR_CONVOY.step * 0.05,
    'all three lanes show at full extension',
  );
  assert.ok(
    Math.abs(minHeight - (2 * CAR_CONVOY.carHeight + CAR_CONVOY.gap)) <
      CAR_CONVOY.step * 0.05,
    'the retracted band is exactly two cars high',
  );
});

test('opponent slow-car gates are marked and the whole convoy is 2.5x larger', () => {
  assert.equal(OPPONENT_CAR_SCALE, 2.5);
  const state = createRound({ rng: mulberry32(51234) });
  assert.equal(carConvoyScale(state.gates[0]), 1);
  const added = addObstacleToQueue(state, 'slowcar', mulberry32(61234));
  assert.equal(added.ok, true);
  assert.equal(added.gate.opponent, true);
  assert.equal(carConvoyScale(added.gate), OPPONENT_CAR_SCALE);

  const base = {
    ...added.gate,
    seed: 0,
    arrival: 20,
    gapTop: 0.2,
    gapBottom: 0.4,
  };
  const normal = { ...base, opponent: false };
  const big = { ...base, opponent: true };
  let normalMax = 0;
  let bigMax = 0;
  let bigMin = Infinity;
  for (let index = 0; index <= 120; index += 1) {
    const time = base.arrival + (OBSTACLE_MOTION.slowcar.period * index) / 120;
    const normalBand = carConvoyAt(normal, time);
    const bigBand = carConvoyAt(big, time);
    normalMax = Math.max(normalMax, normalBand.bottom - normalBand.top);
    bigMax = Math.max(bigMax, bigBand.bottom - bigBand.top);
    bigMin = Math.min(bigMin, bigBand.bottom - bigBand.top);
    assert.ok(bigBand.top >= base.gapBottom - 1e-9, 'the larger convoy never enters the safe gap');
    assert.ok(bigBand.bottom <= 1 + 1e-9);
  }
  assert.ok(Math.abs(normalMax - CAR_CONVOY.totalHeight) < 1e-9);
  assert.ok(Math.abs(bigMax - CAR_CONVOY.totalHeight * OPPONENT_CAR_SCALE) < 1e-9);
  assert.ok(
    Math.abs(
      bigMin - (CAR_CONVOY.totalHeight - CAR_CONVOY.step) * OPPONENT_CAR_SCALE,
    ) < 1e-9,
  );

  const restored = restoreRound(serializeRound(state));
  assert.ok(restored);
  const restoredGate = restored.gates.find((gate) => gate.id === added.gate.id);
  assert.ok(restoredGate);
  assert.equal(restoredGate.opponent, true);
  assert.equal(carConvoyScale(restoredGate), OPPONENT_CAR_SCALE);
});

test('opponent slow-car wider and taller body catches a player outside the normal car band', () => {
  function run(opponent, { y, delta, dt }) {
    const state = createRound({ rng: mulberry32(8888) });
    const gate = state.gates[0];
    Object.assign(gate, {
      type: 'slowcar',
      style: 'cars',
      gapTop: 0.2,
      gapBottom: 0.48,
      gapHalf: 0.14,
      seed: 0,
    });
    if (opponent) gate.opponent = true;
    state.elapsed = gate.arrival - delta * gate.crossTime;
    state.scroll = 0;
    state.y = y;
    setHold(state, true);
    const events = stepRound(state, dt, mulberry32(7777));
    return { state, events };
  }

  const normalHeight = run(false, { y: 0.70, delta: 0.02, dt: 0.02 });
  const bigHeight = run(true, { y: 0.70, delta: 0.02, dt: 0.02 });
  assert.equal(normalHeight.state.phase, 'playing');
  assert.equal(normalHeight.events.some((event) => event.type === 'crash'), false);
  assert.ok(bigHeight.events.some((event) => event.type === 'crash'));
  assert.equal(bigHeight.state.phase, 'ended');

  const normalWidth = run(false, { y: 0.50, delta: 0.04, dt: 1 / 120 });
  const bigWidth = run(true, { y: 0.50, delta: 0.04, dt: 1 / 120 });
  assert.equal(normalWidth.state.phase, 'playing');
  assert.ok(bigWidth.events.some((event) => event.type === 'crash'));
});

test('greedy controller can pass an opponent enlarged slow car above its taller band', () => {
  for (let seed = 1; seed <= 8; seed += 1) {
    const state = createRound({ rng: mulberry32(seed * 331) });
    const added = addObstacleToQueue(state, 'slowcar', mulberry32(seed * 991));
    assert.equal(added.ok, true);
    let clearedOpponent = false;
    let guard = 0;
    while (state.phase === 'playing' && guard < 400000) {
      guard += 1;
      const gate = state.gates[0];
      assert.ok(gate, 'the queue must not run empty');
      setHold(state, state.y > (gate.gapTop + gate.gapBottom) / 2 + 0.002);
      const events = stepRound(state, 1 / 120, mulberry32(seed * 1777 + guard));
      clearedOpponent = events.some(
        (event) => event.type === 'gateClear' && event.gateId === added.gate.id,
      );
      if (clearedOpponent) break;
    }
    assert.equal(state.phase, 'playing', `seed ${seed}: the enlarged car must be passable`);
    assert.equal(clearedOpponent, true, `seed ${seed}: the opponent slow car should be cleared`);
  }
});

test('other opponent gate types are 2x wide and the controller can pass them', () => {
  const types = ['cones', 'roadwork', 'gantry', 'overpass'];
  for (const type of types) {
    for (let seed = 1; seed <= 4; seed += 1) {
      const state = createRound({ rng: mulberry32(seed * 507 + 11) });
      assert.equal(opponentObstacleScale(state.gates[0]), 1);
      const added = addObstacleToQueue(state, type, mulberry32(seed * 733 + 5));
      assert.equal(added.ok, true);
      assert.equal(added.gate.opponent, true);
      assert.equal(opponentObstacleScale(added.gate), OPPONENT_GATE_SCALE);
      assert.equal(OPPONENT_GATE_SCALE, 2);
      let clearedOpponent = false;
      let guard = 0;
      while (state.phase === 'playing' && guard < 400000) {
        guard += 1;
        const gate = state.gates[0];
        assert.ok(gate);
        setHold(state, state.y > (gate.gapTop + gate.gapBottom) / 2 + 0.002);
        const events = stepRound(state, 1 / 120, mulberry32(seed * 1777 + guard));
        clearedOpponent = events.some(
          (event) => event.type === 'gateClear' && event.gateId === added.gate.id,
        );
        if (clearedOpponent) break;
      }
      assert.equal(state.phase, 'playing', `${type} seed ${seed}: the 2x gate must be passable`);
      assert.equal(clearedOpponent, true, `${type} seed ${seed}: the added gate should be cleared`);
    }
  }

  function collide(opponent) {
    const state = createRound({ rng: mulberry32(7002) });
    const gate = state.gates[0];
    Object.assign(gate, {
      type: 'roadwork',
      style: 'gate',
      gapTop: 0.3,
      gapBottom: 0.7,
      gapHalf: 0.2,
      seed: 0,
    });
    if (opponent) gate.opponent = true;
    state.elapsed = gate.arrival - 0.04 * gate.crossTime;
    state.scroll = 0;
    state.y = 0.2;
    setHold(state, true);
    return { state, events: stepRound(state, 1 / 120, mulberry32(999)) };
  }

  const normal = collide(false);
  const big = collide(true);
  assert.equal(normal.state.phase, 'playing');
  assert.ok(big.events.some((event) => event.type === 'crash'));
});

test('greedy controller clears a long streaming chain for every tested seed', () => {
  for (let seed = 1; seed <= 25; seed += 1) {
    const { state } = runBot(seed * 41, 12);
    assert.equal(state.phase, 'playing', `seed ${seed} crashed at stage ${state.stage}`);
    assert.ok(state.score >= 12, `seed ${seed} only earned ${state.score} points`);
    assert.equal(state.score, Math.floor(state.obstaclesCleared / OBSTACLES_PER_POINT));
    assert.equal(state.stageProgress, state.obstaclesCleared % OBSTACLES_PER_POINT);
    assert.equal(state.stage, state.score + 1);
    assert.equal(state.gates.length, PRELOAD_AHEAD);
  }
});

test('clearing one obstacle immediately preloads exactly one new future obstacle', () => {
  const rng = mulberry32(424242);
  const state = createRound({ rng });
  assert.equal(state.gates.length, PRELOAD_AHEAD);
  assert.equal(state.score, 0);
  const initialIds = new Set(state.gates.map((gate) => gate.id));
  const previousLastArrival = state.gates[state.gates.length - 1].arrival;
  let clearedEvent = null;
  let guard = 0;
  while (!clearedEvent && guard < 20000) {
    guard += 1;
    const gate = nextGate(state);
    const desired = (gate.gapTop + gate.gapBottom) / 2;
    setHold(state, state.y > desired + 0.002);
    const events = stepRound(state, 1 / 120, rng);
    clearedEvent = events.find((event) => event.type === 'gateClear') ?? null;
  }
  assert.ok(clearedEvent, 'expected the first gate to clear');
  assert.equal(clearedEvent.pointGained, false);
  assert.equal(clearedEvent.progress, 1);
  assert.equal(state.score, 0);
  assert.equal(state.stageProgress, 1);
  assert.equal(state.gates.length, PRELOAD_AHEAD);
  const newIds = state.gates.map((gate) => gate.id).filter((id) => !initialIds.has(id));
  assert.equal(newIds.length, 1);
  assert.ok(state.gates[state.gates.length - 1].arrival > previousLastArrival);
  assert.ok(
    state.gates[state.gates.length - 1].arrival - state.elapsed >
      (1.12 - PLAYER_X) * state.difficulty.crossTime,
    'the newly preloaded gate must still be beyond the right edge when created',
  );
});

const REMOTE_TYPES = ['slowcar', 'cones', 'roadwork', 'gantry', 'overpass'];

test('second-screen player inserts every obstacle type into the first invisible slot', () => {
  for (const seed of [3, 17, 71, 211]) {
    for (const type of REMOTE_TYPES) {
      const state = createRound({ rng: mulberry32(seed * 613 + 5) });
      const beforeCount = state.gates.length;
      const insertionIndex = firstInvisibleGateIndex(state);
      const firstInvisibleId = state.gates[insertionIndex]?.id;
      const result = addObstacleToQueue(state, type, mulberry32(seed * 811 + 23));
      assert.equal(result.ok, true, `${type} should be addable for seed ${seed}`);
      assert.equal(result.gate.type, type);
      assert.equal(result.gate.style, OBSTACLE_STYLE_BY_TYPE[type]);
      assert.equal(state.gates.length, beforeCount + 1);
      assert.ok(insertionIndex >= 0);
      assert.equal(state.gates[insertionIndex], result.gate);
      assert.equal(state.gates[insertionIndex + 1]?.id, firstInvisibleId);
      assert.ok(
        state.gates.indexOf(result.gate) < state.gates.length - 1,
        'an insertion must push an existing gate rather than sit at the queue tail',
      );
      assert.ok(result.gate.arrival < state.gates[insertionIndex + 1].arrival);
      assert.ok(
        result.gate.gapHalf < state.difficulty.gapHalf,
        `${type} should be harder than the current random difficulty`,
      );
      assert.ok(result.gate.gapHalf >= 0.12);
      const center = (result.gate.gapTop + result.gate.gapBottom) / 2;
      if (type === 'slowcar' || type === 'cones') {
        assert.ok(center <= 0.44 + 1e-9);
        assert.ok(1 - result.gate.gapBottom >= 0.25);
      } else if (type === 'roadwork') {
        assert.ok(center > 0.44 && center < 0.56);
      } else {
        assert.ok(center >= 0.56 - 1e-9);
        assert.ok(result.gate.gapTop >= 0.25);
      }
      assert.ok(
        isChainSolvable({
          startY: state.y,
          gates: state.gates,
          difficulty: state.difficulty,
        }),
        `${type} must leave a reachable chain for seed ${seed}`,
      );
    }
  }
});

test('second-screen additions stay reachable late in an active run', () => {
  for (let index = 0; index < REMOTE_TYPES.length; index += 1) {
    const { state } = runBot(9100 + index, 6);
    assert.equal(state.phase, 'playing');
    const type = REMOTE_TYPES[index];
    const insertionIndex = firstInvisibleGateIndex(state);
    const added = addObstacleToQueue(state, type, mulberry32(4700 + index));
    assert.equal(added.ok, true);
    assert.equal(state.gates[insertionIndex], added.gate);
    assert.equal(added.gate.type, type);
    assert.ok(added.gate.gapHalf < state.difficulty.gapHalf);
    assert.ok(
      isChainSolvable({
        startY: state.y,
        gates: state.gates,
        difficulty: state.difficulty,
      }),
    );
  }
});

test('second-screen additions stop at the queue cap and reject invalid or inactive calls', () => {
  const state = createRound({ rng: mulberry32(818181) });
  assert.equal(addObstacleToQueue(state, 'portal').reason, 'invalid-type');
  for (let index = 0; index < REMOTE_QUEUE_LIMIT - PRELOAD_AHEAD; index += 1) {
    assert.equal(addObstacleToQueue(state, REMOTE_TYPES[index % REMOTE_TYPES.length]).ok, true);
  }
  assert.equal(state.gates.length, REMOTE_QUEUE_LIMIT);
  const full = addObstacleToQueue(state, 'cones');
  assert.equal(full.ok, false);
  assert.equal(full.reason, 'queue-full');
  assert.equal(state.gates.length, REMOTE_QUEUE_LIMIT);
  assert.equal(addObstacleToQueue({ ...state, phase: 'ended' }, 'cones').reason, 'inactive');
  assert.equal(addObstacleToQueue(null, 'cones').reason, 'inactive');
});

test('second-screen additions consume upcoming random top-up slots until four gates remain', () => {
  const rng = mulberry32(606060);
  const state = createRound({ rng });
  assert.equal(addObstacleToQueue(state, 'cones', rng).ok, true);
  assert.equal(addObstacleToQueue(state, 'gantry', rng).ok, true);
  assert.equal(state.gates.length, PRELOAD_AHEAD + 2);
  const nextIdsAtClears = [];
  const lengthsAtClears = [];
  let guard = 0;
  while (lengthsAtClears.length < 4 && guard < 200000) {
    guard += 1;
    const gate = nextGate(state);
    assert.ok(gate);
    steerAt(gate, state);
    const previousCleared = state.obstaclesCleared;
    stepRound(state, 1 / 120, rng);
    if (state.obstaclesCleared > previousCleared) {
      for (let i = previousCleared; i < state.obstaclesCleared; i += 1) {
        lengthsAtClears.push(state.gates.length);
        nextIdsAtClears.push(state.nextId);
      }
    }
  }
  assert.equal(state.phase, 'playing');
  assert.deepEqual(lengthsAtClears, [5, 4, 4, 4]);
  assert.equal(nextIdsAtClears[0], nextIdsAtClears[1], 'no random top-up while extras remain');
  assert.equal(nextIdsAtClears[2], nextIdsAtClears[1] + 1, 'random top-up resumes below four');
  assert.equal(nextIdsAtClears[3], nextIdsAtClears[2] + 1);
});

test('remote additions survive snapshot round-trip in the future queue', () => {
  const rng = mulberry32(919191);
  const state = createRound({ rng });
  assert.equal(addObstacleToQueue(state, 'gantry', rng).ok, true);
  assert.equal(addObstacleToQueue(state, 'cones', rng).ok, true);
  const restored = restoreRound(serializeRound(state));
  assert.ok(restored);
  assert.equal(restored.gates.length, PRELOAD_AHEAD + 2);
  assert.deepEqual(
    restored.gates.map((gate) => [gate.id, gate.type, gate.style]),
    state.gates.map((gate) => [gate.id, gate.type, gate.style]),
  );
  assert.ok(
    isChainSolvable({
      startY: restored.y,
      gates: restored.gates,
      difficulty: restored.difficulty,
    }),
  );
});

test('score rises by exactly one for every three cleared obstacles, continuously', () => {
  const rng = mulberry32(271828);
  const state = createRound({ rng });
  let cleared = 0;
  let guard = 0;
  while (state.score < 4 && state.phase === 'playing' && guard < 200000) {
    guard += 1;
    const gate = nextGate(state);
    const desired = (gate.gapTop + gate.gapBottom) / 2;
    setHold(state, state.y > desired + 0.002);
    const events = stepRound(state, 1 / 120, rng);
    for (const event of events) {
      if (event.type !== 'gateClear') continue;
      cleared += 1;
      const gained = cleared % OBSTACLES_PER_POINT === 0;
      assert.equal(event.pointGained, gained, `cleared obstacle ${cleared}`);
      assert.equal(event.score, Math.floor(cleared / OBSTACLES_PER_POINT));
      assert.equal(event.stageProgress, cleared % OBSTACLES_PER_POINT);
      assert.equal(state.score, Math.floor(cleared / OBSTACLES_PER_POINT));
      assert.equal(state.stage, state.score + 1);
      assert.equal(state.gates.length, PRELOAD_AHEAD);
    }
  }
  assert.equal(state.phase, 'playing');
  assert.equal(cleared, 12);
  assert.equal(state.score, 4);
  assert.equal(state.stage, 5);
  assert.equal(state.stageProgress, 0);
  assert.equal(state.difficulty.crossTime, difficultyFor(4).crossTime);
  assert.ok(
    state.gates.every((gate) => Number.isFinite(gate.crossTime) && gate.crossTime > 0),
    'queued obstacles carry their own timing so difficulty changes do not move them',
  );
});

test('releasing the only control comes to rest at the bottom boundary safely', () => {
  const state = createRound({ rng: mulberry32(99) });
  setHold(state, false);
  let crashed = false;
  for (let index = 0; index < 300; index += 1) {
    const events = stepRound(state, 1 / 120, mulberry32(1000 + index));
    crashed = crashed || events.some((event) => event.type === 'crash');
  }
  assert.equal(crashed, false);
  assert.equal(state.phase, 'playing');
  assert.ok(Math.abs(state.y - (1 - PLAYER_RADIUS)) < 1e-9);
  assert.equal(state.score, 0);
});

test('holding up comes to rest at the top boundary safely', () => {
  const state = createRound({ rng: mulberry32(100) });
  setHold(state, true);
  let crashed = false;
  for (let index = 0; index < 300; index += 1) {
    const events = stepRound(state, 1 / 120, mulberry32(2000 + index));
    crashed = crashed || events.some((event) => event.type === 'crash');
  }
  assert.equal(crashed, false);
  assert.equal(state.phase, 'playing');
  assert.ok(Math.abs(state.y - PLAYER_RADIUS) < 1e-9);
});

test('roadwork gates collide above and below their gap', () => {
  const rng = mulberry32(31415);
  const state = createRound({ rng });
  const gate = state.gates[0];
  gate.type = 'roadwork';
  gate.style = 'gate';
  gate.gapTop = 0.4;
  gate.gapBottom = 0.6;
  gate.gapHalf = 0.1;
  state.y = Math.max(PLAYER_RADIUS + 0.005, gate.gapTop * 0.5);
  putPlayerJustBefore(state, gate, 0.6);
  setHold(state, false);
  let hit = null;
  for (let index = 0; index < 120 && !hit; index += 1) {
    const events = stepRound(state, 1 / 120, rng);
    hit = events.find((event) => event.type === 'crash') ?? null;
  }
  assert.ok(hit);
  assert.equal(hit.reason, 'gate');
  assert.equal(hit.gateId, gate.id);
  assert.equal(state.score, 0);
});

test('cone barriers are ground hazards with no top block', () => {
  // Hitting the ground obstacle from below ends the round.
  const hitState = createRound({ rng: mulberry32(7101) });
  const hitGate = hitState.gates[0];
  hitGate.type = 'cones';
  hitGate.style = 'ground';
  hitGate.gapTop = 0.5;
  hitGate.gapBottom = 0.7;
  hitGate.gapHalf = 0.1;
  putPlayerJustBefore(hitState, hitGate, 0.6);
  hitState.y = hitGate.gapBottom + 0.06;
  setHold(hitState, true);
  let hit = null;
  for (let index = 0; index < 120 && !hit; index += 1) {
    const events = stepRound(hitState, 1 / 120, mulberry32(7110 + index));
    if (events.some((event) => event.type === 'gateClear')) break;
    hit = events.find((event) => event.type === 'crash') ?? null;
  }
  assert.ok(hit);
  assert.equal(hit.reason, 'gate');
  assert.equal(hit.gateId, hitGate.id);

  // There is no block in the air above a cone barrier, so the player can pass
  // through the nominal gap's upper region without colliding.
  const safeState = createRound({ rng: mulberry32(7202) });
  const safeGate = safeState.gates[0];
  safeGate.type = 'cones';
  safeGate.style = 'ground';
  safeGate.gapTop = 0.5;
  safeGate.gapBottom = 0.7;
  safeGate.gapHalf = 0.1;
  putPlayerJustBefore(safeState, safeGate, 0.5);
  safeState.y = safeGate.gapTop - 0.1;
  setHold(safeState, false);
  let cleared = false;
  for (let index = 0; index < 120 && !cleared; index += 1) {
    const events = stepRound(safeState, 1 / 120, mulberry32(7210 + index));
    assert.equal(
      events.some((event) => event.type === 'crash'),
      false,
      'a ground obstacle must not block the air above it',
    );
    cleared = events.some((event) => event.type === 'gateClear');
  }
  assert.ok(cleared);
  assert.equal(safeState.phase, 'playing');
});

test('slow-car collision follows the 2/3-lane convoy band', () => {
  function run(seed) {
    const state = createRound({ rng: mulberry32(9001) });
    const gate = state.gates[0];
    Object.assign(gate, {
      type: 'slowcar',
      style: 'cars',
      gapTop: 0.2,
      gapBottom: 0.48,
      gapHalf: 0.14,
      seed,
    });
    putPlayerJustBefore(state, gate, 0.6);
    // This overlaps the top lane at full extension, but clears the two-car
    // band when the top car retracts.
    state.y = 0.47;
    setHold(state, true);
    let crash = null;
    let cleared = false;
    for (let index = 0; index < 240 && !crash && !cleared; index += 1) {
      const events = stepRound(state, 1 / 120, mulberry32(9200 + index));
      crash = events.find((event) => event.type === 'crash') ?? null;
      cleared = events.some((event) => event.type === 'gateClear');
    }
    return { state, gate, crash, cleared };
  }

  const retracted = run(0.5);
  assert.equal(retracted.crash, null, 'the retracted two-car band clears this height');
  assert.equal(retracted.cleared, true);
  assert.equal(retracted.state.phase, 'playing');
  assert.equal(retracted.state.passed[0].id, retracted.gate.id);

  const extended = run(0);
  assert.ok(extended.crash, 'the fully extended three-car band blocks this height');
  assert.equal(extended.crash.reason, 'gate');
  assert.equal(extended.crash.gateId, extended.gate.id);
  assert.equal(extended.state.phase, 'ended');
});

test('gantries and overpasses are overhead hazards with no bottom block', () => {
  // Hitting an overhead obstacle from above ends the round.
  const hitState = createRound({ rng: mulberry32(8101) });
  const hitGate = hitState.gates[0];
  hitGate.type = 'gantry';
  hitGate.style = 'overhead';
  hitGate.gapTop = 0.3;
  hitGate.gapBottom = 0.45;
  hitGate.gapHalf = 0.075;
  putPlayerJustBefore(hitState, hitGate, 0.6);
  hitState.y = Math.max(PLAYER_RADIUS + 0.01, hitGate.gapTop * 0.6);
  setHold(hitState, true);
  let hit = null;
  for (let index = 0; index < 120 && !hit; index += 1) {
    const events = stepRound(hitState, 1 / 120, mulberry32(8110 + index));
    if (events.some((event) => event.type === 'gateClear')) break;
    hit = events.find((event) => event.type === 'crash') ?? null;
  }
  assert.ok(hit);
  assert.equal(hit.reason, 'gate');
  assert.equal(hit.gateId, hitGate.id);

  // There is no block on the ground under an overpass.
  const safeState = createRound({ rng: mulberry32(8202) });
  const safeGate = safeState.gates[0];
  safeGate.type = 'overpass';
  safeGate.style = 'overhead';
  safeGate.gapTop = 0.3;
  safeGate.gapBottom = 0.45;
  safeGate.gapHalf = 0.075;
  putPlayerJustBefore(safeState, safeGate, 0.5);
  safeState.y = safeGate.gapBottom + 0.15;
  setHold(safeState, true);
  let cleared = false;
  for (let index = 0; index < 120 && !cleared; index += 1) {
    const events = stepRound(safeState, 1 / 120, mulberry32(8210 + index));
    assert.equal(
      events.some((event) => event.type === 'crash'),
      false,
      'an overhead obstacle must not block the road below it',
    );
    cleared = events.some((event) => event.type === 'gateClear');
  }
  assert.ok(cleared);
  assert.equal(safeState.phase, 'playing');
});

test('cleared obstacles remain in the scene until they scroll off-screen', () => {
  const rng = mulberry32(4242);
  const state = createRound({ rng });
  let clearedEvent = null;
  let guard = 0;
  while (state.phase === 'playing' && !clearedEvent && guard < 40000) {
    guard += 1;
    steerAt(nextGate(state), state);
    const events = stepRound(state, 1 / 120, rng);
    clearedEvent = events.find((event) => event.type === 'gateClear') ?? null;
  }
  assert.ok(clearedEvent);
  assert.equal(state.passed.length, 1, 'the cleared obstacle stays in the scene');
  const passed = state.passed[0];
  assert.equal(passed.id, clearedEvent.gateId);
  assert.equal(passed.passed, true);
  assert.equal(state.gates.some((gate) => gate.id === passed.id), false);
  assert.equal(state.gates.length, PRELOAD_AHEAD);
  assert.ok(
    PLAYER_X + (passed.arrival - state.elapsed) / passed.crossTime > -0.03,
    'the obstacle has only just left the player and is still on screen',
  );

  let lastVisibleX = null;
  let removalX = null;
  for (let index = 0; index < 4000 && removalX === null; index += 1) {
    const next = nextGate(state);
    if (!next) break;
    steerAt(next, state);
    stepRound(state, 1 / 120, rng);
    const stillPassed = state.passed.find((gate) => gate.id === passed.id);
    if (stillPassed) {
      lastVisibleX = PLAYER_X + (stillPassed.arrival - state.elapsed) / stillPassed.crossTime;
      assert.ok(lastVisibleX > -0.08, 'a passed obstacle must not be dropped while still visible');
    } else {
      removalX = PLAYER_X + (passed.arrival - state.elapsed) / passed.crossTime;
    }
  }
  assert.ok(lastVisibleX !== null);
  assert.ok(removalX !== null, 'the passed obstacle should eventually leave the viewport');
  assert.ok(removalX < -0.06, 'the obstacle is dropped only after its right edge leaves');
  assert.equal(state.phase, 'playing');
});

test('in-progress streaming snapshots serialize and restore including passed obstacles', () => {
  const rng = mulberry32(555);
  const state = createRound({ rng });
  let cleared = false;
  let guard = 0;
  while (!cleared && guard < 40000) {
    guard += 1;
    steerAt(nextGate(state), state);
    const events = stepRound(state, 1 / 120, rng);
    cleared = events.some((event) => event.type === 'gateClear');
  }
  assert.ok(cleared);
  assert.ok(state.passed.length >= 1);
  const restored = restoreRound(serializeRound(state));
  assert.ok(restored);
  assert.equal(restored.version, 4);
  assert.equal(restored.score, state.score);
  assert.equal(restored.stage, state.stage);
  assert.equal(restored.obstaclesCleared, state.obstaclesCleared);
  assert.equal(restored.stageProgress, state.stageProgress);
  assert.equal(restored.elapsed, state.elapsed);
  assert.equal(restored.y, state.y);
  assert.equal(restored.gates.length, PRELOAD_AHEAD);
  assert.equal(restored.hold, false);
  assert.deepEqual(restored.passed, state.passed);
  assert.equal(restored.lastType, state.lastType);
  assert.deepEqual(restored.difficulty, state.difficulty);
  assert.deepEqual(
    restored.gates.map((item) => item.id),
    state.gates.map((item) => item.id),
  );
  assert.deepEqual(
    restored.gates.map((item) => [item.type, item.style, item.crossTime]),
    state.gates.map((item) => [item.type, item.style, item.crossTime]),
  );
});

test('invalid and old-format saved snapshots are rejected without throwing', () => {
  const fresh = createRound();
  assert.equal(restoreRound(null), null);
  assert.equal(restoreRound({}), null);
  assert.equal(restoreRound({ ...fresh, version: 1 }), null);
  assert.equal(restoreRound({ ...fresh, version: 2 }), null);
  assert.equal(restoreRound({ ...fresh, version: 3 }), null);
  assert.equal(restoreRound({ ...fresh, score: 'oops' }), null);
  assert.equal(restoreRound({ ...fresh, gates: [] }), null);
  const tooManyGates = Array.from({ length: REMOTE_QUEUE_LIMIT + 1 }, (_, index) => ({
    ...fresh.gates[0],
    id: index + 1,
    arrival: 10 + index,
    colorIndex: index % GATE_COLORS,
  }));
  assert.equal(restoreRound({ ...fresh, gates: tooManyGates, nextId: tooManyGates.length + 1 }), null);
  assert.equal(restoreRound({ ...fresh, passed: null }), null);
  assert.equal(
    restoreRound({
      ...fresh,
      gates: fresh.gates.map((gate, index) => (index === 0 ? { ...gate, type: 'truck' } : gate)),
    }),
    null,
  );
  assert.equal(
    restoreRound({
      ...fresh,
      gates: fresh.gates.map((gate, index) =>
        index === 0
          ? { ...gate, style: gate.style === 'overhead' ? 'ground' : 'overhead' }
          : gate,
      ),
    }),
    null,
  );
  assert.equal(
    restoreRound({
      ...fresh,
      gates: fresh.gates.map((gate, index) => (index === 0 ? { ...gate, crossTime: 0 } : gate)),
    }),
    null,
  );
  assert.equal(
    restoreRound({
      ...fresh,
      passed: [{ ...fresh.gates[0], gapTop: 0.8, gapBottom: 0.2 }],
    }),
    null,
  );
  assert.equal(restoreRound({ ...fresh, phase: 'ended' }), null);
  assert.equal(restoreRound({ ...fresh, y: 99 }), null);
  assert.equal(restoreRound({ ...fresh, stageProgress: 3, obstaclesCleared: 3 }), null);
});

test('round starts with a continuous queue and zero score', () => {
  const state = createRound({ rng: mulberry32(7) });
  assert.equal(state.score, 0);
  assert.equal(state.stage, 1);
  assert.equal(state.stageProgress, 0);
  assert.equal(state.obstaclesCleared, 0);
  assert.equal(state.phase, 'playing');
  assert.equal(state.version, 4);
  assert.equal(state.gates.length, PRELOAD_AHEAD);
  assert.deepEqual(state.passed, []);
  assert.ok(Object.values(OBSTACLE_STYLE_BY_TYPE).includes(state.gates[0].style));
  assert.ok(state.gates[0].type in OBSTACLE_STYLE_BY_TYPE);
  assert.ok(state.lastType in OBSTACLE_STYLE_BY_TYPE);
  assert.equal('portal' in state, false);
  assert.ok(state.gates[0].arrival > (1 - PLAYER_X) * state.difficulty.crossTime);
  assert.ok(state.y >= PLAYER_RADIUS && state.y <= 1 - PLAYER_RADIUS);
});
