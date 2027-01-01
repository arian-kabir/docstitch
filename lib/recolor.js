// Dark mode for pages: find the background colour, then move every colour with one formula.
const parts = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const toHex = c =>
  '#' +
  c
    .map(v =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const grey = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
export const isDark = hex => grey(parts(hex)) < 128;
export const mix = (a, b, k) => toHex(parts(a).map((v, i) => v + (parts(b)[i] - v) * k));
/** Text that can be read on this background. */
export const textFor = bg => (contrast(bg, '#e6eaed') >= contrast(bg, '#1c2429') ? '#e6eaed' : '#1c2429');
export function contrast(a, b) {
  const L = hex => {
    const [r, g, c] = parts(hex).map(v => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * c + 0.05;
  };
  const x = L(a),
    y = L(b);
  return Math.max(x, y) / Math.min(x, y);
}

/** A plain name for a colour, such as "light blue". */
export function colorName(hex) {
  const [r, g, b] = parts(hex).map(v => v / 255),
    hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    l = (hi + lo) / 2,
    d = hi - lo;
  if (hi < 0.1) return 'black';
  if (d < 0.05) return l > 0.9 ? 'off-white' : l > 0.7 ? 'light grey' : l < 0.3 ? 'dark grey' : 'grey';
  const deg = 60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4);
  const hue = [
    [15, 'red'],
    [42, 'orange'],
    [68, 'yellow'],
    [165, 'green'],
    [195, 'teal'],
    [255, 'blue'],
    [290, 'purple'],
    [345, 'pink'],
    [361, 'red'],
  ].find(([to]) => deg < to)[1];
  return (l > 0.75 ? 'light ' : l < 0.3 ? 'dark ' : '') + hue;
}

export const near = (a, b, by = 12) => parts(a).every((v, i) => Math.abs(v - parts(b)[i]) <= by);
/** The most common colour among some pixels, and how much of them it covers (0 to 1). */
function common(px) {
  const bins = new Map();
  for (const c of px) {
    const key = ((c[0] >> 3) << 10) | ((c[1] >> 3) << 5) | (c[2] >> 3),
      b = bins.get(key);
    if (b) b.push(c);
    else bins.set(key, [c]);
  }
  const top = [...bins.values()].reduce((a, b) => (b.length > a.length ? b : a), []);
  if (!top.length) return { hex: '#ffffff', share: 0, colors: 0 };
  const mean = [0, 1, 2].map(i => top.reduce((s, c) => s + c[i], 0) / top.length);
  const same = px.filter(c => mean.every((v, i) => Math.abs(c[i] - v) < 20)).length;
  return { hex: toHex(mean), share: same / px.length, colors: bins.size };
}
/** What is behind the content: {kind: 'white' | 'plain' | 'mixed', hex}. The edge of a page decides, then the whole page. */
export function background({ data, width: w, height: h }) {
  const at = (x, y) => {
    const i = 4 * (y * w + x);
    return [data[i], data[i + 1], data[i + 2]];
  };
  const edge = [],
    all = [],
    m = Math.max(1, Math.round(Math.min(w, h) * 0.012));
  for (let i = 0; i < 400; i++) {
    const x = Math.min(w - 1, Math.floor((i / 400) * w)),
      y = Math.min(h - 1, Math.floor((i / 400) * h));
    edge.push(
      at(x, Math.min(h - 1, m)),
      at(x, Math.max(0, h - 1 - m)),
      at(Math.min(w - 1, m), y),
      at(Math.max(0, w - 1 - m), y),
    );
  }
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 4000)));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) all.push(at(x, y));
  const e = common(edge),
    a = common(all),
    best = e.share >= 0.6 ? e : a.share >= 0.45 ? a : null;
  if (!best) return { kind: 'mixed', hex: a.hex, colors: a.colors };
  const c = parts(best.hex),
    white = Math.min(...c) >= 232 && Math.max(...c) - Math.min(...c) <= 10;
  return { kind: white ? 'white' : 'plain', hex: best.hex, colors: a.colors };
}

/**
 * The formula. The old background becomes the new one, black (or white, on a dark page) becomes the new text
 * colour, greys land in between, and coloured things keep their hue.
 */
function formula(from, to) {
  const B = parts(from),
    T = isDark(from) ? 255 : 0,
    gB = grey(B),
    bg = parts(to.bg),
    tx = parts(to.text),
    K = 0.9;
  return (r, g, b, out, o) => {
    const y = 0.299 * r + 0.587 * g + 0.114 * b,
      t = (y - T) / (gB - T);
    out[o] = tx[0] + (bg[0] - tx[0]) * t + K * (r - y - t * (B[0] - gB));
    out[o + 1] = tx[1] + (bg[1] - tx[1]) * t + K * (g - y - t * (B[1] - gB));
    out[o + 2] = tx[2] + (bg[2] - tx[2]) * t + K * (b - y - t * (B[2] - gB));
  };
}
/** One colour through the same formula. look: {from, to: {bg, text}} */
export function tint(hex, look) {
  if (!look || !hex) return hex;
  const out = [];
  formula(look.from, look.to)(...parts(hex), out, 0);
  return toHex(out);
}
export function recolor(image, look) {
  const d = image.data,
    px = new Uint32Array(d.buffer),
    f = formula(look.from, look.to);
  let last = -1,
    done = 0;
  for (let i = 0; i < px.length; i++) {
    if (px[i] === last) {
      px[i] = done;
      continue;
    } // most pixels repeat the one before
    last = px[i];
    f(d[4 * i], d[4 * i + 1], d[4 * i + 2], d, 4 * i);
    done = px[i];
  }
  return image;
}

/** Recolour a drawn page. Photos in the given boxes [x, y, w, h] stay as they are; charts on the page's own background change. */
export function recolorPage(ctx, boxes, look) {
  const { width: W, height: H } = ctx.canvas,
    keep = [];
  for (const [bx, by, bw, bh] of boxes) {
    const x = Math.max(0, Math.floor(bx)),
      y = Math.max(0, Math.floor(by)),
      w = Math.min(W, Math.ceil(bx + bw)) - x,
      h = Math.min(H, Math.ceil(by + bh)) - y;
    if (w < 8 || h < 8 || w * h > 0.85 * W * H) continue; // a picture of the whole page is a scan
    const part = ctx.getImageData(x, y, w, h),
      b = background(part);
    if (b.kind === 'mixed' || !near(b.hex, look.from, 24) || b.colors > 220) keep.push([part, x, y]);
  }
  ctx.putImageData(recolor(ctx.getImageData(0, 0, W, H), look), 0, 0);
  for (const k of keep) ctx.putImageData(...k);
}
