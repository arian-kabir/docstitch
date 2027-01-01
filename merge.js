import {
  $,
  h,
  icon,
  fillIcons,
  uid,
  debounce,
  toast,
  busy,
  download,
  baseName,
  pickFiles,
  pen,
} from './lib/common.js';
import { openPdf, fetchPdf, nameFromUrl, isPdfTab, askSite, openFileAccessSettings } from './lib/pdfio.js';
import * as store from './lib/store.js';
import { mergePdfs } from './lib/export.js';
import { toPdf, ACCEPT } from './lib/convert.js';
import { warm } from './lib/fonts.js';
import { themeButton } from './lib/theme.js';
import { parseRange, parseRecipe, formatRecipe, letter } from './lib/range.js';

const COLORS = ['#0b6e69', '#b4490f', '#5b46b8', '#a12a5e', '#2f6d1e', '#1b5fae', '#7a5a00', '#54616a'];
const sources = []; // {id, name, bytes, password, pdf, n, live, tab, dirty, thumbs}
let segs = []; // {id, src, pages}
const src = id => sources.find(s => s.id === id);
const idx = id => sources.findIndex(s => s.id === id);
const col = id => '--c:' + COLORS[idx(id) % COLORS.length];

/* ---------- talking to open editor tabs ---------- */
const chan = new BroadcastChannel('docstitch');
const editors = new Map(),
  waiting = new Map();
chan.onmessage = ({ data: m }) => {
  if (m.type === 'here') {
    editors.set(m.id, m);
    drawTabs();
  }
  if (m.type === 'gone') {
    editors.delete(m.id);
    drawTabs();
  }
  if (m.type === 'changed') {
    const s = sources.find(s => s.live === m.id);
    if (s) {
      s.dirty = true;
      if (document.hasFocus()) refreshLive();
    }
  }
  if (m.type === 'data') {
    waiting.get(m.req)?.(m);
    waiting.delete(m.req);
  }
};
function fromEditor(id) {
  return new Promise((res, rej) => {
    const req = uid(),
      t = setTimeout(() => {
        waiting.delete(req);
        rej(new Error('The editor tab did not answer. Switch to it once, then try again.'));
      }, 30000);
    waiting.set(req, m => {
      clearTimeout(t);
      m.error ? rej(new Error(m.error)) : res(m);
    });
    chan.postMessage({ type: 'get', id, req });
  });
}
let refreshing;
const refreshLive = () =>
  (refreshing ??= (async () => {
    for (const s of sources.filter(s => s.dirty && editors.has(s.live))) {
      s.dirty = false;
      try {
        const m = await fromEditor(s.live),
          o = await openPdf(m.bytes, m.name);
        s.pdf.loadingTask.destroy();
        Object.assign(s, { bytes: m.bytes, name: m.name, ...o, n: o.pdf.numPages, thumbs: new Map() });
      } catch (e) {
        s.dirty = true;
        throw e;
      }
    }
    draw();
  })().finally(() => {
    refreshing = null;
  }));
addEventListener('focus', () => {
  chan.postMessage({ type: 'who' });
  drawTabs();
  refreshLive().catch(e => toast(e.message, 'error'));
});

/* ---------- adding files ---------- */
async function addSource(name, bytes, extra = {}) {
  const o = await openPdf(bytes, name);
  if (!o) return;
  const s = { id: uid(), name, bytes, ...o, n: o.pdf.numPages, thumbs: new Map(), ...extra };
  sources.push(s);
  segs.push({ id: uid(), src: s.id, pages: 'all' });
  draw();
  drawTabs();
}
async function addFiles(files) {
  for (const f of files) {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const p = await toPdf(f.name, bytes);
      await busy('Adding ' + f.name, () => addSource(f.name, p.bytes));
    } catch (e) {
      console.warn(e);
      toast(e.message, 'error', 9000);
    }
  }
}
async function addEditor(id) {
  try {
    await busy('Getting the edited PDF…', async () => {
      const m = await fromEditor(id);
      await addSource(m.name, m.bytes, { live: id });
    });
  } catch (e) {
    toast(e.message, 'error');
  }
}
async function addTab(t, asked) {
  try {
    await busy('Reading the tab…', async () => {
      const n = nameFromUrl(t.url, t.title);
      await addSource(n, (await toPdf(n, await fetchPdf(t.url))).bytes, { tab: t.id });
    });
  } catch (e) {
    if (e.needs === 'site' && !asked) {
      if (await askSite(t.url)) return addTab(t, true);
      toast('Without permission for that site, download the PDF and drop it here instead.');
    } else if (e.needs === 'file') {
      fileHelp = true;
      drawTabs();
    } else toast(e.message, 'error');
  }
}

/* ---------- list of PDFs open in Chrome ---------- */
let fileHelp = false,
  openTabs = [],
  drawn = '';
const drawTabs = debounce(async () => {
  const [tabs, me] = await Promise.all([chrome.tabs.query({}), chrome.tabs.getCurrent()]);
  const wins = [...new Set(tabs.map(t => t.windowId))];
  const where = t =>
    t.windowId === me?.windowId ? 'This window' : 'Window ' + (wins.indexOf(t.windowId) + 1);
  const ed = [...editors.values()].map(e => ({
    name: e.name,
    note: `In the editor${e.n ? `, ${e.n} page${e.n > 1 ? 's' : ''}` : ''}${e.edits ? ', includes your edits' : ''}`,
    used: sources.some(s => s.live === e.id),
    add: () => addEditor(e.id),
  }));
  const br = tabs
    .filter(isPdfTab)
    .map(t => ({
      name: nameFromUrl(t.url, t.title),
      note: where(t) + (t.url.startsWith('file:') ? ', from this computer' : ', ' + new URL(t.url).hostname),
      used: sources.some(s => s.tab === t.id),
      add: () => addTab(t),
    }));
  openTabs = [...ed, ...br];
  // Redraw only on a real change, so the list never moves under the pointer.
  const key = JSON.stringify([openTabs, fileHelp]);
  if (key === drawn) return;
  drawn = key;
  $('#addAll').hidden = openTabs.filter(t => !t.used).length < 2;
  $('#tabs').replaceChildren(
    ...(openTabs.length
      ? openTabs.map(t =>
          h(
            'div',
            { className: 'item' },
            h(
              'div',
              { className: 'grow' },
              h('div', { className: 'nm', title: t.name }, t.name),
              h('small', {}, t.note),
            ),
            h('button', { className: 'btn', disabled: t.used, onclick: t.add }, t.used ? 'Added' : 'Add'),
          ),
        )
      : [h('p', { className: 'mute' }, 'Files open in any Chrome window or in the editor show up here.')]),
    ...(fileHelp
      ? [
          h(
            'p',
            { className: 'err' },
            'Chrome blocks reading files opened from your computer. Switch on "Allow access to file URLs" for DocStitch, or drop the files above. Changing the setting restarts the extension, so you would need to open this page again.',
          ),
          h('button', { className: 'btn', onclick: openFileAccessSettings }, 'Open the setting'),
        ]
      : []),
  );
}, 80);
for (const ev of ['onUpdated', 'onRemoved', 'onCreated', 'onAttached'])
  chrome.tabs[ev].addListener(() => drawTabs());

/* ---------- steps ---------- */
function plan() {
  const out = [];
  for (const g of segs) {
    const s = src(g.src),
      r = parseRange(g.pages, s.n);
    g.error = r.error;
    g.count = r.pages?.length || 0;
    for (const page of r.pages || []) out.push({ src: s.id, page });
  }
  return out;
}
function draw() {
  $('#sources').replaceChildren(
    ...sources.map((s, i) =>
      h(
        'div',
        { className: 'item' },
        h('span', { className: 'chip', style: col(s.id) }, letter(i)),
        h(
          'div',
          { className: 'grow' },
          h('div', { className: 'nm', title: s.name }, s.name),
          h('small', {}, `${s.n} page${s.n > 1 ? 's' : ''}${s.live ? ', live from the editor' : ''}`),
        ),
        h(
          'button',
          {
            className: 'ib',
            title: 'Remove file',
            'aria-label': 'Remove ' + s.name,
            onclick: () => {
              sources.splice(i, 1);
              segs = segs.filter(g => g.src !== s.id);
              s.pdf.loadingTask.destroy();
              draw();
              drawTabs();
            },
          },
          icon('close'),
        ),
      ),
    ),
  );
  $('#addSeg').disabled = !sources.length;
  $('#recipeRow').hidden = !sources.length;
  $('#segs').replaceChildren(...segs.map(segRow));
  refresh();
}
function segRow(g, i) {
  const move = d => {
    const j = i + d;
    if (j < 0 || j >= segs.length) return;
    [segs[i], segs[j]] = [segs[j], segs[i]];
    draw();
  };
  const btn = (ic, title, fn, disabled) =>
    h('button', { className: 'ib', title, 'aria-label': title, onclick: fn, disabled }, icon(ic));
  const row = h(
    'div',
    { className: 'seg', 'data-seg': g.id },
    h(
      'span',
      {
        className: 'grip',
        title: 'Drag to reorder',
        onpointerdown: () => {
          row.draggable = true;
        },
        onpointerup: () => {
          row.draggable = false;
        },
      },
      icon('grip'),
    ),
    h('span', { className: 'chip', style: col(g.src) }, letter(idx(g.src))),
    h(
      'select',
      {
        'aria-label': 'File',
        onchange: e => {
          g.src = e.target.value;
          draw();
        },
      },
      ...sources.map((s, k) =>
        h('option', { value: s.id, selected: s.id === g.src }, `${letter(k)}: ${s.name}`),
      ),
    ),
    h('input', {
      type: 'text',
      value: g.pages,
      placeholder: 'all, or 1-3, 7',
      'aria-label': 'Pages',
      title: 'Examples: 1-3   5   4- (to the end)   5-1 (backwards)   odd   even   all',
      spellcheck: false,
      oninput: e => {
        g.pages = e.target.value;
        refresh();
      },
    }),
    h('span', { className: 'mute cnt' }),
    h(
      'span',
      { className: 'acts' },
      btn('up', 'Move up', () => move(-1), !i),
      btn('down', 'Move down', () => move(1), i === segs.length - 1),
      btn('copy', 'Duplicate step', () => {
        segs.splice(i + 1, 0, { ...g, id: uid() });
        draw();
      }),
      btn('trash', 'Remove step', () => {
        segs.splice(i, 1);
        draw();
      }),
    ),
    h('div', { className: 'err', hidden: true }),
  );
  row.addEventListener('dragstart', e => {
    e.dataTransfer.setData('text/x-seg', g.id);
    e.dataTransfer.effectAllowed = 'move';
    row.classList.add('drag');
  });
  row.addEventListener('dragend', () => {
    row.draggable = false;
    row.classList.remove('drag');
  });
  row.addEventListener('dragover', e => {
    if (e.dataTransfer.types.includes('text/x-seg')) {
      e.preventDefault();
      row.classList.add('over');
    }
  });
  row.addEventListener('dragleave', () => row.classList.remove('over'));
  row.addEventListener('drop', e => {
    const id = e.dataTransfer.getData('text/x-seg');
    row.classList.remove('over');
    if (!id || id === g.id) return;
    e.preventDefault();
    const [m] = segs.splice(
      segs.findIndex(s => s.id === id),
      1,
    );
    // Dropping onto a row takes its place, whichever direction the step came from.
    segs.splice(i, 0, m);
    draw();
  });
  return row;
}
function refresh() {
  const p = plan(),
    bad = segs.some(g => g.error);
  segs.forEach((g, i) => {
    const row = $('#segs').children[i],
      er = row.querySelector('.err');
    row.querySelector('input').classList.toggle('invalid', !!g.error);
    row.querySelector('.cnt').textContent = g.error ? '' : `${g.count} page${g.count === 1 ? '' : 's'}`;
    er.hidden = !g.error;
    er.textContent = g.error || '';
  });
  if (document.activeElement !== $('#recipe')) {
    $('#recipe').value = formatRecipe(segs.map(g => ({ letter: letter(idx(g.src)), pages: g.pages })));
    $('#recipeErr').textContent = '';
  }
  $('#go').disabled = $('#toEditor').disabled = bad || !p.length;
  $('#previewBox').hidden = !p.length;
  $('#count').textContent = `${p.length} page${p.length === 1 ? '' : 's'}`;
  thumbs(p);
}
$('#recipe').addEventListener('input', () => {
  const r = parseRecipe($('#recipe').value),
    err = m => {
      $('#recipeErr').textContent = m;
    };
  if (r.error) return err(r.error);
  const next = [];
  for (const s of r.segments) {
    const i = sources.findIndex((_, k) => letter(k) === s.letter);
    if (i < 0) return err(`There is no file ${s.letter}`);
    next.push({ id: uid(), src: sources[i].id, pages: s.pages });
  }
  err('');
  segs = next;
  draw();
});
$('#recipe').addEventListener('blur', () => refresh());
$('#addSeg').onclick = () => {
  // Suggest the next file in turn, which suits back-and-forth merges.
  const last = segs.length ? idx(segs.at(-1).src) : -1;
  segs.push({ id: uid(), src: sources[(last + 1) % sources.length].id, pages: 'all' });
  draw();
  const i = $('#segs').lastElementChild.querySelector('input');
  i.focus();
  i.select();
};

/* ---------- preview ---------- */
const io = new IntersectionObserver(
  es => {
    for (const e of es)
      if (e.isIntersecting) {
        io.unobserve(e.target);
        fill(e.target);
      }
  },
  { rootMargin: '200px' },
);
const thumbs = debounce(p => {
  io.disconnect();
  $('#thumbs').replaceChildren(
    ...p.map((q, i) => {
      const el = h(
        'div',
        {
          className: 'th',
          style: col(q.src),
          title: `Page ${i + 1} of the result: ${src(q.src).name}, page ${q.page}`,
        },
        h('div', { className: 'pic' }),
        h('span', {}, letter(idx(q.src)) + q.page),
      );
      el.q = q;
      io.observe(el);
      return el;
    }),
  );
}, 120);
async function fill(el) {
  const s = src(el.q.src),
    n = el.q.page;
  if (!s) return;
  if (!s.thumbs.has(n))
    s.thumbs.set(
      n,
      (async () => {
        const page = await s.pdf.getPage(n),
          v = page.getViewport({ scale: 1 }),
          vp = page.getViewport({ scale: 220 / Math.max(v.width, v.height * 0.75) });
        const cv = h('canvas', { width: Math.ceil(vp.width), height: Math.ceil(vp.height) });
        await page.render({ canvasContext: pen(cv), viewport: vp }).promise;
        return cv;
      })(),
    );
  try {
    const c = await s.thumbs.get(n),
      own = h('canvas', { width: c.width, height: c.height }); // a page may appear more than once
    own.getContext('2d').drawImage(c, 0, 0);
    el.firstChild.replaceChildren(own);
  } catch (e) {
    s.thumbs.delete(n);
    console.warn(e);
  }
}

/* ---------- output ---------- */
async function make() {
  await refreshLive(); // pick up edits made since the file was added
  const p = plan();
  if (segs.some(g => g.error) || !p.length) throw new Error('Fix the page numbers marked in red first.');
  return mergePdfs(new Map(sources.map(s => [s.id, s])), p);
}
const outName = () => baseName($('#outName').value.trim() || 'merged') + '.pdf';
const guard = fn => async () => {
  try {
    await busy('Merging…', fn);
  } catch (e) {
    console.error(e);
    toast('Merging failed: ' + e.message, 'error', 9000);
  }
};
$('#go').onclick = guard(async () => download(await make(), outName()));
$('#toEditor').onclick = guard(async () => {
  const id = await store.handOff(outName(), await make());
  await chrome.tabs.create({ url: chrome.runtime.getURL('editor.html?id=' + id) });
});
$('#add').onclick = async () => addFiles(await pickFiles(ACCEPT, true));
$('#addAll').onclick = async () => {
  for (const t of openTabs.filter(t => !t.used)) await t.add();
};

let depth = 0;
const hasFiles = e => e.dataTransfer?.types.includes('Files');
const over = on => document.body.classList.toggle('dropping', on);
addEventListener('dragenter', e => {
  if (hasFiles(e)) {
    depth++;
    over(true);
  }
});
addEventListener('dragleave', e => {
  if (hasFiles(e) && --depth <= 0) {
    depth = 0;
    over(false);
  }
});
addEventListener('dragover', e => hasFiles(e) && e.preventDefault());
addEventListener('drop', e => {
  if (hasFiles(e)) {
    e.preventDefault();
    depth = 0;
    over(false);
    addFiles([...e.dataTransfer.files]);
  }
});

fillIcons();
chan.postMessage({ type: 'who' });
themeButton($('#theme'));
drawTabs();
draw();
warm();
const inc = new URLSearchParams(location.search).get('include');
if (inc) {
  history.replaceState(null, '', 'merge.html');
  addEditor(inc);
}
