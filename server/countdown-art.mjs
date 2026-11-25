// Server-rendered countdown wallpaper. A still image is only ever a *snapshot*, so this module
// exists to be called on a schedule (a daily Shortcuts automation, a widget preview, a share
// card) — the moving number lives in /api/countdown and on the native surfaces.
import {deflateSync} from 'node:zlib';

const WALLPAPER_WIDTH = 1080;
const WALLPAPER_HEIGHT = 1920;

const PALETTE = {
  ink: '#11162c',
  inkDeep: '#0b1025',
  panel: '#272043',
  panelRaised: '#35275b',
  cream: '#fff3d8',
  creamDim: '#e4d6bc',
  slate: '#baafd0',
  gold: '#ffd46c',
  goldDeep: '#a66b28',
  sky: '#5fe0db'
};

function rgb(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

// 5x7 pixel face: one glyph row per string, '#' is ink. Only the glyphs the wallpaper needs.
const GLYPHS = {
  ' ': '00000 00000 00000 00000 00000 00000 00000',
  '0': '01110 10001 10011 10101 11001 10001 01110',
  '1': '00100 01100 00100 00100 00100 00100 01110',
  '2': '01110 10001 00001 00010 00100 01000 11111',
  '3': '11111 00010 00100 00010 00001 10001 01110',
  '4': '00010 00110 01010 10010 11111 00010 00010',
  '5': '11111 10000 11110 00001 00001 10001 01110',
  '6': '00110 01000 10000 11110 10001 10001 01110',
  '7': '11111 00001 00010 00100 01000 01000 01000',
  '8': '01110 10001 10001 01110 10001 10001 01110',
  '9': '01110 10001 10001 01111 00001 00010 01100',
  A: '01110 10001 10001 11111 10001 10001 10001',
  B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110',
  D: '11100 10010 10001 10001 10001 10010 11100',
  E: '11111 10000 10000 11110 10000 10000 11111',
  F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111',
  H: '10001 10001 10001 11111 10001 10001 10001',
  I: '01110 00100 00100 00100 00100 00100 01110',
  J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001',
  L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001',
  N: '10001 11001 10101 10011 10001 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101',
  R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110',
  T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 11011 10001',
  X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100',
  Z: '11111 00001 00010 00100 01000 10000 11111',
  ':': '00000 00100 00100 00000 00100 00100 00000',
  '-': '00000 00000 00000 11111 00000 00000 00000',
  '.': '00000 00000 00000 00000 00000 01100 01100',
  ',': '00000 00000 00000 00000 00100 00100 01000',
  '/': '00001 00010 00010 00100 01000 01000 10000',
  '!': '00100 00100 00100 00100 00100 00000 00100',
  '?': '01110 10001 00001 00010 00100 00000 00100',
  '+': '00000 00100 00100 11111 00100 00100 00000',
  '·': '00000 00000 00000 00100 00000 00000 00000',
  '•': '00000 00000 01110 01110 01110 00000 00000',
  "'": '00100 00100 00000 00000 00000 00000 00000'
};

const FONT = Object.fromEntries(Object.entries(GLYPHS).map(([char, rows]) => [char, rows.split(' ')]));
const GLYPH_WIDTH = 5;
const GLYPH_HEIGHT = 7;
const GLYPH_GAP = 1;

function createCanvas(width, height, background) {
  const data = Buffer.alloc(width * height * 3);
  fillRect({data, width, height}, 0, 0, width, height, background);
  return {data, width, height};
}

function fillRect(canvas, x, y, width, height, color) {
  const [red, green, blue] = rgb(color);
  const left = Math.max(0, Math.round(x));
  const top = Math.max(0, Math.round(y));
  const right = Math.min(canvas.width, Math.round(x + width));
  const bottom = Math.min(canvas.height, Math.round(y + height));
  for (let row = top; row < bottom; row += 1) {
    for (let column = left; column < right; column += 1) {
      const offset = (row * canvas.width + column) * 3;
      canvas.data[offset] = red;
      canvas.data[offset + 1] = green;
      canvas.data[offset + 2] = blue;
    }
  }
}

function strokeRect(canvas, x, y, width, height, thickness, color) {
  fillRect(canvas, x, y, width, thickness, color);
  fillRect(canvas, x, y + height - thickness, width, thickness, color);
  fillRect(canvas, x, y, thickness, height, color);
  fillRect(canvas, x + width - thickness, y, thickness, height, color);
}

function textWidth(text, scale) {
  return text.length === 0 ? 0 : (text.length * (GLYPH_WIDTH + GLYPH_GAP) - GLYPH_GAP) * scale;
}

function drawText(canvas, x, y, text, scale, color) {
  let cursor = Math.round(x);
  for (const char of String(text).toUpperCase()) {
    const rows = FONT[char] || FONT['?'];
    for (let row = 0; row < GLYPH_HEIGHT; row += 1) {
      for (let column = 0; column < GLYPH_WIDTH; column += 1) {
        if (rows[row][column] === '1') {
          fillRect(canvas, cursor + column * scale, y + row * scale, scale, scale, color);
        }
      }
    }
    cursor += (GLYPH_WIDTH + GLYPH_GAP) * scale;
  }
  return cursor - Math.round(x);
}

function drawCentered(canvas, centerX, y, text, scale, color) {
  return drawText(canvas, centerX - textWidth(text, scale) / 2, y, text, scale, color);
}

function wrap(text, maxWidth, scale) {
  const perLine = Math.max(1, Math.floor((maxWidth / scale + GLYPH_GAP) / (GLYPH_WIDTH + GLYPH_GAP)));
  const lines = [];
  let current = '';
  for (const word of String(text).toUpperCase().split(/\s+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= perLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word.length > perLine ? word.slice(0, perLine) : word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3);
}

function scaleNearest(canvas, width, height) {
  if (width === canvas.width && height === canvas.height) return canvas;
  const data = Buffer.alloc(width * height * 3);
  for (let row = 0; row < height; row += 1) {
    const sourceRow = Math.min(canvas.height - 1, Math.floor(row * canvas.height / height));
    for (let column = 0; column < width; column += 1) {
      const sourceColumn = Math.min(canvas.width - 1, Math.floor(column * canvas.width / width));
      const from = (sourceRow * canvas.width + sourceColumn) * 3;
      const to = (row * width + column) * 3;
      data[to] = canvas.data[from];
      data[to + 1] = canvas.data[from + 1];
      data[to + 2] = canvas.data[from + 2];
    }
  }
  return {data, width, height};
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function chunk(type, payload) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(payload.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), payload]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

export function encodePng(canvas) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(canvas.width, 0);
  header.writeUInt32BE(canvas.height, 4);
  header[8] = 8;
  header[9] = 2;
  const stride = canvas.width * 3;
  const raw = Buffer.alloc((stride + 1) * canvas.height);
  for (let row = 0; row < canvas.height; row += 1) {
    raw[row * (stride + 1)] = 0;
    canvas.data.copy(raw, row * (stride + 1) + 1, row * stride, row * stride + stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, {level: 9})),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// Install icons are generated, never hand-drawn: the same pixel face as the wallpaper, no text
// that can go stale. scripts/build_lock_icons.mjs writes the committed PNGs.
export function renderLockIcon(size = 512) {
  const canvas = createCanvas(size, size, PALETTE.ink);
  const border = Math.max(4, Math.round(size / 24));
  strokeRect(canvas, border, border, size - border * 2, size - border * 2, border, PALETTE.goldDeep);
  const scale = Math.max(1, Math.floor(size / 16));
  drawCentered(canvas, size / 2, (size - GLYPH_HEIGHT * scale) / 2, 'DQ', scale, PALETTE.gold);
  return encodePng(canvas);
}

export function renderCountdownWallpaper(status, {width = WALLPAPER_WIDTH, height = WALLPAPER_HEIGHT} = {}) {
  const canvas = createCanvas(WALLPAPER_WIDTH, WALLPAPER_HEIGHT, PALETTE.ink);
  const centerX = WALLPAPER_WIDTH / 2;

  // The top well is where the OS clock sits, so it stays darker and empty on purpose.
  fillRect(canvas, 0, 0, WALLPAPER_WIDTH, 520, PALETTE.inkDeep);
  strokeRect(canvas, 40, 40, WALLPAPER_WIDTH - 80, WALLPAPER_HEIGHT - 80, 8, PALETTE.goldDeep);

  drawCentered(canvas, centerX, 150, 'DIPLOMA QUEST', 5, PALETTE.gold);
  drawCentered(canvas, centerX, 220, 'THE NEXT CHAPTER', 3, PALETTE.sky);

  const cardX = 88;
  const cardY = 560;
  const cardWidth = WALLPAPER_WIDTH - 176;
  const cardHeight = 820;
  fillRect(canvas, cardX, cardY, cardWidth, cardHeight, PALETTE.panel);
  strokeRect(canvas, cardX, cardY, cardWidth, cardHeight, 8, PALETTE.goldDeep);
  strokeRect(canvas, cardX + 12, cardY + 12, cardWidth - 24, cardHeight - 24, 2, PALETTE.panelRaised);

  const innerWidth = cardWidth - 96;
  const titleLines = wrap(status.title, innerWidth, 7);
  const titleScale = titleLines.length > 1 ? 5 : 7;
  let cursorY = cardY + 56;
  for (const line of titleLines) {
    drawCentered(canvas, centerX, cursorY, line, titleScale, PALETTE.cream);
    cursorY += GLYPH_HEIGHT * titleScale + 16;
  }

  cursorY += 20;
  drawCentered(canvas, centerX, cursorY, status.reached ? 'THE DAY IS HERE' : 'T-MINUS', 5, PALETTE.sky);
  cursorY += 66;

  const digits = status.reached ? '000' : String(status.days).padStart(3, '0');
  drawCentered(canvas, centerX, cursorY, digits, 30, PALETTE.gold);
  cursorY += GLYPH_HEIGHT * 30 + 34;

  drawCentered(canvas, centerX, cursorY, status.reached ? 'DAYS' : 'DAYS TO GO', 6, PALETTE.cream);
  cursorY += 76;

  fillRect(canvas, centerX - 300, cursorY, 600, 4, PALETTE.goldDeep);
  cursorY += 40;

  drawCentered(canvas, centerX, cursorY, status.reached ? '00:00:00' : status.clock, 13, PALETTE.creamDim);
  cursorY += GLYPH_HEIGHT * 13 + 40;

  drawCentered(canvas, centerX, cursorY, status.dateLabel, 4, PALETTE.slate);

  drawCentered(canvas, centerX, 1440, 'NOT AFFILIATED WITH USCI', 3, PALETTE.slate);
  drawCentered(canvas, centerX, 1500, 'LOCK.PIXELTHIS.APP', 3, PALETTE.sky);

  return encodePng(scaleNearest(canvas, width, height));
}
