// Page elements for text, code, Markdown and notebooks. Used on screen and for making PDFs.
import { h } from './common.js';
import { highlight, marked, katex } from '../vendor/code.js';

const BAD =
  'script,style,iframe,frame,object,embed,link,meta,base,form,input,button,textarea,select,video,audio,template';
/** HTML from files is untrusted: no scripts, no handlers, nothing fetched from the internet. */
export function clean(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll(BAD).forEach(e => e.remove());
  for (const e of d.querySelectorAll('*'))
    for (const a of [...e.attributes]) {
      const n = a.name.toLowerCase(),
        v = a.value.trim();
      if (
        n.startsWith('on') ||
        n === 'srcset' ||
        n === 'srcdoc' ||
        n === 'id' ||
        n === 'class' ||
        n === 'background' ||
        (n === 'style' && /url\(|position|expression/i.test(v)) ||
        (n === 'src' && !/^data:image\//i.test(v)) ||
        (/href$/.test(n) && !/^(https?:|mailto:|#)/i.test(v))
      )
        e.removeAttribute(a.name);
      else if (n === 'href') {
        e.target = '_blank';
        e.rel = 'noreferrer';
      }
    }
  d.querySelectorAll('img:not([src])').forEach(e =>
    e.replaceWith(e.alt ? `[picture: ${e.alt}]` : '[picture not included]'),
  );
  const f = document.createDocumentFragment();
  f.append(...d.body.childNodes);
  return f;
}

/** One element per line, so long lines wrap neatly and pages can break anywhere. */
export function codeBlock(text, ext, numbers) {
  const box = h('div', { className: 'code' + (numbers ? ' nums' : '') });
  let line,
    n = 0;
  const start = () => {
    line = h('span', { className: 'src' });
    box.append(h('div', { className: 'ln' }, numbers && h('span', { className: 'no' }, String(++n)), line));
  };
  start();
  highlight(
    text.replace(/\n$/, ''),
    ext,
    (t, cls) => line.append(cls ? h('span', { className: cls }, t) : t),
    start,
  );
  return box;
}
// $formula$ and $$formula$$, as in Jupyter and Colab. Kept as plain text until the HTML has been cleaned.
const mathRule = (name, level, re) => ({
  name,
  level,
  start: s => s.search(/\$|\\[([]/),
  tokenizer(s) {
    const m = re.exec(s);
    if (m) return { type: name, raw: m[0], tex: m[1] ?? m[2] };
  },
  renderer: t =>
    `<span data-tex="${encodeURIComponent(t.tex)}" data-wide="${name === 'mathWide' ? 1 : ''}"></span>`,
});
marked.use({
  extensions: [
    mathRule('mathWide', 'inline', /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])/),
    mathRule('mathLine', 'inline', /^(?:\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)|\\\(([\s\S]+?)\\\))/),
  ],
});
export function mathEl(tex, wide) {
  // MathML is drawn by Chrome itself, so no extra fonts are needed
  const el = h(wide ? 'div' : 'span', { className: 'tex' + (wide ? ' wide' : '') });
  try {
    el.innerHTML = katex.renderToString(tex, {
      output: 'mathml',
      displayMode: wide,
      throwOnError: true,
      trust: false,
    });
    el.querySelectorAll('annotation').forEach(a => a.remove());
  } catch {
    el.textContent = tex;
  }
  return el;
}

export function markdownBlock(src, attachments = {}) {
  src = src.replace(/attachment:([^)\s"]+)/g, (m, n) => {
    const a = attachments[decodeURIComponent(n)];
    const k = a && Object.keys(a)[0];
    return k ? `data:${k};base64,${a[k]}` : m;
  });
  const box = h('div', { className: 'md' }, clean(marked.parse(src, { gfm: true, async: false })));
  for (const m of box.querySelectorAll('[data-tex]'))
    m.replaceWith(mathEl(decodeURIComponent(m.dataset.tex), !!m.dataset.wide));
  for (const c of box.querySelectorAll('pre > code'))
    c.parentNode.replaceWith(codeBlock(c.textContent, 'txt'));
  return box;
}

export const join = s => (Array.isArray(s) ? s.join('') : s || '');
/** Terminal colours, as used in Python error messages. */
function ansi(s) {
  const out = [];
  let cls = [];
  for (const part of s.split(/(\u001b\[[0-9;]*[A-Za-z])/)) {
    const m = /^\u001b\[([0-9;]*)m$/.exec(part);
    if (!m) {
      if (part && part[0] !== '\u001b')
        out.push(cls.length ? h('span', { className: cls.join(' ') }, part) : part);
      continue;
    }
    const codes = (m[1] || '0').split(';').map(Number);
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (c === 38 || c === 48) {
        i += codes[i + 1] === 5 ? 2 : 4;
        continue;
      }
      if (c === 0) cls = [];
      else if (c === 1) cls.push('a-b');
      else if (c === 39) cls = cls.filter(x => x === 'a-b');
      else if ((c >= 30 && c <= 37) || (c >= 90 && c <= 97))
        cls = [...cls.filter(x => x === 'a-b'), 'a-' + (c % 10)];
    }
  }
  return out;
}
export function outputBlock(o) {
  if (o.output_type === 'stream')
    return h('pre', { className: 'out' + (o.name === 'stderr' ? ' warn' : '') }, ansi(join(o.text)));
  if (o.output_type === 'error')
    return h(
      'pre',
      { className: 'out bad' },
      ansi(join(o.traceback?.length ? o.traceback.join('\n') : `${o.ename}: ${o.evalue}`)),
    );
  const d = o.data || {};
  const pic = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].find(t => d[t]);
  if (pic)
    return h(
      'div',
      { className: 'out' },
      h('img', { src: `data:${pic};base64,${join(d[pic]).replace(/\s/g, '')}`, alt: '' }),
    );
  if (d['image/svg+xml'])
    return h(
      'div',
      { className: 'out' },
      h('img', {
        src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(join(d['image/svg+xml'])),
        alt: '',
      }),
    );
  if (d['text/html']) return h('div', { className: 'out md' }, clean(join(d['text/html'])));
  if (d['text/markdown']) return markdownBlock(join(d['text/markdown']));
  if (d['text/latex'])
    return h(
      'div',
      { className: 'out md' },
      mathEl(join(d['text/latex']).replace(/^\s*\$+|\$+\s*$/g, ''), true),
    );
  return h('pre', { className: 'out' }, ansi(join(d['text/plain'])));
}
export function parseNotebook(text) {
  let nb;
  try {
    nb = JSON.parse(text);
  } catch {
    throw new Error('This notebook file is damaged: it is not valid JSON.');
  }
  if (!Array.isArray(nb.cells))
    throw new Error(
      'This notebook uses an old format (before version 4). Open and save it once in Jupyter first.',
    );
  return nb;
}
export const nbLang = nb => {
  const l = (nb.metadata?.language_info?.name || nb.metadata?.kernelspec?.language || 'python').toLowerCase();
  return (
    { ipython: 'py', python: 'py', javascript: 'js', typescript: 'ts', 'c++': 'cpp', bash: 'sh' }[l] || l
  );
};
export function notebookBlock(nb) {
  const ext = nbLang(nb);
  return h(
    'div',
    { className: 'nb' },
    nb.cells.map(c =>
      c.cell_type === 'markdown'
        ? markdownBlock(join(c.source), c.attachments)
        : c.cell_type === 'raw'
          ? h('pre', { className: 'out' }, join(c.source))
          : h(
              'div',
              { className: 'cell' },
              h('div', { className: 'tag' }, `[${c.execution_count ?? ' '}]`),
              h(
                'div',
                { className: 'side' },
                h('div', { className: 'box' }, codeBlock(join(c.source), ext)),
                (c.outputs || []).map(outputBlock),
              ),
            ),
    ),
  );
}
