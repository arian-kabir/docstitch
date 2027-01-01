// Any supported file → PDF. Everything happens inside this page.
import { h, ask, busy } from './common.js';
import { extOf, kindOf, decode, ACCEPT } from './kinds.js';
import * as fonts from './fonts.js';
import { domToPdf } from './dom2pdf.js';
import { embedCanvas } from './text.js';
export { ACCEPT };

const A4 = { w: 794, h: 1123, top: 57, bottom: 57, left: 57 };
const MAX_TEXT = 2e6;

/** An off-screen place to lay pages out. Shadow DOM keeps the document's styles and ours apart. */
async function stage(fn) {
  const host = h('div', {
    style:
      'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;visibility:visible;z-index:-1;color-scheme:light;' +
      // The app's theme must not reach the PDF: without these, doc.css uses its own colours.
      ['rule', 'hover', 'bad', 'badbg', 'c-kw', 'c-str', 'c-com', 'c-num', 'c-fn', 'c-type', 'c-prop']
        .map(v => `--${v}:initial`)
        .join(';'),
    'aria-hidden': 'true',
  });
  const sh = host.attachShadow({ mode: 'open' }),
    css = h('link', { rel: 'stylesheet', href: new URL('../doc.css', import.meta.url).href });
  const ready = new Promise(r => {
    css.onload = css.onerror = r;
  });
  const body = h('div', { className: 'stage' }),
    styles = h('div');
  sh.append(css, styles, body);
  document.body.append(host);
  try {
    await ready;
    return await fn(body, styles);
  } finally {
    host.remove();
  }
}

async function officeFonts() {
  if (!fonts.canUseLocal() || fonts.localLoaded()) return;
  if (!(await fonts.localGranted())) {
    if (localStorage.officeFonts === 'no') return;
    const a = await ask(
      'Use the fonts on this computer?',
      'Word and PowerPoint files look closest to the original with the same fonts, such as Calibri. Chrome will ask you to allow it. The fonts stay on this computer.',
      [
        ['Use built-in fonts', 'no'],
        ['Use my fonts', 'yes', true],
      ],
    );
    if (a !== 'yes') {
      localStorage.officeFonts = 'no';
      return;
    }
  }
  try {
    await busy('Reading the fonts on this computer…', fonts.loadLocal);
  } catch {
    /* the built-in fonts are used instead */
  }
}

export const contentPdf = el =>
  stage(async body => {
    // el: finished content that flows over A4 pages
    const box = h('div', { className: 'flow' }, el);
    body.append(box);
    await Promise.all([...box.querySelectorAll('img')].map(i => i.decode().catch(() => i.remove())));
    return domToPdf([{ el: box, ...A4, flow: true }]);
  });

export async function textPdf(name, text, kind) {
  if (text.length > MAX_TEXT)
    throw new Error(`"${name}" is too long to turn into a PDF (more than 2 million characters).`);
  const ext = extOf(name),
    md = /^(md|markdown)$/.test(ext);
  if (kind === 'ipynb' || md) {
    const r = await import('./render.js');
    return contentPdf(kind === 'ipynb' ? r.notebookBlock(r.parseNotebook(text)) : r.markdownBlock(text));
  }
  const { knownExt } = await import('../vendor/code.js');
  return (await import('./flow.js')).flowPdf(text, ext, {
    code: knownExt(ext) || /^(bat|cmd|csv|tsv|log)$/.test(ext),
  });
}

async function docxPdf(bytes) {
  const { renderDocx } = await import('../vendor/office.js');
  return stage(async (body, styles) => {
    await renderDocx(bytes, body, styles, {
      inWrapper: false,
      ignoreLastRenderedPageBreak: false,
      useBase64URL: true,
      renderAltChunks: false,
      experimental: true,
    });
    await new Promise(r => setTimeout(r, 600)); // tab stops are measured just after rendering
    await Promise.all([...body.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
    const roots = [...body.querySelectorAll('section.docx')].map(el => {
      const cs = getComputedStyle(el),
        px = p => parseFloat(cs[p]) || 0;
      return {
        el,
        w: el.offsetWidth,
        h: px('minHeight') || 1123,
        top: px('paddingTop'),
        bottom: px('paddingBottom'),
      };
    });
    if (!roots.length) throw new Error('The document is empty.');
    return domToPdf(roots);
  });
}

async function pptxPdf(bytes) {
  const { PptxViewer, RECOMMENDED_ZIP_LIMITS } = await import('../vendor/office.js');
  return stage(async body => {
    const main = h('div', { style: 'width:960px' }),
      out = h('div');
    body.append(main, out);
    const v = await PptxViewer.open(bytes.slice().buffer, main, {
      renderMode: 'slide',
      fitMode: 'none',
      externalMedia: 'block',
      pdfjs: false,
      zipLimits: RECOMMENDED_ZIP_LIMITS,
    });
    const n = v.slideCount,
      W = v.slideWidth,
      H = v.slideHeight,
      hs = [],
      roots = [];
    for (let i = 0; i < n; i++) {
      const box = h('div', {
        className: 'slide',
        style: `position:relative;width:${W}px;height:${H}px;overflow:hidden;background:#fff`,
      });
      out.append(box);
      const hd = v.renderSlideToContainer(i, box, 1);
      hs.push(hd);
      await hd.ready;
      roots.push({ el: box, w: W, h: H, top: 0, bottom: 0 });
    }
    await Promise.all([...out.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
    try {
      return await domToPdf(roots);
    } finally {
      hs.forEach(x => x.dispose?.());
      v.destroy();
    }
  });
}

async function imagePdf(name, bytes) {
  const bmp = await createImageBitmap(new Blob([bytes])).catch(() => {
    throw new Error(`"${name}" could not be read as a picture.`);
  });
  const k = Math.min(1, 5000 / Math.max(bmp.width, bmp.height)),
    cv = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8,
    doc = await PDFLib.PDFDocument.create();
  const im = jpeg
    ? await doc.embedJpg(await (await cv.convertToBlob({ type: 'image/jpeg', quality: 0.95 })).arrayBuffer())
    : await embedCanvas(doc, cv);
  const f = Math.min(1, 842 / Math.max(cv.width, cv.height) / 0.75) * 0.75,
    w = cv.width * f,
    ht = cv.height * f;
  doc.addPage([w, ht]).drawImage(im, { x: 0, y: 0, width: w, height: ht });
  return { bytes: await doc.save(), pictures: 0, warnings: [] };
}

const LABEL = { docx: 'Word document', pptx: 'PowerPoint deck' };
/** → {name, bytes, note} with PDF bytes. */
export async function toPdf(name, bytes) {
  const kind = kindOf(name, bytes);
  if (kind === 'pdf') return { name, bytes };
  if (LABEL[kind]) await officeFonts();
  return busy(`Converting ${name}…`, async () => {
    let r;
    try {
      r =
        kind === 'docx'
          ? await docxPdf(bytes)
          : kind === 'pptx'
            ? await pptxPdf(bytes)
            : kind === 'image'
              ? await imagePdf(name, bytes)
              : await textPdf(name, decode(bytes).text, kind);
    } catch (e) {
      console.warn(e);
      throw LABEL[kind]
        ? new Error(
            `"${name}" could not be converted. It may be damaged or use features that aren't supported. Saving it as PDF in Office will work.`,
            { cause: e },
          )
        : e;
    }
    return {
      name: name.replace(/\.[^.]+$/, '') + '.pdf',
      bytes: r.bytes,
      note:
        LABEL[kind] &&
        [
          `This is a PDF copy of your ${LABEL[kind]}; the original isn't changed. Check the layout, as small differences are possible.`,
          r.missing?.length && `Not on this computer, so a similar font was used: ${r.missing.join(', ')}.`,
          ...r.warnings,
        ]
          .filter(Boolean)
          .join(' '),
    };
  });
}
/** Get a file ready to open: text and notebooks keep their own format, the rest becomes a PDF. */
export async function prepare(name, bytes) {
  const kind = kindOf(name, bytes);
  if (kind === 'text' || kind === 'ipynb') return { page: 'text.html', name, bytes };
  return { page: 'editor.html', ...(await toPdf(name, bytes)) };
}
