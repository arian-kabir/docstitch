// Text and code → PDF without going through page elements. A 5,000-line file takes about a second.
import { getFace, register, cssFont } from './fonts.js';
import { createTexter, fontFile, covers } from './text.js';
import { backupFace } from './dom2pdf.js';
import { highlight } from '../vendor/code.js';

const { PDFDocument } = PDFLib;
const PAGE = { w: 595.28, h: 841.89, side: 43, top: 43, bottom: 46 };
// The same light colours as doc.css.
const COLORS = {
  keyword: '#8b2a8c',
  operatorKeyword: '#8b2a8c',
  string: '#1d6b36',
  string2: '#1d6b36',
  comment: '#6a737b',
  meta: '#6a737b',
  number: '#a0410d',
  bool: '#a0410d',
  atom: '#a0410d',
  literal: '#a0410d',
  definition: '#1a56a8',
  propertyName: '#1a56a8',
  typeName: '#0b6e69',
  className: '#0b6e69',
  namespace: '#0b6e69',
};
const colorOf = cls => {
  for (const c of cls.split(' ')) {
    const v = COLORS[c.replace('tok-', '')];
    if (v) return v;
  }
  return '#1c2429';
};
const graph = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export async function flowPdf(text, ext, { code }) {
  const doc = await PDFDocument.create(),
    texter = createTexter(doc);
  const face = getFace(code ? 'Source Code Pro' : 'Carlito'),
    size = code ? 8.5 : 11,
    lead = size * (code ? 1.5 : 1.4);
  const file = await fontFile(face);
  await register(face);
  const ctx = new OffscreenCanvas(1, 1).getContext('2d'),
    known = new Map();
  const measure = (t, f) => {
    const k = f.css + t;
    if (!known.has(k)) {
      ctx.font = cssFont(f, 100);
      ctx.fontKerning = 'none';
      known.set(k, (ctx.measureText(t).width * size) / 100);
    }
    return known.get(k);
  };

  // Split into lines of coloured tokens.
  const lines = [[]];
  highlight(
    text.replace(/\n$/, ''),
    code ? ext : '',
    (t, cls) => lines.at(-1).push([t, colorOf(cls)]),
    () => lines.push([]),
  );

  const digits = String(lines.length).length,
    left = PAGE.side + (code ? measure('0'.repeat(digits + 2), face) : 0),
    right = PAGE.w - PAGE.side;
  let page,
    y = Infinity;
  const down = () => {
    y += lead;
    if (y > PAGE.h - PAGE.bottom) {
      page = doc.addPage([PAGE.w, PAGE.h]);
      y = PAGE.top + size;
    }
  };
  for (const [n, line] of lines.entries()) {
    down();
    if (code) {
      const s = String(n + 1);
      await texter.draw(
        page,
        { text: s, x: left - measure('00', face) - measure(s, face), base: y, w: measure(s, face) },
        { face, size, color: '#9aa3aa' },
        PAGE.h,
      );
    }
    let x = left,
      chunk = null;
    const flush = async () => {
      if (chunk?.text.trim())
        await texter.draw(
          page,
          { ...chunk, text: chunk.text.trimEnd(), base: y, rtl: /[\u0590-\u08ff]/.test(chunk.text) },
          { face: chunk.face, size, color: chunk.color },
          PAGE.h,
        );
      chunk = null;
    };
    const put = async (t, w, f, color) => {
      if (!chunk && !t.trim()) {
        x += w;
        return;
      }
      if (!chunk || chunk.face !== f || chunk.color !== color) {
        await flush();
        if (!t.trim()) {
          x += w;
          return;
        }
        chunk = { text: '', x, w: 0, face: f, color };
      }
      chunk.text += t;
      chunk.w += w;
      x += w;
    };
    for (const [token, color] of line)
      for (const word of token.match(/\t|[^\S\t]+|\S+/g) || []) {
        if (word === '\t') {
          await flush();
          const stop = measure('0000', face);
          x = left + (Math.floor((x - left + 0.01) / stop) + 1) * stop;
          continue;
        }
        const whole = covers(file, word),
          f = whole ? face : null,
          w = whole ? measure(word, face) : 0;
        if (whole && x + w <= right) {
          await put(word, w, f, color);
          continue;
        }
        if (whole && word.trim() && w <= right - left) {
          await flush();
          down();
          x = left;
          await put(word, w, f, color);
          continue;
        }
        // Very long words, and characters this font doesn't have: go piece by piece.
        for (const { segment: c } of graph.segment(word)) {
          const g = covers(file, c) ? face : (await backupFace(c, {})) || face,
            cw = measure(c, g);
          if (x + cw > right) {
            await flush();
            down();
            x = left;
            if (!c.trim()) continue;
          }
          await put(c, cw, g, color);
        }
      }
    await flush();
  }
  return { bytes: await doc.save(), pictures: texter.pictures, warnings: [] };
}
