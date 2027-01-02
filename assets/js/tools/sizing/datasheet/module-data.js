import { fold } from './page-cells.js?v=__BUILD__';
import { toNumber } from './numbers.js?v=__BUILD__';

const WORDS = {
  temp: /temp|θερμ|\btc\b|\btk\b|koeff|coef/,
  voc: /\bv ?_?oc\b|\bv ?_?c[ao]\b|\bu ?_?oc\b|open[ -]?circuit|leerlauf|ανοι[κχ]τ|κενου|circuito abierto|circuito aperto|a vuoto|circuit ouvert|circuito aberto/,
  isc: /\bi ?_?sc\b|\bi ?_?cc\b|short[ -]?circuit|kurzschluss|βραχυκυκλ|cortocircuito|corto circuito|court[ -]?circuit|curto/,
  volt: /volt|tension|spannung|ταση|\bv ?_?mpp?\b|\bu ?_?mpp?\b|\bv ?_?pm(ax)?\b/,
  amp: /curr?ent|strom\b|corr?ient|corrente|courant|ρευμα|εντασ|\bi ?_?mpp?\b|\bi ?_?pm(ax)?\b/,
  power: /power|leistung|ισχυ|potenza|potencia|puissance|\bp ?_?max\b|\bp ?_?mpp?\b|watt|\bp ?_?nom\b/,
};
const NOT_POWER = /toler|factor|warrant|gain|degrad|output range|sort|selec|density|εγγυ|ανοχ|temp|bifacial|coeff|ratio|consum|linear|garant|per m|generat|increase|range/;
const RANGES = { p: [30, 1000], voc: [8, 400], vmp: [6, 350], isc: [0.5, 30], imp: [0.4, 30] };
const STC = /\bstc\d?\b|standard test|1[., ]?000 ?w ?\/? ?m|κανονικεσ συνθηκεσ|standard conditions/;
const NOCT = /\bnm?ot\d?\b|\bnoct\d?\b|\b800 ?w ?\/? ?m|nominal (module )?operating|low irrad|200 ?w ?\/? ?m/;
const GAIN = /bifacial.{0,14}(elec|param|power|output|gain|charact|nameplate|stc)|\bgain\b|\brear\b|\bbnpi\b|\bbstc\b|\bbsi\b|backside|back side|equivalent|ενισχυσ|οπισθ|πισω|integrated power|\balbedo\b|135 ?w ?\/? ?m|ruckseit|posterior/;

function quantity(text) {
  if (WORDS.temp.test(text) || /effic|αποδοσ|system volt|συστηματοσ|fuse|ασφαλ/.test(text)) return null;
  if (WORDS.voc.test(text)) return 'voc';
  if (WORDS.isc.test(text)) return 'isc';
  if (/\bvm(pp?|ax)?\b|\bv ?_?mpp?\b|\bu ?_?mpp?\b|\bvpm(ax)?\b|\bump\b/.test(text)) return 'vmp';
  if (/\bi ?_?mpp?\b|\bipm(ax)?\b|\bim\b/.test(text)) return 'imp';
  const at = /^(voltage|current) at p/.exec(text);
  if (at) return at[1] === 'voltage' ? 'vmp' : 'imp';
  const most = /max|mpp|rated|nominal|ονομαστ|μεγ|operating|peak|αιχμ|nenn|nom|working|picco|pico|optimum|λειτουργ/.test(text);
  if (most && /volt|tension|spannung|ταση/.test(text)) return 'vmp';
  if (most && /current|strom|corr?ient|corrente|courant|ρευμα|εντασ/.test(text)) return 'imp';
  if (WORDS.power.test(text) && !NOT_POWER.test(text)) return 'p';
  if (/^(nominal|rated|peak|max\S*) output( ?[([]?wp?[)\]]?)?$/.test(text)) return 'p';
  return null;
}

const NUMERIC = /^(?:[(~≈]|[AVW](?=\d+[.,]\d))?([+-]?\d{1,4}(?:[.,]\d{1,3})?)(?:\/[+-]?\d.*)?\)?(w[pc]?|v|a|vdc)?[*,;)]*$/i;
const UNIT = /^[\s()[\]/|:*'".,%~±+\-\d¹²³#]*(w[pc]?|watts?|v|a|vdc|adc|dc|°c|k|m2|stc|noct|nmot)?[\s()[\]/|:*.,%]*$/i;

function rowsOf(view) {
  const found = [];
  for (const row of view.rows) {
    for (let index = 0; index < row.cells.length; index++) {
      const cell = row.cells[index];
      const split = labelAndRest(cell);
      if (!split) continue;
      const q = quantity(fold(split.label));
      if (!q) continue;
      let values = valuesAfter(q, split.rest, row.cells.slice(index + 1));
      if (!values.length) {
        const beside = view.rows.filter((r) => r !== row && Math.abs(r.y - row.y) < 0.95 * cell.size)
          .sort((a, b) => Math.abs(a.y - row.y) - Math.abs(b.y - row.y));
        for (const other of beside) {
          if (other.cells.some((c) => c.x0 < cell.x1 && c.x1 > cell.x0 && quantity(fold(c.text)))) continue;
          values = valuesAfter(q, [], other.cells.filter((c) => c.x0 > cell.x0 + 10));
          if (values.length) break;
        }
      }
      if (values.length) found.push({ q, y: row.y, x: cell.x0, size: cell.size, values, label: split.label, row });
    }
  }
  return found;
}

function valuesAfter(q, rest, cells) {
  const values = [];
  for (const word of [...rest, ...cells.flatMap((c) => [{ stop: c }, ...c.words])]) {
    if (word.stop) {
      const other = quantity(fold(word.stop.text));
      if (other && other !== q) break;
      continue;
    }
    const match = NUMERIC.exec(word.text);
    if (match) {
      const value = Math.abs(toNumber(match[1]));
      if (value >= RANGES[q][0] && value <= RANGES[q][1]) values.push({ v: value, x: (word.x0 + word.x1) / 2, w: word.x1 - word.x0 });
    } else if (values.length && !UNIT.test(word.text)) break;
  }
  return values;
}

function labelAndRest(cell) {
  const { words } = cell;
  if (!/\p{L}/u.test(words[0].text) && !/\p{L}{2}/u.test(cell.text)) return null;
  let cut = words.length;
  while (cut > 0 && (NUMERIC.test(words[cut - 1].text) || UNIT.test(words[cut - 1].text))) cut--;
  while (cut < words.length && !NUMERIC.test(words[cut].text)) cut++;
  const label = words.slice(0, cut).map((w) => w.text).join(' ');
  return label ? { label, rest: words.slice(cut) } : null;
}

function headingOver(view, y, x0, x1) {
  let text = '';
  for (const row of view.rows) {
    if (row.y >= y - 1 || row.y < y - 160) continue;
    if (/(nm?ot|noct|operating).{0,40}\b4\d(\.\d)? ?[([]?(±|\+|°)/.test(fold(row.text)) && !/800|stc|w ?\/ ?m/.test(fold(row.text))) continue;
    for (const cell of row.cells) if (cell.x1 >= x0 - 20 && cell.x0 <= x1) text = `${text}\n${fold(cell.text)}`;
  }
  return text;
}

function lastKind(text) {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const kinds = [[GAIN, 'gain'], [NOCT, 'noct'], [STC, 'stc']].filter(([re]) => re.test(line));
    if (kinds.length === 1) return kinds[0][1];
    if (kinds.length > 1 && kinds.some(([, k]) => k === 'gain')) return 'gain';
  }
  return null;
}

function kindAbove(view, y, x, labelX) {
  const near = [];
  for (const row of view.rows) {
    if (row.y >= y - 1 || row.y < y - 60) continue;
    for (const cell of row.cells) {
      const middle = (cell.x0 + cell.x1) / 2;
      if (cell.x0 > labelX + 20 && Math.abs(middle - x) < Math.max(14, (cell.x1 - cell.x0) / 2)) near.push([row.y, fold(cell.text)]);
    }
  }
  if (near.some(([, t]) => /^(back|rear|ruckseite|πισω)( side)?$/.test(t))) return 'gain';
  return lastKind(near.sort((a, b) => a[0] - b[0]).map(([, t]) => t).join('\n'));
}

function columnsOfView(view) {
  const rows = rowsOf(view);
  const columns = [];
  for (const power of rows.filter((r) => r.q === 'p')) {
    const mates = {};
    for (const q of ['voc', 'vmp', 'isc', 'imp']) {
      mates[q] = rows.filter((r) => r.q === q && (Math.abs(r.x - power.x) < 60 || (r.x > power.x && r.x < power.values[0].x - 10)) && Math.abs(r.y - power.y) < Math.max(130, 17 * power.size))
        .sort((a, b) => Math.abs(a.y - power.y) - Math.abs(b.y - power.y) || b.y - a.y);
    }
    const section = lastKind(headingOver(view, power.y, power.x, power.values.at(-1).x));
    for (const [index, { v: p, x }] of power.values.entries()) {
      const pick = (q) => {
        const options = mates[q].map((row) => ({ row, hit: at(row, x, index, power.values.length) })).filter((o) => o.hit != null);
        return options.slice(0, 3);
      };
      const choices = { voc: pick('voc'), vmp: pick('vmp'), isc: pick('isc'), imp: pick('imp') };
      if (!choices.voc.length || !choices.vmp.length) continue;
      let best = null;
      for (const vmp of choices.vmp) {
        for (const imp of choices.imp.length ? choices.imp : [null]) {
          for (const voc of choices.voc) {
            const miss = imp ? Math.abs(vmp.hit * imp.hit - p) / p : 0.02;
            const ratio = vmp.hit / voc.hit;
            if (ratio < 0.62 || ratio > (imp && miss < 0.02 ? 0.97 : 0.93)) continue;
            const far = Math.abs(vmp.row.y - power.y) + Math.abs(voc.row.y - power.y) + (imp ? Math.abs(imp.row.y - power.y) : 0);
            const score = (miss < 0.02 ? 0 : 1000 * miss) + far / 100;
            if (!best || score < best.score) best = { score, miss, voc: voc.hit, vmp: vmp.hit, imp: imp?.hit ?? null };
          }
        }
      }
      if (!best) continue;
      columns.push({
        p, x, index, y: power.y, page: view.page, view, voc: best.voc, vmp: best.vmp, imp: best.imp, sure: best.imp != null && best.miss < 0.02, exact: best.imp != null && best.miss < 0.003,
        kind: kindAbove(view, power.y, x, power.x) ?? section, label: power.label, row: power, count: power.values.length,
      });
    }
  }
  return columns;
}

function at(row, x, index, count) {
  if (row.values.length === count) return row.values[index].v;
  let best = null;
  for (const value of row.values) {
    const away = Math.abs(value.x - x);
    if (!best || away < best.away) best = { away, v: value.v, w: value.w };
  }
  return best && best.away < Math.max(12, best.w) ? best.v : row.values.length === 1 && count > 1 ? null : null;
}

function headGroups(block) {
  const heads = [];
  for (const cell of block.flatMap((r) => r.cells)) {
    for (const part of splitHeads(cell)) {
      const q = quantity(fold(part.text));
      const x = (part.x0 + part.x1) / 2;
      if (q && !heads.some((h) => h.q === q && Math.abs(h.x - x) < 8)) heads.push({ q, x, half: (part.x1 - part.x0) / 2, x0: part.x0, x1: part.x1 });
    }
  }
  heads.sort((m, n) => m.x - n.x);
  const groups = [[]];
  for (const head of heads) {
    if (groups.at(-1).some((h) => h.q === head.q)) groups.push([]);
    groups.at(-1).push(head);
  }
  return groups.filter((g) => ['p', 'voc', 'vmp'].every((q) => g.some((h) => h.q === q)));
}

function splitHeads(cell) {
  const words = cell.words.filter((w) => /\p{L}/u.test(w.text));
  return words.length > 1 && words.every((w) => quantity(fold(w.text))) ? words : [cell];
}

function transposed(view) {
  const columns = [];
  const used = new Set();
  for (const [index, row] of view.rows.entries()) {
    if (row.cells.every((cell) => splitHeads(cell).every((part) => !quantity(fold(part.text))))) continue;
    const size = row.cells[0]?.size ?? 8;
    const block = view.rows.slice(index, index + 4).filter((r) => r.y - row.y < 3.2 * size);
    const marks = view.rows.slice(index, index + 4).filter((r) => r.y - row.y < 5 * size).flatMap((r) => r.cells).filter((c) => /^(stc|nm?ot|noct)\d?$/.test(fold(c.text))).map((c) => ({ stc: /^stc/.test(fold(c.text)), x: (c.x0 + c.x1) / 2 }));
    const mixed = marks.filter((m) => m.stc).length >= 3 && marks.some((m) => !m.stc);
    for (const found of headGroups(block)) {
      const heads = mixed ? found.map((h) => {
        const x = marks.filter((m) => m.stc).reduce((a, m) => (Math.abs(m.x - h.x) < Math.abs(a - h.x) ? m.x : a), Infinity);
        return { ...h, x, half: 8 };
      }) : found;
      const left = Math.min(...heads.map((h) => h.x0)), right = Math.max(...heads.map((h) => h.x1));
      const kind = mixed ? 'stc' : lastKind(headingOver(view, row.y + 1, left, right));
      for (const line of view.rows.slice(index + 1)) {
        if (line.y > row.y + 400) break;
        const key = `${line.y}:${Math.round(left)}`;
        if (used.has(key)) continue;
        const numbers = line.words.map((w) => ({ m: NUMERIC.exec(w.text), x: (w.x0 + w.x1) / 2 })).filter(({ m }) => m)
          .map(({ m, x }) => ({ v: Math.abs(toNumber(m[1])), x }));
        if (numbers.length < 3) continue;
        const value = {};
        for (const head of heads) {
          const low = head.q === 'p' ? 10 : RANGES[head.q][0];
          const close = numbers.filter(({ v, x }) => Math.abs(x - head.x) < (mixed ? 11 : Math.max(16, head.half)) && v >= low && v <= RANGES[head.q][1])
            .sort((m, n) => Math.abs(m.x - head.x) - Math.abs(n.x - head.x))[0];
          if (close) value[head.q] = close.v;
        }
        const { p, voc, vmp, imp } = value;
        if (!p || !voc || !vmp || vmp / voc < 0.62 || vmp / voc > 0.93) continue;
        if (imp == null || Math.abs(vmp * imp - p) / p > 0.025) continue;
        used.add(key);
        const before = line.cells.filter((c) => c.x1 <= left + 12);
        const gain = before.some((c) => /^\+? ?\d{1,2} ?%$/.test(c.text));
        const name = gain ? null : before.find((c) => /\p{L}/u.test(c.text) && /\d/.test(c.text) && c.text.length > 4)?.text;
        columns.push({ p, voc, vmp, imp, sure: true, exact: Math.abs(vmp * imp - p) / p < 0.003, name, x: 0, y: line.y, page: view.page, view, label: 'table', kind: gain ? 'gain' : kind, row: { y: row.y, x: left }, count: 1 });
      }
    }
  }
  return columns;
}

const TOKEN = /(?=[\p{L}\d./()+|-]*\d)(?=[\p{L}\d./()+|-]*\p{L})[\p{L}\d][\p{L}\d./()+|-]{2,}/gu;

function namedPowers(views) {
  const powers = new Map();
  const add = (value, weight) => powers.set(value, Math.max(powers.get(value) ?? 0, weight));
  for (const { rows } of views) {
    for (const { text } of rows) {
      for (const [token] of text.matchAll(TOKEN)) for (const [n] of token.matchAll(/(?<!\d)[1-9]\d{1,2}(?!\d)/g)) if (token.length > 5) add(Number(n), 2);
      for (const [, a, b] of text.matchAll(/(?<!\d)([1-9]\d{1,2}) ?(?:w|wp)? ?(?:~|-|to|εωσ|έως|\/) ?([1-9]\d{1,2}) ?(?:w|wp|watt|m)\b/gi)) {
        if (Number(b) - Number(a) > 0 && Number(b) - Number(a) <= 80) for (let p = Number(a); p <= Number(b); p += 1) add(p, 2);
      }
      for (const [, a] of text.matchAll(/(?<!\d)([1-9]\d{1,2}) ?(?:w|wp|watt)\b(?! ?\/)/gi)) add(Number(a), 1);
    }
  }
  return powers;
}

function pickStc(columns, views) {
  const named = namedPowers(views);
  const score = (c) => {
    const halves = columns.filter((d) => d !== c && d.page === c.page && Math.abs(d.voc / c.voc - 0.945) < 0.035);
    let s = 0;
    if (c.kind === 'stc') s += 5;
    if (c.kind === 'noct') s -= 7;
    if (c.kind === 'gain') s -= 6;
    if (GAIN.test(fold(c.label))) s -= 5;
    if (c.p % 5 === 0) s += 2;
    if (!Number.isInteger(c.p)) s -= 2;
    s += 2 * (named.get(c.p) ?? 0);
    if (halves.some((d) => d.p / c.p > 0.71 && d.p / c.p < 0.8)) s += 3;
    if (columns.some((d) => d !== c && c.p / d.p > 0.71 && c.p / d.p < 0.8 && Math.abs(c.voc / d.voc - 0.945) < 0.035)) s -= 4;
    if (columns.some((d) => d !== c && d.page === c.page && d.row === c.row && Math.abs(d.voc - c.voc) / c.voc < 0.005 && c.p / d.p > 0.6 && c.p / d.p < 0.97)) s -= 9;
    if (c.sure && columns.some((d) => d !== c && d.sure && d.page === c.page && d.voc === c.voc && d.vmp === c.vmp && c.p / d.p > 1.03 && c.p / d.p < 1.4)) s -= 7;
    if (c.sure) s += 3;
    return s;
  };
  for (const c of columns) c.score = score(c);
  const groups = new Map();
  for (const c of columns) {
    const key = `${c.view.page}:${c.view.turn}:${c.row.y}:${c.row.x ?? 0}:${c.kind}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const ranked = [...groups.values()].map((list) => ({ list, score: list.reduce((s, c) => s + c.score, 0) / list.length }));
  const top = Math.max(...ranked.map((g) => g.score));
  const chosen = ranked.filter((g) => g.score >= Math.max(3, top - 5)).flatMap((g) => g.list);
  const result = [];
  for (const c of chosen.sort((a, b) => b.score - a.score || a.page - b.page || a.y - b.y)) {
    const same = result.find((r) => r.p === c.p && (Math.abs(r.voc - c.voc) / c.voc < 0.004 || r.score > c.score + 1 || (r.sure && !c.sure)));
    if (!same) result.push(c);
  }
  if (result.every((c) => c.kind === 'gain' || c.kind === 'noct') && !result.every((c) => c.kind === 'noct' && c.sure && c.p % 5 === 0 && named.get(c.p))) return [];
  return result.sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
}

const PER_DEGREE = /(%|m?v|m?a|w|mw)? ?[/·.]? ?(?:°|º|o|˚)? ?[ck]\b/;

function coefficients(views) {
  const found = { voc: [], p: [], vmp: [] };
  for (const view of views) {
    let section = -1000;
    for (const [index, row] of view.rows.entries()) {
      for (let i = 0; i < row.cells.length; i++) {
        const cell = row.cells[i];
        const text = fold(cell.text);
        if (/temp|θερμ/.test(text) && (/coef|koef|συντελ|ratings|characteristics|χαρακτ|valori|werte/.test(text) || (!/\d/.test(text) && text.length < 70 && !/operat|range|nominal|noct|nmot|λειτουργ|betrieb|ambient/.test(text)))) section = row.y;
        const inside = row.y - section < 90;
        const triple = /\[?([upvi])\w*\]? ?[|/,] ?\[?([upvi])\w*\]? ?[|/,] ?\[?([upvi])\w*\]?/.exec(text);
        if (triple && /temp|θερμ/.test(text)) {
          const list = row.cells.slice(i + 1).flatMap((c) => c.text.split('|')).map((t) => coefficientValue(t, text, 'p') ?? null);
          triple.slice(1, 4).forEach((letter, k) => {
            const kind = { p: 'p', u: 'voc', v: 'voc' }[letter];
            if (kind && list[k]) found[kind].push({ ...list[k], page: view.page, text: cell.text, strong: true });
          });
          continue;
        }
        const q = coefficientOf(text, inside);
        if (!q) continue;
        const named = /temp|θερμ|\btc|\btk/.test(text);
        const own = named || /%|β|γ|δ/.test(text) || inside;
        if (!own) continue;
        const near = [cell, ...row.cells.slice(i + 1, i + 4)];
        const below = view.rows.slice(index + 1, index + 2).filter((r) => r.y - row.y < cell.size * 0.9).flatMap((r) => r.cells.filter((c) => c.x0 > cell.x1 - 5));
        const above = view.rows.slice(Math.max(0, index - 1), index).filter((r) => row.y - r.y < cell.size * 0.9).flatMap((r) => r.cells.filter((c) => c.x0 > cell.x1 - 5));
        const measure = row.cells.slice(i + 1).find((c) => /^%? ?\/? ?(°|º|o)? ?[ck]$|^m?v ?\/ ?(°|º|o)? ?[ck]$/.test(fold(c.text)));
        const wide = measure ? `${text} ${fold(measure.text)}` : text;
        for (const source of [...near, ...below, ...above]) {
          if (source !== cell && coefficientOf(fold(source.text), inside) && coefficientOf(fold(source.text), inside) !== q) break;
          const hit = coefficientValue(source.text, wide, q, named || Boolean(measure && inside));
          if (!hit) continue;
          const each = hit.unit === 'v' ? near.slice(1).concat(row.cells.slice(i + 4)).map((c) => coefficientValue(c.text, wide, q, true)?.value).filter((v) => v != null) : [];
          found[q].push({ ...hit, each, page: view.page, text: `${cell.text} ${source === cell ? '' : source.text}`.trim(), strong: named || inside });
          break;
        }
      }
    }
  }
  return found;
}

function coefficientOf(text, inside) {
  if (/system|toler|\befficien|fuse/.test(text)) return null;
  if (WORDS.voc.test(text) || /(?<!\p{L})β(?!\p{L})|\(voc\)/u.test(text)) return 'voc';
  if (WORDS.isc.test(text) || /(?<!\p{L})α(?!\p{L})/u.test(text)) return null;
  if (/\bv ?_?mpp?\b|\bu ?_?mpp?\b|\bvpm\b/.test(text)) return 'vmp';
  if (/temp/.test(text) && /volt|spannung|tension|ταση/.test(text) && !/mpp|max/.test(text)) return 'voc';
  if (inside && /^\[?[vu]\]?$/.test(text)) return 'voc';
  if (inside && /^\[?p\]?$/.test(text)) return 'p';
  if (/\bmpp\b|\bp ?_?max\b|\bp ?_?mpp?\b|(?<!\p{L})γ(?!\p{L})|\bpm\b|power|leistung|ισχυ|potenza|potencia|puissance/u.test(text)) return 'p';
  return null;
}

function coefficientValue(text, label, q, named = true) {
  const source = fold(text).replace(/\((\d+(?:[.,]\d+)?) ?[±£+](?:\/-)? ?\d+(?:[.,]\d+)?\)/g, '$1');
  for (const match of source.matchAll(/([+-]?) ?(\d{1,3}(?:[.,]\d{1,4})?|[.,]\d{1,4})/g)) {
    const value = Math.abs(toNumber(match[2]));
    const after = source.slice(match.index + match[0].length, match.index + match[0].length + 12);
    const unit = PER_DEGREE.exec(after)?.[1] ?? (/%/.test(after) ? '%' : /^ ?mv/.test(after) ? 'mv' : null) ?? (/mv/.test(label) ? 'mv' : /%/.test(label) ? '%' : /\bv ?\/ ?(°|o)?[ck]/.test(label) ? 'v' : null);
    if (match[1] === '+' && q !== 'p') continue;
    if (/^ ?[x*·] ?10/.test(after) && q !== 'p' && /v ?\/ ?(°|o)? ?[ck]/.test(`${source} ${label}`)) return { value: -value, unit: 'x' };
    if (!named && !/^ ?%? ?[/·.]? ?(?:°|º|o|˚)? ?[ck]\b/.test(after) && !/°|\/ ?k/.test(label)) continue;
    if ((unit === '%' || unit === null) && value >= 0.1 && value <= 0.6) return { value: -value, unit: '%' };
    if (unit === null && value >= 0.001 && value <= 0.006) return { value: -Number((value * 100).toFixed(4)), unit: '%' };
    if (unit === 'mv' && value >= 20 && value <= 900 && q !== 'p') return { value: -value / 1000, unit: 'v' };
    if (unit === 'v' && value >= 0.02 && value <= 0.9 && q !== 'p') return { value: -value, unit: 'v' };
  }
  return null;
}

function bestCoefficient(list, page) {
  const counts = new Map();
  for (const hit of list) {
    const key = `${hit.unit}${hit.value}`;
    const entry = counts.get(key) ?? { ...hit, votes: 0 };
    entry.votes += (hit.unit === '%' ? 3 : 1) + (hit.strong ? 2 : 0) + (hit.page === page ? 2 : 0);
    counts.set(key, entry);
  }
  return [...counts.values()].sort((a, b) => b.votes - a.votes)[0] ?? null;
}

function modelName(column, views) {
  if (column.name) return column.name;
  const p = String(column.p);
  const { view, x, y } = column;
  const own = new RegExp(`(?<!\\d)${p}(?!\\d)`);
  const heads = [];
  for (const row of view.rows) {
    if (row.y >= y || row.y < y - 70) continue;
    for (const cell of row.cells) {
      const middle = (cell.x0 + cell.x1) / 2;
      if (Math.abs(middle - x) < Math.max(10, (cell.x1 - cell.x0) / 2) && /\p{L}/u.test(cell.text) && /\d/.test(cell.text) && !/w ?\/ ?m|°|stc|noct|nmot|mm\b/i.test(cell.text)) heads.push({ text: cell.text, y: row.y, x0: cell.x0 });
    }
  }
  const direct = heads.findLast(({ text }) => own.test(text) && text.length > 5);
  if (direct) {
    const under = heads.find((h) => h !== direct && h.y > direct.y && h.y - direct.y < 12 && !own.test(h.text));
    return under && direct.text.length < 10 ? `${direct.text}${/-$/.test(direct.text) ? '' : ' '}${under.text}` : direct.text;
  }
  const tokens = views.flatMap((v) => v.rows.flatMap((r) => [...r.text.matchAll(TOKEN)].map(([t]) => t))).filter((t) => t.length > 6 && !/^(iec|iso|en|ip|ul)\d*/i.test(t) && !/\d\/\d*m|www|@/i.test(t));
  const exact = tokens.find((t) => own.test(t) && /[a-z]{2}/i.test(t));
  if (exact) return exact;
  const ranged = tokens.find((t) => /\d{3}[-~/]\d{3}/.test(t) && /[a-z]{2}/i.test(t));
  if (ranged) return ranged.replace(/\d{3}[-~/]\d{3}/, p);
  return '';
}

export { rowsOf, columnsOfView, transposed, pickStc };

export function readModules(views) {
  const columns = views.flatMap((view) => [...columnsOfView(view), ...transposed(view)]);
  if (!columns.length) return [];
  const picked = pickStc(columns, views);
  const temps = coefficients(views);
  return picked.map((c) => {
    const percent = (list, volts) => {
      const hit = bestCoefficient(list, c.page);
      if (!hit) return null;
      const own = hit.each?.length > 1 && hit.each.length === c.count ? hit.each[c.index] : hit.value;
      const scaled = hit.unit === 'x' ? [1, 10, 100, 1000].map((n) => own / n).find((v) => -v / volts > 0.0015 && -v / volts < 0.006) ?? 0 : own;
      const value = hit.unit === '%' ? hit.value : Math.round((scaled / volts) * 100000) / 1000;
      return value <= -0.1 && value >= -0.6 ? { value, page: hit.page, text: hit.text } : null;
    };
    const source = { page: c.page };
    return {
      name: modelName(c, views), power: c.p, sure: c.sure, exact: Boolean(c.exact), page: c.page,
      values: {
        C7: { value: Math.round(c.p * 1000) / 1e6, ...source }, C8: { value: c.voc, ...source }, C9: { value: c.vmp, ...source },
        C13: percent(temps.voc, c.voc), C14: percent(temps.vmp, c.vmp), pmax: percent(temps.p, c.voc),
      },
    };
  });
}
