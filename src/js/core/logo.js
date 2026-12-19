/* The BOUNTY "B" mark, generated as vector paths so the SVG icon,
   the favicon, the page-transition portal and the 3D logo all match.
   Coordinates are SVG space (y down) in a 0..160 x 0..150 box. */

const SLANT = 0.24;              // italic shear, like the banner lettering
const OX = 30, OY = 10;          // offset of the B inside the box
const sh = (x, y) => [+(x + (120 - y) * SLANT + OX).toFixed(2), +(y + OY).toFixed(2)];

function seg(cmds) {
  // cmds: ['M',x,y] ['L',x,y] ['C',x1,y1,x2,y2,x,y] ['Z']
  return cmds.map((c) => {
    if (c[0] === 'Z') return 'Z';
    const pts = [];
    for (let i = 1; i < c.length; i += 2) pts.push(...sh(c[i], c[i + 1]));
    return c[0] + pts.join(' ');
  }).join(' ');
}

/* Outer B silhouette with a chamfered top-left corner of the stem. */
const OUTER = [
  ['M', 20, 0], ['L', 64, 0],
  ['C', 86, 0, 98, 12, 98, 29], ['C', 98, 42, 91, 51, 80, 56],
  ['C', 95, 61, 102, 73, 102, 89], ['C', 102, 108, 88, 120, 64, 120],
  ['L', 8, 120], ['L', 8, 12], ['Z'],
];
const HOLE_TOP = [
  ['M', 33, 21], ['L', 33, 44], ['L', 60, 44],
  ['C', 68, 44, 72, 39, 72, 32], ['C', 72, 25, 68, 21, 60, 21], ['Z'],
];
const HOLE_BOT = [
  ['M', 33, 66], ['L', 33, 93], ['L', 63, 93],
  ['C', 71, 93, 76, 87, 76, 79], ['C', 76, 71, 71, 66, 63, 66], ['Z'],
];

export const B_PATH = `${seg(OUTER)} ${seg(HOLE_TOP)} ${seg(HOLE_BOT)}`;

/* Orbit swoosh: a crescent on a tilted ellipse that wraps the lower B. */
const SW = { cx: 84, cy: 102, rx: 72, ry: 25, rot: -17 * Math.PI / 180, a0: 206, a1: -14, maxW: 15 };
function ellPt(a, grow) {
  const t = a * Math.PI / 180;
  const x = (SW.rx + grow) * Math.cos(t), y = (SW.ry + grow * 0.55) * Math.sin(t);
  return [SW.cx + x * Math.cos(SW.rot) - y * Math.sin(SW.rot), SW.cy + x * Math.sin(SW.rot) + y * Math.cos(SW.rot)];
}
function swooshPts(n = 64) {
  const outer = [], inner = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const a = SW.a0 + (SW.a1 - SW.a0) * u;
    // thickest just past the bottom-left, tapering to points at both ends
    const w = SW.maxW * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 1.1);
    outer.push(ellPt(a, w * 0.5));
    inner.push(ellPt(a, -w * 0.5));
  }
  return outer.concat(inner.reverse());
}
const swPts = swooshPts();
export const SWOOSH_PATH = 'M' + swPts.map((p) => p.map((v) => v.toFixed(2)).join(' ')).join(' L') + ' Z';
export const SWOOSH_POINTS = swPts; // used by the 3D build

/* Four-point star sitting at the start of the swoosh. */
export const STAR_CENTER = ellPt(SW.a0 + 4, 0);
export function starPath(cx = STAR_CENTER[0] - 6, cy = STAR_CENTER[1] - 16, r = 13, k = 0.26) {
  const p = [];
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 4;
    const rr = i % 2 === 0 ? r : r * k;
    p.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
  }
  return 'M' + p.map((q) => q.map((v) => v.toFixed(2)).join(' ')).join(' L') + ' Z';
}
export const STAR_PATH = starPath();
export const SPARK_PATH = starPath(STAR_CENTER[0] + 12, STAR_CENTER[1] - 30, 5, 0.3);

export const VIEWBOX = '0 0 175 150';

/* Inline SVG markup for the mark. `id` keeps gradient ids unique per instance. */
let uid = 0;
export function logoSVG({ size = 40, glow = false, title = 'BOUNTY' } = {}) {
  const i = ++uid;
  return `<svg class="bmark" viewBox="${VIEWBOX}" width="${size}" height="${size}" role="img" aria-label="${title}">
  <defs>
    <linearGradient id="bg${i}" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#cfe5ff"/><stop offset="1" stop-color="#2f8cff"/>
    </linearGradient>
    <linearGradient id="sg${i}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#9fdcff"/><stop offset=".5" stop-color="#2f8cff"/><stop offset="1" stop-color="#1255d6"/>
    </linearGradient>
    ${glow ? `<filter id="gl${i}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` : ''}
  </defs>
  <g ${glow ? `filter="url(#gl${i})"` : ''}>
    <path d="${B_PATH}" fill="url(#bg${i})" fill-rule="evenodd"/>
    <path d="${SWOOSH_PATH}" fill="url(#sg${i})"/>
    <path d="${STAR_PATH}" fill="#eaf6ff"/>
    <path d="${SPARK_PATH}" fill="#9fdcff"/>
  </g>
</svg>`;
}

/* Full SVG document string, used by the 3D loader and favicon generator. */
export function logoDocument() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEWBOX}">
<path id="b" d="${B_PATH}" fill-rule="evenodd"/>
<path id="swoosh" d="${SWOOSH_PATH}"/>
<path id="star" d="${STAR_PATH}"/>
<path id="spark" d="${SPARK_PATH}"/>
</svg>`;
}
