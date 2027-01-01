// Page range text → page numbers, and the whole-merge "recipe" text.
const norm = s =>
  s
    .toLowerCase()
    .replace(/[–—]/g, '-')
    .replace(/\bto\b/g, '-')
    .replace(/\s*-\s*/g, '-')
    .trim();

/** "1-3, 7, 9-" with n pages → {pages:[…]} or {error}. Reversed ranges ("5-1") are allowed. */
export function parseRange(str, n) {
  const s = norm(str);
  if (!s || s === 'all') return { pages: Array.from({ length: n }, (_, i) => i + 1) };
  const pages = [];
  for (const tok of s.split(/[,;\s]+/).filter(Boolean)) {
    if (tok === 'all') {
      for (let i = 1; i <= n; i++) pages.push(i);
      continue;
    }
    if (tok === 'odd' || tok === 'even') {
      for (let i = tok === 'odd' ? 1 : 2; i <= n; i += 2) pages.push(i);
      continue;
    }
    const m = /^(\d+|last)?(-)?(\d+|last)?$/.exec(tok);
    if (!m || (!m[1] && !m[3])) return { error: `"${tok}" is not a page or range` };
    const num = (v, d) => (v === undefined ? d : v === 'last' ? n : +v);
    const a = num(m[1], 1),
      b = m[2] ? num(m[3], n) : a;
    for (const v of [a, b])
      if (v < 1 || v > n) return { error: `Page ${v} doesn't exist (this PDF has ${n})` };
    for (let i = a; ; i += a <= b ? 1 : -1) {
      pages.push(i);
      if (i === b) break;
    }
  }
  return { pages };
}

export const letter = i =>
  i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + letter(i % 26);

/** "A1-3, B2-5, A4-" → [{letter, pages}] or {error} */
export function parseRecipe(str) {
  const out = [];
  for (const tok of norm(str)
    .split(/[,;]+/)
    .map(t => t.trim())
    .filter(Boolean)) {
    const m = /^([a-z]{1,2})?\s*:?\s*(\d[\d\s-]*(?:last)?|-\d+|all|odd|even|last(?:-\d*)?)?$/.exec(tok);
    if (!m) return { error: `Can't read "${tok}"` };
    if (m[1]) out.push({ letter: m[1].toUpperCase(), pages: m[2] || 'all' });
    else if (out.length) out.at(-1).pages += ', ' + m[2];
    else return { error: 'Start with a file letter, such as A1-3' };
  }
  return { segments: out };
}
export const formatRecipe = segs =>
  segs
    .map(s => {
      const p = norm(s.pages) || 'all';
      return p === 'all'
        ? s.letter
        : /^\d|^-/.test(p)
          ? s.letter +
            p
              .split(/[,;\s]+/)
              .filter(Boolean)
              .join(',')
          : `${s.letter}:${p.split(/[,;\s]+/).join(',')}`;
    })
    .join(', ');
