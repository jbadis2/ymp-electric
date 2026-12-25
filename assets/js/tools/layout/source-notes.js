/**
 * PV Layout — what has to be known about an imported file, in its panel: the coordinate system it was read in,
 * with a list to change it, and what is missing or uncertain, until it is dismissed.
 */
import { t } from '../../i18n.js?v=__BUILD__';

/** "ΕΓΣΑ87", and "ΕΓΣΑ87 (assumed)" when nothing in the file says so. */
export const systemName = (sys) => t(`ly.sys.${sys}`);
export const systemRead = ({ crs, by }) => (by === 'assumed' ? t('ly.sys.assumed', { sys: systemName(crs) }) : systemName(crs));

/** Fills `el`; onSystem(sys) and onSeen() are called for the list and the dismiss button, `closable`: also without notes. */
export function renderSource(el, { crs, by, choices, notes, onSystem, onSeen, closable = false }) {
  const row = document.createElement('label');
  row.className = 'ly-src-sys';
  const name = document.createElement('span');
  name.textContent = t('ly.sys');
  row.append(name);
  if (choices.length > 1) {
    const list = document.createElement('select');
    for (const sys of choices) list.add(new Option(systemName(sys), sys, false, sys === crs));
    list.value = crs;
    list.addEventListener('change', () => onSystem(list.value));
    row.append(list);
    if (by === 'assumed') {
      const tag = document.createElement('i');
      tag.textContent = t('ly.sys.guess');
      row.append(tag);
    }
  } else {
    const fixed = document.createElement('b');
    fixed.textContent = systemRead({ crs, by });
    row.append(fixed);
  }
  const parts = [row];
  if (notes.length || closable) {
    const box = document.createElement('div');
    box.className = 'ly-src-notes';
    box.setAttribute('role', 'note');
    const ul = document.createElement('ul');
    for (const text of notes) { const li = document.createElement('li'); li.textContent = text; ul.append(li); }
    const seen = document.createElement('button');
    seen.type = 'button';
    seen.className = 'ly-zone-del';
    seen.title = t('ly.src.seen');
    seen.setAttribute('aria-label', seen.title);
    seen.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    seen.addEventListener('click', onSeen);
    if (notes.length) { box.append(ul, seen); parts.push(box); } else row.append(seen);
  }
  el.replaceChildren(...parts);
}

/** "The drawing also names UTM 34N" */
export const alsoNote = (also) => (also.length ? [t('ly.src.also', { list: also.map(systemName).join(', ') })] : []);

/** What an imported drawing lacks, a line for each kind. */
export function drawingNotes(u, int) {
  const n = (v) => int.format(v), out = [];
  if (u.cut) out.push(t('ly.src.cut'));
  if (u.broken) out.push(t('ly.src.broken', { n: n(u.broken) }));
  if (u.dropped) out.push(t('ly.src.dropped', { n: n(u.dropped) }));
  const missing = Object.entries(u.missing).sort((a, b) => b[1] - a[1])
    .map(([type, k]) => `${n(k)} ${type === 'BLOCK' || type === 'XREF' ? t(`ly.src.${type}`) : type}`);
  if (missing.length) out.push(t('ly.src.missing', { list: missing.join(', ') }));
  if (u.skipped) out.push(t('ly.src.skipped', { n: n(u.skipped) }));
  return [...out, ...alsoNote(u.also)];
}
