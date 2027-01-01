// What a file is, judged by its content first and its name second.
export const extOf = n =>
  /^dockerfile$/i.test(n) ? 'dockerfile' : (/\.([^.]+)$/.exec(n)?.[1] || '').toLowerCase();
export const ACCEPT =
  '.pdf,.docx,.pptx,.ipynb,.txt,.md,.csv,.tsv,.log,.json,.py,.js,.ts,.jsx,.tsx,.html,.css,.java,.c,.h,.cpp,.cs,.go,.rs,.rb,.php,.sh,.ps1,.bat,.sql,.xml,.yml,.yaml,.toml,.ini,.r,.kt,.swift,.lua,.tex,.m,text/*,image/*';
const has = (b, s, n = 1024) => String.fromCharCode(...b.subarray(0, n)).includes(s);

export function kindOf(name, b) {
  const ext = extOf(name);
  if (has(b, '%PDF-')) return 'pdf';
  if (b[0] === 0x50 && b[1] === 0x4b) {
    if (/^(docx|docm|dotx)$/.test(ext)) return 'docx';
    if (/^(pptx|pptm|ppsx|potx)$/.test(ext)) return 'pptx';
    throw new Error(
      `"${name}" is a type of file DocStitch doesn't support.` +
        (/^xls/.test(ext)
          ? ' Save the sheet as CSV or PDF in Excel first.'
          : /^(odt|odp|ods|pages|key)$/.test(ext)
            ? ' Save it as PDF, DOCX or PPTX first.'
            : ''),
    );
  }
  if (b[0] === 0xd0 && b[1] === 0xcf)
    throw new Error(
      `"${name}" is locked with a password or uses the old Office format (.doc, .ppt, .xls). Open it in Office and save it as .docx, .pptx or PDF first.`,
    );
  if (
    /^(png|jpe?g|gif|webp|bmp|avif|ico)$/.test(ext) ||
    has(b, '\x89PNG', 8) ||
    (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
  )
    return 'image';
  if (ext === 'ipynb') return 'ipynb';
  const utf16 = (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff);
  if (!utf16 && b.subarray(0, 8192).includes(0))
    throw new Error(`"${name}" is not a document DocStitch can read.`);
  return 'text';
}

/** Decode text and remember how it was stored, so saving keeps the same line endings. */
export function decode(b) {
  let text,
    enc = 'utf-8',
    bom = false;
  if (b[0] === 0xff && b[1] === 0xfe) enc = 'utf-16le';
  else if (b[0] === 0xfe && b[1] === 0xff) enc = 'utf-16be';
  else if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) bom = true;
  try {
    text = new TextDecoder(enc, { fatal: true }).decode(b);
  } catch {
    enc = 'windows-1252';
    text = new TextDecoder(enc).decode(b);
  }
  return {
    text: text.replace(/\r\n?/g, '\n'),
    eol: /\r\n/.test(text) ? '\r\n' : /\r/.test(text) && !/\n/.test(text) ? '\r' : '\n',
    enc,
    bom,
  };
}
export const encode = (text, { eol = '\n', bom } = {}) =>
  new TextEncoder().encode((bom ? '\ufeff' : '') + (eol === '\n' ? text : text.replace(/\n/g, eol)));
