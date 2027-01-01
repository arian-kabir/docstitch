// Bundled fonts + every font installed on the computer (Chrome's Local Font Access).
// Each face gets its own CSS family so the screen shows exactly the file that goes in the PDF.
const all = ['R', 'B', 'I', 'BI'];
const LIST = [
  ['Roboto', 'Sans', all],
  ['Open Sans', 'Sans', all],
  ['Lato', 'Sans', all],
  ['Montserrat', 'Sans', all],
  ['Poppins', 'Sans', all],
  ['Oswald', 'Sans', ['R', 'B']],
  ['Bebas Neue', 'Sans', ['R']],
  ['Hind Siliguri', 'Sans, Bengali', ['R', 'B']],
  ['Merriweather', 'Serif', all],
  ['Playfair Display', 'Serif', all],
  ['Lora', 'Serif', all],
  ['EB Garamond', 'Serif', all],
  ['Source Code Pro', 'Monospace', all],
  // Same letter widths as Arial, Times New Roman, Calibri, Cambria and Courier New, so Word files keep their line breaks.
  ['Arimo', 'Same widths as Office fonts', all],
  ['Tinos', 'Same widths as Office fonts', all],
  ['Carlito', 'Same widths as Office fonts', all],
  ['Caladea', 'Same widths as Office fonts', all],
  ['Cousine', 'Same widths as Office fonts', all],
  ['Caveat', 'Handwriting', ['R', 'B']],
  ['Dancing Script', 'Handwriting', ['R', 'B']],
  ['Pacifico', 'Handwriting', ['R']],
  ['Great Vibes', 'Handwriting', ['R']],
  ['Permanent Marker', 'Handwriting', ['R']],
];
export const families = new Map();
const mk = (css, src, load, ps) => ({ css, src, load, ps });
for (const [name, cat, styles] of LIST) {
  const faces = {};
  for (const s of styles) {
    const url = new URL(`../fonts/${name.replace(/ /g, '')}-${s}.ttf`, import.meta.url).href;
    faces[s] = mk(
      `pd_${name.replace(/ /g, '')}_${s}`,
      `url("${url}")`,
      async () => new Uint8Array(await (await fetch(url)).arrayBuffer()),
    );
  }
  families.set(name, { key: name, name, cat, faces });
}

const registered = new Map();
export function register(face) {
  if (!face.src) return Promise.resolve();
  if (!registered.has(face.css)) {
    const ff = new FontFace(face.css, face.src);
    document.fonts.add(ff);
    registered.set(
      face.css,
      ff.load().catch(() => {
        face.broken = true;
      }),
    );
  }
  return registered.get(face.css);
}

export function getFace(key, bold, italic) {
  const f = families.get(key);
  // A computer font that isn't loaded in this session: show it by name, export it as a picture.
  if (!f)
    return { css: key.replace(/^local:/, ''), weight: bold ? 700 : 400, style: italic ? 'italic' : 'normal' };
  const want = (bold ? 'B' : '') + (italic ? 'I' : '') || 'R';
  // "Calibri Light" has no bold of its own; like Word, borrow it from Calibri.
  const base = f.base && families.get(f.base)?.faces;
  return (
    f.faces[want] ||
    (bold && (base?.[want] || f.faces.B || base?.B)) ||
    (italic && f.faces.I) ||
    f.faces.R ||
    Object.values(f.faces)[0]
  );
}
export const familyName = key => families.get(key)?.name ?? key.replace(/^local:/, '');
export const has = (key, s) => {
  const f = families.get(key);
  return !f || !!f.faces[s];
};
export const cssFont = (face, px) =>
  `${face.style || 'normal'} ${face.weight || 400} ${px}px "${face.css}", sans-serif`;

export const localLoaded = () => [...families.keys()].some(k => k.startsWith('local:'));
export const canUseLocal = () => 'queryLocalFonts' in window;
export async function localGranted() {
  try {
    return canUseLocal() && (await navigator.permissions.query({ name: 'local-fonts' })).state === 'granted';
  } catch {
    return false;
  }
}
let loading;
/** Read the list of installed fonts once per page. Chrome needs about 3 seconds the first time, so pages call warm() early. */
export const loadLocal = () =>
  (loading ??= readLocal().catch(e => {
    loading = null;
    throw e;
  }));
export const warm = async () => {
  if (await localGranted()) await loadLocal().catch(() => {});
};
async function readLocal() {
  const fonts = (await window.queryLocalFonts()).sort((a, b) => a.fullName.localeCompare(b.fullName));
  const add = (name, slot, fd, base) => {
    const key = 'local:' + name;
    if (!families.has(key)) families.set(key, { key, name, base, cat: 'On this computer', faces: {} });
    families.get(key).faces[slot] ??= mk(
      'pl_' + fd.postscriptName.replace(/[^\w]/g, '_'),
      `local("${fd.postscriptName.replace(/["\\]/g, '\\$&')}")`,
      async () => new Uint8Array(await (await fd.blob()).arrayBuffer()),
      fd.postscriptName,
    );
  };
  for (const fd of fonts) {
    // "Light Italic" of Calibri becomes family "Calibri Light", italic slot.
    const words = fd.style.trim().split(/\s+/),
      is = re => words.some(w => re.test(w));
    const slot = (is(/^bold$/i) ? 'B' : '') + (is(/^(italic|oblique)$/i) ? 'I' : '') || 'R';
    const rest = words.filter(w => !/^(bold|italic|oblique|regular|normal|book|roman)$/i.test(w)).join(' ');
    add(rest ? `${fd.family} ${rest}` : fd.family, slot, fd, rest ? 'local:' + fd.family : undefined);
  }
  return fonts.length;
}
