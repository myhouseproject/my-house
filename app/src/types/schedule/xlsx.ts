// Minimal XLSX writer (no dependencies): one worksheet, inline strings, numbers with a per-column number format,
// a bold header row, frozen header, optional totals row. ZIP container with STORED entries + CRC-32.
// Pure: returns bytes; the editor turns them into a download. Editor-only: imported by editor.tsx, NOT by compute.ts
// (boot budget – docs/dev/editor-contract.md).
import type { Cell, Table } from './model';

const enc = new TextEncoder();
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** ZIP archive of STORED (uncompressed) files – valid for Excel, LibreOffice and Numbers. Fixed DOS timestamp
 *  (1980-01-01) keeps the output deterministic. */
export function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const chunks: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
    local.setUint16(10, 0, true); local.setUint16(12, 0x21, true); local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
    cd.setUint16(12, 0, true); cd.setUint16(14, 0x21, true); cd.setUint32(16, crc, true); cd.setUint32(20, size, true); cd.setUint32(24, size, true);
    cd.setUint16(28, name.length, true); cd.setUint16(30, 0, true); cd.setUint16(32, 0, true); cd.setUint16(34, 0, true); cd.setUint16(36, 0, true); cd.setUint32(38, 0, true); cd.setUint32(42, offset, true);
    chunks.push(new Uint8Array(local.buffer), name, f.data);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let p = 0; for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const colName = (i: number): string => { let s = '', n = i + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

export interface SheetColumn { header: string; type: 'string' | 'number'; digits?: number; width?: number }
export type SheetCell = string | number | null | undefined;

/** One-sheet workbook. Number columns get a fixed-decimals format (style per digits 0…4). */
export function xlsx(sheet: { name: string; columns: SheetColumn[]; rows: SheetCell[][]; totals?: SheetCell[]; bold?: boolean[] }): Uint8Array {
  const digitsStyle = (d: number | undefined) => 2 + Math.max(0, Math.min(4, d ?? 2));        // cellXfs index: 0 normal, 1 bold, 2..6 numbers 0..4 decimals, 7..11 bold numbers
  const cell = (ref: string, v: SheetCell, col: SheetColumn, bold: boolean) => {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}" s="${digitsStyle(col.digits) + (bold ? 5 : 0)}"><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${bold ? ' s="1"' : ''}><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
  };
  const rowsXml: string[] = [];
  rowsXml.push(`<row r="1">${sheet.columns.map((c, i) => `<c r="${colName(i)}1" t="inlineStr" s="1"><is><t xml:space="preserve">${xml(c.header)}</t></is></c>`).join('')}</row>`);
  sheet.rows.forEach((r, k) => rowsXml.push(`<row r="${k + 2}">${sheet.columns.map((c, i) => cell(`${colName(i)}${k + 2}`, r[i], c, !!sheet.bold?.[k])).join('')}</row>`));
  if (sheet.totals) { const n = sheet.rows.length + 2; rowsXml.push(`<row r="${n}">${sheet.columns.map((c, i) => cell(`${colName(i)}${n}`, sheet.totals![i], c, true)).join('')}</row>`); }
  const cols = `<cols>${sheet.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? Math.max(10, Math.min(60, c.header.length + 4))}" customWidth="1"/>`).join('')}</cols>`;
  const ws = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${rowsXml.join('')}</sheetData></worksheet>`;
  const fmts = [0, 1, 2, 3, 4].map(d => `<numFmt numFmtId="${164 + d}" formatCode="${d ? '0.' + '0'.repeat(d) : '0'}"/>`).join('');
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>', '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    ...[0, 1, 2, 3, 4].map(d => `<xf numFmtId="${164 + d}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`),
    ...[0, 1, 2, 3, 4].map(d => `<xf numFmtId="${164 + d}" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`)];
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="5">${fmts}</numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs></styleSheet>`;
  const name = xml(sheet.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Arkusz1');
  const files: [string, string][] = [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', ws],
    ['xl/styles.xml', styles],
  ];
  return zip(files.map(([n, s]) => ({ name: n, data: enc.encode(s) })));
}

/** XLSX bytes of a Table (header, rows with bold group subtotal rows after each group, totals row). */
export function toXlsx(t: Table, locale: 'pl' | 'en' = 'pl'): Uint8Array {
  const hasTotals = Object.values(t.totals ?? {}).some(v => v !== '' && v !== null);
  const rows: Cell[][] = [], bold: boolean[] = [];
  const word = locale === 'pl' ? 'Razem' : 'Total';
  for (const r of t.rows) {
    rows.push(t.columns.map(c => r.cells[c.id] ?? null)); bold.push(false);
    const closing = (t.groups ?? []).filter(g => g.rows[g.rows.length - 1] === r.id).sort((a, b) => b.depth - a.depth);
    for (const g of closing) { rows.push(t.columns.map((c, i) => (i === 0 ? `${word} ${g.key}` : typeof g.totals[c.id] === 'number' ? g.totals[c.id] : null))); bold.push(true); }
  }
  return xlsx({
    name: t.title || 'Zestawienie',
    columns: t.columns.map(c => ({ header: c.label[locale] + (c.unit ? ` [${c.unit}]` : ''), type: c.type, digits: c.digits })),
    rows, bold,
    ...(hasTotals ? { totals: t.columns.map((c, i) => (i === 0 && (t.totals[c.id] === '' || t.totals[c.id] === undefined) ? word : t.totals[c.id])) } : {}),
  });
}
