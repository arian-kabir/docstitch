// The text engine: loads font files, shapes text and writes it into PDFs as real, selectable text.
import { register, cssFont } from './fonts.js';

const {
  PDFDocument,
  PDFOperator,
  PDFImage,
  PngEmbedder,
  rgb,
  beginText,
  endText,
  setFillingRgbColor,
  setFontAndSize,
  setCharacterSpacing,
  setTextMatrix,
  showText,
} = PDFLib;
export const color = hex => rgb(...[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255));

/* ---------- font files ---------- */
const files = new Map();
/** The parsed font file behind a face: {data, ps, index, fk}. Null when it can't be embedded. Kept for the life of the page. */
export function fontFile(face) {
  if (!face.load) return Promise.resolve(null);
  if (!files.has(face.css))
    files.set(
      face.css,
      (async () => {
        try {
          const data = await face.load();
          const many = String.fromCharCode(...data.subarray(0, 4)) === 'ttcf'; // one file holding several faces
          const ps = many ? face.ps : undefined;
          const fk = open(data, ps);
          if (Object.keys(fk.variationAxes || {}).length) return null; // variable fonts can't be cut down reliably
          const index = many ? fontkit.create(data).fonts.findIndex(f => f.postscriptName === ps) : 0;
          const file = { data, ps, index, fk };
          if (face.ps) await rehearse(file);
          return file;
        } catch (e) {
          console.warn('Font cannot be embedded', face.css, e);
          return null;
        }
      })(),
    );
  return files.get(face.css);
}
/** Installed fonts vary a lot. Try each one on a scratch PDF so a bad one can't break the real file. */
async function rehearse(file) {
  const t = await PDFDocument.create();
  t.registerFontkit({ create: open });
  t.addPage().drawText('AaBbGg 0123', {
    font: await t.embedFont(file.data, { subset: true, postscriptName: file.ps }),
  });
  await t.save();
}
/**
 * fontkit applies ligatures even when told not to ("fi" became one narrower glyph), which put letters in the wrong place.
 * This replaces its layout: one glyph per character, or an exact run of glyphs chosen by HarfBuzz.
 */
function open(data, ps) {
  const fk = fontkit.create(data, ps);
  fk.layout = s => ({ glyphs: fk.run || [...s].map(c => fk.glyphForCodePoint(c.codePointAt(0))) });
  return fk;
}
export const covers = (file, text) =>
  !!file &&
  [...text].every(
    c => file.fk.hasGlyphForCodePoint(c.codePointAt(0)) || /[\u200b-\u200f\ufe0e\ufe0f]/.test(c),
  );

/* ---------- shaping for scripts where letters combine (Bangla, Hindi, Thai, accents) ---------- */
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const COMBINING = /[\u0300-\u036f\u0900-\u109f\u1780-\u17ff\u200c\u200d]/;
let hb;
async function shape(file, text) {
  hb ??= await import('../vendor/harfbuzz/index.mjs');
  file.hb ??= new hb.Font(new hb.Face(new hb.Blob(file.data), file.index));
  const buf = new hb.Buffer();
  buf.addText(text);
  buf.guessSegmentProperties();
  hb.shape(
    file.hb,
    buf,
    ['liga', 'clig', 'calt', 'kern'].map(t => new hb.Feature(t, 0)),
  ); // same settings as on screen
  const pos = buf.getGlyphPositions(),
    k = 1 / file.fk.unitsPerEm;
  let x = 0;
  const run = buf.getGlyphInfos().map((g, i) => {
    const p = pos[i],
      o = { id: g.codepoint, cluster: g.cluster, x: x + p.xOffset * k, y: p.yOffset * k };
    x += p.xAdvance * k;
    return o;
  });
  spell(file, text, run);
  return { run, ok: run.every(g => g.id) };
}
/** Work out which characters each glyph stands for, so readers that ignore ActualText can still copy and search. */
function spell(file, text, run) {
  const starts = [...new Set(run.map(g => g.cluster))].sort((a, b) => a - b);
  for (const [i, from] of starts.entries()) {
    const left = [...text.slice(from, starts[i + 1])].map(c => c.codePointAt(0)),
      mine = run.filter(g => g.cluster === from);
    for (const g of mine) {
      const at = left.findIndex(c => file.fk.glyphForCodePoint(c).id === g.id);
      if (at >= 0) g.chars = left.splice(at, 1);
    }
    for (const g of mine) g.chars ??= left.length ? left.splice(0) : [0x200b]; // joined letters get what remains
  }
}

/* ---------- measuring ---------- */
const probes = new Map();
/** Distance from the top of a character's box to its baseline, as the browser lays it out. */
export function baselineOffset(family, weight, style, size) {
  const key = [family, weight, style, size].join('/');
  if (!probes.has(key)) {
    const box = document.createElement('div'),
      x = document.createTextNode('x'),
      mark = document.createElement('span');
    mark.style.cssText = 'display:inline-block;width:0;height:0';
    box.style.cssText = `position:fixed;left:0;top:0;visibility:hidden;white-space:pre;line-height:1.25;font-size:${size}px;font-weight:${weight};font-style:${style}`;
    box.style.fontFamily = family;
    box.append(x, mark);
    document.body.append(box);
    const r = document.createRange();
    r.selectNode(x);
    probes.set(key, mark.getBoundingClientRect().bottom - r.getBoundingClientRect().top);
    box.remove();
  }
  return probes.get(key);
}

/* ---------- pictures ---------- */
const deflate = async b =>
  new Uint8Array(
    await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer(),
  );
/** Put a canvas into the PDF using the browser's own compressor, far quicker than going through a PNG file. */
export async function embedCanvas(doc, cv) {
  const { width, height } = cv,
    px = cv.getContext('2d').getImageData(0, 0, width, height).data,
    n = width * height;
  const rgbs = new Uint8Array(n * 3),
    alpha = new Uint8Array(n);
  let clear = false;
  for (let i = 0, a = 0, b = 0; i < n; i++, a += 4, b += 3) {
    rgbs[b] = px[a];
    rgbs[b + 1] = px[a + 1];
    rgbs[b + 2] = px[a + 2];
    if ((alpha[i] = px[a + 3]) !== 255) clear = true;
  }
  const put = async (data, space, more) =>
    doc.context.register(
      doc.context.stream(await deflate(data), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: width,
        Height: height,
        BitsPerComponent: 8,
        ColorSpace: space,
        Filter: 'FlateDecode',
        ...more,
      }),
    );
  const ref = await put(rgbs, 'DeviceRGB', clear ? { SMask: await put(alpha, 'DeviceGray') } : {});
  // The picture is already in the file; pdf-lib only needs to know its size.
  return PDFImage.of(ref, doc, Object.assign(Object.create(PngEmbedder.prototype), { width, height }));
}

/** Embed picture bytes: JPEG as it is, anything else through embedCanvas. */
export async function embedPicture(doc, bytes, mime) {
  if (mime === 'image/jpeg') return doc.embedJpg(bytes);
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime })),
    cv = new OffscreenCanvas(bmp.width, bmp.height);
  cv.getContext('2d').drawImage(bmp, 0, 0);
  return embedCanvas(doc, cv);
}

/* ---------- writing ---------- */
const utf16 = s =>
  'FEFF' +
  [...Array(s.length)]
    .map((_, i) => s.charCodeAt(i).toString(16).padStart(4, '0'))
    .join('')
    .toUpperCase();

export function createTexter(doc) {
  doc.registerFontkit({ create: open });
  const fonts = new Map(),
    keys = new WeakMap(),
    ctx = new OffscreenCanvas(1, 1).getContext('2d');
  const embed = face => {
    if (!fonts.has(face.css))
      fonts.set(
        face.css,
        fontFile(face).then(async file => {
          if (!file) return null;
          const font = await doc.embedFont(file.data, { subset: true, postscriptName: file.ps });
          return { file, font, fk: font.embedder.font };
        }),
      );
    return fonts.get(face.css);
  };
  const keyOn = (page, font) => {
    if (!keys.has(page)) keys.set(page, new Map());
    const mine = keys.get(page);
    if (!mine.has(font)) mine.set(font, page.node.newFontDictionary(font.name, font.ref));
    return mine.get(font);
  };
  const T = {
    pictures: 0,
    /** ln: {text, x, base, w, rtl, gap}; gap is extra space after each letter; style: {face, size, color, opacity, underline, strike}. H: page height; y is measured down. */
    async draw(page, ln, { face, size, color: hex, opacity = 1, underline, strike }, H) {
      await register(face);
      const f = await embed(face),
        col = color(hex),
        alpha = opacity < 1 ? { opacity } : {},
        y = H - ln.base;
      const start = [],
        stop = [];
      if (opacity < 1) {
        // transparency is a named graphics state in PDF
        start.push(
          PDFOperator.of('q'),
          PDFOperator.of('gs', [
            page.node.newExtGState('GS', doc.context.obj({ Type: 'ExtGState', ca: opacity })),
          ]),
        );
        stop.push(PDFOperator.of('Q'));
      }
      const head = () => [
        beginText(),
        setFillingRgbColor(col.red, col.green, col.blue),
        setFontAndSize(keyOn(page, f.font), size),
      ];
      let done = false;
      if (f && !face.broken && !RTL.test(ln.text) && covers(f.file, ln.text)) {
        if (COMBINING.test(ln.text)) {
          const s = await shape(f.file, ln.text);
          if (s.ok) {
            // Hand pdf-lib the shaped glyphs, then place each one. ActualText keeps copy and search correct.
            f.fk.run = s.run.map(g => f.fk.getGlyph(g.id, g.chars));
            const before = i => new Set(s.run.slice(0, i + 1).map(g => g.cluster)).size - 1;
            const codes = f.font.encodeText(ln.text).asString().match(/.{4}/g);
            f.fk.run = null;
            page.pushOperators(
              ...start,
              PDFOperator.of('BDC', ['/Span', `<</ActualText <${utf16(ln.text)}>>>`]),
              ...head(),
              ...s.run.flatMap((g, i) => [
                setTextMatrix(1, 0, 0, 1, ln.x + g.x * size + (ln.gap || 0) * before(i), y + g.y * size),
                PDFOperator.of('Tj', [`<${codes[i]}>`]),
              ]),
              endText(),
              PDFOperator.of('EMC'),
              ...stop,
            );
            done = true;
          }
        } else {
          ctx.font = cssFont(face, 100);
          ctx.fontKerning = 'none';
          const shown = ctx.measureText(ln.text).width,
            w = f.font.widthOfTextAtSize(ln.text, 100);
          if (Math.abs(shown - w) <= 2 + shown * 0.02) {
            page.pushOperators(
              ...start,
              ...head(),
              setTextMatrix(1, 0, 0, 1, ln.x, y),
              ...(ln.gap ? [setCharacterSpacing(ln.gap)] : []),
              showText(f.font.encodeText(ln.text)),
              ...(ln.gap ? [setCharacterSpacing(0)] : []),
              endText(),
              ...stop,
            );
            done = true;
          }
        }
      }
      if (!done) {
        // emoji, right-to-left scripts and fonts that can't be embedded: a sharp picture
        T.pictures++;
        const S = Math.min(4, 8000 / Math.max(ln.w, size)),
          pad = size * 0.6;
        const cv = new OffscreenCanvas(Math.ceil((ln.w + 2 * pad) * S), Math.ceil(size * 2.6 * S)),
          k = cv.getContext('2d', { willReadFrequently: true });
        k.font = cssFont(face, size * S);
        k.fillStyle = hex;
        k.fontKerning = 'none';
        k.letterSpacing = (ln.gap || 0) * S + 'px';
        k.textAlign = 'left';
        k.direction = ln.rtl ? 'rtl' : 'ltr';
        k.fillText(ln.text, pad * S, size * 1.7 * S);
        const h = cv.height / S;
        page.drawImage(await embedCanvas(doc, cv), {
          x: ln.x - pad,
          y: y + size * 1.7 - h,
          width: cv.width / S,
          height: h,
          ...alpha,
        });
      }
      const rule = dy =>
        page.drawRectangle({
          x: ln.x,
          y: y + dy * size,
          width: ln.w,
          height: Math.max(0.5, size * 0.06),
          color: col,
          ...alpha,
        });
      if (underline) rule(-0.14);
      if (strike) rule(0.26);
    },
  };
  return T;
}
