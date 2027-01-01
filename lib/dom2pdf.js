// Turns laid-out page elements into a PDF with real text, boxes and pictures.
import { families, getFace, register, cssFont } from './fonts.js';
import { createTexter, baselineOffset, fontFile, covers, embedCanvas, color } from './text.js';

const {
  PDFDocument,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
  rectangle,
  clip,
  endPath,
} = PDFLib;

/* ---------- choosing fonts we can embed ---------- */
// What to use when the wanted font isn't available. The first five have the same widths as the original.
const ALIAS = [
  [/calibri|carlito/, 'Carlito'],
  [/cambria|caladea/, 'Caladea'],
  [/^(arial|helvetica|arimo|liberation sans)/, 'Arimo'],
  [/^times|tinos|liberation serif/, 'Tinos'],
  [/courier|cousine/, 'Cousine'],
  [/garamond/, 'EB Garamond'],
  [/georgia|palatino|book antiqua|constantia|century sch|bookman|serif$/, 'Tinos'],
  [/mono|consol|menlo|code/, 'Source Code Pro'],
  [/segoe|tahoma|verdana|trebuchet/, 'Open Sans'],
  [/candara|corbel|aptos/, 'Carlito'],
  [/century gothic|futura|avenir/, 'Poppins'],
  [/comic|script|hand/, 'Caveat'],
  [/impact|condensed/, 'Oswald'],
];
const SAME = /calibri|cambria|^arial$|helvetica|times new roman|courier new|symbol|wingdings/i;
const lookup = new Map();
/** CSS font list → {key, missing}. strict: only the first name counts, as in Word files where the others are for other scripts. */
export function familyFor(list, strict) {
  const id = strict + list + families.size;
  if (lookup.has(id)) return lookup.get(id);
  let names = list
    .split(',')
    .map(f => f.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
  if (strict) names = names.slice(0, 1);
  const lower = new Map([...families.keys()].map(k => [k.replace(/^local:/, '').toLowerCase(), k]));
  const byCss = n => [...families.values()].find(f => Object.values(f.faces).some(x => x.css === n))?.key;
  let key, missing;
  for (const n of names) {
    key = lower.get(n.toLowerCase()) || byCss(n);
    if (key) break;
  }
  if (!key)
    for (const n of names) {
      const l = n.toLowerCase();
      // Old Bangla (Bijoy) fonts store Bangla as Latin letters, so only another font of that kind can show the text.
      if (/mj$|ansi/.test(l)) key = [...families.keys()].find(k => /^local:.*ansi/i.test(k));
      if (!/sans-serif|system-ui|^math$/.test(l)) key ||= ALIAS.find(([re]) => re.test(l))?.[1];
      if (key) {
        if (!SAME.test(n) && !/^(serif|monospace)$/.test(l)) missing = n;
        break;
      }
    }
  if (!key) {
    key = 'Arimo';
    if (strict && names[0] && !SAME.test(names[0]) && !/sans-serif/.test(names[0])) missing = names[0];
  }
  const r = { key, missing };
  lookup.set(id, r);
  return r;
}

const ROMAN = n =>
  [
    ['m', 1000],
    ['cm', 900],
    ['d', 500],
    ['cd', 400],
    ['c', 100],
    ['xc', 90],
    ['l', 50],
    ['xl', 40],
    ['x', 10],
    ['ix', 9],
    ['v', 5],
    ['iv', 4],
    ['i', 1],
  ].reduce((o, [s, v]) => {
    while (n >= v) {
      o += s;
      n -= v;
    }
    return o;
  }, '');
const ALPHA = n => {
  let o = '';
  while (n > 0) {
    o = String.fromCharCode(97 + ((n - 1) % 26)) + o;
    n = Math.floor((n - 1) / 26);
  }
  return o;
};
const COUNT = {
  decimal: String,
  'decimal-leading-zero': n => String(n).padStart(2, '0'),
  'lower-alpha': ALPHA,
  'upper-alpha': n => ALPHA(n).toUpperCase(),
  'lower-latin': ALPHA,
  'upper-latin': n => ALPHA(n).toUpperCase(),
  'lower-roman': ROMAN,
  'upper-roman': n => ROMAN(n).toUpperCase(),
  none: () => '',
};
const SYMBOL = {
  '\uf0b7': '•',
  '\uf0a7': '▪',
  '\uf0d8': '➢',
  '\uf0fc': '✓',
  '\uf0a8': '□',
  '\uf076': '❖',
  '\uf0e0': '→',
};
const plain = s => s.replace(/[\uf000-\uf0ff]/g, c => SYMBOL[c] || '•');

/** Lists drawn by CSS (::before, ::marker) aren't in the document; write them in as text. */
function materialise(root) {
  const counters = {};
  const step = (v, set) => {
    if (v && v !== 'none')
      for (const [, n, x] of v.matchAll(/([^\s]+)\s+(-?\d+)/g))
        counters[n] = set ? +x : (counters[n] || 0) + +x;
  };
  const jobs = [];
  const word = !!root.closest('section.docx');
  for (const el of word ? [root, ...root.querySelectorAll('*')] : root.querySelectorAll('li')) {
    if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
    const cs = getComputedStyle(el),
      b = getComputedStyle(el, '::before');
    step(cs.counterReset, true);
    step(cs.counterIncrement);
    if (b.content && !/^(none|normal)$/.test(b.content)) {
      step(b.counterReset, true);
      step(b.counterIncrement);
      let text = '';
      for (const m of b.content.matchAll(/"((?:\\.|[^"\\])*)"|counter\(([^,)]+)(?:,\s*([^)]+))?\)/g))
        text += m[2]
          ? (COUNT[m[3]?.trim() || 'decimal'] || String)(counters[m[2].trim()] || 0)
          : m[1]
              .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, x) => String.fromCodePoint(parseInt(x, 16)))
              .replace(/\\(.)/g, '$1');
      const st = {};
      for (const p of [
        'font-family',
        'font-size',
        'font-weight',
        'font-style',
        'color',
        'display',
        'width',
        'min-width',
        'margin-left',
        'margin-right',
        'text-indent',
        'text-align',
        'float',
        'position',
        'left',
        'top',
      ])
        st[p] = b.getPropertyValue(p);
      // Word sizes list numbers like the text that follows them.
      const run =
        el.closest('section.docx') && [...el.querySelectorAll('span')].find(x => x.textContent.trim());
      if (run) {
        const c = getComputedStyle(run);
        st['font-size'] = c.fontSize;
        if (!/[\uf000-\uf0ff]/.test(text)) st['font-family'] = c.fontFamily;
      }
      jobs.push([el, text, st]);
    } else if (cs.display === 'list-item' && cs.listStyleType !== 'none' && el.parentElement) {
      const ol = el.parentElement,
        i = [...ol.children].filter(x => x.tagName === 'LI').indexOf(el) + (ol.start || 1);
      const text =
        COUNT[cs.listStyleType] && cs.listStyleType !== 'none'
          ? COUNT[cs.listStyleType](i) + '.'
          : cs.listStyleType === 'circle'
            ? '◦'
            : '•';
      jobs.push([
        el,
        text,
        {
          position: 'absolute',
          'margin-left': '-1.6em',
          width: '1.3em',
          'text-align': 'right',
          'white-space': 'nowrap',
        },
        true,
      ]);
    }
  }
  for (const [el, text, st, li] of jobs) {
    const s = document.createElement('span');
    s.textContent = plain(text);
    for (const [k, v] of Object.entries(st)) s.style.setProperty(k, v);
    if (!li) {
      s.style.whiteSpace = 'pre';
      el.classList.add('no-before');
    } else {
      el.style.listStyle = 'none';
    }
    el.prepend(s);
  }
}

const graph = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const EMOJI = /\p{Extended_Pictographic}/u,
  BENGALI = /[\u0980-\u09ff\u0964]/;
/** Fonts to try for a character the chosen font doesn't have. */
function backups(cluster, others) {
  const local = n => families.has('local:' + n) && 'local:' + n;
  return [
    ...others,
    BENGALI.test(cluster) && 'Hind Siliguri',
    local('Nirmala UI'),
    'Arimo',
    'Tinos',
    'Open Sans',
    local('Segoe UI'),
    local('Segoe UI Symbol'),
    local('Cambria Math'),
    'Source Code Pro',
  ].filter(Boolean);
}
const used = new Map();
/** A face that has this character, or null when only a picture will do (emoji). */
export async function backupFace(cluster, { bold = false, italic = false, others = [] }) {
  const id = [cluster, bold, italic, others, families.size].join();
  if (!used.has(id))
    used.set(
      id,
      await (async () => {
        if (EMOJI.test(cluster) && !/[✓✔☐☑☒✗]/.test(cluster)) return null;
        for (const key of backups(cluster, others)) {
          const face = getFace(key, bold, italic);
          if (covers(await fontFile(face), cluster)) {
            await register(face);
            return face;
          }
        }
        return null;
      })(),
    );
  return used.get(id);
}
/**
 * Give every piece of text a font file we can embed, before measuring anything. Where a font lacks a character,
 * that part gets its own span with a font that has it, so what we measure is exactly what goes into the PDF.
 */
async function embedFonts(root, missing) {
  const jobs = [],
    walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const word = !!root.closest('section.docx') || root.matches('.slide');
  const styles = new Map();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (/[\uf000-\uf0ff]/.test(n.data)) n.data = plain(n.data);
    const el = n.parentElement;
    if (!n.data.trim() || el.closest('svg, math, style, script')) continue;
    if (!styles.has(el)) {
      const cs = getComputedStyle(el),
        fam = familyFor(cs.fontFamily, word),
        bold = +cs.fontWeight >= 600,
        italic = cs.fontStyle !== 'normal';
      if (fam.missing) missing.add(fam.missing);
      const others = word
        ? cs.fontFamily
            .split(',')
            .slice(1)
            .map(x => familyFor(x, true))
            .filter(x => !x.missing)
            .map(x => x.key)
        : [];
      styles.set(el, {
        face: getFace(fam.key, bold, italic),
        bold,
        italic,
        others,
        caps: /small-caps/.test(cs.fontVariantCaps),
        size: parseFloat(cs.fontSize),
      });
    }
    jobs.push([n, el]);
  }
  await Promise.all(
    [...new Set([...styles.values()].map(s => s.face))].map(f => Promise.all([fontFile(f), register(f)])),
  );
  const dress = (el, face) => {
    el._face = face;
    const s = el.style;
    s.setProperty('font-family', `"${face.css}", sans-serif`, 'important');
    s.setProperty('font-weight', face.weight || 400, 'important');
    s.setProperty('font-style', face.style || 'normal', 'important');
    s.fontSynthesis = 'none';
    s.fontKerning = 'none';
    s.fontVariantLigatures = 'none';
  };
  // Styles are written only now that all have been read, because children inherit from parents.
  for (const [el, st] of styles) dress(el, st.face);
  for (const [node, el] of jobs) {
    const st = styles.get(el),
      file = await fontFile(st.face);
    if (!st.caps && (!file || covers(file, node.data.replace(/\s/g, '')))) continue;
    const runs = [];
    for (const { segment: c } of graph.segment(node.data)) {
      const small = st.caps && c !== c.toUpperCase();
      const face = /^\s+$/.test(c)
        ? runs.at(-1)?.face || st.face
        : covers(file, c)
          ? st.face
          : (await backupFace(c, st)) || st.face;
      const last = runs.at(-1);
      if (last && last.face === face && last.small === small) last.text += c;
      else runs.push({ text: c, face, small });
    }
    if (runs.length === 1 && runs[0].face === st.face && !runs[0].small) continue;
    const wrap = document.createElement('span');
    wrap.style.fontVariantCaps = 'normal';
    for (const r of runs) {
      const s = document.createElement('span');
      s.textContent = r.small ? r.text.toUpperCase() : r.text;
      if (r.small) s.style.fontSize = st.size * 0.8 + 'px';
      dress(s, r.face);
      wrap.append(s);
    }
    node.replaceWith(wrap);
  }
}

/* ---------- pictures ---------- */
const toCanvas = (src, w, h) => {
  const c = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  c.getContext('2d', { willReadFrequently: true }).drawImage(src, 0, 0, c.width, c.height);
  return c;
};
const dataUrl = async url => {
  const b = await (await fetch(url)).blob();
  return new Promise(r => {
    const f = new FileReader();
    f.onload = () => r(f.result);
    f.readAsDataURL(b);
  });
};
const inlineUrls = async s => {
  for (const [, u] of [...s.matchAll(/(blob:[^"')\s&]+)/g)])
    s = s.replaceAll(u, await dataUrl(u).catch(() => 'data:,'));
  return s;
};
async function svgCanvas(markup, w, h) {
  const k = Math.min(3, 3000 / Math.max(w, h));
  const im = new Image();
  im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(await inlineUrls(markup));
  await im.decode();
  return toCanvas(im, w * k, h * k);
}
const PAD = 24;
async function snapSvg(el, w, h, color) {
  // padded, because arrow heads and thick lines stick out of the box
  const c = el.cloneNode(true);
  c.setAttribute('x', PAD);
  c.setAttribute('y', PAD);
  c.setAttribute('width', w);
  c.setAttribute('height', h);
  c.removeAttribute('class');
  c.style.cssText +=
    ';position:static;left:auto;top:auto;transform:none;overflow:' + getComputedStyle(el).overflow;
  const W = w + 2 * PAD,
    H = h + 2 * PAD;
  return svgCanvas(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" style="color:${color}">${new XMLSerializer().serializeToString(c)}</svg>`,
    W,
    H,
  );
}
async function snapBox(css, w, h, inner = '') {
  const d = document.createElement('div');
  d.setAttribute('style', css + `;width:${w}px;height:${h}px;margin:0;box-sizing:border-box`);
  d.innerHTML = inner;
  return svgCanvas(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(d)}</foreignObject></svg>`,
    w,
    h,
  );
}

/* ---------- reading the layout ---------- */
const parseColor = (() => {
  const c = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }),
    m = new Map();
  return s => {
    if (!m.has(s)) {
      c.clearRect(0, 0, 1, 1);
      c.fillStyle = '#000';
      c.fillStyle = s;
      c.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
      m.set(s, { hex: '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join(''), a: a / 255 });
    }
    return m.get(s);
  };
})();
const mctx = new OffscreenCanvas(1, 1).getContext('2d');

function textItems(node, cs, face, O, st) {
  const data = node.data,
    r = document.createRange(),
    size = parseFloat(cs.fontSize),
    out = [];
  const box = (s, e) => {
    r.setStart(node, s);
    r.setEnd(node, e);
    const q = [...r.getClientRects()].filter(q => q.width > 0.01);
    if (!q.length) return null;
    return {
      l: Math.min(...q.map(q => q.left)),
      r: Math.max(...q.map(q => q.right)),
      t: q[0].top,
      h: q[0].height,
      multi: q.some(p => Math.abs(p.top - q[0].top) > size * 0.4),
    };
  };
  let cur = null;
  const push = (s, e, b) => {
    if (cur && Math.abs(cur.t - b.t) < size * 0.4 && !/\t/.test(data.slice(cur.e, s))) {
      cur.e = e;
      cur.l = Math.min(cur.l, b.l);
      cur.r = Math.max(cur.r, b.r);
    } else out.push((cur = { s, e, l: b.l, r: b.r, t: b.t }));
  };
  const a = data.search(/\S/);
  if (a < 0) return [];
  const z = data.trimEnd().length,
    whole = /[\t\n]/.test(data.slice(a, z)) && cs.whiteSpace.startsWith('pre') ? { multi: true } : box(a, z);
  if (!whole) return [];
  const gap = parseFloat(cs.letterSpacing) || 0; // extra space after each letter
  const words = () => {
    for (const m of data.matchAll(/\S+/g)) {
      const b = box(m.index, m.index + m[0].length);
      if (!b) continue;
      if (!b.multi) push(m.index, m.index + m[0].length, b);
      else
        for (const g of graph.segment(m[0])) {
          const q = box(m.index + g.index, m.index + g.index + g.segment.length);
          if (q) push(m.index + g.index, m.index + g.index + g.segment.length, q);
        }
    }
  };
  if (!whole.multi) push(a, z, whole);
  else words();
  const tf = t =>
    cs.textTransform === 'uppercase'
      ? t.toUpperCase()
      : cs.textTransform === 'lowercase'
        ? t.toLowerCase()
        : cs.textTransform === 'capitalize'
          ? t.replace(/(^|\s)\p{L}/gu, c => c.toUpperCase())
          : t;
  const fix = t =>
    tf(cs.whiteSpace.startsWith('pre') ? t : t.replace(/[ \n\r\t]+/g, ' ')).replace(
      /[\u00ad\u200b-\u200d\ufeff]/g,
      m => (/[\u200c\u200d]/.test(m) ? m : ''),
    );
  mctx.font = cssFont(face, size);
  mctx.fontKerning = 'none';
  mctx.letterSpacing = gap + 'px';
  const off = baselineOffset(`"${face.css}", sans-serif`, face.weight || 400, face.style || 'normal', size),
    items = [];
  const emit = (s, e, l, rr, t) => {
    const text = fix(data.slice(s, e));
    if (text.trim())
      items.push({
        k: 'text',
        text,
        x: l - O.x,
        w: rr - l,
        base: t - O.y + off,
        top: t - O.y,
        bottom: t - O.y + size * 1.2,
        rtl: /[\u0590-\u08ff]/.test(text),
        gap,
        face,
        size,
        ...st,
      });
  };
  for (const L of out) {
    const t = data.slice(L.s, L.e);
    // Justified lines are placed word by word so they land where the browser put them.
    if (
      /\s/.test(t) &&
      Math.abs(mctx.measureText(fix(t)).width - (L.r - L.l)) > Math.max(1, (L.r - L.l) * 0.004)
    )
      for (const m of t.matchAll(/\S+/g)) {
        const b = box(L.s + m.index, L.s + m.index + m[0].length);
        if (b) emit(L.s + m.index, L.s + m.index + m[0].length, b.l, b.r, b.t);
      }
    else emit(L.s, L.e, L.l, L.r, L.t);
  }
  return items;
}

async function walk(el, O, inh, out, warn) {
  if (el.parentElement?.className === 'src' && el._face) {
    // A coloured word in code: words of one kind look the same, so read their style once.
    const kinds = (warn.kinds ??= new Map()),
      key = el.className + inh.op;
    if (!kinds.has(key)) {
      const cs = getComputedStyle(el),
        col = parseColor(cs.color);
      kinds.set(key, {
        cs: {
          fontSize: cs.fontSize,
          whiteSpace: cs.whiteSpace,
          letterSpacing: cs.letterSpacing,
          textTransform: cs.textTransform,
        },
        st: { color: col.hex, opacity: inh.op * col.a },
      });
    }
    const { cs, st } = kinds.get(key);
    for (const c of el.childNodes) if (c.nodeType === 3) out.push(...textItems(c, cs, el._face, O, st));
    return;
  }
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || +cs.opacity === 0 || /^(STYLE|SCRIPT|TEMPLATE)$/.test(el.tagName)) return;
  if (cs.transform !== 'none') {
    // measure without the rotation, then put it back as a matrix
    const m = new DOMMatrix(cs.transform),
      old = el.style.transform,
      items = [];
    if (m.a !== 1 || m.b || m.c || m.d !== 1 || m.e || m.f) {
      const [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat);
      el.style.setProperty('transform', 'none', 'important');
      const b = el.getBoundingClientRect(),
        px = b.left - O.x + ox,
        py = b.top - O.y + oy;
      await walk(el, O, inh, items, warn);
      el.style.transform = old;
      const M = new DOMMatrix().translate(px, py).multiply(m).translate(-px, -py);
      if (items.length)
        out.push({
          k: 'group',
          m: [M.a, M.b, M.c, M.d, M.e, M.f],
          items,
          top: b.top - O.y,
          bottom: b.bottom - O.y,
        });
      return;
    }
  }
  const b = el.getBoundingClientRect(),
    x = b.left - O.x,
    y = b.top - O.y,
    w = b.width,
    h = b.height,
    vis = cs.visibility === 'visible';
  const op = inh.op * +cs.opacity,
    at = { x, y, w, h, top: y, bottom: y + h, op },
    tag = el.tagName.toUpperCase();
  const pic = async (make, more = {}) => {
    try {
      const cv = await make();
      if (cv) out.push({ k: 'img', ...at, ...more, cv });
    } catch (e) {
      console.warn('Picture skipped', e);
      warn.add('Some pictures could not be converted.');
    }
  };
  if (
    vis &&
    w &&
    h &&
    tag !== 'SVG' &&
    !el.classList.contains('src') &&
    el.parentElement?.className !== 'src'
  ) {
    const bg = parseColor(cs.backgroundColor),
      rad =
        parseFloat(cs.borderTopLeftRadius) *
          (cs.borderTopLeftRadius.includes('%') ? Math.min(w, h) / 100 : 1) || 0;
    if (bg.a) out.push({ k: 'rect', ...at, fill: bg.hex, op: op * bg.a, rad: Math.min(rad, w / 2, h / 2) });
    if (cs.backgroundImage !== 'none')
      await pic(() =>
        snapBox(
          ['image', 'size', 'position', 'repeat', 'origin', 'clip']
            .map(p => `background-${p}:${cs.getPropertyValue('background-' + p)}`)
            .join(';') + `;border-radius:${cs.borderRadius}`,
          w,
          h,
        ),
      );
    for (const [side, X, Y, W, H] of [
      ['top', x, y, w, 0],
      ['bottom', x, y + h, w, 0],
      ['left', x, y, 0, h],
      ['right', x + w, y, 0, h],
    ]) {
      const bw = parseFloat(cs.getPropertyValue(`border-${side}-width`)),
        c = parseColor(cs.getPropertyValue(`border-${side}-color`));
      if (!bw || !c.a || /none|hidden/.test(cs.getPropertyValue(`border-${side}-style`))) continue;
      const r = {
        x: side === 'right' ? X - bw : X,
        y: side === 'bottom' ? Y - bw : Y,
        w: W || bw,
        h: H || bw,
      };
      out.push({ k: 'rect', ...r, top: r.y, bottom: r.y + r.h, fill: c.hex, op: op * c.a, rad: 0 });
    }
  }
  if (tag === 'SVG') {
    if (vis && (w || h))
      await pic(() => snapSvg(el, Math.max(w, 1), Math.max(h, 1), cs.color), {
        x: x - PAD,
        y: y - PAD,
        w: Math.max(w, 1) + 2 * PAD,
        h: Math.max(h, 1) + 2 * PAD,
      });
    return;
  }
  if (tag === 'MATH') {
    if (!vis || !w) return;
    const W = Math.ceil(w) + 2,
      H = Math.ceil(h) + 2,
      css = `display:grid;font:${cs.fontSize} "Cambria Math",math;color:${cs.color};white-space:nowrap`,
      markup = new XMLSerializer().serializeToString(el),
      key = css + markup;
    // The same formula often appears many times, so draw it once.
    const known = (warn.math ??= new Map());
    if (!known.has(key)) known.set(key, snapBox(css, W, H, markup));
    await pic(() => known.get(key), { w: W, h: H });
    return;
  }
  if (tag === 'CANVAS') {
    if (vis && w) await pic(() => toCanvas(el, el.width, el.height));
    return;
  }
  if (tag === 'IMG') {
    if (vis && w && el.src)
      await pic(async () => {
        if (!el.complete || !el.naturalWidth) await el.decode();
        const k = Math.min(1, (3 * w) / el.naturalWidth, 4000 / el.naturalWidth),
          cv = toCanvas(el, el.naturalWidth * k, el.naturalHeight * k);
        cv.jpeg =
          /^data:image\/jpe?g/.test(el.src) ||
          (el.src.startsWith('blob:') && (await (await fetch(el.src)).blob()).type === 'image/jpeg');
        return cv;
      });
    return;
  }
  const deco = cs.textDecorationLine,
    next = { op, ul: inh.ul || deco.includes('underline'), st: inh.st || deco.includes('line-through') };
  let into = out;
  if (/hidden|clip/.test(cs.overflowX + cs.overflowY) && w && h && el.querySelector('img, svg, canvas')) {
    into = [];
    out.push({ k: 'group', clip: { x, y, w, h }, items: into, top: y, bottom: y + h });
  }
  for (const c of el.childNodes) {
    if (c.nodeType === 1) await walk(c, O, next, into, warn);
    else if (c.nodeType === 3 && vis && el._face) {
      const col = parseColor(cs.color);
      if (col.a)
        into.push(
          ...textItems(c, cs, el._face, O, {
            color: col.hex,
            opacity: op * col.a,
            underline: next.ul,
            strike: next.st,
          }),
        );
    }
  }
}

/* ---------- cutting long content into pages ---------- */
function cuts(items, from, to, room) {
  const solid = [];
  (function f(a) {
    for (const i of a)
      if (i.k === 'text' || ((i.k === 'img' || (i.k === 'group' && !i.clip)) && i.bottom - i.top < room))
        solid.push(i);
      else if (i.items) f(i.items);
  })(items);
  solid.sort((a, b) => a.top - b.top);
  const out = [[from, 0]];
  let y = from;
  while (to - y > room + 1) {
    let cut = y + room;
    for (let i = solid.length - 1; i >= 0; i--)
      if (solid[i].top < cut - 0.5 && solid[i].bottom > cut + 0.5 && solid[i].top > y + 5) {
        cut = solid[i].top;
        i = solid.length;
      }
    out.at(-1)[1] = cut;
    out.push([cut, 0]);
    y = cut;
  }
  out.at(-1)[1] = Math.max(to, y + 1);
  return out;
}

async function paint(doc, page, items, H, texter, view) {
  for (const i of items) {
    if (view && ((i.bottom <= view[0] + 0.5 && i.k !== 'group') || i.top >= view[1] - 0.5)) continue;
    const op = i.op < 1 ? { opacity: i.op } : {};
    if (i.k === 'rect') {
      const y = view ? Math.max(i.y, view[0]) : i.y,
        h = (view ? Math.min(i.y + i.h, view[1]) : i.y + i.h) - y;
      if (h <= 0) continue;
      if (i.rad > 0.5) {
        const { x, w, rad: r } = i;
        page.drawSvgPath(
          `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`,
          { x: 0, y: H, color: color(i.fill), borderWidth: 0, ...op },
        );
      } else page.drawRectangle({ x: i.x, y: H - y - h, width: i.w, height: h, color: color(i.fill), ...op });
    } else if (i.k === 'img') {
      i.cv.pdf ??= await (i.cv.jpeg
        ? i.cv
            .convertToBlob({ type: 'image/jpeg', quality: 0.92 })
            .then(b => b.arrayBuffer())
            .then(b => doc.embedJpg(b))
        : embedCanvas(doc, i.cv));
      page.drawImage(i.cv.pdf, { x: i.x, y: H - i.y - i.h, width: i.w, height: i.h, ...op });
    } else if (i.k === 'text') await texter.draw(page, i, i, H);
    else {
      page.pushOperators(pushGraphicsState());
      if (i.m) {
        const [a, b, c, d, e, f] = i.m;
        page.pushOperators(concatTransformationMatrix(a, -b, -c, d, e + c * H, H - d * H - f));
      }
      if (i.clip)
        page.pushOperators(
          rectangle(i.clip.x, H - i.clip.y - i.clip.h, i.clip.w, i.clip.h),
          clip(),
          endPath(),
        );
      await paint(doc, page, i.items, H, texter, i.m ? null : view);
      page.pushOperators(popGraphicsState());
    }
  }
}

/**
 * roots: [{el, w, h, top, bottom, left}] in CSS pixels. w×h is the page; content taller than the page is
 * cut between lines and continues below the top margin. <header>/<footer> children repeat on every page.
 */
export async function domToPdf(roots, note = () => {}) {
  const doc = await PDFDocument.create(),
    warn = new Set(),
    K = 0.75;
  const texter = createTexter(doc),
    missing = new Set();
  let n = 0;
  for (const R of roots) {
    note(++n, roots.length);
    materialise(R.el);
    await embedFonts(R.el, missing);
    const r = R.el.getBoundingClientRect(),
      O = { x: r.left - (R.left || 0), y: r.top - (R.flow ? R.top : 0) },
      inh = { op: 1 };
    const body = [],
      head = [],
      foot = [];
    const tall = r.height > R.h + 2 || R.flow;
    if (!tall) await walk(R.el, O, inh, body, warn);
    else {
      const parts = R.flow ? [] : [...R.el.children].filter(c => /^(HEADER|FOOTER)$/.test(c.tagName));
      for (const c of parts) {
        await walk(c, O, inh, c.tagName === 'HEADER' ? head : foot, warn);
        c.dataset.was = c.style.display;
        c.style.visibility = 'hidden';
      }
      for (const p of parts)
        p.querySelectorAll('*').forEach(e => {
          e.style.visibility = 'hidden';
        });
      await walk(R.el, O, inh, body, warn);
    }
    const sheet = async fn => {
      const page = doc.addPage([R.w * K, R.h * K]);
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(K, 0, 0, K, 0, 0));
      await fn(page);
      page.pushOperators(popGraphicsState());
    };
    if (!tall) {
      await sheet(p => paint(doc, p, body, R.h, texter));
      continue;
    }
    const total = r.height + (R.flow ? R.top : 0),
      edge = (a, k, f, d) => (a.length ? f(...a.filter(i => i.k !== 'rect').map(i => i[k]), d) : d);
    // Text must clear the repeated header and footer.
    const from = edge(head, 'bottom', Math.max, R.top),
      to = R.flow ? total : edge(foot, 'top', Math.min, total - R.bottom);
    for (const [a, b] of cuts(body, from, to, R.h - from - (R.flow ? R.bottom : total - to)))
      await sheet(async p => {
        await paint(doc, p, head, R.h, texter);
        p.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, 1, 0, a - from));
        // Keep only what belongs to this slice.
        p.pushOperators(rectangle(0, R.h - b, R.w, b - a), clip(), endPath());
        await paint(doc, p, body, R.h, texter, [a, b]);
        p.pushOperators(popGraphicsState());
        if (foot.length) {
          p.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, 1, 0, total - R.h));
          await paint(doc, p, foot, R.h, texter);
          p.pushOperators(popGraphicsState());
        }
      });
  }
  return { bytes: await doc.save(), pictures: texter.pictures, warnings: [...warn], missing: [...missing] };
}
