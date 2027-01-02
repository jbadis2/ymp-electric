import { fold } from './page-cells.js?v=__BUILD__';
import { bestSplit, numbersIn, toNumber } from './numbers.js?v=__BUILD__';

const VOLT = /volt|\b[uv] ?_?mpp?\S*(min|max)|\b[uv]_?dc|spannung|spanning|tension|tensao|ταση|\bvdc\b|napiec/;
const CURRENT = /curr?ent|strom\b|stromst|corr?i?ent|intensidad|intensite|courant|ρευμα|εντασ|stroom|\bamp|\bi_?(dc|sc|ac)/;
const POWER = /power|leistung|ισχυ|potenza|potencia|puissance|vermogen|\bpac\b|\bp ?ac\b/;
const START = /start|initial|feed-? ?in volt|αρχικη|εκκινησ|εναρξ|einschalt|ενεργοποιησ|anlauf|avvi[oa]|attivazione|arranque|inicio|demarrage|wake|activation/;
const BATTERY = /batt|μπαταρ|συσσωρ|charg|φορτισ|akku|back-? ?up|\beps\b|off-? ?grid|stand-? ?alone|εφεδρ|αυτονομ|\bups\b|ersatz|notstrom|\bess\b|\bbat\b|isolated|generator input|\bgen\b/;
const AC_SIDE = /output|\bac\b|εξοδ|grid|δικτυ|ausgang|uscita|sortie|salida|\brete\b|\bnetz|\bred\b|uitgang/;
const DC_SIDE = /\bdc\b|\bpv\b|input|εισοδ|eingang|ingress|entr|ingang|φ\/?β|φωτοβ|open|\bvoc\b|solar|array|udc|vdc|\bcc\b|string|absol/;
const MANY = /(?<!\p{L})αρ\.|^n\. |\bcantidad|numb|\bno\b|\bno\.|n°|nº|\bqty|quant|πληθ|αριθμ|anzahl|numero|nombre|aantal|count|max|μεγ|independ|#/u;
const PER_TRACKER = /(?<!\p{L})(per|pro|fur|ανα|par|por|each|je|for|a|για|by|κατα|σε|of each) (\S+ ){0,3}?\S*(mpp|tracker|ιχνηλατ|ανιχνευτ|inseguit|seguidor)/u;
const LINES = /string|\bcadenas?\b|\bseries? (fv|pv)|input|connect|στοιχειοσειρ|σειρ|συστοιχι|εισοδ|eingang|eingange|anschl|entr|ingress|aansluit|\bsets?\b|pairs|inseguitor|συνδεσ|terminal/;

export function classify(raw) {
  const text = fold(raw).replace(/(\w)- (\w)/g, '$1$2');
  if (text.length < 3 || text.length > 130) return null;
  const battery = BATTERY.test(text);
  const volt = VOLT.test(text);
  if (volt && !battery && !CURRENT.test(text)) {
    if (START.test(text) && !/not start|until|standby/.test(text)) return { q: 'start', score: /min|feed|εγχυσ|dc|input|εισοδ/.test(text) ? 6 : 5 };
    if (/mpp/.test(text) && /range|ευροσ|περιοχ|bereich|interval|gamma|plage|rango|bereik|window|operat|λειτουργ|\bmin\b.*\bmax\b/.test(text)) {
      return { q: 'range', score: /full|rated|nominal|ονομαστ|πληρ|voll|nenn|bemess|nominale|max\. ?power|@|mpp at|load|pacr|parallel|παραλληλ|unbalanc/.test(text) ? 2 : 6 };
    }
    if (/^\(?u_?dc ?min ?- ?u_?dc ?max\)?$/.test(text)) return { q: 'max', score: 3 };
    if (/operat|λειτουργ|betrieb/.test(text) && /range|ευροσ|bereich/.test(text) && !AC_SIDE.test(text) && !/max|dc/.test(text)) return { q: 'range', score: 3 };
    if (/max|μεγ|massim|absol|hochst/.test(text) && !/mpp/.test(text) && !(AC_SIDE.test(text) && !/\bdc\b|\bpv\b|input|εισοδ|eingang/.test(text))) {
      return { q: 'max', score: (DC_SIDE.test(text) ? 6 : 3) + (/absol/.test(text) ? 1 : 0) - (/system|συστημ/.test(text) ? 1 : 0) - (/range|ευροσ|bereich|intervall|plage|rango|work|operat|λειτουργ/.test(text) ? 3 : 0) };
    }
    if (/(dc|pv|input|εισοδ|eingang|ingress).*(range|ευροσ|bereich|interval|plage|rango)|(range|ευροσ|intervallo|plage|rango).*(dc|pv|input|εισοδ|ingress|entr)/.test(text) && !AC_SIDE.test(text.replace(/\bdc\b/g, '')) && !/mpp/.test(text)) return { q: 'span', score: /full|load|rated|nominal/.test(text) ? 1 : 4 };
    if (/rated|nominal|ονομαστ|nenn/.test(text) && DC_SIDE.test(text) && !AC_SIDE.test(text.replace(/\bdc\b/g, ''))) return { q: 'span', score: 2 };
    return null;
  }
  if (CURRENT.test(text) && !volt && !battery && /mpp|tracker|ιχνηλατ|ανιχνευτ/.test(text) && !/\/ ?(for|fur|per|ανα|pro|je|por|par) |short|βραχυκ|kurzschl|cortocirc|court-?circ|\bisc|string|στρινγκ|αριθμ|numb|εξοδ|output/.test(text)) return { q: 'amps', score: 3 };
  if (volt || CURRENT.test(text)) return null;
  if (/mpp|tracker|ιχνηλατ|inseguit/.test(text) && !/^(per|pro|ανα|for|each|je|par|por|configuration) |\b[ip]_?mpp/.test(text) && !/range|ευροσ|bereich|\b[uv] ?_?mpp/.test(text) && !POWER.test(text) && !/effic|αποδοσ|wirkungs|rendiment|accuracy|combin/.test(text)) {
    if (PER_TRACKER.test(text) && LINES.test(text.replace(/mpp\S*( |-)?(input|eingang|εισοδ)\S*/, ''))) return { q: 'strings', score: 6 };
    if (/string|στοιχειοσειρ/.test(text) && /\/ ?mpp|strings? mpp|mppt? ?(tracker)? ?strings/.test(text)) return { q: 'strings', score: 4 };
    if (MANY.test(text) || /^(independent )?mpp[ -]?(t|trackers?|tracking)?s?( \(.*\))?$/.test(text)) return { q: 'mppt', score: MANY.test(text) ? 6 : 3 };
    return null;
  }
  if (!battery && MANY.test(text) && !POWER.test(text) && /\bdc\b|\bpv\b|φ\/?β|input|string|εισοδ|eingang|στοιχειοσειρ|ingress|entr/.test(text) && LINES.test(text) && !/μεγεθ|dimens|monitor|phase|φασ|fuse|size|cable|type|section|diam|digital|relay|signal|fault|altitud|υψομετρ|humid|υγρασ|effic|rendiment|αποδοσ|protec|προστασ/.test(text)) return { q: 'inputs', score: 4 };
  if ((POWER.test(text) || /^(rated|nominal) ((ac )?output( \(ac\))?|ac)$/.test(text)) && !/factor|συντελεστ|faktor|fattore|facteur|consum|καταναλ|night|standby|reactive|αεργ|blind|effic|density|supply|sortie max|limit|derat|harmon|thd|current|per phase|phase power|τροφοδοσ|peak|quality|range|module|generator|γεννητρ|short|inductive|(?<!m)pv|(?<!a)\bdc\b|input|εισοδ|eingang|ingress|entree|heat|loss|toler/.test(text)) {
    const nominal = /rated|nominal|ονομαστ|nenn|bemess|nomin|assign|pac,? ?r|pnom/.test(text);
    const ac = AC_SIDE.test(text) || /active|ενεργ|wirkleist|attiva|pac/.test(text);
    const apparent = /apparent|φαινομ|schein|apparente|kva/.test(text);
    const most = /max|μεγ|massim/.test(text);
    if (!nominal && !most && !ac) return null;
    return { q: 'kw', score: (nominal ? 8 : 0) + (ac ? 3 : 0) - (apparent ? 3 : 0) - (most ? 3 : 0) - (battery ? 9 : 0) };
  }
  return null;
}

const VALUE_START = /^[<>≤≥~±≈@(]?\d/;
const UNIT_ONLY = /^[[(]?(v|vdc|vd\.?c\.?|w|kw|va|kva|a|adc|%|vac|hz|kg|mm|wp|kwp|v dc|pcs|pc|st\.?)[\])]?$/i;
const MODEL = /^(?=.*\d)(?=.*[A-ZΑ-Ω])/;

function valueLike(text) {
  const t = text.trim();
  return /^[<>≤≥~±≈]?\s*\d[\d.,\s]*\s*(k?w|k?va|kvar|v|vdc|vac|a|adc|aac|hz|%|kg|mm|°c|m|db(\(a\))?|kwp|wp|khz|w\/|v\/|a\/|min|ma|°|x|h|s|μ|hours?|years?|-|~|\.\.\.|…|\/|to|bis|\()/i.test(t) && !/^\d+[.,]?\d*[a-z]{2,}-|^\d+k-/i.test(t) || /^[\d.,\s/+~-]+$/.test(t) || /\b(ip ?\d\d|iec|en ?\d{4}|rs ?-?485|wlan|ethernet|type|typ|class|mc4|hz|vac|°c|rj45|4g|usb|vde|iso|3w|3p|n ?\+ ?pe|led)\b/i.test(t);
}

function looksModel(text) {
  const t = text.trim();
  return t.length >= 3 && t.length <= 60 && MODEL.test(t) && !valueLike(t) && !classify(t) && !/[:;?≤≥<>[\]]|\([+-]\)|www\.|\.com|[.,]$/i.test(t)
    && !/%|^\(?\d+ ?V ?[-~] ?\d+ ?V\)?$/.test(t) && !/^\d+ ?[x*] ?\d/i.test(t) && /[A-Za-zΑ-Ω]{1,}[\w .()/-]*\d|\d[\w.]*[-_ ]?[A-Z]{1,}/.test(t) && !/^(mppt?|pv|dc|ac|l|in|note|page|version|rev|stand|έκδοση|fig|inv|p|udc|t|s|q|bat|com|u) ?\d{0,2}[a-z]?[+-]?$/i.test(t);
}

function modelCells(cell) {
  const single = cell.words.length > 1 && cell.words.every((w) => w.text.length > 4 && /[A-Z]/.test(w.text) && /\d/.test(w.text) && /[-\d][A-Z\d-]/.test(w.text));
  if (single) return cell.words.map((w) => ({ text: w.text, x0: w.x0, x1: w.x1, y: cell.y, size: cell.size }));
  const groups = [];
  for (const word of cell.words) {
    if (word.text === cell.words[0].text) groups.push([]);
    groups.at(-1).push(word);
  }
  if (groups.length < 2 || !groups.every((g) => g.length === groups[0].length && g.length > 1 && /\d/.test(g[1].text))) return [cell];
  return groups.map((g) => ({ text: g.map((w) => w.text).join(' '), x0: g[0].x0, x1: g.at(-1).x1, y: cell.y, size: cell.size }));
}

const NAME_ROW = /^(models?|μοντελ[οα]|modell[oe]?|modelos?|modeles?|types?|typ)( no\.?)?$/;
const SHORT_NAME = /^\d{1,3}([.,]\d{1,2})? ?k?$/i;
const CLASS_ROW = /^(power (class|category|range)|κατηγορια ισχυοσ|leistungsklasse|classe di potenza|classe de puissance|clase de potencia)/;

function headerRows(view) {
  const found = [];
  for (const [index, row] of view.rows.entries()) {
    const classes = CLASS_ROW.test(fold(row.cells[0].text));
    const brief = NAME_ROW.test(fold(row.cells[0].text)) && row.cells.length > 2 && row.cells.slice(1).every((cell) => SHORT_NAME.test(cell.text));
    const models = brief ? row.cells.slice(1) : classes ? row.cells.slice(1).filter((cell) => /\d/.test(cell.text)) : row.cells.flatMap(modelCells).filter((cell) => looksModel(cell.text));
    const first = row.cells[0];
    const introduced = first && /^(type|typ|model|models|μοντελο|τυποσ|technical|τεχνικ|datasheet|data ?sheet|product|designation|modell|modello|parameters?|specif|items?|name|inverter model|dati tecnici|technische|gerate|input|εισοδοσ|dc input|eingang)/.test(fold(first.text));
    if (!models.length || (models.length < 2 && !introduced)) continue;
    const right = introduced && models.includes(first) ? models.slice(1) : models;
    if (!right.length) continue;
    const breaks = row.cells.filter((cell) => cell.x0 > right[0].x1 && cell.x1 < right.at(-1).x0 && /\p{L}{3}/u.test(cell.text) && !/\d/.test(cell.text) && cell.text.length > 5);
    const starts = [-Infinity, ...breaks.map((cell) => cell.x0 - 12), Infinity];
    for (let part = 0; part < starts.length - 1; part++) {
      const own = right.filter((cell) => cell.x0 > starts[part] && cell.x0 < starts[part + 1]);
      if (own.length) found.push({ row, index, y: row.y, cells: own, introduced, bare: classes, brief, from: starts[part], to: starts[part + 1] });
    }
  }
  return found;
}

function joinNames(view, header) {
  const names = header.cells.map((cell) => ({ text: cell.text, x: (cell.x0 + cell.x1) / 2, x0: cell.x0, x1: cell.x1 }));
  for (const step of [-1, 1]) {
    for (let away = 1; away <= 3; away++) {
      const row = view.rows[header.index + step * away];
      if (!row || Math.abs(row.y - header.y) > 2.2 * header.cells[0].size) break;
      const beside = row.cells.flatMap(modelCells).filter((cell) => cell.x1 > names[0].x0 - 5 && !valueLike(cell.text) && !classify(cell.text));
      if (beside.length !== names.length || !beside.every((cell, i) => Math.abs((cell.x0 + cell.x1) / 2 - names[i].x) < 15)) continue;
      beside.forEach((cell, i) => {
        const glue = (a, b) => (/-$/.test(a) || /^-/.test(b) ? `${a}${b}` : `${a} ${b}`);
        names[i].text = step < 0 ? glue(cell.text, names[i].text) : glue(names[i].text, cell.text);
      });
      break;
    }
  }
  return names;
}

function variantNames(view, header, labels) {
  const short = header.cells.every((cell) => cell.text.length < 9 && !/\d{2}/.test(cell.text));
  const above = view.rows.slice(Math.max(0, header.index - 2), header.index).flatMap((row) => row.cells.filter((cell) => looksModel(cell.text)));
  const count = labels.find((l) => l.kinds.length === 1 && l.kinds[0].q === 'mppt' && l.values.length > 1);
  if (!short || above.length !== 1 || !count) return null;
  const variants = header.row.cells.slice(1);
  return count.values.map((value) => {
    const own = variants.filter((v) => {
      const x = (v.x0 + v.x1) / 2;
      return count.values.every((other) => Math.abs(other.x - x) >= Math.abs(value.x - x));
    });
    return { text: `${above[0].text} (${own.map((v) => v.text).join(', ')})`, x: value.x };
  });
}

const RANGE_ONLY = /^(spannungsbereich|voltage range|ευροσ τασησ|(intervallo|campo) di tensione|rango de tension|plage de tension)$/;

function labelsOf(view) {
  const found = [];
  const { rows } = view;
  const sides = [];
  let backup = false;
  for (const [index, row] of rows.entries()) {
    const lone = row.cells.length === 1 && !/\d/.test(row.cells[0].text) && row.cells[0].text.length < 60;
    if (lone) {
      const text = fold(row.cells[0].text);
      if (BATTERY.test(text)) backup = true;
      else if (/input|output|εισοδ|εξοδ|eingang|ausgang|ingress|uscita|\bac\b|\bdc\b|\bpv\b|grid|general|γενικ|effic|αποδοσ|protection|προστασ/.test(text)) backup = false;
    }
    row.cells.forEach((cell, at) => {
      const side = /^(eingang|input|ingresso|entrada|entree|εισοδοσ)( |$)/.test(fold(cell.text)) ? 'dc' : /^(ausgang|output|uscita|salida|sortie|εξοδοσ)( |$)/.test(fold(cell.text)) ? 'ac' : null;
      if (side && !/\d/.test(cell.text) && cell.text.length < 45 && !classify(cell.text)) sides.push({ side, x: cell.x0 });
      const split = splitLabel(cell);
      if (!split) return;
      const one = parts(split.label) ?? (RANGE_ONLY.test(fold(split.label)) && sides.findLast((s) => Math.abs(s.x - cell.x0) < 12)?.side === 'dc' ? [{ q: 'span', score: 2 }] : null);
      let text = split.label, kinds = one, bottom = row.y, rowsUsed = [row];
      if (!split.rest) {
        let y = row.y, joined = split.label;
        const hasValues = valuesRight(row, at + 1, cell).length > 0;
        for (let next = index + 1; next < Math.min(rows.length, index + 4); next++) {
          if (rows[next].y - y > 1.75 * cell.size) break;
          const below = rows[next].cells.find((c) => Math.abs(c.x0 - cell.x0) < 4 && /\p{L}/u.test(c.text));
          if (!below) continue;
          const extra = splitLabel(below);
          const ownValues = valuesRight(rows[next], rows[next].cells.indexOf(below) + 1, below).length > 0 || Boolean(extra?.rest);
          const open = /(?<!\p{L})(pro|per|ανα|par|por|for|je|of|von|des?|of each|for each|every|αρ\.|no\.|nr\.|n\.|αριθμοσ|number|numero di|anzahl)$|[/-]$/u.test(fold(joined));
          if (!extra || (ownValues && !open && (hasValues || classify(extra.label) || (one && !/^[a-zα-ω(]/.test(extra.label))))) break;
          if (!one && hasValues && !open && !/^([a-zα-ω(]|strings?|mpp|per)/i.test(extra.label[0] === extra.label[0].toLowerCase() ? extra.label : /^(strings?|mpp|per)/i.exec(extra.label)?.[0] ?? '-')) break;
          if (one && !open && classify(extra.label) && !/^(strings?|mpp|per|\()/i.test(extra.label)) break;
          if (!one && !open && /^\p{Lu}/u.test(extra.label) && classify(extra.label) && !parts(joined + ' ' + extra.label)?.some((k) => k.q === 'mppt' || k.q === 'strings')) break;
          joined = /-$/.test(joined) ? joined.slice(0, -1) + extra.label : `${joined} ${extra.label}`;
          const both = parts(joined);
          if (one && !open && hasValues && extra.label.length > 14 && !/^(strings?|mpp|per|\()/i.test(extra.label) && /^\p{Lu}/u.test(extra.label)) break;
          y = rows[next].y;
          rowsUsed.push(rows[next]);
          const real = (list) => list.filter((k) => k.q !== 'other').length;
          const gain = (list) => list.reduce((sum, k) => sum + k.score, 0);
          if (both && (!kinds || real(both) > real(kinds) || (both.length === kinds.length && both.some((k, n) => k.q !== kinds[n].q) && gain(both) > gain(kinds) && both[0].q !== 'max') || (real(both) === real(kinds) && both[0].q !== kinds[0].q && !/^\p{Lu}/u.test(extra.label)) || (real(both) >= real(kinds) && (!/[a-zα-ω]/i.test(extra.label[0]) || /^[a-zα-ω]/.test(extra.label))))) { kinds = both; text = joined; bottom = y; }
          if (below.size < 0.5 * cell.size) break;
        }
      }
      if (!kinds) return;
      let values = split.rest ? [split.rest] : [];
      const take = (r, from) => valuesRight(r, from, cell);
      const same = take(row, at + 1);
      if (same.length) values = same;
      if (!values.length || !split.rest) {
        for (const other of rowsUsed.slice(1)) {
          if (values.length) break;
          const k = other.cells.findIndex((c) => Math.abs(c.x0 - cell.x0) < 4);
          values = take(other, k + 1);
        }
      }
      if (!values.length) {
        const beside = rows.filter((r) => r !== row && r.y > row.y - 0.95 * cell.size && r.y < bottom + 0.95 * cell.size)
          .sort((a, b) => Math.abs(a.y - (row.y + bottom) / 2) - Math.abs(b.y - (row.y + bottom) / 2));
        for (const other of beside) {
          if (other.cells.some((c) => c.x0 < cell.x1 && c.x1 > cell.x0)) continue;
          values = take(other, other.cells.findIndex((c) => c.x0 > cell.x0));
          if (values.length) break;
        }
      }
      if (values.length && values.length < 12) {
        for (const other of rows) {
          if (other === row || rowsUsed.includes(other) || Math.abs(other.y - row.y) > 1.8 * cell.size) continue;
          if (other.cells.some((c) => c.x0 < values[0].x0 - 30 && /\p{L}{3}/u.test(c.text) && c.x0 < cell.x1)) continue;
          for (const c of take(other, 0)) {
            const over = values.find((v) => v.x0 < c.x1 + 2 && v.x1 > c.x0 - 2);
            if (/^\(?\p{Lu}{2,3}\d? ?:|^\d+ ?\)/u.test(c.text) || !VALUE_START.test(c.text) || !valueLike(c.text) || /\p{L}{4}/u.test(c.text)) continue;
            if (over && /^\(?\p{Lu}{2,3}\d? ?:/u.test(over.text)) values.splice(values.indexOf(over), 1, c);
            else if (!over && kinds.length === 1 && kinds[0].q === 'kw' && !(/^\d$/.test(c.text) && values[0].text.length > 2)) values.push(c);
          }
        }
        values.sort((a, b) => a.x - b.x);
      }
      if (values.length) found.push({ kinds, text, values, y: row.y, x0: cell.x0, x1: cell.x1, page: view.page, backup, side: sides.findLast((s) => Math.abs(s.x - cell.x0) < 12)?.side ?? null });
    });
  }
  return found;
}

function parts(label) {
  const pieces = label.split(/\s*\/\s*(?=\p{L}{3,}|no\.|n\.|nr\.|αρ\.)/iu);
  if (pieces.length > 1) {
    const kinds = pieces.map((piece, i) => classify(piece) ?? classify(i && /string|mpp|στρινγκ|input|εισοδ|track/.test(fold(piece)) && !CURRENT.test(fold(pieces[0])) && !VOLT.test(fold(pieces[0])) ? `${pieces[0].split(' ').slice(0, 2).join(' ')} ${piece}` : piece));
    const last = classify(pieces.at(-1));
    if (kinds.some(Boolean) && new Set(kinds.map((k) => k?.q)).size > 1) return kinds.map((k, i) => (i === pieces.length - 1 && last ? last : k) ?? { q: 'other', score: 0 });
  }
  const whole = classify(label);
  return whole ? [whole] : null;
}

function splitLabel(cell) {
  const { words } = cell;
  if (!/\p{L}{2}/u.test(cell.text) || VALUE_START.test(words[0].text)) return null;
  let cut = words.length;
  for (let i = 1; i < words.length; i++) {
    if (VALUE_START.test(words[i].text) && valueLike(words.slice(i).map((w) => w.text).join(' ')) && !/^[(@]/.test(words[i].text)) { cut = i; break; }
  }
  const label = words.slice(0, cut).map((w) => w.text).join(' ');
  const rest = words.slice(cut);
  const tail = rest.map((w) => w.text).join(' ');
  return {
    label, rest: rest.length && !/^\d$/.test(tail)
      ? { text: tail, x: (rest[0].x0 + rest.at(-1).x1) / 2, x0: rest[0].x0, x1: rest.at(-1).x1 } : null,
  };
}

function valuesRight(row, from, label) {
  const values = [];
  if (from < 0) return values;
  for (const cell of row.cells.slice(Math.max(0, from))) {
    if (cell.x0 < label.x0) continue;
    if (UNIT_ONLY.test(cell.text)) { if (values.length) values.at(-1).text += ` ${cell.text}`; continue; }
    if (/^(\d\) ?)+$/.test(cell.text)) continue;
    const digits = /\d/.test(cell.text);
    if (!digits) {
      if (/^[-–/]+$/.test(cell.text) || cell.text.length < 3) continue;
      break;
    }
    if (/\p{L}{3}/u.test(cell.text) && classify(splitLabel(cell)?.label ?? '')) break;
    if (/^\p{L}{3}/u.test(cell.text) && !/^(each|max|min|from|mppt|bis|von|fino|jusqu|έως|εως|από|απο|str)/i.test(cell.text)) break;
    values.push({ text: cell.text, x: (cell.x0 + cell.x1) / 2, x0: cell.x0, x1: cell.x1 });
  }
  return values;
}

function splitMerged(values, columns) {
  if (columns.length < 2 || values.length >= columns.length) return values;
  const result = [];
  for (const value of values) {
    const inside = columns.filter((x) => x > value.x0 && x < value.x1);
    const numbers = [...value.text.matchAll(/\d[\d.,]*(?:\s*(?:k?W|k?VA|V|A)\b)?/g)];
    const tokens = value.text.split(' ');
    if (inside.length > 1 && tokens.length === inside.length && tokens.every((t) => t === tokens[0] || /^\d/.test(t)) && numbers.length >= inside.length && !/[-~/]/.test(value.text)) {
      tokens.forEach((text, i) => result.push({ ...value, text, x: inside[i], x0: inside[i], x1: inside[i] }));
    } else result.push(value);
  }
  return result;
}

const LIMIT = { start: [15, 1500], max: [60, 2000], range: [15, 2000], span: [15, 2000], mppt: [1, 60], strings: [1, 60], inputs: [1, 600], amps: [2, 2000], kw: [0.2, 9000] };

function within(q, n) {
  return n >= LIMIT[q][0] && n <= LIMIT[q][1];
}

function parseValue(q, text, label) {
  const clean = text.replace(/\([^)]*\)/g, ' ').trim() || text;
  const set = /(?:default|factory|standard|voreinst|werkseinst|προεπιλ|predefinit|por defecto)\D{0,12}(\d{2,4})/i.exec(fold(text));
  if (q === 'start' && set) return Number(set[1]);
  if (q === 'start') return numbersIn(clean).map((n) => n.value).find((n) => within(q, n)) ?? null;
  if (q === 'max') {
    const all = numbersIn(clean).map((n) => n.value).filter((n) => within(q, n));
    return all.length ? Math.max(...(/[~–]|\.\.|-| to /.test(clean) ? all : all.slice(0, 1))) : null;
  }
  if (q === 'range' || q === 'span') {
    const list = (t) => numbersIn(t).map((n) => n.value).filter((n) => within(q, n));
    const all = list(clean).length >= 2 || q === 'range' ? list(clean) : list(/\(([^)]*)\)/.exec(text)?.[1] ?? '');
    return all.length >= 2 && all[1] > all[0] ? [all[0], all[1]] : null;
  }
  if (q === 'mppt') return numbersIn(text, false).map((n) => n.value).find((n) => Number.isInteger(n) && within(q, n)) ?? null;
  if (q === 'amps') {
    const all = numbersIn(clean).map((n) => n.value).filter((n) => within(q, n));
    return all.length > 1 && /\d ?a? ?[/+] ?\d/i.test(clean) ? all : null;
  }
  if (q === 'kw') {
    const number = numbersIn(clean)[0];
    if (!number || /%/.test(clean)) return null;
    const after = number.text.slice(number.end);
    if (/^ ?(v|a|hz|vac|aac|°)(?![a-z])/i.test(after)) return null;
    const unit = /^\s*(mw|mva|kw|kva|w|va)/i.exec(after)?.[1] ?? /(mw|mva|kw|kva|\bw\b|\bva\b)/i.exec(clean)?.[1] ?? /[([,/\s](kw|kva|w|va|mw)[)\],\s]?/i.exec(`${label} `)?.[1] ?? '';
    let { value } = number;
    if (/^k/i.test(unit) && value > 9000) value = toNumber(number.text.slice(number.index, number.end));
    if (/^m/i.test(unit)) value *= 1000;
    else if (/^(w|va)$/i.test(unit) || (!unit && value >= 500)) value /= 1000;
    return within(q, value) ? Math.round(value * 1e6) / 1e6 : null;
  }
  return null;
}

function parseStrings(text) {
  if (/\d ?(k?wp?|k?va|v|a|mm|kg)\b/i.test(text)) return null;
  const sum = /^(\d+) ?\((\d+(?: ?[/+] ?\d+)+)\)$/.exec(text.trim());
  if (sum) {
    const shares = sum[2].split(/[/+]/).map(Number);
    if (shares.reduce((a, b) => a + b, 0) === Number(sum[1])) return shares;
  }
  if (/\p{L}{4}/u.test(text.replace(/strings?|inputs?|mppt?s?|each|trackers?|parallel\w*|facultati\w*|optional|εισοδ\S*|ανα|connect\w*|pairs?|\([^)]*\)/gi, ''))) return null;
  const per = /(\d+) ?(?:strings? |inputs? )?(?:per|ανα|pro|\/) ?mpp/i.exec(text);
  if (per) return [Number(per[1])];
  const clean = text.replace(/mppt? ?\d* ?:|\b[a-l] ?: ?|\b[a-l]\b ?\d? ?:/gi, ' ').replace(/\([^)]*\)/g, (m) => (/\d ?[/+]/.test(m) ? ` ${m.slice(1, -1)} ` : ' '));
  if (/\p{Lu}{1,3} ?: ?\d/u.test(clean)) return null;
  const list = [...clean.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(',', '.'))).filter((n) => Number.isInteger(n) && n >= 1 && n <= 60);
  return list.length ? list : null;
}

function valueParts(kinds, text) {
  if (kinds.length === 1) return [text];
  const pieces = text.split(/\s*\/\s*/);
  if (pieces.length === kinds.length) return pieces;
  const real = kinds.filter((k) => k.q !== 'other');
  if (pieces.length === 1 && (real.length === 1 || kinds.at(-1).q === 'start')) return kinds.map((k) => (k === (real.length === 1 ? real[0] : kinds.at(-1)) ? text : null));
  if (pieces.length > kinds.length) return [...pieces.slice(0, kinds.length - 1), pieces.slice(kinds.length - 1).join('/')];
  const loose = text.split(/\s*[;,]\s+|\s+/).filter((p) => /\d/.test(p));
  return loose.length === kinds.length ? loose : kinds.map(() => null);
}

function titleModel(view, views) {
  const options = [];
  for (const v of views) {
    for (const row of v.rows) for (const cell of row.cells) {
      if (looksModel(cell.text) && /\d/.test(cell.text) && /[A-Za-z]{2}|[A-Z]\d/.test(cell.text)) options.push({ text: cell.text, weight: cell.size + (v.page === view.page ? 4 : 0) + (v.page < view.page ? 2 : 0) + (/^[A-Z0-9][\w-]*\d[\w-]*$/.test(cell.text) ? 4 : 0) });
    }
  }
  return options.sort((a, b) => b.weight - a.weight)[0]?.text ?? '';
}

export { labelsOf, headerRows };
export function readInverters(views) {
  const tables = [];
  for (const view of views) {
    const labels = labelsOf(view);
    if (!labels.length) continue;
    const headers = headerRows(view);
    const groups = new Map();
    for (const label of labels) {
      const near = headers.filter((h) => h.y <= label.y + 2 && h.cells.at(-1).x1 > label.x1 && label.x0 >= h.from && label.x0 < h.to)
        .sort((a, b) => b.y - a.y);
      const wide = near.find((h) => h.cells.length >= Math.max(...label.values.map(() => 1), label.values.length)) ?? near[0] ?? null;
      if (!groups.has(wide)) groups.set(wide, []);
      groups.get(wide).push(label);
    }
    for (const [header, list] of groups) tables.push({ view, header, labels: list });
  }
  const models = [];
  for (const table of tables) {
    const most = table.labels.reduce((m, l) => (l.values.length > m.length ? l.values : m), []);
    let names = table.header ? joinNames(table.view, table.header) : [];
    const variants = table.header ? variantNames(table.view, table.header, table.labels) : null;
    if (variants) names = variants;
    const power = table.labels.filter((l) => l.kinds[0].q === 'kw').sort((p, q) => q.kinds[0].score - p.kinds[0].score || q.values.length - p.values.length)[0];
    const wide = power && power.values.length > 1 && power.values.length > names.length ? power : names.length < 2 && most.length > 1 && (!names.length || table.labels.filter((l) => l.values.length === most.length).length > 1) ? { values: most } : null;
    let family = '';
    if (wide) {
      if (names.length === 1) family = names[0].text;
      const heads = names.length > 1 ? names : [];
      names = wide.values.map((v) => ({
        text: '', x: v.x, family: heads.length ? heads.reduce((near, h) => (Math.abs(h.x - v.x) < Math.abs(near.x - v.x) ? h : near)).text : family,
      }));
    } else if (table.header?.bare) names = names.map((n) => ({ ...n, family: '', text: '', label: n.text }));
    if (!names.length) names = [{ text: '', x: most[0]?.x ?? 0 }];
    const columns = names.map((n) => n.x);
    const entries = names.map((n) => ({ table, alone: names.length === 1, name: n.text, family: n.family, label: n.label, page: table.view.page, view: table.view, found: {} }));
    const solar = table.labels.some((l) => l.kinds.some((k) => k.q === 'start' || (k.q === 'mppt' && k.score > 3)));
    for (const label of table.labels) {
      const values = splitMerged(label.values, columns);
      const owner = bestSplit(values.map((v) => v.x), columns);
      const nested = label.kinds.length === 1 && /inputs|strings/.test(label.kinds[0].q) && columns.length > 1 && values.length > columns.length;
      const nest = nested ? values.map((v) => columns.reduce((near, x, c) => (Math.abs(x - v.x) < Math.abs(columns[near] - v.x) ? c : near), 0)) : null;
      entries.forEach((entry, i) => {
        const value = nested ? { text: values.filter((v, k) => nest[k] === i).map((v) => v.text).join(' + ') } : values[owner[i]];
        if (!value) return;
        const pieces = valueParts(label.kinds, value.text);
        label.kinds.forEach((kind, k) => {
          if (!LIMIT[kind.q] || pieces[k] == null) return;
          const parsed = kind.q === 'strings' || kind.q === 'inputs' ? parseStrings(pieces[k]) : parseValue(kind.q, pieces[k], label.text);
          if (parsed == null) return;
          const score = kind.score - (label.backup ? 6 : 0) - (kind.q === 'kw' && label.side === 'dc' && !AC_SIDE.test(fold(label.text)) ? 9 : 0) - (!solar && /max|range|span|start/.test(kind.q) ? 4 : 0);
          const old = entry.found[kind.q];
          if (!old || score > old.score) entry.found[kind.q] = { value: parsed, score, page: label.page, text: `${label.text}: ${value.text}` };
        });
      });
    }
    models.push(...entries);
  }
  return finish(merge(models), views);
}

function merge(models) {
  const result = [];
  for (const model of models) {
    const same = result.find((r) => r.name && r.name === model.name) ?? (!model.name && result.length === 1 && result[0].table !== model.table && model.alone ? result[0] : null)
      ?? (model.name && models.length === 2 && result.length === 1 && !result[0].name ? result[0] : null);
    if (!same) { result.push(model); continue; }
    if (!same.name) same.name = model.name;
    for (const [q, hit] of Object.entries(model.found)) if (!same.found[q] || hit.score > same.found[q].score) same.found[q] = hit;
  }
  return result;
}

function familyName(views) {
  const cells = views.slice(0, 6).flatMap((v) => v.rows.flatMap((r) => r.cells))
    .filter((c) => /^[A-Z]/.test(c.text) && c.words.every((w) => /^[\dA-Z(]/.test(w.text)) && !/\b(data|sheet|technical|general|max|min|number|solar|energy|power|grid|protection|efficiency|features?|warranty|your|the|version|ip|wi-?fi|wlan|designed|phase|type|typ|model)\b|^\d+k?$/i.test(c.text) && c.text.length > 3 && c.text.length < 48 && c.words.length < 6 && !classify(c.text) && !/www|\.com|^(input|output|technical|datasheet|efficiency)/i.test(c.text));
  const top = cells.sort((a, b) => b.size - a.size)[0];
  return top ? top.text.split(':')[0].trim() : '';
}

function listedName(kw, views) {
  for (const cell of views.flatMap((v) => v.rows.flatMap((r) => r.cells))) {
    const list = /^(\S*?\D)?((?:\d+(?:\.\d+)?K?\/){1,}\d+(?:\.\d+)?K?)(\S*)$/i.exec(cell.text);
    if (!list || !/[A-Z]/i.test(list[1] ?? '') || /v|a|hz/i.test(list[3].slice(0, 1))) continue;
    const own = list[2].split('/').find((n) => Number.parseFloat(n) === kw);
    if (own) return `${list[1]}${own}${list[3]}`;
  }
  return '';
}

function sized(family, kw, powers) {
  if (!kw) return family;
  const range = /\((\d+(?:\.\d+)?) ?[-~] ?(\d+(?:\.\d+)?)\)/.exec(family);
  if (range) return family.replace(range[0], String(kw));
  return family.replace(/\d+(?:\.\d+)?/g, (text) => {
    const n = Number(text);
    const scale = [1, 1000].find((s) => powers.includes(n / s) && n / s !== kw && n >= 10);
    return scale ? String(Math.round(kw * scale * 100) / 100) : text;
  });
}

function nameOf(model, views, powers) {
  const count = powers.length;
  const listed = !model.name && model.found.kw ? listedName(model.found.kw.value, views) : '';
  if (listed) return listed;
  if (SHORT_NAME.test(model.name)) {
    const title = titleModel(model.view, views);
    return /\([\d.,]+ ?[-~/] ?[\d.,]+\) ?K?/i.test(title) ? title.replace(/\([\d.,]+ ?[-~/] ?[\d.,]+\) ?K?/i, model.name) : `${title} ${model.name}`.trim();
  }
  if (model.name) return model.name.replace(/ [A-ZΑ-Ω]?[a-zα-ωάέήίόύώ]{7,}$/, '');
  const title = count > 1 ? sized(model.family || familyName(views), model.found.kw?.value, powers) : titleModel(model.view, views);
  const size = model.label ?? (model.found.kw ? String(model.found.kw.value) : '');
  return count > 1 && size && !title.includes(size) ? `${title} ${size}`.trim() : title;
}

function finish(models, views) {
  const rated = models.some((m) => m.found.kw && m.found.mppt);
  const kept = models.filter((m) => m.found.kw || !rated).filter(({ found }) => (found.kw ? 1 : 0) + (found.mppt ? 1 : 0) + (found.max ? 1 : 0) + (found.start || found.range ? 1 : 0) >= 2);
  return kept.map((model) => {
    const { found } = model;
    const hit = (q) => found[q] ?? null;
    const source = (h, value) => (h && value != null ? { value, page: h.page, text: h.text } : null);
    const crowded = found.kw && found.mppt?.value > 4 && found.kw.value / found.mppt.value < 3.5;
    const mppt = crowded ? null : hit('mppt')?.value ?? null;
    let strings = hit('strings')?.value ?? null;
    let origin = hit('strings');
    if (strings && mppt === 1 && strings.length > 1) strings = [strings.reduce((a, b) => a + b, 0)];
    if (strings && mppt && strings.length > 1 && strings.length !== mppt) strings = new Set(strings).size === 1 ? [strings[0]] : null;
    if (!strings && hit('inputs') && mppt) {
      const list = hit('inputs').value;
      const total = list.length === 1 ? list[0] : list.reduce((a, b) => a + b, 0);
      origin = hit('inputs');
      if (list.length === mppt && mppt > 1) strings = list;
      else if (total % mppt === 0) strings = [total / mppt];
      else if (total > mppt && mppt > 1) strings = Array.from({ length: mppt }, (_, i) => Math.floor(total / mppt) + (i >= mppt - (total % mppt) ? 1 : 0));
    }
    const amps = hit('amps')?.value;
    if (strings?.length === 1 && amps?.length === mppt && new Set(amps).size > 1) {
      const share = amps.map((a) => (strings[0] * a) / Math.max(...amps));
      if (share.every((n) => n >= 0.95 && Math.abs(n - Math.round(n)) < 0.05)) strings = share.map(Math.round);
    }
    const even = strings && new Set(strings).size === 1;
    const per = strings ? (even ? strings[0] : Math.floor(strings.reduce((a, b) => a + b, 0) / strings.length)) : null;
    const start = hit('start')?.value ?? null;
    const range = hit('range')?.value ?? null;
    const max = hit('max')?.value ?? hit('span')?.value[1] ?? null;
    return {
      name: nameOf(model, views, kept.map((m) => m.found.kw?.value)), page: model.page, rated: (hit('kw')?.score ?? 0) >= 5,
      start, max, low: range?.[0] ?? null, high: range?.[1] ?? null, strings: strings ? (even ? strings[0] : strings) : null,
      values: {
        C18: source(hit('kw'), hit('kw')?.value), C19: source(hit('mppt'), mppt), C20: source(origin, per),
        C21: source(hit('start'), start), C22: source(hit('max') ?? hit('span'), max),
      },
    };
  });
}
