export const APP = Object.freeze({
  title: '波浪试炼',
  englishTitle: 'WAVE TRIAL · STAR RING EDITION',
  protagonist: '理想同学',
  creator: 'HunkD',
  contest: '理想大屏 AI 创意大赛',
  track: 'A 赛道 · 互动游戏',
  version: '1.0.0',
});

export const DEFAULT_SETTINGS = Object.freeze({
  sound: true,
  calm: false,
});

// One point is earned for every three cleared obstacles. Obstacles themselves
// are a continuous stream: after each one is cleared, one new obstacle is
// preloaded at the end of the queue.
export const OBSTACLES_PER_POINT = 3;
export const PRELOAD_AHEAD = 4;
// The second-screen player may append obstacles ahead of the normal random
// stream, but the future queue cannot grow without bound.
export const REMOTE_QUEUE_LIMIT = PRELOAD_AHEAD + 4;
