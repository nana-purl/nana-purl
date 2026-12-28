// Yarn colours, motifs and moth maths. Shared by the server, the browser and the tests.

export const YARN = {
  R: '#d7263d', G: '#1f8a4c', W: '#fff6e6', Y: '#ffc72c', P: '#ff6fae',
  B: '#2d6cdf', K: '#2a2033', O: '#ff7a1a', N: '#8a4b2a', T: '#e0ab74',
  C: '#35c7d0', V: '#7b3fc4', M: '#a4d837', S: '#aab4c2',
};
export const MOTIF_W = 13;
export const MOTIF_H = 11;

const LIB = {
  heart: ['P', ['..RR...RR..', '.RRRR.RRRR.', 'RRWRRRRRRRR', 'RWRRRRRRRRR', 'RRRRRRRRRRR', '.RRRRRRRRR.', '..RRRRRRR..', '...RRRRR...', '....RRR....', '.....R.....']],
  tree: ['C', ['......Y......', '.....GGG.....', '....GGRGG....', '.....GGG.....', '....GYGGG....', '...GGGGRGG...', '....GGGGG....', '...GRGGGYG...', '..GGGGYGGGG..', '......N......', '......N......']],
  gift: ['M', ['...YY...YY...', '..Y..Y.Y..Y..', '...YYYYYYY...', '.PPPPPYPPPPP.', '.PPPPPYPPPPP.', '.VVVVVYVVVVV.', '.VVVVVYVVVVV.', '.VVVVVYVVVVV.', '.VVVVVYVVVVV.', '.VVVVVYVVVVV.']],
  star: ['V', ['......Y......', '......Y......', '.....YYY.....', '.YYYYYYYYYYY.', '...YYYYYYY...', '....YYYYY....', '...YYYYYYY...', '...YYY.YYY...', '..YY.....YY..']],
  mug: ['O', ['...W...W.....', '....W...W....', '...W...W.....', '.............', '.RRRRRRRRR...', '.RWRRWRRWRRR.', '.RRRRRRRRR.R.', '.RRWRRWRRR.R.', '.RRRRRRRRRRR.', '..RRRRRRR....']],
  snowman: ['B', ['....KKKKK....', '....KKKKK....', '..KKKKKKKKK..', '....WWWWW....', '....WKWKW....', '....WWOWW....', '...RRRRRRR...', '...WWWKWWR...', '..WWWWWWWWW..', '..WWWWKWWWW..', '...WWWWWWW...']],
  phone: ['Y', ['...KKKKKKK...', '...KCCCCCK...', '...KCWCCCK...', '...KCCCCCK...', '...KCCPCCK...', '...KCPPPCK...', '...KCCPCCK...', '...KCCCCCK...', '...KKKKKKK...', '...KKKWKKK...', '...KKKKKKK...']],
  plane: ['P', ['......B......', '......B......', '.....BWB.....', '.....BBB.....', '...BBBBBBB...', '.BBBBBBBBBBB.', 'BB...BBB...BB', '.....BBB.....', '....BBBBB....', '...BB.B.BB...']],
  cake: ['G', ['...R..R..R...', '...Y..Y..Y...', '...W..W..W...', '..PPPPPPPPP..', '..PWPPWPPWP..', '..NNNNNNNNN..', '.WWWWWWWWWWW.', '.NNNNNNNNNNN.', '.NYNNYNNYNNN.', 'SSSSSSSSSSSSS']],
  house: ['B', ['......R...N..', '.....RRR..N..', '....RRRRR.N..', '...RRRRRRRN..', '..RRRRRRRRR..', '.RRRRRRRRRRR.', '..TTTTTTTTT..', '..TYYTTTNNT..', '..TYYTTTNNT..', '..TTTTTTNYT..', '..TTTTTTNNT..']],
  sheep: ['G', ['...WWWWWW....', '..WWWWWWWWKK.', '.WWWWWWWWKKKK', '.WWWWWWWWKYKK', '.WWWWWWWWKKK.', '.WWWWWWWWW...', '..WWWWWWW....', '...K.K.K.K...', '...K.K.K.K...']],
  book: ['T', ['.............', '.RRRRR.RRRRR.', '.RWWWWRWWWWR.', '.RWKKWRWKKWR.', '.RWWWWRWWWWR.', '.RWKKWRWKKWR.', '.RWWWWRWWWWR.', '.RWWWWRWWWWR.', '.RRRRRRRRRRR.', '......R......']],
};

const HINTS = [
  [/\b(love|date|wife|husband|partner|anniversary|miss)\b/i, 'heart'],
  [/\b(birthday|cake|party|bake)\b/i, 'cake'],
  [/\b(gift|present|buy|shop|order)\b/i, 'gift'],
  [/\b(call|phone|text|email|message|reply)\b/i, 'phone'],
  [/\b(fly|flight|trip|travel|airport|holiday|vacation)\b/i, 'plane'],
  [/\b(coffee|tea|cocoa|drink|breakfast)\b/i, 'mug'],
  [/\b(home|house|rent|move|landlord|clean)\b/i, 'house'],
  [/\b(read|book|study|exam|write|report|essay)\b/i, 'book'],
  [/\b(snow|cold|winter|ski)\b/i, 'snowman'],
  [/\b(christmas|tree|xmas)\b/i, 'tree'],
  [/\b(won|win|launched|finished|proud|shipped|passed)\b/i, 'star'],
];

function hash(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function libraryMotif(name) {
  const [background, rows] = LIB[name] ?? LIB.sheep;
  return fit(background, rows);
}

export function guessMotif(text) {
  const hit = HINTS.find(([re]) => re.test(text));
  const names = Object.keys(LIB);
  return libraryMotif(hit ? hit[1] : names[hash(text) % names.length]);
}

// Centre whatever we were given inside a 13x11 patch and drop unknown yarn.
function fit(background, rows) {
  const clean = rows.slice(0, MOTIF_H).map((r) =>
    [...String(r).toUpperCase()].slice(0, MOTIF_W).map((c) => (YARN[c] ? c : '.')).join(''));
  const w = Math.max(0, ...clean.map((r) => r.length));
  const left = Math.floor((MOTIF_W - w) / 2);
  const top = Math.floor((MOTIF_H - clean.length) / 2);
  const out = Array.from({ length: MOTIF_H }, (_, y) =>
    ('.'.repeat(left) + (clean[y - top] ?? '')).padEnd(MOTIF_W, '.'));
  return { background, rows: out };
}

// Models are enthusiastic but wobbly knitters: accept their motif only if it is visible.
export function normaliseMotif(motif, fallbackText = '') {
  if (!Array.isArray(motif?.rows)) return guessMotif(fallbackText);
  let bg = String(motif.background ?? '').toUpperCase();
  if (!YARN[bg]) {
    // A good drawing with no background colour is still a good drawing. Pick a yarn it does not use.
    const used = new Set(motif.rows.join('').toUpperCase());
    const spare = ['P', 'B', 'Y', 'C', 'G', 'O'].filter((c) => !used.has(c));
    bg = spare[Math.abs(hash(fallbackText)) % spare.length] ?? 'P';
  }
  const out = fit(bg, motif.rows);
  const visible = out.rows.join('').split('').filter((c) => c !== '.' && c !== bg).length;
  return visible < 8 ? guessMotif(fallbackText) : out;
}

const HOUR = 3600e3;
export const MAX_HOLES = 9;

// First hole the moment a promise is late, another every six hours.
export function holeCount(patch, now = Date.now()) {
  if (patch.doneAt) return patch.darned ?? 0;
  if (!patch.due) return 0;
  const late = now - Date.parse(patch.due);
  return late > 0 ? Math.min(MAX_HOLES, 1 + Math.floor(late / (6 * HOUR))) : 0;
}

// Which stitches of a patch are eaten. Stable per patch, and only ever grows.
export function eatenStitches(patch, count) {
  const eaten = new Set();
  let seed = hash(patch.id);
  const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 2 ** 32;
  for (let i = 0; i < count; i++) {
    const cx = 1 + rnd() * (MOTIF_W - 2), cy = 1 + rnd() * (MOTIF_H - 2), r = 1.1 + rnd() * 0.9;
    for (let y = 0; y < MOTIF_H; y++)
      for (let x = 0; x < MOTIF_W; x++)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) eaten.add(y * MOTIF_W + x);
  }
  return eaten;
}
