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

// The cable report itself is tested on the worked example in layout-cable-quantities.test.mjs.
test('the cable report copes with an empty solution', () => {
  setLang('el');
  const bytes = cableReportXlsx({ inverters: [], dc: [], ac: [] }, {});
  const files = unzip(bytes);
  for (const [name, xml] of files) assertWellFormed(xml, name);
  assert.deepEqual(cableReportWorkbook({ inverters: [], dc: [], ac: [] }).sheets.map(({ name }) => name),
    ['Σύνοψη', 'Strings DC', 'Λίστα καλωδίων', 'Inverters & AC', 'Χαντάκια', 'Παραδοχές']);
});
