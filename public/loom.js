// The loom: turns the sweater into a grid of stitches, then paints every stitch.
import { YARN, MOTIF_W, MOTIF_H, holeCount, eatenStitches } from './yarn.js';

export const PATCH_W = MOTIF_W + 2, PATCH_H = MOTIF_H + 2, PER_ROW = 5;
export const COLS = 151, MID = 75, HALF = 39, YOKE = 40, HEM = 8;
const LEFT = MID - Math.floor((PER_ROW * PATCH_W) / 2);
const HOLE = -1;

const REINDEER = [
  '..N..N.....', '..N..N.....', '..NNNN.....', '.....NN....', 'N.....N....', 'NN....NN...', '.NNNNNNN...',
  '......NTTTT', '.NN..TTTTTT', '.NNTTTTTTTT', '..NTTTTTTTT', '.....TTTTTT', '.....TTTTTT', '.....TTTTTT',
  '......TTTWW', '......TWWWW', '......WWWWW', '......WWWWW', '.......WWWW', '........WWW',
].map((h) => h + [...h.slice(0, -1)].reverse().join(''));
const FONT = {
  N: ['Y...Y', 'YY..Y', 'YY..Y', 'Y.Y.Y', 'Y..YY', 'Y..YY', 'Y...Y'], A: ['.YYY.', 'Y...Y', 'Y...Y', 'YYYYY', 'Y...Y', 'Y...Y', 'Y...Y'],
  P: ['YYYY.', 'Y...Y', 'Y...Y', 'YYYY.', 'Y....', 'Y....', 'Y....'], U: ['Y...Y', 'Y...Y', 'Y...Y', 'Y...Y', 'Y...Y', 'Y...Y', '.YYY.'],
  R: ['YYYY.', 'Y...Y', 'Y...Y', 'YYYY.', 'Y.Y..', 'Y..Y.', 'Y...Y'], L: ['Y....', 'Y....', 'Y....', 'Y....', 'Y....', 'Y....', 'YYYYY'],
};
const FAIR_ISLE = [
  ['G', 'W', ['#..#..', '.##.##', '#..#..']], ['P', 'V', ['..#...', '.###..', '#####.', '.###..', '..#...']],
  ['Y', 'R', ['#.#.#.', '.#.#.#']], ['B', 'W', ['#...#.', '.#.#..', '..#...', '.#.#..', '#...#.']], ['O', 'K', ['##..', '..##']],
];
const FLAT = FAIR_ISLE.flatMap(([bg, fg, rows]) => [...rows.map((r) => [bg, fg, r]), ['R', 'R', '#'], ['R', 'R', '#']]);
const fairIsle = (x, y) => { const [bg, fg, r] = FLAT[((y % FLAT.length) + FLAT.length) % FLAT.length]; return r[((x % r.length) + r.length) % r.length] === '#' ? fg : bg; };

export function slot(i) {
  return { x: LEFT + (i % PER_ROW) * PATCH_W, y: YOKE + Math.floor(i / PER_ROW) * PATCH_H };
}

// → { cols, rows, cells: (yarn letter | HOLE | null)[], darned: Map, slots }
export function weave(patches, now = Date.now()) {
  const bodyRows = Math.max(4, Math.ceil((patches.length + 1) / PER_ROW));
  const bottom = YOKE + bodyRows * PATCH_H;
  const rows = bottom + HEM;
  const cells = new Array(COLS * rows).fill(null);
  const put = (x, y, c) => { if (x >= 0 && x < COLS && y >= 0 && y < rows) cells[y * COLS + x] = c; };

  // Collar
  for (let y = 0; y < 9; y++) for (let x = -14; x <= 14; x++) put(MID + x, y, y === 0 || y === 8 ? 'Y' : (x + 100) % 4 < 2 ? 'G' : 'M');
  // Body and yoke
  for (let y = 7; y < rows; y++) {
    const half = y < 15 ? Math.round(15 + (HALF - 15) * Math.sqrt((y - 6) / 9)) : HALF;
    for (let x = -half; x <= half; x++) {
      if (y < 9 && Math.abs(x) <= 14) continue;
      let c = 'R';
      if (y >= bottom) c = y === bottom ? 'Y' : (x + 100) % 4 < 2 ? 'G' : 'M';
      else if (y >= YOKE) c = Math.abs(x) > 37 ? ((y >> 1) % 2 ? 'G' : 'Y') : (Math.abs(x) + y) % 10 === 0 || (Math.abs(x) - y + 1000) % 10 === 0 ? 'P' : 'R';
      else if (y >= YOKE - 5) c = fairIsle(x + 60, y - YOKE + 5 + 5);
      put(MID + x, y, c);
    }
  }
  // Sleeves, slanting away from the body
  for (let y = 15; y < 84; y++) {
    const outer = Math.round(HALF + 9 * Math.sqrt(Math.min(1, (y - 14) / 12)) + (y - 14) * 0.37);
    const inner = Math.max(HALF + 1, Math.round(outer - 23 + (y - 9) * 0.12));
    for (let x = inner; x <= outer; x++) {
      const c = y > 76 ? (y === 77 ? 'Y' : x % 4 < 2 ? 'G' : 'M') : fairIsle(x - Math.round(y * 0.34) + 60, y);
      put(MID + x, y, c); put(MID - x, y, c);
    }
  }
  // Yoke: NANA [reindeer] PURL
  const art = (rowsOf, x0, y0) => rowsOf.forEach((r, y) => [...r].forEach((c, x) => c !== '.' && put(x0 + x, y0 + y, c)));
  art(REINDEER, MID - 10, 13);
  [...'NANA'].forEach((l, i) => art(FONT[l], MID - 36 + i * 6, 23));
  [...'PURL'].forEach((l, i) => art(FONT[l], MID + 14 + i * 6, 23));

  // Patches
  const darned = new Map(); const slots = [];
  patches.forEach((p, i) => {
    const s = slot(i); slots.push(s);
    const border = p.motif.background === 'W' ? 'K' : 'W';
    const holes = eatenStitches(p, holeCount(p, now));
    for (let y = 0; y < PATCH_H; y++) for (let x = 0; x < PATCH_W; x++) {
      const inside = x > 0 && y > 0 && x <= MOTIF_W && y <= MOTIF_H;
      const c = inside ? p.motif.rows[y - 1][x - 1] : (x + y) % 2 ? border : p.motif.background;
      const cx = s.x + x, cy = s.y + y;
      put(cx, cy, c === '.' ? p.motif.background : c);
      if (inside && holes.has((y - 1) * MOTIF_W + x - 1)) {
        if (p.doneAt) darned.set(cy * COLS + cx, true); else put(cx, cy, HOLE);
      }
    }
  });
  return { cols: COLS, rows, cells, darned, slots };
}

const shade = (hex, k) => '#' + [1, 3, 5].map((i) => {
  const v = parseInt(hex.slice(i, i + 2), 16);
  return Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k).toString(16).padStart(2, '0');
}).join('');

function tile(colour, w, h) {
  const c = document.createElement('canvas'); c.width = Math.ceil(w); c.height = Math.ceil(h * 1.5);
  const g = c.getContext('2d');
  g.fillStyle = shade(colour, -0.45); g.fillRect(0, 0, c.width, c.height);
  // One knit stitch: two plump strands leaning together into a V.
  for (const side of [-1, 1]) {
    g.save(); g.translate(w / 2 + side * w * 0.235, h * 0.72); g.rotate(side * 0.42);
    const grad = g.createLinearGradient(-w * 0.22, 0, w * 0.22, 0);
    grad.addColorStop(0, shade(colour, side < 0 ? 0.16 : 0)); grad.addColorStop(1, shade(colour, side < 0 ? 0 : -0.16));
    g.fillStyle = grad; g.beginPath(); g.ellipse(0, 0, w * 0.25, h * 0.72, 0, 0, 7); g.fill();
    g.restore();
  }
  return c;
}

const tiles = new Map();
function stitch(letter, w, h) {
  const key = `${letter}|${w}|${h}`;
  if (!tiles.has(key)) { if (tiles.size > 120) tiles.clear(); tiles.set(key, tile(YARN[letter], w, h)); }
  return tiles.get(key);
}

export const ASPECT = 0.86; // stitches are wider than tall

// Paint the woven grid. `hide(x, y)` leaves a stitch unknitted, for the knitting animation.
export function paint(ctx, cloth, w, hide) {
  const h = w * ASPECT, { cols, rows, cells, darned } = cloth;
  ctx.clearRect(0, 0, cols * w, rows * h);
  const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? null : cells[y * cols + x]);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    let c = at(x, y);
    if (c === null) continue;
    if (c === HOLE) { ctx.fillStyle = '#160d14'; ctx.fillRect(x * w - 0.5, y * h - 0.5, w + 1, h + 1); continue; }
    if (hide?.(x, y)) c = 'R';
    ctx.drawImage(stitch(c, w, h), 0, 0, Math.ceil(w), Math.ceil(h), x * w, y * h, w + 0.4, h + 0.4);
  }
  // Frayed ends around the holes
  ctx.lineCap = 'round'; ctx.lineWidth = Math.max(0.8, w * 0.16);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (at(x, y) !== HOLE) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = at(x + dx, y + dy);
      if (!n || n === HOLE) continue;
      const px = (x + 0.5 + dx / 2) * w, py = (y + 0.5 + dy / 2) * h, k = ((x * 7 + y * 13) % 5) / 5 - 0.4;
      ctx.strokeStyle = YARN[n]; ctx.beginPath(); ctx.moveTo(px, py);
      ctx.quadraticCurveTo(px - dx * w * 0.4 + k * w, py - dy * h * 0.4 + k * h, px - dx * w * 0.7 - k * w * 0.6, py - dy * h * 0.75 + h * 0.3); ctx.stroke();
    }
  }
  // Darning: a woven crosshatch in the wrong colour, on purpose
  ctx.lineWidth = Math.max(0.8, w * 0.2);
  for (const i of darned.keys()) {
    const x = i % cols, y = Math.floor(i / cols);
    if (hide?.(x, y)) continue;
    ctx.fillStyle = '#6b4a00'; ctx.fillRect(x * w, y * h, w + 0.4, h + 0.4);
    for (const [col, d] of [['#ffc72c', 0], ['#fff0b8', 1]]) {
      ctx.strokeStyle = col; ctx.beginPath();
      for (const t of [0.27, 0.77]) { if (d) { ctx.moveTo(x * w, (y + t) * h); ctx.lineTo((x + 1) * w, (y + t) * h); } else { ctx.moveTo((x + t) * w, y * h); ctx.lineTo((x + t) * w, (y + 1) * h); } }
      ctx.stroke();
    }
  }
}

// One patch on its own, for the pattern card and the pattern book.
export function paintPatch(canvas, patch, width, now = Date.now()) {
  const cloth = weave([patch], now), { x, y } = cloth.slots[0];
  const dpr = Math.min(2, devicePixelRatio || 1), w = (width * dpr) / PATCH_W, h = w * ASPECT;
  canvas.width = Math.round(width * dpr); canvas.height = Math.round(PATCH_H * h);
  const cells = [], darned = new Map();
  for (let j = 0; j < PATCH_H; j++) for (let i = 0; i < PATCH_W; i++) {
    const k = (y + j) * COLS + x + i;
    if (cloth.darned.has(k)) darned.set(cells.length, true);
    cells.push(cloth.cells[k]);
  }
  paint(canvas.getContext('2d'), { cols: PATCH_W, rows: PATCH_H, cells, darned }, w);
}
