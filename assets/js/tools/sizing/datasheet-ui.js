import { validate } from './calc.js?v=__BUILD__';
import { analyseDatasheet, datasheetFields, specifications } from './datasheet.js?v=__BUILD__';
import { DatasheetError, readDatasheet } from './datasheet-pdf.js?v=__BUILD__';
import { getLocale, t } from './i18n.js?v=__BUILD__';

const fieldLabels = { C12: 'pdf.efficiency', C18: 'pdf.acPower', C21: 'pdf.lowVoltage', C22: 'pdf.highVoltage' };

function option(value, text) {
  return new Option(text, value);
}

function makeReviewRow(spec, picker, previous, numberFormat, updateAction) {
  const { field, note } = spec;
  const unit = datasheetFields[picker.kind][field];
  const display = value => typeof value === 'number'
    ? [numberFormat.format(value), unit].filter(Boolean).join(' ') : value;
  const options = spec.options.filter(({ value }) => !validate({ [field]: value }).length);
  const row = document.createElement('li');
  const heading = document.createElement('div');
  heading.className = 'sz-datasheet-line';
  const title = document.createElement('span');
  title.className = 'lbl';
  title.textContent = t(fieldLabels[field] ?? `field.${field}`);
  const evidence = document.createElement('span');
  evidence.className = 'hint sz-datasheet-evidence';
  heading.append(title);
  row.append(heading, evidence);
  if (!options.length) {
    evidence.textContent = note
      ? `${t('pdf.manual')} · ${t('pdf.page', note)}` : t('pdf.manual');
    return row;
  }
  if (options.length === 1 && options[0].certain) {
    const [match] = options;
    const value = document.createElement('strong');
    value.className = 'sz-datasheet-value';
    value.textContent = display(match.value);
    heading.append(value);
    evidence.textContent = t('pdf.found', match);
    picker.accepted.set(field, match.value);
    return row;
  }

  const select = document.createElement('select');
  select.className = 'sz-datasheet-select';
  select.setAttribute('aria-label', title.textContent);
  evidence.id = `sz-datasheet-source-${field}`;
  select.setAttribute('aria-describedby', evidence.id);
  select.append(option('', t('pdf.confirm')));
  options.forEach((match, index) => {
    select.append(option(String(index), `${display(match.value)} · ${t('pdf.page', match)}`));
  });
  function showEvidence() {
    const selected = select.value === '' ? null : options[Number(select.value)];
    evidence.textContent = selected ? t('pdf.found', selected) : t('pdf.review');
    if (selected) picker.accepted.set(field, selected.value);
    else picker.accepted.delete(field);
    updateAction();
  }
  const chosen = options.findIndex(match => match.value === previous);
  if (chosen >= 0) select.value = String(chosen);
  select.addEventListener('change', showEvidence);
  row.insertBefore(select, evidence);
  showEvidence();
  return row;
}

export function setupDatasheets(form, onApply) {
  const resets = [];
  const translations = [];
  for (const card of form.querySelectorAll('[data-datasheet]')) {
    const kind = card.dataset.datasheet;
    const fileInput = card.querySelector('input[type="file"]');
    const drop = card.querySelector('.sz-datasheet-drop');
    const status = card.querySelector('[data-datasheet-status]');
    const review = card.querySelector('[data-datasheet-review]');
    const modelField = card.querySelector('[data-datasheet-model]');
    const modelSelect = modelField.querySelector('select');
    const list = card.querySelector('ul');
    const apply = card.querySelector('[data-datasheet-apply]');
    const actions = card.querySelector('[data-datasheet-actions]');
    const applyError = card.querySelector('[data-datasheet-apply-error]');
    const picker = { kind, accepted: new Map() };
    let active;
    let analysis;
    let statusKey = '';
    let fileName = '';

    function showStatus(key = statusKey) {
      statusKey = key;
      status.textContent = key ? t(key) : fileName;
    }

    function updateAction() {
      const lower = picker.accepted.get('C21');
      const upper = picker.accepted.get('C22');
      const inconsistent = Number.isFinite(lower) && Number.isFinite(upper) && lower >= upper;
      if (applyError) applyError.textContent = inconsistent ? t('pdf.range') : '';
      apply.disabled = picker.accepted.size === 0 || inconsistent;
    }

    function renderSpecs(preserve = false) {
      const previous = preserve ? new Map(picker.accepted) : new Map();
      picker.accepted.clear();
      const modelRequired = analysis.models.length > 1 && !modelSelect.value;
      const rows = modelRequired ? [] : specifications(analysis, modelSelect.value);
      const format = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 12, useGrouping: false });
      list.replaceChildren(...rows.map(spec => makeReviewRow(spec, picker, previous.get(spec.field), format, updateAction)));
      actions.hidden = modelRequired;
      updateAction();
    }

    function clearReview() {
      analysis = null;
      picker.accepted.clear();
      review.hidden = true;
      list.replaceChildren();
      updateAction();
    }

    async function read(file) {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      clearReview();
      fileName = file.name;
      showStatus('pdf.reading');
      status.classList.remove('sz-bad');
      try {
        const pages = await readDatasheet(file, controller.signal);
        if (controller.signal.aborted) return;
        analysis = analyseDatasheet(kind, pages);
        if (!analysis.candidates.length) {
          showStatus('pdf.noMatches');
          return;
        }
        showStatus('');
        modelField.hidden = analysis.models.length < 2;
        modelSelect.replaceChildren(
          option('', '—'),
          ...analysis.models.map(({ name, code }) => option(name, name === code ? name : `${name} · ${code}`)),
        );
        if (analysis.models.length === 1) modelSelect.value = analysis.models[0].name;
        review.hidden = false;
        renderSpecs();
      } catch (error) {
        if (controller.signal.aborted) return;
        status.classList.add('sz-bad');
        showStatus(error.name === 'PasswordException' ? 'pdf.password'
          : error instanceof DatasheetError ? error.message : 'pdf.error');
      }
    }

    fileInput.addEventListener('change', () => {
      const file = fileInput.files[0];
      fileInput.value = '';
      if (file) read(file);
    });
    for (const event of ['dragenter', 'dragover']) {
      drop.addEventListener(event, e => {
        e.preventDefault();
        drop.classList.add('sz-dragover');
      });
    }
    drop.addEventListener('dragleave', e => {
      if (!(e.relatedTarget instanceof Node) || !drop.contains(e.relatedTarget)) drop.classList.remove('sz-dragover');
    });
    drop.addEventListener('drop', e => {
      e.preventDefault();
      drop.classList.remove('sz-dragover');
      const files = e.dataTransfer.files;
      if (files.length === 1) read(files[0]);
      else if (files.length > 1) showStatus('pdf.single');
    });
    modelSelect.addEventListener('change', () => {
      if (analysis) renderSpecs();
    });
    apply.addEventListener('click', () => {
      if (!picker.accepted.size) return;
      const fields = Object.keys(datasheetFields[kind]);
      onApply(Object.fromEntries(fields.map(field => [field, picker.accepted.get(field) ?? ''])));
      showStatus('pdf.applied');
    });
    resets.push(() => {
      active?.abort();
      clearReview();
      fileName = '';
      showStatus('');
      status.classList.remove('sz-bad');
      fileInput.value = '';
    });
    translations.push(() => {
      showStatus();
      if (!review.hidden) renderSpecs(true);
    });
  }
  return {
    reset: () => resets.forEach(reset => reset()),
    translate: () => translations.forEach(translate => translate()),
  };
}
