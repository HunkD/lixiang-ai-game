import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeDisplayState } from '../site/src/display-sync.js';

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
