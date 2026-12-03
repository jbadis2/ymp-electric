/** Extract candidate specifications from positioned PDF text. No DOM or network. */
export const datasheetFields = {
  panel: {
    C6: '', C7: 'kWp', C8: 'V', C9: 'V', C10: 'A', C11: 'A', C12: '%',
    C13: '%/°C', C14: '%/°C',
  },
  inverter: {
    C17: '', C18: 'kW', C19: '', C20: '', C21: 'V', C22: 'V',
  },
};

const numeric = String.raw`[-+]?\d+(?:[.,]\d+)?`;
const formats = {
  power: new RegExp(`^(${numeric})\\s*(kwp?|wp?)\\b`, 'i'),
  volt: new RegExp(`^(${numeric})\\s*(v)\\b`, 'i'),
  amp: new RegExp(`^(${numeric})\\s*(a)\\b`, 'i'),
  percent: new RegExp(`^(${numeric})\\s*(%)`, 'i'),
  temperature: new RegExp(`^(${numeric})\\s*(%\\s*[/·]\\s*(?:°\\s*c|k))`, 'i'),
  range: new RegExp(`^(${numeric})\\s*v?\\s*(?:to|~|-)\\s*(${numeric})\\s*v\\b`, 'i'),
  count: /^([0-9]+)\s*$/,
  trackers: /^(\d+)\s*\/\s*(.+)$/,
};

const rules = {
  panel: [
    { fields: ['C13'], label: /^(?:temp(?:erature)?[. ]+coefficients?.*\b(?:v\s*oc|uoc)\b|(?:v\s*oc|uoc)\b.*temp.*coeff)/i, format: 'temperature' },
    { fields: ['C14'], label: /^(?:temp(?:erature)?[. ]+coefficients?.*\b(?:v\s*mpp?|ump)\b|(?:v\s*mpp?|ump)\b.*temp.*coeff)/i, format: 'temperature' },
    { fields: ['C7'], label: /^(?:nominal max\.? power|peak power|maximum power(?!\s+(?:voltage|current))|rated (?:max\.? )?power|p\s*max\b)/i, format: 'power', stc: true },
    { fields: ['C8'], label: /^(?:open[ -]circuit voltage|v\s*oc\b)/i, format: 'volt', stc: true },
    { fields: ['C9'], label: /^(?:opt\.? operating voltage|maximum power(?: point)? voltage|voltage at (?:mpp|maximum power(?: point)?)|v\s*mpp?\b)/i, format: 'volt', stc: true },
    { fields: ['C10'], label: /^(?:short[ -]circuit current|i\s*sc\b)/i, format: 'amp', stc: true },
    { fields: ['C11'], label: /^(?:opt\.? operating current|maximum power(?: point)? current|current at (?:mpp|maximum power(?: point)?)|i\s*mpp?\b)/i, format: 'amp', stc: true },
    { fields: ['C12'], label: /^(?:module|panel) efficiency\b/i, format: 'percent', stc: true },
  ],
  inverter: [
    { fields: ['C18'], label: /^(?:rated|nominal) (?:active )?(?:ac )?(?:output )?power\b|^ac (?:rated|nominal) (?:output )?power\b/i, format: 'power', ac: true },
    { fields: ['C21', 'C22'], label: /^(?:(?:mpp|mppt) (?:operating )?voltage range|(?:mpp|mppt) operating range|operating (?:mppt|mpp) voltage range)\b/i, format: 'range' },
    { fields: ['C21'], label: /^(?:min(?:imum)?\.? (?:mpp|mppt) voltage|(?:mpp|mppt) min(?:imum)?\.? voltage)\b/i, format: 'volt' },
    { fields: ['C22'], label: /^(?:max(?:imum)?\.? (?:mpp|mppt) voltage|(?:mpp|mppt) max(?:imum)?\.? voltage)\b/i, format: 'volt' },
    { fields: ['C19', 'C20'], label: /^(?:number|no\.?) of .*\b(?:mpp|mppt)\b.*\/.*strings per\b/i, format: 'trackers' },
    { fields: ['C19'], label: /^(?:(?:number|no\.?) (?:of )?(?:independent )?(?:mpp(?:t)?(?: trackers?| inputs?)?)|(?:mpp|mppt) trackers?)\b/i, format: 'count' },
    { fields: ['C20'], label: /^(?:(?:number of )?(?:dc )?strings per (?:mpp|mppt)|(?:max(?:imum)?\.? )?input strings per (?:mpp|mppt))\b/i, format: 'count' },
  ],
};

const clean = value => value.normalize('NFKC').replace(/[‐‑‒–—−]/g, '-').replace(/\s+/g, ' ').trim();
const readNumber = value => Number(value.replace(',', '.'));
const endOf = cell => cell.x + cell.width;
const center = cell => cell.x + cell.width / 2;

export function pdfRows(items) {
  const cells = items.flatMap(item => {
    if (!item.str?.trim() || !item.transform || Math.abs(item.transform[1]) > 0.1) return [];
    return [{ x: item.transform[4], y: item.transform[5], width: item.width, text: clean(item.str) }];
  }).sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const cell of cells) {
    if (!rows.length || rows.at(-1).y - cell.y > 2.6) rows.push({ y: cell.y, cells: [] });
    rows.at(-1).cells.push(cell);
  }
  for (const row of rows) row.cells.sort((a, b) => a.x - b.x);
  return rows;
}

function modelColumns(cells, start, prefix = '') {
  const modelPattern = /^(?=[\p{L}\d .+/_-]*\d)[\p{L}\d .+/_-]{2,36}$/u;
  const columns = [];
  for (const cell of cells.slice(start)) {
    if (prefix && !/^\d{3}[a-z0-9-]*$/i.test(cell.text)) break;
    if (!modelPattern.test(cell.text) || /^(?:\d+(?:[.,]\d+)?\s*)(?:w|kw|v|a)$/i.test(cell.text)) break;
    columns.push({ name: prefix ? `${prefix}-${cell.text}` : cell.text, x: center(cell) });
  }
  return columns;
}

function header(cells, kind, section) {
  if (!cells.length) return [];
  const first = cells[0].text;
  if (kind === 'panel' && section !== 'stc') return [];
  if (/^(?:models?|product model|technical data|type designation)\s*[:.]?$/i.test(first)) {
    return modelColumns(cells, 1);
  }
  if (kind === 'panel' && /^[a-z]{2,}[\w.-]*\d[\w.-]*$/i.test(first)) {
    return modelColumns(cells, 1, first);
  }
  return [];
}

function sectionAt(text, kind) {
  if (kind === 'panel') {
    if (/^(?:electrical (?:data|characteristics|specifications).*\bstc\b|stc\b)/i.test(text)) return 'stc';
    if (/^(?:electrical (?:data|characteristics|specifications).*\b(?:noct|nmot)\b|noct\b|nmot\b|bifacial (?:data|gain)|(?:electrical|power) data.*rear)/i.test(text)) return 'other';
  } else {
    if (/^(?:ac\s+output|output\s*\(?ac)(?:\b|\))/i.test(text)) return 'ac';
    if (/^(?:dc\s+input|input\s*\(?dc)(?:\b|\))/i.test(text)) return 'dc';
  }
  return '';
}

function expandLabel(cells, start) {
  const first = cells[start];
  if (!/^\p{L}/u.test(first.text)) return null;
  let text = first.text;
  let index = start + 1;
  while (index < cells.length && cells[index].x - endOf(cells[index - 1]) < 4
      && /^\p{L}/u.test(cells[index].text) && !/^[AVW]$/i.test(cells[index].text)) {
    text += ` ${cells[index].text}`;
    index++;
  }
  return { text: text.replace(/coe\s*ffi\s*cient/gi, 'coefficient').replace(/e\s*ffi\s*ciency/gi, 'efficiency'), next: index };
}

function columnFor(cell, columns) {
  const nearest = columns.reduce((best, column) =>
    Math.abs(column.x - center(cell)) < Math.abs(best.x - center(cell)) ? column : best);
  const spacing = Math.min(...columns.slice(1).map((column, i) => column.x - columns[i].x));
  return Math.abs(nearest.x - center(cell)) <= spacing * 0.52 ? nearest.name : null;
}

function valuesFrom(text, format, unitHint) {
  const match = text.match(formats[format]);
  if (!match) {
    if (unitHint && /^[-+]?\d+(?:[.,]\d+)?$/.test(text)) return valuesFrom(`${text} ${unitHint}`, format);
    if (format === 'range' && /^v$/i.test(unitHint ?? '') && /^[-+]?\d.*\d$/.test(text)) {
      return valuesFrom(`${text} V`, format);
    }
    return null;
  }
  // A single separator before three digits can represent either decimals or thousands.
  const ambiguous = value => /^[+-]?[1-9]\d*[.,]\d{3}$/.test(value);
  if ((format === 'power' || format === 'range' || format === 'volt')
      && (ambiguous(match[1]) || (format === 'range' && ambiguous(match[2])))) return null;
  const first = readNumber(match[1]);
  if (format === 'range') {
    const upper = readNumber(match[2]);
    return first < upper ? [first, upper] : null;
  }
  if (format === 'trackers') {
    const strings = [...match[2].matchAll(/[a-z0-9]+\s*:\s*(\d+)/gi)].map(group => Number(group[1]));
    const uniform = strings.length === first && strings.every(value => value === strings[0]);
    const simple = match[2].match(/^\d+$/);
    return [first, uniform ? strings[0] : simple ? Number(simple[0]) : null];
  }
  if (format === 'power' && !match[2].toLowerCase().startsWith('k')) return [first / 1000];
  return [first];
}

function specCells(rule, cells, label, nextRow) {
  const unitHint = label.text.match(/\(\s*(kwp?|wp?|[va%]|%\s*\/\s*(?:°\s*c|k))\s*\)/i)?.[1];
  const values = [];
  const source = cells.slice(label.next);
  if (rule.format === 'trackers' && !source.length && nextRow) source.push(...nextRow);
  if (!source.length) {
    const inline = label.text.match(/(?:[:=]|\))\s*([-+]?\d.*)$/)?.[1];
    if (inline) source.push({ ...cells[label.next - 1], text: inline });
  }
  for (let i = 0; i < source.length; i++) {
    const cell = source[i];
    if (/^\p{L}{2,}/u.test(cell.text)) break; // Another table or section on the same baseline.
    const following = source[i + 1];
    const joined = following && following.x - endOf(cell) < 3
      && /^(?:v|a|kwp?|wp?|%)(?:\b|$)/i.test(following.text);
    const text = joined ? `${cell.text} ${following.text}` : cell.text;
    const parsed = valuesFrom(text, rule.format, unitHint);
    if (parsed) values.push({ ...cell, text, parsed });
    if (joined) i++;
  }
  return values;
}

function collectRow({ kind, row, next, page, section, columns, candidates, notes }) {
  for (let i = 0; i < row.cells.length; i++) {
    const label = expandLabel(row.cells, i);
    if (!label) continue;
    const rule = rules[kind].find(entry => entry.label.test(label.text));
    if (!rule || (rule.stc && section === 'other')) continue;
    if (rule.ac && (section === 'dc' || /\b(?:input|apparent|dc)\b/i.test(label.text))) continue;
    if (rule.format === 'range' && /(?:full[ -]load|rated power)/i.test(label.text)) continue;
    const ratedAC = section === 'ac' || /\b(?:ac|output)\b/i.test(label.text);
    const values = specCells(rule, row.cells, label, row.y - (next?.y ?? 0) <= 8 ? next?.cells : null);
    const afterTable = columns.length && row.cells[i].x > columns.at(-1).x;
    for (const value of values) {
      const model = columns.length === 1 && !afterTable ? columns[0].name
        : columns.length > 1 && values.length > 1 && !afterTable ? columnFor(value, columns) : null;
      if (columns.length > 1 && values.length > 1 && !afterTable && !model) continue;
      const certain = (!rule.stc || section === 'stc') && (!rule.ac || ratedAC)
        && (values.length === 1 || Boolean(model));
      rule.fields.forEach((field, index) => {
        const number = value.parsed[index];
        const source = `${label.text} · ${value.text}`;
        if (number === null && field === 'C20') {
          notes.set(field, { page, source });
        } else if (Number.isFinite(number)) {
          candidates.push({ field, value: number, model, certain, page, source });
        }
      });
    }
    i = label.next - 1;
  }
}

function templateColumns(cells, template) {
  const label = cells.length && expandLabel(cells, 0);
  const powerRule = rules.panel.find(rule => rule.fields[0] === 'C7');
  if (!label || !powerRule.label.test(label.text)) return [];
  const values = specCells(powerRule, cells, label);
  const watts = values.map(({ parsed }) => parsed[0] * 1000);
  if (watts.some(value => value <= 0 || !Number.isInteger(value)) || new Set(watts).size !== watts.length) return [];
  return values.map((value, i) => ({ name: template.replace(/xxx/i, watts[i]), x: center(value) }));
}

export function analyseDatasheet(kind, pages) {
  const models = new Map();
  const candidates = [];
  const notes = new Map();
  for (const page of pages) {
    let columns = [];
    let section = '';
    let panelTemplate;
    const rows = pdfRows(page.items);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const newSection = sectionAt(row.cells[0]?.text ?? '', kind);
      section = newSection || section;
      if (kind === 'panel' && newSection === 'stc') {
        columns = [];
        panelTemplate = row.cells.map(({ text }) => text).join(' ')
          .match(/\b([a-z][a-z0-9.-]*xxx[a-z0-9.-]+)\b/i)?.[1];
      }
      const found = header(row.cells, kind, section);
      if (found.length) {
        if (/^type designation\b/i.test(row.cells[0].text) && found.length === columns.length) {
          found.forEach(({ name }, index) => {
            const model = models.get(columns[index].name);
            if (model) model.code = name;
          });
        } else {
          columns = found;
          for (const { name } of columns) models.set(name, { name, code: name, page: page.number });
        }
        continue;
      }
      if (section === 'stc' && !columns.length && panelTemplate) {
        columns = templateColumns(row.cells, panelTemplate);
        for (const { name } of columns) models.set(name, { name, code: name, page: page.number });
      }
      collectRow({ kind, row, next: rows[i + 1], page: page.number, section, columns, candidates, notes });
    }
  }
  return { kind, models: [...models.values()], candidates, notes };
}

export function specifications(analysis, selectedModel) {
  const { kind, models, candidates, notes } = analysis;
  const model = models.find(({ name }) => name === selectedModel);
  const modelField = kind === 'panel' ? 'C6' : 'C17';
  return Object.keys(datasheetFields[kind]).map(field => {
    if (field === modelField) {
      return { field, options: model ? [{
        value: model.code, page: model.page, source: model.name, certain: true,
      }] : [] };
    }
    const matches = candidates.filter(candidate => candidate.field === field
      && (!candidate.model || candidate.model === selectedModel));
    const distinct = new Map();
    for (const candidate of matches) {
      const option = { ...candidate, certain: candidate.certain && (models.length < 2 || Boolean(candidate.model)) };
      const previous = distinct.get(option.value);
      if (!previous || (!previous.certain && option.certain)) distinct.set(option.value, option);
    }
    return { field, options: [...distinct.values()], note: notes.get(field) };
  });
}
