// Writing edits onto a PDF, and merging PDFs. PDFLib is a global from vendor/pdf-lib.min.js.
import { getFace } from './fonts.js';
import { createTexter, color, embedPicture } from './text.js';
import { pathOf } from './shapes.js';

const {
  PDFDocument,
  BlendMode,
  LineCapStyle,
  LineJoinStyle,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
  setLineJoin,
} = PDFLib;
const invert = ([a, b, c, d, e, f]) => {
  const D = a * d - b * c;
  return [d / D, -b / D, -c / D, a / D, (c * f - d * e) / D, (b * e - a * f) / D];
};

const load = (bytes, password) =>
  PDFDocument.load(bytes, { password: password ?? '', updateMetadata: false });

/** Put edits on a PDF. Returns {bytes, pictures} where pictures = text lines that had to become images. */
export async function exportPdf({ bytes, password, geom, annots, images, linesOf }) {
  if (!annots.length && password === undefined) return { bytes, pictures: 0 };
  const doc = await load(bytes, password),
    pages = doc.getPages(),
    pics = new Map();
  const texter = createTexter(doc);

  for (const [i, g] of geom.entries()) {
    const mine = annots.filter(a => a.page === i);
    if (!mine.length) continue;
    const page = pages[i],
      H = g.H;
    // Work in an upright space of W×H points whatever the page's rotation or crop box is.
    const [a, b, c, d, e, f] = invert(g.t);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(a, b, -c, -d, c * H + e, d * H + f));

    for (const an of mine) {
      const opacity = an.opacity ?? 1;
      if (an.type === 'image') {
        const im = images.get(an.img);
        if (!pics.has(an.img)) pics.set(an.img, await embedPicture(doc, im.bytes, im.mime));
        page.drawImage(pics.get(an.img), { x: an.x, y: H - an.y - an.h, width: an.w, height: an.h, opacity });
      } else if (an.type === 'text') {
        const face = getFace(an.font, an.bold, an.italic);
        for (const ln of linesOf(an))
          await texter.draw(
            page,
            ln,
            { face, size: an.size, color: an.color, opacity, underline: an.underline },
            H,
          );
      } else {
        const round = an.type !== 'rect';
        page.pushOperators(setLineJoin(round ? LineJoinStyle.Round : LineJoinStyle.Miter));
        const stroke = an.width > 0 && an.color;
        page.drawSvgPath(pathOf(an), {
          x: 0,
          y: H,
          ...(stroke
            ? {
                borderColor: color(an.color),
                borderWidth: an.width,
                borderOpacity: opacity,
                borderLineCap: LineCapStyle.Round,
              }
            : { borderWidth: 0 }),
          ...(an.fill ? { color: color(an.fill), opacity } : {}),
          ...(an.type === 'highlight' ? { blendMode: BlendMode.Multiply } : {}),
        });
      }
    }
    page.pushOperators(popGraphicsState());
  }
  return { bytes: await doc.save(), pictures: texter.pictures };
}

/** sources: Map key → {bytes, password}; plan: [{src, page}] with 1-based pages, in output order. */
export async function mergePdfs(sources, plan) {
  const out = await PDFDocument.create();
  const slots = new Array(plan.length);
  for (const [key, s] of sources) {
    const uses = plan.map((p, at) => ({ ...p, at })).filter(p => p.src === key);
    if (!uses.length) continue;
    let doc = await load(s.bytes, s.password);
    try {
      // Turn filled-in form fields into page content; they'd lose their values otherwise.
      if (doc.getForm().getFields().length) doc.getForm().flatten({ updateFieldAppearances: false });
      await doc.flush();
    } catch (e) {
      console.warn('Form kept as is', e);
      doc = await load(s.bytes, s.password);
    }
    // A page used twice must be copied in separate rounds.
    let left = uses;
    while (left.length) {
      const seen = new Set(),
        now = [],
        later = [];
      for (const u of left) (seen.has(u.page) ? later : (seen.add(u.page), now)).push(u);
      const copies = await out.copyPages(
        doc,
        now.map(u => u.page - 1),
      );
      now.forEach((u, i) => {
        slots[u.at] = copies[i];
      });
      left = later;
    }
  }
  for (const p of slots) out.addPage(p);
  return out.save();
}
