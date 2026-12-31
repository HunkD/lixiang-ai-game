import assert from 'node:assert/strict';
import test from 'node:test';
import {
  REMOTE_OBSTACLE_TYPES,
  normalizeDisplayState,
  normalizeObstacleRequest,
  normalizeObstacleResult,
} from '../site/src/display-sync.js';

test('display summary is a small whitelist and drops extra fields', () => {
  const summary = normalizeDisplayState({
    status: 'playing',
    obstaclesCleared: 12.9,
    score: 4.2,
    stage: 5.9,
    stageProgress: 2,
    updatedAt: 1700000000000,
    token: 'not-for-display',
    vin: 'not-for-display',
    phone: 'not-for-display',
  });
  assert.deepEqual(summary, {
    status: 'playing',
    obstaclesCleared: 12,
    score: 4,
    stage: 5,
    stageProgress: 2,
    updatedAt: 1700000000000,
  });
  assert.deepEqual(Object.keys(summary).sort(), [
    'obstaclesCleared',
    'score',
    'stage',
    'stageProgress',
    'status',
    'updatedAt',
  ]);
});

test('invalid display summaries are rejected and missing values are normalized', () => {
  assert.equal(normalizeDisplayState(null), null);
  assert.equal(normalizeDisplayState([]), null);
  assert.equal(normalizeDisplayState({ status: 'unknown', obstaclesCleared: 1 }), null);
  assert.equal(normalizeDisplayState({ status: 'playing', obstaclesCleared: -1 }), null);
  assert.equal(normalizeDisplayState({ status: 'playing', obstaclesCleared: 'abc' }), null);
  assert.equal(normalizeDisplayState({ status: 'playing', obstaclesCleared: Infinity }), null);

  assert.deepEqual(normalizeDisplayState({ status: 'idle', obstaclesCleared: '7' }), {
    status: 'idle',
    obstaclesCleared: 7,
    score: 2,
    stage: 3,
    stageProgress: 1,
    updatedAt: null,
  });

  const sanitized = normalizeDisplayState({
    status: 'paused',
    obstaclesCleared: 9,
    score: -3,
    stage: 0,
    stageProgress: 7,
    updatedAt: 'not-a-timestamp',
  });
  assert.equal(sanitized.score, 0);
  assert.equal(sanitized.stage, 1);
  assert.equal(sanitized.stageProgress, 1);
  assert.equal(sanitized.updatedAt, null);
});

test('obstacle requests accept only supported types and compact ids', () => {
  assert.deepEqual(REMOTE_OBSTACLE_TYPES, [
    'slowcar',
    'cones',
    'roadwork',
    'gantry',
    'overpass',
  ]);
  assert.deepEqual(
    normalizeObstacleRequest({
      id: 'req-1',
      obstacleType: 'gantry',
      sentAt: 1700000000000,
      extra: 'dropped',
    }),
    { id: 'req-1', obstacleType: 'gantry', sentAt: 1700000000000 },
  );
  assert.equal(
    normalizeObstacleRequest({ id: 'req-1', obstacleType: 'portal', sentAt: 1 }),
    null,
  );
  assert.equal(
    normalizeObstacleRequest({ id: '', obstacleType: 'cones', sentAt: 1 }),
    null,
  );
  assert.equal(
    normalizeObstacleRequest({ id: 'req-2', obstacleType: 'cones', sentAt: 'later' }),
    null,
  );
  assert.equal(normalizeObstacleRequest(null), null);
});

test('obstacle results force known failure reasons and drop payload extras', () => {
  assert.deepEqual(
    normalizeObstacleResult({
      id: 'req-3',
      obstacleType: 'overpass',
      ok: true,
      reason: 'queue-full',
      at: 1700000000001,
      token: 'dropped',
    }),
    { id: 'req-3', obstacleType: 'overpass', ok: true, reason: null, at: 1700000000001 },
  );
  assert.deepEqual(
    normalizeObstacleResult({
      id: 'req-4',
      obstacleType: 'cones',
      ok: false,
      reason: 'queue-full',
      at: 5,
    }),
    { id: 'req-4', obstacleType: 'cones', ok: false, reason: 'queue-full', at: 5 },
  );
  assert.equal(
    normalizeObstacleResult({
      id: 'req-5',
      obstacleType: 'gantry',
      ok: false,
      reason: 'unknown-reason',
      at: 5,
    }).reason,
    'unavailable',
  );
  assert.equal(
    normalizeObstacleResult({ id: 'req-6', obstacleType: 'portal', ok: true, at: 5 }),
    null,
  );
  assert.equal(
    normalizeObstacleResult({ id: 'req-7', obstacleType: 'roadwork', ok: true }),
    null,
  );
});
