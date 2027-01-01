// Light and dark mode for the whole extension, and the panel for changing it.
import { $, h, icon, debounce } from './common.js';
import { background, contrast, isDark, mix, near, recolor, textFor } from './recolor.js';

export const PRESETS = [
  { name: 'Charcoal', bg: '#1e2327', text: '#e6eaed', accent: '#4fbdb4' },
  { name: 'Black', bg: '#000000', text: '#d6d6d6', accent: '#4fbdb4' },
  { name: 'Midnight blue', bg: '#101a2c', text: '#dbe4f3', accent: '#7db2ff' },
  { name: 'Warm brown', bg: '#2a231c', text: '#eadfce', accent: '#e0a458' },
  { name: 'Forest', bg: '#15241d', text: '#dcebe2', accent: '#7cc99a' },
];
const system = matchMedia('(prefers-color-scheme: dark)');
const START = { mode: 'system', pages: true, ...PRESETS[0] };
const read = () => {
  try {
    return { ...START, ...JSON.parse(localStorage.theme || '{}') };
  } catch {
    return { ...START };
  }
};
let T = read();
export const darkNow = () => T.mode === 'dark' || (T.mode === 'system' && system.matches);
/** Colours for document pages: {bg, text}, or null to show them as they are. */
export const paper = () => (darkNow() && T.pages ? { bg: T.bg, text: T.text } : null);

function css(t) {
  const m = k => mix(t.bg, t.text, k),
    on = contrast(t.accent, '#0c1a1a') > contrast(t.accent, '#ffffff') ? '#0c1a1a' : '#ffffff';
  const v = {
    bg: m(0.13),
    panel: m(0.045),
    ink: t.text,
    mute: m(0.66),
    rule: m(0.22),
    hover: m(0.12),
    accent: t.accent,
    'on-accent': on,
    soft: mix(t.bg, t.accent, 0.28),
    page: t.bg,
  };
  return (
    `color-scheme:${isDark(t.bg) ? 'dark' : 'light'};` +
    Object.entries(v)
      .map(([k, c]) => `--${k}:${c}`)
      .join(';')
  );
}
const listeners = [];
export const onTheme = fn => listeners.push(fn);
function use() {
  const c = { mode: T.mode, dark: css(T), light: 'color-scheme:light' };
  localStorage.themeCss = JSON.stringify(c);
  document.documentElement.style.cssText = darkNow() ? c.dark : c.light;
  listeners.forEach(f => f());
}
const save = patch => {
  T = { ...T, ...patch };
  localStorage.theme = JSON.stringify(T);
  use();
};
system.addEventListener('change', use);
addEventListener('storage', e => {
  if (e.key === 'theme') {
    T = read();
    use();
    if (panel?.matches(':popover-open')) fill();
  }
}); // other tabs follow at once

/* ---------- the panel ---------- */
let panel;
const slow = debounce(patch => save(patch), 120);
const same = p => ['bg', 'text', 'accent'].every(k => p[k] === T[k]);
export const swatch = (c, title, onclick, pressed) =>
  h(
    'button',
    {
      type: 'button',
      className: 'tsw',
      title,
      'aria-label': title,
      'aria-pressed': String(!!pressed),
      style: `background:${c.bg};color:${c.text}`,
      onclick,
    },
    'Aa',
  );
function fill() {
  const pick = (label, k) =>
    h(
      'label',
      { className: 'row' },
      h('span', { className: 'grow' }, label),
      h('input', {
        type: 'color',
        value: T[k],
        oninput: e => {
          slow({ [k]: e.target.value });
        },
        onchange: () => setTimeout(fill, 150),
      }),
    );
  const bad = contrast(T.bg, T.text) < 4.5;
  panel.replaceChildren(
    ...[
      h('h2', {}, 'Theme'),
      h(
        'div',
        { className: 'seg3', role: 'group', 'aria-label': 'Light or dark' },
        [
          ['system', 'Same as computer'],
          ['light', 'Light'],
          ['dark', 'Dark'],
        ].map(([m, t]) =>
          h(
            'button',
            {
              type: 'button',
              'data-mode': m,
              'aria-pressed': String(T.mode === m),
              onclick: () => {
                save({ mode: m });
                fill();
              },
            },
            t,
          ),
        ),
      ),
      h('div', { className: 'sub' }, 'Dark mode colours'),
      h(
        'div',
        { className: 'row' },
        PRESETS.map(p =>
          swatch(
            p,
            p.name,
            () => {
              const { name, ...c } = p;
              save(c);
              fill();
            },
            same(p),
          ),
        ),
      ),
      pick('Background', 'bg'),
      pick('Text', 'text'),
      pick('Buttons and highlights', 'accent'),
      bad &&
        h('p', { className: 'err' }, 'These two colours are close together, so text may be hard to read.'),
      h(
        'label',
        { className: 'row' },
        h('input', {
          type: 'checkbox',
          id: 'darkPages',
          checked: T.pages,
          onchange: e => save({ pages: e.target.checked }),
        }),
        'Darken document pages too',
      ),
      h('p', { className: 'mute' }, 'This changes what you see. Files you save keep their original colours.'),
      ...[...extra].map(f => f()).filter(Boolean),
    ].filter(Boolean),
  );
}
const extra = [];
/** Adds the Theme button to a page. more() may return an extra element for the panel. */
export function themeButton(slot, more) {
  if (more) extra.push(more);
  panel = h('div', { id: 'themePanel', popover: 'auto' });
  panel.addEventListener('beforetoggle', e => {
    if (e.newState === 'open') fill();
  });
  document.body.append(panel);
  const b = h(
    'button',
    { className: 'btn', id: 'themeBtn', title: 'Theme and dark mode' },
    icon('moon'),
    'Theme',
  );
  b.popoverTargetElement = panel;
  slot.append(b);
}
export const closePanel = () => panel?.hidePopover();

/* ---------- pictures in notebooks ---------- */
const originals = new WeakMap();
/** A chart with a white background follows the theme; photos and coloured pictures stay as they are. */
export async function themePicture(img) {
  const src = originals.get(img) || img.src,
    p = paper(),
    key = p ? p.bg + p.text : '';
  if (img.dataset.look === key || (!key && !originals.has(img))) return;
  img.dataset.look = key;
  if (!p) {
    img.src = src;
    return;
  }
  try {
    const im = new Image();
    im.src = src;
    await im.decode();
    const cv = h('canvas', { width: im.naturalWidth, height: im.naturalHeight }),
      k = cv.getContext('2d', { willReadFrequently: true });
    k.fillStyle = '#fff';
    k.fillRect(0, 0, cv.width, cv.height);
    k.drawImage(im, 0, 0);
    const data = k.getImageData(0, 0, cv.width, cv.height),
      b = background(data);
    if (img.dataset.look !== key) return; // the theme changed meanwhile
    originals.set(img, src);
    if (b.kind !== 'white' || b.colors > 220) {
      if (img.src !== src) img.src = src;
      return;
    }
    k.putImageData(recolor(data, { from: '#ffffff', to: p }), 0, 0);
    img.src = cv.toDataURL();
  } catch {
    /* leave it as it is */
  }
}
export { near, textFor };
use();
