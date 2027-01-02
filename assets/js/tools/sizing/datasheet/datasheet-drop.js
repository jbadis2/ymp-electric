import { t } from '../i18n.js?v=__BUILD__';
import { openPdf, pagesOf } from './pdf-pages.js?v=__BUILD__';
import { pageScanner } from './page-scan.js?v=__BUILD__';
import { readDatasheet } from './read-datasheet.js?v=__BUILD__';
import { chosenByFile, sheetOptions } from './datasheet-values.js?v=__BUILD__';

const MAX_BYTES = 80 * 1024 * 1024;
const ICONS = {
  drop: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M12 11v6M9.5 14.5L12 17l2.5-2.5"/>',
  module: '<rect x="3" y="5" width="18" height="12" rx="1.2"/><path d="M3 11h18M9 5v12M15 5v12M12 17v3"/>',
  inverter: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 12c1.2-1.8 2.3-1.8 3.5 0s2.3 1.8 3.5 0"/>',
};

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name];
  return svg;
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

async function readFile(file, progress) {
  if (file.size > MAX_BYTES) throw Object.assign(new Error('size'), { code: 'size' });
  const data = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder('latin1').decode(data.subarray(0, 1024)).includes('%PDF-')) throw Object.assign(new Error('type'), { code: 'type' });
  const { doc, close } = await openPdf(data);
  const scanner = pageScanner(doc);
  try {
    return await readDatasheet(await pagesOf(doc), scanner, progress);
  } finally {
    await scanner.close();
    await close();
  }
}

export function createDatasheetDrop({ root, host, sheets, apply }) {
  const box = make('div', 'sz-sheet');
  const pick = make('button', 'sz-sheet-drop');
  const label = make('span', 'sz-sheet-label');
  const input = make('input');
  const list = make('div', 'sz-sheet-list');
  pick.type = 'button';
  pick.id = 'sz-sheet-pick';
  input.type = 'file';
  input.id = 'sz-sheet-file';
  input.accept = 'application/pdf,.pdf';
  input.multiple = true;
  input.hidden = true;
  list.setAttribute('aria-live', 'polite');
  pick.append(icon('drop'), label);
  box.append(pick, input, list);
  host.before(box);

  const queue = [];
  let working = null;
  let failed = [];

  function row(kind, name, state, tone) {
    const node = make('div', `sz-sheet-row${tone ? ` is-${tone}` : ''}`);
    const head = make('div', 'sz-sheet-head');
    const title = make('span', 'sz-sheet-name', name);
    title.title = name;
    head.append(icon(kind ?? 'drop'), title, make('span', 'sz-sheet-state', state));
    node.append(head);
    return node;
  }

  function sheetRow(kind, sheet) {
    const { options, index, file } = sheet;
    const fields = index >= 0 ? Object.values(options[index].values) : [];
    const missing = fields.filter((value) => !value).length;
    const state = index < 0 ? t('sheet.choose') : missing ? t('sheet.missing', { n: missing }) : t('sheet.ready');
    const node = row(kind, file, state, index < 0 || missing ? 'open' : 'done');
    if (options.length > 1) {
      const chips = make('div', 'sz-sheet-models');
      options.forEach((option, at) => {
        const twin = options.some((other, k) => k !== at && other.label === option.label);
        const chip = make('button', 'sz-sheet-model', twin ? option.title : option.label);
        chip.type = 'button';
        chip.title = option.title;
        chip.setAttribute('aria-pressed', String(at === index));
        chip.addEventListener('click', () => {
          sheet.index = at;
          render();
          apply(kind, sheet);
        });
        chips.append(chip);
      });
      node.append(chips);
    }
    return node;
  }

  function render() {
    label.textContent = t('sheet.drop');
    pick.setAttribute('aria-label', t('sheet.pick'));
    const rows = ['module', 'inverter'].filter((kind) => sheets[kind]).map((kind) => sheetRow(kind, sheets[kind]));
    if (working) {
      const { name, step, total } = working;
      const node = row(null, name, total ? t('sheet.scan', { n: step, total }) : t('sheet.reading'), 'busy');
      node.append(make('i', 'sz-sheet-bar'));
      rows.push(node);
    }
    for (const { name, code } of failed) rows.push(row(null, name, t(`sheet.error.${code}`), 'bad'));
    for (const file of queue) rows.push(row(null, file.name, t('sheet.waiting'), 'busy'));
    list.replaceChildren(...rows);
    box.classList.toggle('is-busy', Boolean(working));
  }

  async function run() {
    if (working) return;
    while (queue.length) {
      const file = queue.shift();
      working = { name: file.name };
      render();
      try {
        const found = await readFile(file, (step, total) => {
          Object.assign(working, { step, total });
          render();
        });
        if (!found.models.length) throw Object.assign(new Error('empty'), { code: 'empty' });
        const options = sheetOptions(found, file.name);
        const sheet = { file: file.name, options, index: chosenByFile(options, found.kind, file.name) };
        sheets[found.kind] = sheet;
        apply(found.kind, sheet);
      } catch (error) {
        const code = error?.name === 'PasswordException' ? 'locked' : ['size', 'type', 'empty'].includes(error?.code) ? error.code : 'broken';
        failed.push({ name: file.name, code });
      }
      working = null;
      render();
    }
  }

  function add(files) {
    if (!files.length) return;
    failed = [];
    queue.push(...files);
    render();
    run();
  }

  const carriesFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
  let depth = 0;
  const hover = (on) => box.classList.toggle('is-over', on);
  root.addEventListener('dragenter', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    depth++;
    hover(true);
  });
  root.addEventListener('dragover', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  root.addEventListener('dragleave', (event) => {
    if (!carriesFiles(event)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) hover(false);
  });
  root.addEventListener('drop', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    depth = 0;
    hover(false);
    add([...event.dataTransfer.files]);
  });
  pick.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    add([...input.files]);
    input.value = '';
  });

  render();
  return { render, clearErrors() { failed = []; render(); } };
}
