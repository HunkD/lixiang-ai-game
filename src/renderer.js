import {
  CAR_CONVOY,
  GATE_HALF_W,
  OPPONENT_CAR_SCALE,
  PLAYER_X,
  carConvoyAt,
  gateEdgesAt,
  opponentObstacleScale,
} from './wave-core.js';

const TAU = Math.PI * 2;
const DISPLAY_FONT =
  '"Avenir Next Condensed", "DIN Alternate", "PingFang SC", "HarmonyOS Sans SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
const MONO_FONT =
  '"SFMono-Regular", "JetBrains Mono", "Roboto Mono", "PingFang SC", monospace';

const PALETTES = {
  dark: {
    bgTop: '#030512',
    bgMid: '#07112c',
    bgBottom: '#040614',
    glowA: '#36a8ff',
    glowB: '#ffb65c',
    stars: '#e6fbff',
    corridor: ['#0a183f', '#06102b', '#040817'],
    walls: ['#03050f', '#060b20'],
    wallStripe: 'rgba(87, 225, 255, 0.07)',
    edge: '#64f6ff',
    edgeSoft: 'rgba(100, 246, 255, 0.22)',
    edgeTiny: 'rgba(100, 246, 255, 0.1)',
    grid: 'rgba(113, 161, 255, 0.075)',
    gridStrong: 'rgba(113, 161, 255, 0.14)',
    dust: ['#ffd27a', '#73d3ff', '#ff9a6e', '#b7c8ff'],
    gates: [
      { main: '#5ecbff', deep: '#0a3c78', panel: '#06152c', stripe: '#0e2e54', glow: 'rgba(94, 203, 255, 0.55)', ink: '#031019' },
      { main: '#ffc65c', deep: '#7a4b10', panel: '#1e1507', stripe: '#3f2b0e', glow: 'rgba(255, 198, 92, 0.48)', ink: '#1a1004' },
      { main: '#ff916f', deep: '#7c2c1d', panel: '#1f0d0d', stripe: '#40201a', glow: 'rgba(255, 145, 111, 0.45)', ink: '#1b0606' },
    ],
    portal: {
      beam: '#ffd27a',
      bright: '#fffaf0',
      deep: '#6e471b',
      panel: '#1c130a',
      ink: '#fff0d2',
      accent: '#78d4ff',
    },
    player: {
      body: '#ffffff',
      edge: '#6ff8ff',
      shade: '#0c4f7c',
      nose: '#c8ff4e',
      glow: '#35e6ff',
    },
    trail: ['#ffe6af', '#ffc15a', '#53b9ff'],
    sparks: ['#ffd27a', '#72d4ff', '#ff9b6b', '#ffffff'],
    crash: ['#ff947c', '#ffc15a', '#ffffff', '#72d4ff'],
  },
  light: {
    bgTop: '#f7fbff',
    bgMid: '#e4f2ff',
    bgBottom: '#c7e3ff',
    glowA: '#b8e5ff',
    glowB: '#ffd4a8',
    stars: '#2d6ed0',
    corridor: ['#ffffff', '#f1f8ff', '#e2f0ff'],
    walls: ['#0b1735', '#142658'],
    wallStripe: 'rgba(114, 163, 255, 0.14)',
    edge: '#0a4dff',
    edgeSoft: 'rgba(10, 77, 255, 0.28)',
    edgeTiny: 'rgba(10, 77, 255, 0.14)',
    grid: 'rgba(20, 52, 116, 0.1)',
    gridStrong: 'rgba(20, 52, 116, 0.16)',
    dust: ['#0b5cff', '#d17a00', '#e04a2e', '#3d8dff'],
    gates: [
      { main: '#0b5cff', deep: '#0b2d84', panel: '#0f2360', stripe: '#1b3a8c', glow: 'rgba(11, 92, 255, 0.3)', ink: '#ffffff' },
      { main: '#d68500', deep: '#7a4600', panel: '#3b2408', stripe: '#5b3510', glow: 'rgba(214, 133, 0, 0.26)', ink: '#fff7e8' },
      { main: '#df4a30', deep: '#7d1e13', panel: '#3a0f0b', stripe: '#5a1e17', glow: 'rgba(223, 74, 48, 0.25)', ink: '#fff5ee' },
    ],
    portal: {
      beam: '#006dff',
      bright: '#132a68',
      deep: '#b7d6ff',
      panel: '#ffffff',
      ink: '#0f2a68',
      accent: '#e08a1f',
    },
    player: {
      body: '#0c1d4a',
      edge: '#1468ff',
      shade: '#366cff',
      nose: '#ff2e93',
      glow: '#2f8dff',
    },
    trail: ['#c47f2e', '#e3a23f', '#2f6dff'],
    sparks: ['#0b5cff', '#d17a00', '#e04a2e', '#132a68'],
    crash: ['#e04a2e', '#e3a23f', '#132a68', '#0b5cff'],
  },
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function hexToRgb(hex) {
  if (typeof hex !== 'string') return [0, 0, 0];
  if (hex.startsWith('rgb')) {
    const parts = hex.match(/[\d.]+/g) || ['0', '0', '0'];
    return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
  }
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((part) => part + part)
          .join('')
      : value.slice(0, 6);
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

function mix(hexA, hexB, t) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const k = clamp(t, 0, 1);
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * k)},${Math.round(
    a[1] + (b[1] - a[1]) * k,
  )},${Math.round(a[2] + (b[2] - a[2]) * k)})`;
}

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Reusable side-view car sprite, drawn once and stamped into the slow-car lanes. */
function buildCarSprite(opponent = false) {
  const resolution = opponent ? OPPONENT_CAR_SCALE : 1;
  const sprite = document.createElement('canvas');
  sprite.width = Math.round(256 * resolution);
  sprite.height = Math.round(112 * resolution);
  const ctx = sprite.getContext('2d');
  if (resolution !== 1) ctx.scale(resolution, resolution);
  const outline = opponent ? 'rgba(42, 8, 10, 0.82)' : 'rgba(8, 22, 48, 0.72)';
  const bodyColor = opponent ? '#d63d35' : '#c7e2ff';
  const sillColor = opponent ? 'rgba(86, 18, 19, 0.62)' : 'rgba(74, 111, 154, 0.6)';
  const cabinColor = opponent ? '#ad2c27' : '#a9cdf2';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Lower body, with a contrasting side-view outline and a darker sill.
  roundRectPath(ctx, 6, 42, 244, 42, 18);
  ctx.fillStyle = bodyColor;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 4;
  ctx.stroke();
  roundRectPath(ctx, 18, 67, 214, 12, 6);
  ctx.fillStyle = sillColor;
  ctx.fill();

  // Roofline and cabin.
  ctx.beginPath();
  ctx.moveTo(50, 58);
  ctx.quadraticCurveTo(66, 25, 86, 18);
  ctx.lineTo(140, 18);
  ctx.quadraticCurveTo(160, 22, 194, 58);
  ctx.closePath();
  ctx.fillStyle = cabinColor;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Side windows; dark glass stays readable on both light and dark lanes.
  ctx.fillStyle = '#10233b';
  ctx.beginPath();
  ctx.moveTo(68, 50);
  ctx.lineTo(86, 26);
  ctx.lineTo(112, 26);
  ctx.lineTo(112, 50);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(120, 50);
  ctx.lineTo(120, 26);
  ctx.lineTo(137, 26);
  ctx.lineTo(166, 50);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(88, 30);
  ctx.lineTo(108, 30);
  ctx.moveTo(124, 30);
  ctx.lineTo(139, 30);
  ctx.stroke();

  // Wheels.
  for (const wheelX of [58, 196]) {
    ctx.fillStyle = '#081321';
    ctx.beginPath();
    ctx.arc(wheelX, 86, 20, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#b5c9df';
    ctx.beginPath();
    ctx.arc(wheelX, 86, 9, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#3a516b';
    ctx.beginPath();
    ctx.arc(wheelX, 86, 3.5, 0, TAU);
    ctx.fill();
  }

  // Rear brake light and front headlight.
  ctx.fillStyle = '#ff6452';
  roundRectPath(ctx, 7, 54, 8, 9, 3);
  ctx.fill();
  ctx.fillStyle = '#ffd66b';
  roundRectPath(ctx, 236, 54, 11, 9, 3);
  ctx.fill();

  // A simple door seam helps read the car as a side view at small sizes.
  ctx.strokeStyle = 'rgba(8, 22, 48, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(115, 24);
  ctx.lineTo(115, 79);
  ctx.stroke();
  return sprite;
}

function detectTheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.theme = detectTheme();
    this.palette = PALETTES[this.theme];
    this.width = 1;
    this.height = 1;
    this.scale = 1;
    this.time = 0;
    this.fx = [];
    this.floaters = [];
    this.flash = 0;
    this.shake = 0;
    this.calm = false;
    this.quality = 1;
    this.tilt = 0;
    this.playerTilt = 0;
    this.stars = [];
    this.dust = [];
    this.backdrop = document.createElement('canvas');
    this.backdropCtx = this.backdrop.getContext('2d');
    this.mascotSprites = {
      [this.theme]: this.buildMascotSprite(this.theme),
    };
    this.carSprite = buildCarSprite();
    this.opponentCarSprite = buildCarSprite(true);
    this.seedEnvironment();
    this.resize();
  }

  seedEnvironment() {
    const rng = seededRandom(20270125);
    this.stars = Array.from({ length: 170 }, () => ({
      x: rng(),
      y: rng(),
      size: 0.4 + rng() * 1.6,
      alpha: 0.16 + rng() * 0.62,
      twinkle: 0.4 + rng() * 0.8,
    }));
    this.dust = Array.from({ length: 28 }, () => ({
      x: rng(),
      y: 0.04 + rng() * 0.92,
      speed: 0.035 + rng() * 0.12,
      length: 0.008 + rng() * 0.06,
      width: 1 + rng() * 2.1,
      alpha: 0.14 + rng() * 0.42,
      colorIndex: Math.floor(rng() * 4),
      drift: rng() * TAU,
    }));
  }

  buildMascotSprite(theme) {
    const sprite = document.createElement('canvas');
    sprite.width = 512;
    sprite.height = 512;
    const ctx = sprite.getContext('2d');
    const random = seededRandom(20250528);
    const dark = theme === 'dark';
    const fur = {
      light: '#fffefb',
      mid: '#f7f5ef',
      shade: '#e5dfd4',
      deep: '#c8bfb0',
      edge: dark ? 'rgba(96, 84, 72, 0.34)' : 'rgba(78, 63, 50, 0.56)',
    };
    const hat = {
      light: '#b98a5b',
      mid: '#8d5f3b',
      dark: '#68442a',
      deep: '#442b1a',
      line: 'rgba(44, 25, 13, 0.56)',
    };
    const cx = 256;
    const cy = 305;
    const radius = 146;

    const aura = ctx.createRadialGradient(cx, cy, 30, cx, cy, 255);
    aura.addColorStop(0, dark ? 'rgba(255, 211, 137, 0.12)' : 'rgba(36, 74, 146, 0.1)');
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, 512, 512);

    const drawHand = (hx, hy, handRadius, rotation) => {
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(rotation);
      for (let index = 0; index < 30; index += 1) {
        const angle = random() * TAU;
        const inner = handRadius * (0.82 + random() * 0.1);
        const outer = handRadius * (1.05 + random() * 0.12);
        ctx.strokeStyle = index % 3 === 0 ? rgba(fur.light, 0.55) : rgba(fur.shade, 0.42);
        ctx.lineWidth = 2.5 + random() * 3.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
        ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
        ctx.stroke();
      }
      const gradient = ctx.createRadialGradient(
        -handRadius * 0.32,
        -handRadius * 0.4,
        handRadius * 0.08,
        0,
        0,
        handRadius * 1.08,
      );
      gradient.addColorStop(0, fur.light);
      gradient.addColorStop(0.55, fur.mid);
      gradient.addColorStop(1, fur.shade);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(0, 0, handRadius, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = fur.edge;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.36)';
      ctx.beginPath();
      ctx.ellipse(-handRadius * 0.28, -handRadius * 0.34, handRadius * 0.32, handRadius * 0.16, -0.5, 0, TAU);
      ctx.fill();
      ctx.restore();
    };
    drawHand(78, 357, 44, -0.28);
    drawHand(434, 355, 43, 0.25);

    for (let index = 0; index < 96; index += 1) {
      const angle = random() * TAU;
      const startRadius = radius * (0.9 + random() * 0.06);
      const endRadius = radius + 7 + random() * 18;
      const bend = (random() - 0.5) * 0.06;
      ctx.strokeStyle =
        index % 3 === 0
          ? rgba(fur.light, 0.58)
          : index % 3 === 1
            ? rgba(fur.mid, 0.5)
            : rgba(fur.shade, 0.36);
      ctx.lineWidth = 3 + random() * 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * startRadius, cy + Math.sin(angle) * startRadius * 0.97);
      ctx.quadraticCurveTo(
        cx + Math.cos(angle + bend) * radius * 1.03,
        cy + Math.sin(angle + bend) * radius * 1.01,
        cx + Math.cos(angle) * endRadius,
        cy + Math.sin(angle) * endRadius * 0.97,
      );
      ctx.stroke();
    }

    const bodyPath = () => {
      ctx.beginPath();
      ctx.ellipse(cx, cy, radius, radius * 0.97, 0, 0, TAU);
    };
    const body = ctx.createRadialGradient(
      cx - 58,
      cy - 76,
      radius * 0.08,
      cx,
      cy,
      radius * 1.04,
    );
    body.addColorStop(0, '#fffefb');
    body.addColorStop(0.42, '#fcf5e9');
    body.addColorStop(0.76, '#eedfca');
    body.addColorStop(1, '#cfb79a');
    bodyPath();
    ctx.fillStyle = body;
    ctx.fill();

    ctx.save();
    bodyPath();
    ctx.clip();
    const shade = ctx.createRadialGradient(
      cx + 48,
      cy + 78,
      radius * 0.1,
      cx,
      cy,
      radius * 1.05,
    );
    shade.addColorStop(0, 'rgba(91, 82, 73, 0)');
    shade.addColorStop(0.63, 'rgba(91, 82, 73, 0)');
    shade.addColorStop(1, 'rgba(91, 82, 73, 0.28)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 512, 512);
    const light = ctx.createRadialGradient(
      cx - 62,
      cy - 78,
      radius * 0.04,
      cx - 62,
      cy - 78,
      radius * 0.9,
    );
    light.addColorStop(0, 'rgba(255,255,255,0.6)');
    light.addColorStop(0.45, 'rgba(255,255,255,0.14)');
    light.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, 512, 512);
    for (let index = 0; index < 125; index += 1) {
      const angle = random() * TAU;
      const distance = Math.sqrt(random()) * radius * 0.9;
      const px = cx + Math.cos(angle) * distance;
      const py = cy + Math.sin(angle) * distance * 0.96;
      const length = 4 + random() * 9;
      const direction = angle + (random() - 0.5) * 0.9;
      ctx.strokeStyle =
        random() > 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(115,103,91,0.1)';
      ctx.lineWidth = 1.2 + random() * 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(
        px + Math.cos(direction) * length * 0.5,
        py + Math.sin(direction) * length * 0.5 - 2,
        px + Math.cos(direction) * length,
        py + Math.sin(direction) * length,
      );
      ctx.stroke();
    }
    ctx.restore();
    bodyPath();
    ctx.strokeStyle = fur.edge;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    const drawEye = (eyeX, eyeY) => {
      const width = 44;
      const height = 76;
      const eye = ctx.createRadialGradient(
        eyeX - 6,
        eyeY - 12,
        width * 0.04,
        eyeX,
        eyeY,
        width * 0.62,
      );
      eye.addColorStop(0, '#050506');
      eye.addColorStop(0.52, '#0d0d11');
      eye.addColorStop(0.86, '#1e1d23');
      eye.addColorStop(1, '#3a3840');
      ctx.fillStyle = eye;
      ctx.beginPath();
      ctx.ellipse(eyeX, eyeY, width * 0.5, height * 0.5, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 51, 48, 0.48)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.beginPath();
      ctx.ellipse(eyeX + 3, eyeY + height * 0.14, width * 0.24, height * 0.24, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 250, 235, 0.96)';
      ctx.beginPath();
      ctx.ellipse(
        eyeX - width * 0.17,
        eyeY - height * 0.22,
        width * 0.16,
        height * 0.13,
        -0.22,
        0,
        TAU,
      );
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 250, 235, 0.68)';
      ctx.beginPath();
      ctx.arc(eyeX + width * 0.16, eyeY + height * 0.15, width * 0.055, 0, TAU);
      ctx.fill();
    };
    drawEye(204, 302);
    drawEye(310, 302);

    ctx.save();
    ctx.translate(256, 202);
    ctx.rotate(-0.075);
    const hatShadow = ctx.createRadialGradient(14, 42, 10, 14, 42, 148);
    hatShadow.addColorStop(0, 'rgba(64, 37, 20, 0.27)');
    hatShadow.addColorStop(1, 'rgba(64, 37, 20, 0)');
    ctx.fillStyle = hatShadow;
    ctx.beginPath();
    ctx.ellipse(14, 42, 148, 36, 0, 0, TAU);
    ctx.fill();

    const brimPath = () => {
      ctx.beginPath();
      ctx.moveTo(-172, -8);
      ctx.bezierCurveTo(-125, -35, -58, -27, 0, -20);
      ctx.bezierCurveTo(58, -27, 125, -35, 172, -8);
      ctx.bezierCurveTo(195, 4, 150, 31, 98, 29);
      ctx.bezierCurveTo(40, 26, -40, 26, -98, 29);
      ctx.bezierCurveTo(-150, 31, -195, 4, -172, -8);
      ctx.closePath();
    };
    const brimGradient = ctx.createLinearGradient(-176, -34, 176, 34);
    brimGradient.addColorStop(0, hat.light);
    brimGradient.addColorStop(0.32, hat.mid);
    brimGradient.addColorStop(0.72, hat.dark);
    brimGradient.addColorStop(1, hat.deep);
    brimPath();
    ctx.fillStyle = brimGradient;
    ctx.fill();
    ctx.strokeStyle = hat.line;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.save();
    brimPath();
    ctx.clip();
    for (let index = 0; index < 50; index += 1) {
      const px = -170 + random() * 340;
      const py = -26 + random() * 58;
      ctx.strokeStyle = index % 2 === 0 ? 'rgba(255, 221, 173, 0.12)' : 'rgba(37, 21, 11, 0.12)';
      ctx.lineWidth = 1 + random() * 2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + 8 + random() * 12, py + (random() - 0.5) * 7);
      ctx.stroke();
    }
    ctx.restore();

    const crownPath = () => {
      ctx.beginPath();
      ctx.moveTo(-95, 9);
      ctx.bezierCurveTo(-93, -24, -64, -69, -26, -87);
      ctx.quadraticCurveTo(-9, -99, 6, -85);
      ctx.quadraticCurveTo(24, -98, 45, -86);
      ctx.bezierCurveTo(78, -62, 95, -24, 97, 9);
      ctx.closePath();
    };
    const crownGradient = ctx.createLinearGradient(-92, -98, 92, 14);
    crownGradient.addColorStop(0, hat.light);
    crownGradient.addColorStop(0.28, hat.mid);
    crownGradient.addColorStop(0.65, hat.dark);
    crownGradient.addColorStop(1, hat.deep);
    crownPath();
    ctx.fillStyle = crownGradient;
    ctx.fill();
    ctx.strokeStyle = hat.line;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.save();
    crownPath();
    ctx.clip();
    for (let index = 0; index < 40; index += 1) {
      const px = -88 + random() * 176;
      const py = -96 + random() * 96;
      ctx.strokeStyle = index % 2 === 0 ? 'rgba(255, 224, 180, 0.12)' : 'rgba(38, 22, 12, 0.12)';
      ctx.lineWidth = 1 + random() * 2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + (random() - 0.5) * 10, py + 7 + random() * 10);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(45, 26, 14, 0.34)';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(7, -84);
    ctx.bezierCurveTo(-4, -66, -6, -44, 2, -14);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(242, 202, 146, 0.25)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(-75, -34);
    ctx.bezierCurveTo(-64, -58, -43, -76, -16, -84);
    ctx.stroke();

    const band = ctx.createLinearGradient(-95, -2, 96, 20);
    band.addColorStop(0, '#5e3c24');
    band.addColorStop(0.5, '#4a2d1a');
    band.addColorStop(1, '#352013');
    ctx.fillStyle = band;
    ctx.beginPath();
    ctx.moveTo(-95, -5);
    ctx.quadraticCurveTo(0, -17, 97, -5);
    ctx.lineTo(97, 14);
    ctx.quadraticCurveTo(0, 2, -95, 14);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 219, 162, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-93, 1);
    ctx.quadraticCurveTo(0, -11, 95, 1);
    ctx.stroke();

    ctx.restore();

    return sprite;
  }

  resize() {
    const cssWidth = Math.max(1, window.innerWidth || 1);
    const cssHeight = Math.max(1, window.innerHeight || 1);
    const dpr = window.devicePixelRatio || 1;
    let scale = Math.min(dpr, 2) * this.quality;
    const maxPixels = 2_800_000;
    if (cssWidth * cssHeight * scale * scale > maxPixels) {
      scale = Math.max(0.6, Math.sqrt(maxPixels / (cssWidth * cssHeight)));
    }
    this.width = cssWidth;
    this.height = cssHeight;
    this.scale = scale;
    this.canvas.width = Math.max(1, Math.round(cssWidth * scale));
    this.canvas.height = Math.max(1, Math.round(cssHeight * scale));
    this.backdrop.width = this.canvas.width;
    this.backdrop.height = this.canvas.height;
    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    this.buildBackdrop();
  }

  setTheme(theme) {
    if (theme === this.theme || !PALETTES[theme]) return;
    this.theme = theme;
    this.palette = PALETTES[theme];
    if (!this.mascotSprites[theme]) {
      this.mascotSprites[theme] = this.buildMascotSprite(theme);
    }
    this.buildBackdrop();
  }

  /**
   * Adaptive quality is controlled by the frame-time monitor in main.js.
   * Lowering it reduces the canvas backing resolution; CSS layout and game
   * state stay unchanged.
   */
  setQuality(quality) {
    const next = clamp(Number(quality) || 1, 0.62, 1);
    if (Math.abs(next - this.quality) < 0.02) return;
    this.quality = next;
    this.resize();
  }

  getMetrics() {
    const w = this.width;
    const h = this.height;
    const top = Math.max(72, h * 0.16);
    const bottom = Math.max(top + 120, h - Math.max(50, h * 0.105));
    return {
      w,
      h,
      top,
      bottom,
      corridorHeight: bottom - top,
      playerX: w * PLAYER_X,
    };
  }

  buildBackdrop() {
    const ctx = this.backdropCtx;
    const w = this.width;
    const h = this.height;
    const p = this.palette;
    const m = this.getMetrics();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.backdrop.width, this.backdrop.height);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);

    const background = ctx.createLinearGradient(0, 0, 0, h);
    background.addColorStop(0, p.bgTop);
    background.addColorStop(0.55, p.bgMid);
    background.addColorStop(1, p.bgBottom);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);

    const glowA = ctx.createRadialGradient(w * 0.78, h * 0.14, 0, w * 0.78, h * 0.14, h * 0.68);
    glowA.addColorStop(0, rgba(p.glowA, this.theme === 'dark' ? 0.22 : 0.38));
    glowA.addColorStop(0.45, rgba(p.glowA, 0.07));
    glowA.addColorStop(1, rgba(p.glowA, 0));
    ctx.fillStyle = glowA;
    ctx.fillRect(0, 0, w, h);

    const glowB = ctx.createRadialGradient(w * 0.97, h * 0.82, 0, w * 0.97, h * 0.82, h * 0.7);
    glowB.addColorStop(0, rgba(p.glowB, this.theme === 'dark' ? 0.16 : 0.26));
    glowB.addColorStop(1, rgba(p.glowB, 0));
    ctx.fillStyle = glowB;
    ctx.fillRect(0, 0, w, h);

    for (const star of this.stars) {
      const x = star.x * w;
      const y = star.y * h;
      ctx.fillStyle = rgba(p.stars, this.theme === 'dark' ? star.alpha : star.alpha * 0.35);
      ctx.beginPath();
      ctx.arc(x, y, star.size, 0, TAU);
      ctx.fill();
    }

    const corridor = ctx.createLinearGradient(0, m.top, 0, m.bottom);
    corridor.addColorStop(0, p.corridor[0]);
    corridor.addColorStop(0.55, p.corridor[1]);
    corridor.addColorStop(1, p.corridor[2]);
    ctx.fillStyle = corridor;
    ctx.fillRect(0, m.top, w, m.corridorHeight);

    const innerGlow = ctx.createRadialGradient(w * 0.72, m.top + m.corridorHeight * 0.34, 0, w * 0.72, m.top + m.corridorHeight * 0.34, w * 0.55);
    innerGlow.addColorStop(0, rgba(p.glowA, this.theme === 'dark' ? 0.1 : 0.22));
    innerGlow.addColorStop(1, rgba(p.glowA, 0));
    ctx.fillStyle = innerGlow;
    ctx.fillRect(0, m.top, w, m.corridorHeight);

    const topWall = ctx.createLinearGradient(0, 0, 0, m.top);
    topWall.addColorStop(0, p.walls[0]);
    topWall.addColorStop(1, p.walls[1]);
    ctx.fillStyle = topWall;
    ctx.fillRect(0, 0, w, m.top);
    ctx.fillStyle = topWall;
    ctx.fillRect(0, m.bottom, w, h - m.bottom);

    this.drawWallHatch(ctx, 0, 0, w, m.top, m);
    this.drawWallHatch(ctx, 0, m.bottom, w, h - m.bottom, m);

    ctx.save();
    ctx.shadowColor = p.edge;
    ctx.shadowBlur = Math.max(10, h * 0.018);
    ctx.strokeStyle = rgba(p.edge, 0.22);
    ctx.lineWidth = Math.max(5, h * 0.008);
    ctx.beginPath();
    ctx.moveTo(0, m.top);
    ctx.lineTo(w, m.top);
    ctx.moveTo(0, m.bottom);
    ctx.lineTo(w, m.bottom);
    ctx.stroke();
    ctx.shadowBlur = Math.max(4, h * 0.008);
    ctx.strokeStyle = p.edge;
    ctx.lineWidth = Math.max(1.4, h * 0.0022);
    ctx.stroke();
    ctx.restore();

    const topShade = ctx.createLinearGradient(0, m.top, 0, m.top + h * 0.045);
    topShade.addColorStop(0, this.theme === 'dark' ? 'rgba(0,0,0,0.35)' : 'rgba(34,67,128,0.1)');
    topShade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topShade;
    ctx.fillRect(0, m.top, w, h * 0.045);
    const bottomShade = ctx.createLinearGradient(0, m.bottom, 0, m.bottom - h * 0.045);
    bottomShade.addColorStop(0, this.theme === 'dark' ? 'rgba(0,0,0,0.35)' : 'rgba(34,67,128,0.1)');
    bottomShade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bottomShade;
    ctx.fillRect(0, m.bottom - h * 0.045, w, h * 0.045);
  }

  drawWallHatch(ctx, x, y, w, height, m) {
    const palette = this.palette;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, height);
    ctx.clip();
    ctx.strokeStyle = palette.wallStripe;
    ctx.lineWidth = Math.max(1, m.h * 0.0015);
    const step = Math.max(18, m.h * 0.04);
    for (let offset = -height; offset < w + height; offset += step) {
      ctx.beginPath();
      ctx.moveTo(x + offset, y + height);
      ctx.lineTo(x + offset + height, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawMotion(ctx, m, scroll, time, calm) {
    const p = this.palette;
    const corridor = m.corridorHeight;
    const spacing = Math.max(78, m.w * 0.086);
    const offset = ((scroll % 1) + 1) % 1;
    ctx.save();
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let index = -1; index <= Math.ceil(m.w / spacing) + 1; index += 1) {
      let x = index * spacing - offset * spacing;
      x = ((x % (m.w + spacing)) + (m.w + spacing)) % (m.w + spacing) - spacing;
      if (x < 0 || x > m.w) continue;
      ctx.moveTo(x, m.top + 2);
      ctx.lineTo(x, m.bottom - 2);
    }
    for (let index = 1; index < 4; index += 1) {
      const y = m.top + (corridor * index) / 4;
      ctx.moveTo(0, y);
      ctx.lineTo(m.w, y);
    }
    ctx.stroke();

    ctx.strokeStyle = p.edgeTiny;
    ctx.lineWidth = Math.max(1, m.h * 0.0014);
    ctx.setLineDash([Math.max(6, m.h * 0.012), Math.max(8, m.h * 0.016)]);
    ctx.lineDashOffset = -offset * m.w * 0.5;
    ctx.beginPath();
    ctx.moveTo(0, m.top - m.h * 0.022);
    ctx.lineTo(m.w, m.top - m.h * 0.022);
    ctx.moveTo(0, m.bottom + m.h * 0.022);
    ctx.lineTo(m.w, m.bottom + m.h * 0.022);
    ctx.stroke();
    ctx.setLineDash([]);

    const density = this.quality < 0.8 ? 0.68 : 1;
    const count = calm
      ? Math.ceil(this.dust.length * 0.42)
      : Math.ceil(this.dust.length * density);
    for (let index = 0; index < count; index += 1) {
      const item = this.dust[index];
      const speedFactor = calm ? 0.45 : 1;
      const xNorm =
        (((item.x - time * item.speed * speedFactor) % 1.18) + 1.18) % 1.18 - 0.09;
      const x = xNorm * m.w;
      const y = m.top + item.y * corridor + Math.sin(time * 0.6 + item.drift) * m.h * 0.006;
      const alpha = item.alpha * (calm ? 0.7 : 1) * (this.theme === 'dark' ? 1 : 0.62);
      const color = p.dust[item.colorIndex % p.dust.length];
      const length = item.length * m.w * speedFactor;
      ctx.strokeStyle = rgba(color, alpha);
      ctx.lineWidth = item.width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawTrail(ctx, trail, m, palette, alphaFactor = 1) {
    if (!trail || trail.length < 2) return;
    const p = palette || this.palette;
    const colors = p.trail;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const point of trail) {
      if (point.nx < minX) minX = point.nx;
      if (point.nx > maxX) maxX = point.nx;
    }
    const startX = minX * m.w;
    const endX = Math.max(startX + 1, maxX * m.w);
    const gradient = ctx.createLinearGradient(startX, 0, endX, 0);
    gradient.addColorStop(0, rgba(colors[0], 0));
    gradient.addColorStop(0.32, rgba(colors[0], 0.72 * alphaFactor));
    gradient.addColorStop(0.68, rgba(colors[1], 0.94 * alphaFactor));
    gradient.addColorStop(1, rgba(colors[2], alphaFactor));

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(trail[0].nx * m.w, m.top + trail[0].ny * m.corridorHeight);
    for (let index = 1; index < trail.length; index += 1) {
      ctx.lineTo(
        trail[index].nx * m.w,
        m.top + trail[index].ny * m.corridorHeight,
      );
    }
    // Two passes replace dozens of per-segment strokes and shadow blurs: one
    // wide translucent pass for the glow and one crisp pass for the core.
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = Math.max(8, m.h * 0.021);
    ctx.stroke();
    ctx.globalAlpha = 0.96;
    ctx.lineWidth = Math.max(2.4, m.h * 0.0056);
    ctx.stroke();
    ctx.restore();
  }

  drawGate(ctx, m, xNorm, gapTop, gapBottom, colorIndex, seed, options = {}) {
    const p = this.palette;
    const gate = p.gates[((colorIndex % p.gates.length) + p.gates.length) % p.gates.length];
    const alpha = options.alpha ?? 1;
    const style =
      options.style === 'ground' || options.style === 'overhead' ? options.style : 'gate';
    const type = options.type ?? null;
    const scale = options.scale ?? 1;
    const x = xNorm * m.w;
    const halfWidth = GATE_HALF_W * scale * m.w;
    const left = x - halfWidth;
    const right = x + halfWidth;
    const gateWidth = right - left;
    if (right < -m.h * 0.05 || left > m.w + m.h * 0.05) return;

    const topY = m.top;
    const bottomY = m.bottom;
    const gapTopY = topY + gapTop * m.corridorHeight;
    const gapBottomY = topY + gapBottom * m.corridorHeight;
    const radius = Math.min(halfWidth * 0.28, m.h * 0.01);
    ctx.save();
    ctx.globalAlpha = alpha;

    const gradient = ctx.createLinearGradient(left, 0, right, 0);
    gradient.addColorStop(0, gate.deep);
    gradient.addColorStop(0.5, gate.panel);
    gradient.addColorStop(1, gate.deep);

    const drawBlock = (yStart, yEnd, isTop) => {
      const height = yEnd - yStart;
      if (height <= 0.5) return;
      ctx.save();
      ctx.fillStyle = gradient;
      roundRectPath(ctx, left, yStart, right - left, height, radius);
      ctx.fill();
      ctx.strokeStyle = rgba(gate.main, 0.24);
      ctx.lineWidth = Math.max(5, m.h * 0.012);
      roundRectPath(ctx, left, yStart, right - left, height, radius);
      ctx.stroke();
      ctx.strokeStyle = gate.main;
      ctx.lineWidth = Math.max(1.4, m.h * 0.0024);
      roundRectPath(ctx, left, yStart, right - left, height, radius);
      ctx.stroke();

      ctx.save();
      roundRectPath(ctx, left, yStart, right - left, height, radius);
      ctx.clip();
      if (type === 'overpass') {
        // Concrete underside instead of the neon stripe treatment.
        ctx.fillStyle = this.theme === 'dark' ? 'rgba(158, 170, 186, 0.5)' : 'rgba(130, 145, 166, 0.52)';
        ctx.fillRect(left, yStart, right - left, height);
        ctx.strokeStyle = 'rgba(18, 26, 40, 0.3)';
        ctx.lineWidth = Math.max(1, gateWidth * 0.022);
        for (let joint = left + gateWidth * 0.18; joint < right; joint += gateWidth * 0.27) {
          ctx.beginPath();
          ctx.moveTo(joint, yStart);
          ctx.lineTo(joint, yEnd);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = gate.stripe;
        const stripeGap = Math.max(22, m.h * 0.048);
        const shift = ((seed * 977 + (isTop ? 0 : 37)) % 1) * stripeGap;
        for (let offset = -height * 0.7; offset < right - left + height * 0.7; offset += stripeGap) {
          ctx.beginPath();
          ctx.moveTo(left + offset + shift, yEnd);
          ctx.lineTo(left + offset + shift + height * 0.55, yStart);
          ctx.lineTo(left + offset + shift + height * 0.55 + stripeGap * 0.35, yStart);
          ctx.lineTo(left + offset + shift + stripeGap * 0.35, yEnd);
          ctx.closePath();
          ctx.fill();
        }

        ctx.fillStyle = rgba(gate.main, 0.22);
        const teeth = 3;
        const toothHeight = Math.min(height * 0.25, m.h * 0.028);
        if (height > toothHeight * 1.2) {
          for (let index = 0; index < teeth; index += 1) {
            const t0 = (index + 0.18) / teeth;
            const t1 = (index + 0.82) / teeth;
            const tx0 = left + (right - left) * t0;
            const tx1 = left + (right - left) * t1;
            ctx.beginPath();
            if (isTop) {
              ctx.moveTo(tx0, yEnd);
              ctx.lineTo(tx1, yEnd);
              ctx.lineTo((tx0 + tx1) / 2, yEnd - toothHeight);
            } else {
              ctx.moveTo(tx0, yStart);
              ctx.lineTo(tx1, yStart);
              ctx.lineTo((tx0 + tx1) / 2, yStart + toothHeight);
            }
            ctx.closePath();
            ctx.fill();
          }
        }
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      const edgeY = isTop ? yEnd : yStart;
      ctx.moveTo(left + radius, edgeY);
      ctx.lineTo(right - radius, edgeY);
      ctx.strokeStyle = rgba(gate.main, 0.24);
      ctx.lineWidth = Math.max(7, m.h * 0.016);
      ctx.stroke();
      ctx.strokeStyle = gate.main;
      ctx.lineWidth = Math.max(2, m.h * 0.0045);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = rgba(gate.main, 0.9);
      ctx.fillRect(left - 1, yStart, Math.max(3, m.h * 0.005), height);
      ctx.fillRect(right - Math.max(3, m.h * 0.005) + 1, yStart, Math.max(3, m.h * 0.005), height);
      ctx.restore();
    };

    if (style !== 'ground') drawBlock(topY, gapTopY, true);
    if (style !== 'overhead') drawBlock(gapBottomY, bottomY, false);

    const bracket = Math.max(9, m.h * 0.02);
    ctx.save();
    ctx.strokeStyle = rgba(gate.main, 0.85);
    ctx.lineWidth = Math.max(1.5, m.h * 0.0028);
    const bracketYs =
      style === 'gate' ? [gapTopY, gapBottomY] : style === 'ground' ? [gapBottomY] : [gapTopY];
    for (const y of bracketYs) {
      ctx.beginPath();
      ctx.moveTo(left - bracket, y);
      ctx.lineTo(left, y);
      ctx.moveTo(right, y);
      ctx.lineTo(right + bracket, y);
      ctx.stroke();
    }
    ctx.restore();

    // Car-world details for each obstacle type. These are deliberately plain
    // fills, strokes and a tiny bit of text: no per-frame shadows or extra
    // gradients, so obstacle variety does not undo the frame-rate work.
    const hazard = this.theme === 'dark' ? '#ff8b3d' : '#e9621a';
    const cream = '#fff4de';
    const iconPad = Math.max(2, gateWidth * 0.06);
    const topHeight = gapTopY - topY;
    const bottomHeight = bottomY - gapBottomY;

    const drawHazardBand = (bandTop, bandHeight, blockTop, blockBottom) => {
      if (bandHeight < 1.5) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, blockTop, gateWidth, blockBottom - blockTop);
      ctx.clip();
      ctx.fillStyle = hazard;
      ctx.fillRect(left, bandTop, gateWidth, bandHeight);
      ctx.fillStyle = cream;
      const stripeWidth = Math.max(4, gateWidth * 0.11);
      const slant = bandHeight * 0.85;
      for (
        let stripeX = left - stripeWidth * 2 - slant;
        stripeX < right + slant;
        stripeX += stripeWidth * 2
      ) {
        ctx.beginPath();
        ctx.moveTo(stripeX, bandTop + bandHeight);
        ctx.lineTo(stripeX + stripeWidth, bandTop + bandHeight);
        ctx.lineTo(stripeX + stripeWidth + slant, bandTop);
        ctx.lineTo(stripeX + slant, bandTop);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    };

    const drawGantrySign = (signX, signY, signW, signH) => {
      if (signH < 6 || signW < 6) return;
      const centerX = signX + signW / 2;
      ctx.save();
      ctx.fillStyle = '#ffd45a';
      roundRectPath(ctx, signX, signY, signW, signH, Math.max(2, signH * 0.16));
      ctx.fill();
      ctx.strokeStyle = 'rgba(48, 29, 5, 0.82)';
      ctx.lineWidth = Math.max(1, signH * 0.07);
      roundRectPath(ctx, signX, signY, signW, signH, Math.max(2, signH * 0.16));
      ctx.stroke();
      ctx.fillStyle = '#2b1a07';
      // A height-limit pictogram: bar, down arrow and the roof of a car.
      ctx.fillRect(centerX - signW * 0.3, signY + signH * 0.2, signW * 0.6, Math.max(1.2, signH * 0.09));
      ctx.fillRect(
        centerX - Math.max(0.8, signW * 0.025),
        signY + signH * 0.29,
        Math.max(1.6, signW * 0.05),
        signH * 0.27,
      );
      ctx.beginPath();
      ctx.moveTo(centerX, signY + signH * 0.65);
      ctx.lineTo(centerX - signW * 0.16, signY + signH * 0.48);
      ctx.lineTo(centerX + signW * 0.16, signY + signH * 0.48);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(centerX - signW * 0.22, signY + signH * 0.74, signW * 0.44, Math.max(2, signH * 0.1));
      ctx.restore();
    };

    const drawWarningTriangle = (signX, signY, signW, signH) => {
      if (signH < 7 || signW < 7) return;
      const centerX = signX + signW / 2;
      const triH = signH * 0.9;
      const triW = Math.min(signW * 0.92, triH * 1.16);
      const triTop = signY + signH * 0.08;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(centerX, triTop);
      ctx.lineTo(centerX + triW * 0.5, triTop + triH);
      ctx.lineTo(centerX - triW * 0.5, triTop + triH);
      ctx.closePath();
      ctx.fillStyle = '#ffd45a';
      ctx.fill();
      ctx.strokeStyle = '#2b1a07';
      ctx.lineWidth = Math.max(1.2, triH * 0.085);
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.fillStyle = '#2b1a07';
      const markWidth = Math.max(1.5, triW * 0.09);
      ctx.fillRect(centerX - markWidth / 2, triTop + triH * 0.33, markWidth, triH * 0.32);
      ctx.beginPath();
      ctx.arc(centerX, triTop + triH * 0.79, Math.max(1, triW * 0.055), 0, TAU);
      ctx.fill();
      ctx.restore();
    };

    const withBlockClip = (yStart, yEnd, draw) => {
      const blockHeight = yEnd - yStart;
      if (blockHeight < 3) return;
      ctx.save();
      roundRectPath(ctx, left, yStart, gateWidth, blockHeight, radius);
      ctx.clip();
      draw(blockHeight);
      ctx.restore();
    };

    if (type === 'cones' && style === 'ground') {
      withBlockClip(gapBottomY, bottomY, (blockHeight) => {
        const bandHeight = Math.min(blockHeight * 0.16, gateWidth * 0.16);
        drawHazardBand(gapBottomY, bandHeight, gapBottomY, bottomY);
        // Cones ride just under the moving top edge.
        const coneHeight = Math.min(
          gateWidth * 0.36,
          Math.max(3, (blockHeight - bandHeight) * 0.36),
        );
        const coneWidth = coneHeight * 0.72;
        const rowGap = coneHeight * 2.1;
        const rows = Math.min(
          5,
          Math.max(1, Math.ceil((blockHeight - bandHeight) / rowGap)),
        );
        for (let row = 0; row < rows; row += 1) {
          const baseY = gapBottomY + bandHeight + coneHeight * 1.15 + row * rowGap;
          for (const coneX of [x - gateWidth * 0.29, x, x + gateWidth * 0.29]) {
            ctx.fillStyle = hazard;
            ctx.beginPath();
            ctx.moveTo(coneX, baseY - coneHeight);
            ctx.quadraticCurveTo(
              coneX + coneWidth * 0.2,
              baseY - coneHeight * 0.55,
              coneX + coneWidth * 0.42,
              baseY,
            );
            ctx.lineTo(coneX - coneWidth * 0.42, baseY);
            ctx.quadraticCurveTo(
              coneX - coneWidth * 0.2,
              baseY - coneHeight * 0.55,
              coneX,
              baseY - coneHeight,
            );
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = cream;
            const bandMid = baseY - coneHeight * 0.46;
            ctx.beginPath();
            ctx.moveTo(coneX - coneWidth * 0.3, bandMid);
            ctx.lineTo(coneX + coneWidth * 0.3, bandMid);
            ctx.lineTo(coneX + coneWidth * 0.22, bandMid - coneHeight * 0.15);
            ctx.lineTo(coneX - coneWidth * 0.22, bandMid - coneHeight * 0.15);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = 'rgba(16, 22, 34, 0.78)';
            ctx.fillRect(coneX - coneWidth * 0.5, baseY, coneWidth, Math.max(2, coneHeight * 0.1));
          }
        }
      });
    } else if (type === 'roadwork' && style === 'gate') {
      const bandTop = Math.min(topHeight * 0.28, gateWidth * 0.28);
      const bandBottom = Math.min(bottomHeight * 0.28, gateWidth * 0.28);
      if (topHeight > 6) drawHazardBand(gapTopY - bandTop, bandTop, topY, gapTopY);
      if (bottomHeight > 6) drawHazardBand(gapBottomY, bandBottom, gapBottomY, bottomY);
      const useTop = topHeight >= bottomHeight;
      const blockHeight = useTop ? topHeight : bottomHeight;
      const bandHeight = useTop ? bandTop : bandBottom;
      const signH = Math.min(gateWidth * 0.38, blockHeight - bandHeight - iconPad * 4);
      if (signH > 7) {
        const signW = Math.min(gateWidth - iconPad * 2, signH * 2.5);
        const signY = useTop
          ? gapTopY - bandTop - iconPad - signH
          : gapBottomY + bandBottom + iconPad;
        if (signY >= topY + iconPad * 0.5 && signY + signH <= bottomY - iconPad * 0.5) {
          drawWarningTriangle(x - signW / 2, signY, signW, signH);
        }
      }
    } else if (type === 'gantry' && style === 'overhead') {
      withBlockClip(topY, gapTopY, (blockHeight) => {
        // Twin gantry posts and one diagonal brace behind a speed-limit sign.
        ctx.fillStyle = rgba(gate.main, 0.5);
        const postW = Math.max(2, gateWidth * 0.075);
        ctx.fillRect(left + gateWidth * 0.16 - postW / 2, topY, postW, blockHeight);
        ctx.fillRect(right - gateWidth * 0.16 - postW / 2, topY, postW, blockHeight);
        ctx.strokeStyle = rgba(gate.main, 0.35);
        ctx.lineWidth = Math.max(1, gateWidth * 0.025);
        ctx.beginPath();
        ctx.moveTo(left + gateWidth * 0.16, topY + blockHeight * 0.18);
        ctx.lineTo(right - gateWidth * 0.16, gapTopY - blockHeight * 0.14);
        ctx.stroke();

        const signH = Math.min(gateWidth * 0.4, blockHeight * 0.55);
        const signW = gateWidth * 0.82;
        const signY = gapTopY - signH - Math.max(2, blockHeight * 0.12);
        drawGantrySign(x - signW / 2, signY, signW, signH);
        ctx.fillStyle = '#ffca6a';
        for (const lampX of [left + gateWidth * 0.16, right - gateWidth * 0.16]) {
          ctx.beginPath();
          ctx.arc(lampX, gapTopY - blockHeight * 0.14, Math.max(1.2, gateWidth * 0.05), 0, TAU);
          ctx.fill();
        }
      });
    } else if (type === 'overpass' && style === 'overhead') {
      withBlockClip(topY, gapTopY, (blockHeight) => {
        // Concrete piers, underside slab and a row of street lights.
        ctx.fillStyle = this.theme === 'dark' ? 'rgba(86, 99, 117, 0.9)' : 'rgba(74, 88, 108, 0.88)';
        const pierW = Math.max(2, gateWidth * 0.18);
        ctx.fillRect(left, topY, pierW, blockHeight);
        ctx.fillRect(right - pierW, topY, pierW, blockHeight);
        const slabH = Math.max(3, blockHeight * 0.2);
        ctx.fillStyle =
          this.theme === 'dark' ? 'rgba(198, 208, 220, 0.72)' : 'rgba(182, 194, 209, 0.78)';
        ctx.fillRect(left, gapTopY - slabH, gateWidth, slabH);
        ctx.fillStyle = 'rgba(18, 26, 40, 0.38)';
        ctx.fillRect(left, gapTopY - slabH * 0.18, gateWidth, Math.max(1, slabH * 0.18));
        ctx.fillStyle = '#ffc45a';
        for (const fraction of [0.3, 0.5, 0.7]) {
          ctx.beginPath();
          ctx.arc(
            left + gateWidth * fraction,
            gapTopY - slabH * 0.55,
            Math.max(1.2, gateWidth * 0.055),
            0,
            TAU,
          );
          ctx.fill();
        }
      });
    }
    ctx.restore();
  }

  drawCarConvoy(ctx, m, xNorm, top, bottom, options = {}) {
    if (!(bottom > top)) return;
    const x = xNorm * m.w;
    const scale = options.scale ?? 1;
    const halfWidth = GATE_HALF_W * scale * m.w;
    const left = x - halfWidth;
    const right = x + halfWidth;
    if (right < -m.h * 0.05 || left > m.w + m.h * 0.05) return;
    const sprite = options.opponent ? this.opponentCarSprite : this.carSprite;
    if (!sprite) return;
    const topY = m.top + top * m.corridorHeight;
    const bottomY = m.top + bottom * m.corridorHeight;
    const laneHeight = CAR_CONVOY.carHeight * scale * m.corridorHeight;
    const laneGap = CAR_CONVOY.gap * scale * m.corridorHeight;

    ctx.save();
    ctx.globalAlpha = options.alpha ?? 1;
    ctx.beginPath();
    ctx.rect(left, topY, right - left, bottomY - topY);
    ctx.clip();
    for (let lane = 0; lane < CAR_CONVOY.lanes; lane += 1) {
      const laneTop = bottomY - (lane + 1) * laneHeight - lane * laneGap;
      if (laneTop + laneHeight <= topY) break;
      ctx.drawImage(sprite, left, laneTop, right - left, laneHeight);
    }
    ctx.restore();
  }

  drawGates(ctx, round, m) {
    const passed = Array.isArray(round.passed) ? round.passed : [];
    const gates = [...round.gates, ...passed].sort((a, b) => b.arrival - a.arrival);
    for (const gate of gates) {
      const crossTime =
        Number.isFinite(gate.crossTime) && gate.crossTime > 0
          ? gate.crossTime
          : round.difficulty.crossTime;
      const xNorm = PLAYER_X + (gate.arrival - round.elapsed) / crossTime;
      if (xNorm < -0.15 || xNorm > 1.25) continue;
      if (gate.style === 'cars') {
        const convoy = carConvoyAt(gate, round.elapsed);
        this.drawCarConvoy(ctx, m, xNorm, convoy.top, convoy.bottom, {
          alpha: gate.passed ? 0.84 : 1,
          scale: convoy.scale,
          opponent: gate.opponent === true,
        });
        continue;
      }
      const edges = gateEdgesAt(gate, round.elapsed);
      this.drawGate(ctx, m, xNorm, edges.gapTop, edges.gapBottom, gate.colorIndex, gate.seed, {
        alpha: gate.passed ? 0.84 : 1,
        type: gate.type,
        style: gate.style,
        scale: opponentObstacleScale(gate),
      });
    }
  }

  drawMascot(ctx, m, yCorridor, options = {}) {
    const sprite = this.mascotSprites?.[this.theme];
    if (!sprite) return;
    const p = this.palette;
    const size =
      options.size ?? clamp(m.corridorHeight * 0.12, 46, 250);
    const x = options.x ?? m.playerX;
    const y = m.top + yCorridor * m.corridorHeight;
    const alpha = options.alpha ?? 1;
    ctx.save();
    ctx.globalAlpha = alpha;

    if (this.theme === 'light') {
      const separation = ctx.createRadialGradient(
        x,
        y + size * 0.06,
        size * 0.05,
        x,
        y + size * 0.06,
        size * 0.64,
      );
      separation.addColorStop(0, 'rgba(16, 43, 105, 0.18)');
      separation.addColorStop(1, 'rgba(16, 43, 105, 0)');
      ctx.fillStyle = separation;
      ctx.beginPath();
      ctx.arc(x, y + size * 0.06, size * 0.64, 0, TAU);
      ctx.fill();
    }

    if (options.ring !== false) {
      const ringX = x;
      const ringY = y - size * 0.025;
      const ringRadius = size * 0.56;
      const aura = ctx.createRadialGradient(
        ringX,
        ringY,
        size * 0.05,
        ringX,
        ringY,
        size * 0.88,
      );
      aura.addColorStop(0, rgba(p.portal.beam, this.theme === 'dark' ? 0.16 : 0.1));
      aura.addColorStop(1, rgba(p.portal.accent, 0));
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(ringX, ringY, size * 0.88, 0, TAU);
      ctx.fill();

      const ringGradient = ctx.createLinearGradient(
        ringX - ringRadius,
        ringY - ringRadius,
        ringX + ringRadius,
        ringY + ringRadius,
      );
      ringGradient.addColorStop(0, p.portal.beam);
      ringGradient.addColorStop(0.5, p.portal.accent);
      ringGradient.addColorStop(1, p.portal.beam);
      ctx.save();
      ctx.globalAlpha = alpha * 0.86;
      ctx.strokeStyle = ringGradient;
      ctx.lineWidth = Math.max(2, size * 0.024);
      ctx.lineCap = 'round';
      const spin = this.time * 0.42 + (options.phase ?? 0);
      ctx.beginPath();
      ctx.arc(ringX, ringY, ringRadius, spin, spin + Math.PI * 0.58);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(
        ringX,
        ringY,
        ringRadius,
        spin + Math.PI * 1.08,
        spin + Math.PI * 1.66,
      );
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(options.tilt ?? 0);
    ctx.drawImage(sprite, -size * 0.5, -size * (305 / 512), size, size);
    ctx.restore();
    ctx.restore();
  }

  drawDemo(ctx, m, time, calm) {
    const p = this.palette;
    const waveAt = (xNorm) => {
      const value = xNorm * 4.7 + time * 0.22;
      const frac = value - Math.floor(value);
      return 0.5 + 0.145 * (1 - 4 * Math.abs(frac - 0.5));
    };
    const demoPlayerX = 0.72;
    const gates = [
      { gx: 0.535, colorIndex: 0, type: 'slowcar', style: 'cars' },
      { gx: 0.655, colorIndex: 1, type: 'gantry', style: 'overhead' },
      { gx: 0.86, colorIndex: 2, type: 'roadwork', style: 'gate' },
    ];
    for (const { gx, colorIndex, type, style } of gates) {
      const center = waveAt(gx);
      const half = 0.19;
      const demoGate = {
        type,
        style,
        seed: gx,
        arrival: 0,
        gapTop: center - half,
        gapBottom: center + half,
      };
      if (style === 'cars') {
        const convoy = carConvoyAt(demoGate, time);
        this.drawCarConvoy(ctx, m, gx, convoy.top, convoy.bottom, { alpha: 0.92 });
        continue;
      }
      const edges = gateEdgesAt(demoGate, time);
      this.drawGate(ctx, m, gx, edges.gapTop, edges.gapBottom, colorIndex, gx, {
        alpha: 0.92,
        type,
        style,
      });
    }
    const startX = 0.36;
    const trail = [];
    for (let index = 0; index <= 66; index += 1) {
      const xNorm = startX + ((demoPlayerX - startX) * index) / 66;
      trail.push({ nx: xNorm, ny: waveAt(xNorm) });
    }
    this.drawTrail(ctx, trail, m, p);
    const currentY = waveAt(demoPlayerX);
    const nextY = waveAt(demoPlayerX + 0.004);
    const tilt = clamp(
      Math.atan2((nextY - currentY) * m.corridorHeight, 0.004 * m.w),
      -0.5,
      0.5,
    );
    ctx.save();
    ctx.globalAlpha = 0.92;
    this.drawMascot(ctx, m, currentY, {
      x: demoPlayerX * m.w,
      tilt,
      ring: true,
      alpha: 0.94,
      size: clamp(m.corridorHeight * 0.22, 64, 380),
    });
    ctx.restore();
    void calm;
  }

  emitBurst(xCorr, yCorr, colors, count = 24, options = {}) {
    const speed = options.speed ?? 0.62;
    const life = options.life ?? 0.85;
    for (let index = 0; index < count; index += 1) {
      const angle = options.angle !== undefined ? options.angle + (Math.random() - 0.5) * (options.spread ?? 1.6) : Math.random() * TAU;
      const velocity = speed * (0.28 + Math.random() * 0.85);
      const particleLife = life * (0.6 + Math.random() * 0.7);
      this.fx.push({
        x: xCorr,
        y: yCorr,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity * 0.8,
        gravity: options.gravity ?? 0.45,
        drag: 1.4,
        life: particleLife,
        maxLife: particleLife,
        size: (options.size ?? 0.0038) * (0.5 + Math.random() * 0.9),
        color: colors[Math.floor(Math.random() * colors.length)],
        shape: Math.random() < 0.35 ? 'diamond' : 'circle',
      });
    }
  }

  emitFloater(xCorr, yCorr, text, color, options = {}) {
    const life = options.life ?? 1.0;
    this.floaters.push({
      x: xCorr,
      y: yCorr,
      text,
      color,
      life,
      maxLife: life,
      size: options.size ?? 0.04,
      lift: options.lift ?? 0.055,
    });
  }

  emitGateClear(y) {
    const p = this.palette;
    this.emitBurst(PLAYER_X, y, p.sparks, 10, {
      speed: 0.33,
      life: 0.5,
      size: 0.003,
      gravity: 0.25,
    });
  }

  emitStageClear(y) {
    const p = this.palette;
    this.emitBurst(PLAYER_X, y, p.sparks, 38, { speed: 0.75, life: 1.05, size: 0.0048 });
    this.emitFloater(PLAYER_X, y - 0.08, '过关 +1', p.sparks[2] || p.sparks[0], {
      size: 0.046,
      life: 1.0,
    });
    this.flash = 0.55;
  }

  emitCrash(y) {
    const p = this.palette;
    this.emitBurst(PLAYER_X, y, p.crash, 42, {
      speed: 0.95,
      life: 1.15,
      size: 0.005,
      gravity: 0.55,
    });
    this.shake = 0.55;
  }

  updateFx(dt) {
    for (const particle of this.fx) {
      particle.life -= dt;
      particle.vy += particle.gravity * dt;
      const damping = Math.exp(-particle.drag * dt);
      particle.vx *= damping;
      particle.vy *= damping;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
    }
    this.fx = this.fx.filter((particle) => particle.life > 0);
    for (const floater of this.floaters) {
      floater.life -= dt;
      floater.y -= floater.lift * dt;
    }
    this.floaters = this.floaters.filter((floater) => floater.life > 0);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt);
  }

  drawFx(ctx, m) {
    for (const particle of this.fx) {
      const alpha = clamp(particle.life / particle.maxLife, 0, 1);
      const x = particle.x * m.w;
      const y = m.top + particle.y * m.corridorHeight;
      const size = particle.size * m.corridorHeight * (0.5 + alpha * 0.5);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      if (particle.shape === 'diamond') {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-size / 2, -size / 2, size, size);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1, size * 0.55), 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    for (const floater of this.floaters) {
      const alpha = clamp(floater.life / floater.maxLife, 0, 1);
      const x = floater.x * m.w;
      const y = m.top + floater.y * m.corridorHeight;
      const size = floater.size * m.corridorHeight;
      ctx.save();
      ctx.globalAlpha = Math.min(1, alpha * 1.5);
      ctx.font = `800 ${size}px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(3, size * 0.18);
      ctx.strokeStyle = this.theme === 'dark' ? 'rgba(2,5,18,0.72)' : 'rgba(255,255,255,0.86)';
      ctx.strokeText(floater.text, x, y);
      ctx.fillStyle = floater.color;
      ctx.fillText(floater.text, x, y);
      ctx.restore();
    }
  }

  drawStageFlash(ctx, m) {
    if (this.flash <= 0) return;
    const p = this.palette;
    const alpha = clamp(this.flash / 0.55, 0, 1) * 0.45;
    ctx.save();
    const topGlow = ctx.createLinearGradient(0, m.top, 0, m.top + m.h * 0.09);
    topGlow.addColorStop(0, rgba(p.portal.beam, alpha));
    topGlow.addColorStop(1, rgba(p.portal.beam, 0));
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, m.top, m.w, m.h * 0.09);
    const bottomGlow = ctx.createLinearGradient(0, m.bottom, 0, m.bottom - m.h * 0.09);
    bottomGlow.addColorStop(0, rgba(p.portal.beam, alpha));
    bottomGlow.addColorStop(1, rgba(p.portal.beam, 0));
    ctx.fillStyle = bottomGlow;
    ctx.fillRect(0, m.bottom - m.h * 0.09, m.w, m.h * 0.09);
    ctx.restore();
  }

  render(view) {
    const { ui = 'lobby', round = null, dt = 0, trail = [], calm = false } = view;
    const m = this.getMetrics();
    const p = this.palette;
    const step = Math.max(0, Number.isFinite(dt) ? dt : 0);
    this.calm = calm;
    if (step > 0) {
      this.time += step;
      this.updateFx(step);
    }
    const ctx = this.ctx;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.clearRect(0, 0, m.w, m.h);
    const shake = this.shake > 0 && !calm ? this.shake : 0;
    const sx = shake ? (Math.random() - 0.5) * m.w * 0.008 * shake : 0;
    const sy = shake ? (Math.random() - 0.5) * m.h * 0.012 * shake : 0;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.drawImage(this.backdrop, 0, 0, m.w, m.h);

    const lobby = ui === 'lobby' || !round;
    const scroll = lobby ? this.time * 0.22 : round.scroll;
    this.drawMotion(ctx, m, scroll, this.time, calm);

    if (lobby) {
      this.drawDemo(ctx, m, this.time, calm);
    } else {
      this.drawGates(ctx, round, m);
      this.drawTrail(ctx, trail, m, p);
      if (round.phase !== 'ended') {
        const targetTilt = round.hold ? -0.23 : 0.23;
        this.playerTilt += (targetTilt - this.playerTilt) * Math.min(1, step * 12);
        this.drawMascot(ctx, m, round.y, {
          tilt: this.playerTilt,
          ring: true,
          size: clamp(m.corridorHeight * 0.125, 46, 250),
        });
      }
    }
    this.drawStageFlash(ctx, m);
    this.drawFx(ctx, m);
    ctx.restore();
  }
}

export { PALETTES, detectTheme };
