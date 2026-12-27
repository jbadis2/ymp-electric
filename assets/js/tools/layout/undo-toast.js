import { t } from '../../i18n.js?v=__BUILD__';
import { countDeleted } from './selection-rules.js?v=__BUILD__';

const SHOWN = 10000;

export function createUndoToast(app) {
  const { $, F, mapEl } = app;
  const box = $('#ly-undo-toast'), text = $('#ly-undo-text'), button = $('#ly-undo-btn');
  let timer = null;

  function hideUndo() {
    clearTimeout(timer);
    box.hidden = true;
  }
  function toastUndo(message) {
    clearTimeout(timer);
    document.getElementById('toast')?.classList.remove('show');
    text.textContent = message;
    box.hidden = false;
    timer = setTimeout(hideUndo, SHOWN);
  }
  button.addEventListener('click', () => { hideUndo(); app.undo(); mapEl.focus(); });

  const countOf = (kind, n) => t(`ly.n.${kind}${n === 1 ? '.one' : ''}`, { n: F.int.format(n) });
  function toastDeleted(counts) {
    const list = countDeleted(counts);
    if (!list.length) return;
    const total = list.reduce((sum, [, n]) => sum + n, 0);
    toastUndo(t(total === 1 ? 'ly.deleted.one' : 'ly.deleted', { what: list.map(([kind, n]) => countOf(kind, n)).join(', ') }));
  }

  return { toastUndo, toastDeleted, hideUndo, onHistory: hideUndo, countOf };
}
