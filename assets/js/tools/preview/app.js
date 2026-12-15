import { registerStrings, t } from '../../i18n.js?v=__BUILD__';

registerStrings({
  el: {
    'tool.preview': 'Κλειδωμένο εργαλείο',
    'preview.code': 'Κωδικός πρόσβασης',
    'preview.open': 'Είσοδος',
    'preview.invalid': 'Ο κωδικός δεν είναι σωστός.',
    'preview.unavailable': 'Δεν ήταν δυνατή η φόρτωση. Δοκιμάστε ξανά.',
  },
  en: {
    'tool.preview': 'Locked tool',
    'preview.code': 'Access code',
    'preview.open': 'Open',
    'preview.invalid': 'Incorrect access code.',
    'preview.unavailable': 'The preview could not be loaded. Try again.',
  },
});

// Secondary UI gate for the preview on the static site.
const CODE_DIGEST = 'de3cf63079ee801bc23578304c7009af91034e76dd210ad762326949863efcd7';

export function createPreviewTool({ root }) {
  const gate = root.querySelector('#preview-gate');
  const input = root.querySelector('#preview-code');
  const submit = gate.querySelector('button');
  const error = root.querySelector('#preview-error');
  const content = root.querySelector('#preview-content');
  let preview;
  let errorKey;
  let attempt = 0;

  function showError(key) {
    errorKey = key;
    error.textContent = key ? t(key) : '';
    input.setAttribute('aria-invalid', String(key === 'preview.invalid'));
  }

  function onHide() {
    attempt++;
    content.hidden = true;
    preview?.hide();
    gate.hidden = false;
    input.value = '';
    submit.disabled = false;
    showError();
  }

  gate.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (gate.hidden || root.hidden || submit.disabled) return;
    const request = ++attempt;
    submit.disabled = true;
    showError();
    try {
      const code = new TextEncoder().encode(`ymp-preview:${input.value.trim().toLowerCase()}`);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', code));
      if (request !== attempt) return;
      const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (hex !== CODE_DIGEST) {
        showError('preview.invalid');
        input.select();
        return;
      }
      if (!preview) {
        const { createEditor } = await import('./editor.js?v=__BUILD__');
        if (request !== attempt) return;
        preview = createEditor(content);
      }
      gate.hidden = true;
      content.hidden = false;
      input.value = '';
      preview.show();
    } catch {
      if (request !== attempt) return;
      content.hidden = true;
      gate.hidden = false;
      showError('preview.unavailable');
      input.focus();
    } finally {
      if (request === attempt) submit.disabled = false;
    }
  });

  return {
    onShow() {
      if (!gate.hidden) input.focus({ preventScroll: true });
    },
    onHide,
    onLangChange() {
      showError(errorKey);
      if (!content.hidden) preview?.refresh();
    },
  };
}
