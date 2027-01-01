// Small DOM helpers shared by every page.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const debounce = (fn, ms) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}

const ICONS = {
  select: '<path d="M5 3l14 8-6.2 1.6L9.6 19z"/>',
  text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
  image:
    '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-8 8"/>',
  pen: '<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z"/>',
  highlight: '<path d="M8 13l7-9 5 4-7 9-5 .5zM8 13l0 4.5L5 20h6M4 23h16"/>',
  line: '<path d="M5 19L19 5"/>',
  arrow: '<path d="M5 19L19 5M10 5h9v9"/>',
  rect: '<rect x="4" y="6" width="16" height="12"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
  cover: '<rect x="3" y="8" width="18" height="8" fill="currentColor"/><path d="M3 4h12M3 20h9"/>',
  eraser: '<path d="M9 19l-5-5 9-10 7 6.5L12 19zM8.500 9l7 6.500M7 21h13"/>',
  undo: '<path d="M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-3"/>',
  redo: '<path d="M16 5l4 4-4 4M20 9H10a5 5 0 000 10h3"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V4H4v12h4"/>',
  front: '<path d="M12 20V6M6 11l6-6 6 6M4 2h16"/>',
  back: '<path d="M12 4v14M6 13l6 6 6-6M4 22h16"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  left: '<path d="M4 6h16M4 12h10M4 18h13"/>',
  center: '<path d="M4 6h16M7 12h10M5.500 18h13"/>',
  right: '<path d="M4 6h16M10 12h10M7 18h13"/>',
  moon: '<path d="M20 14.500A8.500 8.500 0 019.500 4 8.500 8.500 0 1020 14.500z"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="2.600"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
};
export function icon(name) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  return t.content.firstChild;
}
export const fillIcons = (root = document) =>
  $$('[data-icon]', root).forEach(e => e.prepend(icon(e.dataset.icon)));

export function toast(msg, kind = 'info', ms = 5000) {
  let box = $('#toasts');
  if (!box) document.body.append((box = h('div', { id: 'toasts', role: 'status' })));
  const t = h('div', { className: 'toast ' + kind }, msg);
  box.append(t);
  setTimeout(() => t.remove(), ms);
}

let busyEl;
export async function busy(label, fn) {
  busyEl ??= h('div', { id: 'busy' }, h('div', { className: 'spin' }), h('span'));
  $('span', busyEl).textContent = label;
  document.body.append(busyEl);
  await new Promise(r => setTimeout(r, 20)); // let it paint
  try {
    return await fn();
  } finally {
    busyEl.remove();
  }
}

export function askPassword(name, wrong) {
  return new Promise(res => {
    const inp = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Password' });
    const d = h(
      'dialog',
      {},
      h(
        'form',
        { method: 'dialog' },
        h('h2', {}, 'This PDF is locked'),
        h(
          'p',
          {},
          wrong ? 'That password did not work. Try again for ' : 'Enter the password for ',
          h('b', {}, name),
        ),
        inp,
        h(
          'div',
          { className: 'row end' },
          h('button', { type: 'button', className: 'btn', onclick: () => d.close('') }, 'Cancel'),
          h('button', { className: 'btn primary', value: 'ok' }, 'Unlock'),
        ),
      ),
    );
    d.addEventListener('close', () => {
      res(d.returnValue === 'ok' ? inp.value : null);
      d.remove();
    });
    document.body.append(d);
    d.showModal();
  });
}

export function download(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Chrome's graphics-card canvas can lose letters the first time a page is drawn. This asks for the ordinary kind. */
export const pen = canvas => canvas.getContext('2d', { willReadFrequently: true });

export const baseName = n => n.replace(/\.pdf$/i, '');
export const isPdfFile = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
export function pickFiles(accept, multiple) {
  return new Promise(res => {
    const i = h('input', { type: 'file', accept, multiple });
    i.addEventListener('change', () => res([...i.files]));
    i.addEventListener('cancel', () => res([]));
    i.click();
  });
}

/** Ask a question with buttons. Resolves to the pressed button's value ('' when dismissed). */
export function ask(title, text, buttons) {
  return new Promise(res => {
    const d = h(
      'dialog',
      {},
      h(
        'form',
        { method: 'dialog' },
        h('h2', {}, title),
        h('p', {}, text),
        h(
          'div',
          { className: 'row end' },
          ...buttons.map(([label, value, primary]) =>
            h('button', { className: 'btn' + (primary ? ' primary' : ''), value }, label),
          ),
        ),
      ),
    );
    d.addEventListener('close', () => {
      res(d.returnValue);
      d.remove();
    });
    document.body.append(d);
    d.showModal();
  });
}
export function saveAs(bytes, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
