import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 as zlibCrc32 } from 'node:zlib';
import { setLang } from '../assets/js/i18n.js?v=__BUILD__';
import '../assets/js/tools/layout/strings.js?v=__BUILD__';
import {
  XLSX_MIME, buildXlsx, cellRef, colName, crc32, footerText, sheetRef, xmlEscape, zipStore,
} from '../assets/js/tools/layout/xlsx.js?v=__BUILD__';
import { cableReportWorkbook, cableReportXlsx } from '../assets/js/tools/layout/cable-report.js?v=__BUILD__';

/* ── helpers: a strict little zip reader and an XML well-formedness check ── */

function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  assert.equal(view.getUint32(eocd, true), 0x06054B50, 'end of central directory');
  const count = view.getUint16(eocd + 10, true);
  const size = view.getUint32(eocd + 12, true);
  let at = view.getUint32(eocd + 16, true);
  assert.equal(at + size, eocd, 'central directory ends where the EOCD starts');
  const files = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(at, true), 0x02014B50, 'central header signature');
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const length = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    assert.equal(method, 0, 'stored');
    assert.equal(view.getUint32(offset, true), 0x04034B50, `local header of ${name}`);
    assert.equal(view.getUint32(offset + 14, true), crc, `local CRC of ${name}`);
    const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    const data = bytes.subarray(start, start + length);
    assert.equal(zlibCrc32(data), crc, `CRC of ${name}`);
    files.set(name, /.(xml|rels|txt)$/.test(name) ? new TextDecoder('utf-8', { fatal: true }).decode(data) : data);
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

const BAD_AMP = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/;
function assertWellFormed(xml, name) {
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'), `${name}: declaration`);
  const body = xml.slice(xml.indexOf('?>') + 2);
  const token = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>|([^<]+)/y;
  const stack = [];
  let roots = 0;
  while (token.lastIndex < body.length) {
    const at = token.lastIndex;
    const m = token.exec(body);
    assert.ok(m, `${name}: unexpected markup at ${at}: ${body.slice(at, at + 40)}`);
    const [, close, tag, attributes, empty, text] = m;
    if (text !== undefined) {
      assert.ok(!BAD_AMP.test(text), `${name}: bare & in text`);
      assert.ok(stack.length || !text.trim(), `${name}: text outside the root`);
      continue;
    }
    assert.ok(!BAD_AMP.test(attributes), `${name}: bare & in attributes`);
    const keys = [...attributes.matchAll(/([\w:.-]+)=/g)].map(([, k]) => k);
    assert.equal(new Set(keys).size, keys.length, `${name}: duplicate attribute on <${tag}>`);
    if (close) assert.equal(stack.pop(), tag, `${name}: </${tag}> closes the wrong element`);
    else {
      if (!stack.length) roots++;
      if (!empty) stack.push(tag);
    }
  }
  assert.equal(stack.length, 0, `${name}: unclosed ${stack.join(', ')}`);
  assert.equal(roots, 1, `${name}: one root element`);
}

/* ── zip, CRC and XML basics ── */

test('crc32 matches the reference value and zlib', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
  const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7919) & 0xFF);
  assert.equal(crc32(bytes), zlibCrc32(bytes));
  assert.equal(crc32(new Uint8Array()), 0);
});

test('zipStore writes a valid stored archive with UTF-8 content', () => {
  const zip = zipStore([{ name: 'a.txt', data: 'Γειά σου' }, { name: 'dir/b.bin', data: Uint8Array.of(0, 1, 2, 255) }]);
  const files = unzip(zip);
  assert.deepEqual([...files.keys()], ['a.txt', 'dir/b.bin']);
  assert.equal(files.get('a.txt'), 'Γειά σου');
  assert.deepEqual([...files.get('dir/b.bin')], [0, 1, 2, 255]);
});

test('xmlEscape escapes markup and drops characters XML cannot hold', () => {
  assert.equal(xmlEscape('a & b < c > "d"'), 'a &amp; b &lt; c &gt; &quot;d&quot;');
  assert.equal(xmlEscape('x\u0001y\u000Bz\tok\n'), 'xyz\tok\n');
  assert.equal(xmlEscape(null), '');
});

test('cell references and sheet names', () => {
  assert.deepEqual([0, 25, 26, 51, 701, 702].map(colName), ['A', 'Z', 'AA', 'AZ', 'ZZ', 'AAA']);
  assert.equal(cellRef(0, 0), 'A1');
  assert.equal(cellRef(133, 7), 'H134');
  assert.equal(sheetRef("O'Brien DC"), "'O''Brien DC'");
  assert.equal(footerText('A & B'), 'A && B');
});

/* ── workbook structure ── */

test('buildXlsx writes every package part, well-formed and linked', () => {
  const bytes = buildXlsx({
    title: 'T & <x>', creator: 'YMP Electric', date: new Date(2026, 11, 10, 9, 30),
    sheets: [
      {
        name: 'Σύνοψη', landscape: true, gridLines: false, freeze: { rows: 2 }, autoFilter: 'A2:C4', printTitles: [0, 1],
        columns: [{ width: 20 }, null, { width: 12 }], merges: ['A1:C1'], footer: '&L&8Title&R&P / &N',
        rows: [
          { cells: [{ v: 'Τίτλος <&>', s: { bold: true, size: 16 } }], height: 28 },
          ['Name', 'Metres', 'When'],
          ['a', { v: 12.5, s: { numFmt: '#,##0.0', fill: 'C8F03C', border: 'thin' } }, new Date(2026, 11, 10)],
          ['a', 2, true],
          [{ v: 'Total', s: { bold: true } }, { v: 14.5, f: 'SUM(B3:B4)', s: { numFmt: '#,##0.0' } }, { v: 'x', f: '"x"' }],
          [null, { s: { fill: 'F4F5F2' } }],
        ],
      },
      { name: 'Bad/Name:*?[]', rows: [[NaN, Infinity, '']] },
      { name: 'Σύνοψη', rows: [['dup']] },
    ],
  });
  const files = unzip(bytes);
  const parts = [
    '[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'docProps/app.xml', 'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml',
    'xl/styles.xml', 'xl/sharedStrings.xml',
  ];
  assert.deepEqual([...files.keys()], parts);
  for (const [name, xml] of files) assertWellFormed(xml, name);

  const types = files.get('[Content_Types].xml');
  for (const part of parts.filter((p) => !p.endsWith('.rels') && p !== '[Content_Types].xml')) assert.ok(types.includes(`PartName="/${part}"`), part);
  const workbook = files.get('xl/workbook.xml');
  assert.match(workbook, /<sheet name="Σύνοψη" sheetId="1" r:id="rId1"\/><sheet name="Bad Name" sheetId="2" r:id="rId2"\/><sheet name="Σύνοψη 2" sheetId="3"/);
  assert.match(workbook, /_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Σύνοψη'!\$A\$2:\$C\$4</);
  assert.match(workbook, /_xlnm.Print_Titles" localSheetId="0">'Σύνοψη'!\$1:\$2</);
  const rels = files.get('xl/_rels/workbook.xml.rels');
  for (const target of ['worksheets/sheet3.xml', 'styles.xml', 'sharedStrings.xml']) assert.ok(rels.includes(`Target="${target}"`));
  assert.match(files.get('docProps/core.xml'), /<dc:title>T &amp; &lt;x&gt;<\/dc:title>/);

  const sheet = files.get('xl/worksheets/sheet1.xml');
  assert.match(sheet, /<dimension ref="A1:C6"\/>/);
  assert.match(sheet, /<sheetView showGridLines="0" tabSelected="1" workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"\/>/);
  assert.match(sheet, /<col min="1" max="1" width="20" customWidth="1"\/><col min="3" max="3"/);
  assert.match(sheet, /<row r="1" ht="28" customHeight="1">/);
  assert.match(sheet, /<c r="B3" s="\d+"><v>12.5<\/v><\/c>/, 'numbers stay numbers');
  assert.match(sheet, /<c r="C3"><v>46366<\/v><\/c>/, 'dates become serial numbers');
  assert.match(sheet, /<c r="C4" t="b"><v>1<\/v><\/c>/);
  assert.match(sheet, /<c r="B5" s="\d+"><f>SUM\(B3:B4\)<\/f><v>14.5<\/v><\/c>/, 'formula with cached value');
  assert.match(sheet, /<c r="C5" t="str"><f>&quot;x&quot;<\/f><v>x<\/v><\/c>/);
  assert.match(sheet, /<c r="B6" s="\d+"\/>/, 'styled empty cell');
  assert.match(sheet, /<autoFilter ref="A2:C4"\/><mergeCells count="1"><mergeCell ref="A1:C1"\/><\/mergeCells>/);
  assert.match(sheet, /<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"\/>/);
  assert.match(sheet, /<oddFooter>&amp;L&amp;8Title&amp;R&amp;P \/ &amp;N<\/oddFooter>/);
  assert.doesNotMatch(files.get('xl/worksheets/sheet2.xml'), /<c /, 'NaN, Infinity and empty text are left out');

  const strings = files.get('xl/sharedStrings.xml');
  assert.match(strings, /count="8" uniqueCount="7"/, '"a" is stored once');
  assert.ok(strings.includes('Τίτλος &lt;&amp;&gt;'));

  const styles = files.get('xl/styles.xml');
  assert.match(styles, /<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.0"\/><\/numFmts>/);
  assert.match(styles, /<fills count="4"><fill><patternFill patternType="none"\/><\/fill><fill><patternFill patternType="gray125"\/>/);
  assert.match(styles, /<fgColor rgb="FFC8F03C"\/>/);
  assert.match(styles, /<left style="thin">/);
});

test('buildXlsx needs a sheet', () => {
  assert.throws(() => buildXlsx({ sheets: [] }));
  assert.equal(XLSX_MIME, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});

/* ── cable report ── */

const route = (inverter, string, extra = {}) => {
  const lengths = { links: 10 + string, extension: string, return: 5, positive: 50 + inverter, negative: 40 + inverter };
  // The cable to buy leaves out the module leads (links).
  const purchased = lengths.extension + lengths.return + lengths.positive + lengths.negative;
  return {
    inverter, string, mode: 'chain', expected: 20, placed: 20, lengths, purchased, metres: purchased, issues: [], ...extra,
  };
};
const solution = {
  inverters: [{ inverter: 0 }, { inverter: 1 }, { inverter: 2 }],
  dc: [
    route(1, 0),
    route(0, 1, { mode: 'leapfrog' }),
    route(0, 0),
    route(0, 2, { placed: 18, issues: ['incomplete'] }),
    route(1, 1, { issues: ['lead-too-short'] }),
    route(2, 0, { issues: ['no-inverter'] }),
  ],
  ac: [
    { inverter: 0, metres: 120.25, issue: null },
    { inverter: 1, metres: 80, issue: null },
    { inverter: 2, metres: null, issue: 'unplaced' },
  ],
};
const project = { name: 'Πάρκο & Co', modules: 118, wp: 650, kwp: 76.7, date: new Date(2026, 11, 10) };
const values = (sheet) => sheet.rows.map((row) => (Array.isArray(row) ? row : row.cells).map((c) => (c && typeof c === 'object' && !(c instanceof Date) ? c.v : c)));
const cell = (sheet, ref) => {
  const [, col, row] = ref.match(/([A-Z]+)(\d+)/);
  const r = sheet.rows[row - 1];
  return (Array.isArray(r) ? r : r.cells)[col.charCodeAt(0) - 65];
};

test('the cable report speaks plain Greek: no raw codes', () => {
  setLang('el');
  const { sheets, title } = cableReportWorkbook(solution, project);
  assert.equal(title, 'Καλωδιώσεις φ/β πάρκου');
  assert.deepEqual(sheets.map((s) => s.name), ['Σύνοψη', 'Strings DC', 'AC']);
  const texts = sheets.flatMap((s) => values(s).flat()).filter((v) => typeof v === 'string');
  for (const word of ['Διαδοχική', 'Leapfrog', 'Λείπουν πλαίσια', 'Μικρό καλώδιο πλαισίου', 'Ο inverter δεν έχει τοποθετηθεί', 'Γενικό σύνολο']) {
    assert.ok(texts.includes(word), word);
  }
  for (const raw of ['chain', 'leapfrog', 'incomplete', 'no-inverter', 'lead-too-short', 'unplaced', 'ok']) {
    assert.ok(!texts.some((text) => text.split(/[\s,|]+/).includes(raw)), raw);
  }
});

test('DC strings are grouped per inverter with subtotal formulas and cached sums', () => {
  setLang('el');
  const [, dc] = cableReportWorkbook(solution, project).sheets;
  const rows = values(dc);
  assert.deepEqual(rows.slice(2).map((r) => [r[0], r[1]]), [
    ['INV-1', 'STR 1'], ['INV-1', 'STR 2'], ['INV-1', 'STR 3'], ['INV-1', 'Σύνολο'],
    ['INV-2', 'STR 1'], ['INV-2', 'STR 2'], ['INV-2', 'Σύνολο'],
    ['INV-3', 'STR 1'], ['INV-3', 'Σύνολο'],
    [undefined, undefined], ['Γενικό σύνολο', undefined],
  ]);
  // columns: module leads (not bought), extensions, return, +, −, DC to buy
  assert.deepEqual(rows[1].slice(4, 10), [
    'Καλώδια πλαισίων, δεν αγοράζονται (m)', 'Προεκτάσεις (m)', 'Επιστροφή (m)', 'DC + (m)', 'DC − (m)', 'DC προς αγορά (m)',
  ]);
  assert.equal(rows[0][5], 'Τα καλώδια των πλαισίων δεν αγοράζονται και δεν μετρούν στα σύνολα DC.');
  assert.ok(cell(dc, 'E3').s.italic, 'module leads look informative');
  // the incomplete string has no lengths; the one without an inverter keeps only its interconnections
  assert.deepEqual(rows[4].slice(3, 11), ['18 / 20', null, null, null, null, null, null, 'Λείπουν πλαίσια']);
  assert.deepEqual(rows[9].slice(4, 10), [10, 0, null, null, null, null]);
  // DC to buy: extension + return + positive + negative, without the module leads
  assert.deepEqual(cell(dc, 'J6'), { v: 95 + 96, f: 'SUBTOTAL(9,J3:J5)', s: cell(dc, 'J6').s });
  assert.equal(cell(dc, 'H11').f, undefined, 'no subtotal formula over an all-blank column');
  assert.equal(cell(dc, 'H11').v, null);
  const grand = cell(dc, 'J13');
  assert.equal(grand.f, 'SUBTOTAL(9,J3:J11)');
  assert.equal(grand.v, 95 + 96 + 97 + 98);
  assert.equal(cell(dc, 'D13').v, '118 / 120');
  assert.equal(dc.autoFilter, 'A2:K11');
  assert.deepEqual(dc.freeze, { rows: 2 });
  assert.ok(dc.merges.includes('A13:C13'));
  assert.ok(dc.landscape);
});

test('the summary links to the other sheets and totals per inverter', () => {
  setLang('el');
  const [summary, , ac] = cableReportWorkbook(solution, project).sheets;
  const rows = values(summary);
  const find = (label) => rows.find((r) => r[0] === label);
  assert.equal(rows[1][0], 'Πάρκο & Co');
  assert.equal(find('Πλαίσια')[1], 118);
  assert.equal(find('Ισχύς πλαισίου (Wp)')[1], 650);
  assert.equal(find('Εγκατεστημένη ισχύς (kWp)')[1], 76.7);
  assert.equal(find('Inverters')[1], 3);
  assert.equal(find('Strings')[1], 6);
  assert.equal(find('Strings με παρατηρήσεις')[1], 3);
  assert.ok(find('Ημερομηνία')[1] instanceof Date);
  const dcTotalRow = rows.findIndex((r) => r[0] === 'DC προς αγορά');
  assert.deepEqual(summary.rows[dcTotalRow].slice(1, 2).map(({ v, f }) => ({ v, f })), [{ v: 386, f: "'Strings DC'!J13" }]);
  assert.equal(find('Καλώδια πλαισίων (δεν αγοράζονται)')[1], 10 + 11 + 10 + 11 + 10);
  assert.equal(find('DC προεκτάσεις μεταξύ πλαισίων')[1], 0 + 1 + 0 + 1 + 0);
  assert.equal(find('DC αγωγός επιστροφής')[1], 5 * 4);
  assert.ok(rows.some((r) => r[0] === 'Τα καλώδια των πλαισίων δεν αγοράζονται και δεν μετρούν στα σύνολα DC.'));
  const acTotal = summary.rows[rows.findIndex((r) => r[0] === 'AC σύνολο')][1];
  assert.equal(acTotal.f, "'AC'!B7");
  assert.equal(acTotal.v, 200.25);
  assert.equal(cell(ac, 'B7').f, 'SUBTOTAL(9,B3:B5)');
  // per inverter: INV-3 has no measured DC and no AC route → blank cells, not zeros
  const inv3 = summary.rows[rows.findIndex((r) => r[0] === 'INV-3')];
  assert.deepEqual(inv3.slice(1).map((c) => c.v), [1, 20, undefined, undefined]);
  const inv1 = summary.rows[rows.findIndex((r) => r[0] === 'INV-1')];
  assert.equal(inv1[3].f, "'Strings DC'!J6");
  assert.equal(inv1[4].f, "'AC'!B3");
  const total = summary.rows[rows.findIndex((r) => r[0] === 'Γενικό σύνολο')].cells;
  assert.deepEqual(total.slice(1).map(({ v }) => v), [6, 118, 386, 200.25]);
  assert.match(total[3].f, /^SUM\(D\d+:D\d+\)$/);
});

test('the cable report follows the UI language and writes a valid file', () => {
  setLang('en');
  const bytes = cableReportXlsx(solution, { ...project, name: undefined });
  setLang('el');
  const files = unzip(bytes);
  for (const [name, xml] of files) assertWellFormed(xml, name);
  assert.match(files.get('xl/workbook.xml'), /<sheet name="Summary".*<sheet name="DC strings".*<sheet name="AC"/);
  const strings = files.get('xl/sharedStrings.xml');
  for (const word of ['PV plant cabling', 'Daisy chain', 'Missing modules', 'Module lead too short', 'Inverter not placed', 'Grand total']) {
    assert.ok(strings.includes(word), word);
  }
  assert.ok(!strings.includes('Πάρκο'));
  assert.match(files.get('xl/worksheets/sheet1.xml'), /<f>'DC strings'!J13<\/f><v>386<\/v>/);
  assert.ok(strings.includes('Module leads, not purchased (m)'));
  assert.ok(strings.includes('DC to purchase'));
});

test('the cable report copes with an empty solution', () => {
  setLang('el');
  const bytes = cableReportXlsx({ inverters: [], dc: [], ac: [] }, {});
  const files = unzip(bytes);
  for (const [name, xml] of files) assertWellFormed(xml, name);
});
