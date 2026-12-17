// Tiny .xlsx reader (no dependency): unzips the file and returns each sheet as rows of plain values.
// Enough for catalogs that partners send (text and numbers); formulas give their last saved value, dates stay numbers.
import { inflateRawSync } from 'zlib';

function unzip(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  // End of central directory: last "PK\x05\x06" in the file.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('El archivo no es un Excel (.xlsx) válido.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (!/\.xml$|\.rels$/.test(name)) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    if (method === 0) out.set(name, data);
    else if (method === 8) out.set(name, inflateRawSync(data, { maxOutputLength: 40 * 1024 * 1024 }));
  }
  return out;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] || '',
  );
const texts = (xml: string) => Array.from(xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g), (m) => unescape(m[1])).join('');
const colIndex = (ref: string) => {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

export type Cell = string | number | null;

// { sheetName: rows[][] }, sheets in workbook order.
export function readXlsx(buf: Buffer): Record<string, Cell[][]> {
  const files = unzip(buf);
  const get = (n: string) => files.get(n)?.toString('utf8') || '';
  const shared = Array.from(get('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g), (m) => texts(m[1]));
  const rels = new Map(Array.from(get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g), (m) => [/Id="([^"]+)"/.exec(m[0])?.[1] || '', /Target="([^"]+)"/.exec(m[0])?.[1] || '']));
  const out: Record<string, Cell[][]> = {};
  for (const m of Array.from(get('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g))) {
    const name = unescape(/name="([^"]*)"/.exec(m[0])?.[1] || '');
    const target = rels.get(/r:id="([^"]+)"/.exec(m[0])?.[1] || '') || '';
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const xml = get(path);
    const rows: Cell[][] = [];
    for (const r of Array.from(xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g))) {
      const row: Cell[] = [];
      for (const c of Array.from(r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g))) {
        const attrs = c[1];
        const body = c[2] || '';
        const ref = /r="([A-Z]+)\d*"/.exec(attrs)?.[1];
        const idx = ref ? colIndex(ref) : row.length;
        const type = /t="([^"]+)"/.exec(attrs)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let val: Cell = null;
        if (type === 'inlineStr') val = texts(body);
        else if (type === 's') val = v !== undefined ? shared[Number(v)] ?? '' : '';
        else if (type === 'str' || type === 'b' || type === 'e') val = v !== undefined ? unescape(v) : '';
        else if (v !== undefined) val = Number.isFinite(Number(v)) ? Number(v) : unescape(v);
        while (row.length < idx) row.push(null);
        row[idx] = val;
      }
      rows.push(row);
    }
    out[name] = rows;
  }
  return out;
}
