// Opening PDFs: from files, from browser tabs, with passwords.
import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
import { askPassword } from './common.js';

const base = new URL('../vendor/pdfjs/', import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
let worker;

/** Open with pdf.js. Resolves to {pdf, password}, or null if the user cancels the password box. */
export async function openPdf(bytes, name) {
  worker ??= new pdfjs.PDFWorker();
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    worker,
    isEvalSupported: false,
    cMapUrl: base + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: base + 'standard_fonts/',
  });
  let password,
    cancelled = false;
  task.onPassword = async (update, reason) => {
    const p = await askPassword(name, reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    if (p === null) {
      cancelled = true;
      task.destroy();
    } else {
      password = p;
      update(p);
    }
  };
  try {
    return { pdf: await task.promise, password };
  } catch (e) {
    if (cancelled) return null;
    throw new Error(`"${name}" could not be opened. It may be damaged or not a PDF.`, { cause: e });
  }
}

/** Where the pictures are on a page, as [x, y, w, h] in the pixels of this viewport. */
export async function picturesOn(page, viewport) {
  const { OPS, Util } = pdfjs,
    { fnArray, argsArray } = await page.getOperatorList();
  const boxes = [],
    stack = [];
  let m = viewport.transform;
  fnArray.forEach((fn, i) => {
    const a = argsArray[i];
    if (fn === OPS.save) stack.push(m);
    else if (fn === OPS.restore) m = stack.pop() || m;
    else if (fn === OPS.transform) m = Util.transform(m, a);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(m);
      if (a[0]) m = Util.transform(m, a[0]);
    } else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() || m;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
      const [x0, y0, x1, y1] = Util.getAxialAlignedBoundingBox([0, 0, 1, 1], m); // every picture is drawn in a 1×1 square
      boxes.push([x0, y0, x1 - x0, y1 - y0]);
    }
  });
  return boxes;
}

export const looksLikePdf = b => {
  const head = String.fromCharCode(...b.subarray(0, 1024));
  return head.includes('%PDF-');
};

const TAB_RE = /\.pdf$/i;
// Text files Chrome shows as plain pages. On websites only the unmistakable ones, since .js or .php there is usually a page.
const LOCAL_RE =
    /\.(txt|md|csv|tsv|log|json|py|js|mjs|ts|css|c|h|cpp|java|cs|go|rs|rb|sh|sql|xml|ya?ml|toml|ini|tex|ipynb|png|jpe?g|webp|gif)$/i,
  WEB_RE = /\.(txt|md|csv|py|ipynb)$/i;
export function isPdfTab(tab) {
  try {
    const u = new URL(tab.url);
    if (!/^(https?|file):$/.test(u.protocol)) return false;
    const path = decodeURIComponent(u.pathname);
    return (
      TAB_RE.test(path) ||
      (u.protocol === 'file:' ? LOCAL_RE : WEB_RE).test(path) ||
      TAB_RE.test(tab.title || '') ||
      /\/pdf\//.test(u.pathname)
    );
  } catch {
    return false;
  }
}
export function nameFromUrl(url, title) {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').pop());
    if (TAB_RE.test(last) || LOCAL_RE.test(last)) return last;
    return TAB_RE.test(title || '') ? title : (last || 'document') + '.pdf';
  } catch {
    return 'document.pdf';
  }
}

/** Read a PDF that is open in a browser tab. Throws {needs:'file'|'site'} when access is missing. */
export async function fetchPdf(url) {
  const u = new URL(url);
  let buf;
  if (u.protocol === 'file:') {
    if (!(await chrome.extension.isAllowedFileSchemeAccess()))
      throw Object.assign(new Error('File access is off'), { needs: 'file' });
    buf = await new Promise((res, rej) => {
      const x = new XMLHttpRequest();
      x.open('GET', url);
      x.responseType = 'arraybuffer';
      x.onload = () => res(x.response);
      x.onerror = () => rej(new Error('The file could not be read. It may have been moved or deleted.'));
      x.send();
    });
  } else {
    try {
      // Prefer Chrome's cached copy, so an already opened PDF also loads without a connection.
      const r = await fetch(url, { credentials: 'include', cache: 'force-cache' });
      if (!r.ok) throw new Error(`The site answered with error ${r.status}.`);
      buf = await r.arrayBuffer();
    } catch (e) {
      if (!(await chrome.permissions.contains({ origins: [originOf(url)] })))
        throw Object.assign(new Error('Site access is needed'), { needs: 'site' });
      throw e;
    }
  }
  const bytes = new Uint8Array(buf);
  if (!looksLikePdf(bytes) && !LOCAL_RE.test(new URL(url).pathname))
    throw new Error('That tab does not contain a file DocStitch can open.');
  return bytes;
}
export const originOf = url => {
  const u = new URL(url);
  return `${u.protocol}//${u.hostname}/*`;
};
export const askSite = url => chrome.permissions.request({ origins: [originOf(url)] });
export const openFileAccessSettings = () =>
  chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id });
