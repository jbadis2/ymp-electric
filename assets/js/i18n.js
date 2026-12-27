export const LANGS = (['el', 'en']);
export const LOCALES = { el: 'el-GR', en: 'en-GB' };

const STRINGS = { el: {}, en: {} };

export function registerStrings(dict) {
  for (const lang of LANGS) Object.assign(STRINGS[lang], dict[lang] || {});
}

registerStrings({
  el: {
    'meta.description': 'Εργαλεία μελέτης φωτοβολταϊκών της YMP Electric: απόσταση σειρών χωρίς σκίαση (pitch), διαστασιολόγηση πλαισίων, inverters και strings, και μονογραμμικό σχέδιο με εξαγωγή PDF και DXF.',
    'skip': 'Μετάβαση στο περιεχόμενο',
    'lang.aria': 'Γλώσσα',
    'tools.aria': 'Εργαλείο',
    'tool.pitch': 'Pitch Calculator',
    'tool.pitch.sub': 'Απόσταση σειρών',
    'tool.sizing': 'PV Sizing',
    'tool.sizing.sub': 'Πλαίσια, inverters, strings',
    'tool.sld': 'SLD Editor',
    'tool.sld.sub': 'Μονογραμμικό, PDF, DXF',
    'tool.home': 'Εργαλεία',
    'home.title': 'Εργαλειοθήκη',
    'home.btn': 'Κεντρικό μενού',
    'home.btn.title': 'Επιστροφή στο κεντρικό μενού',
    'share': 'Αποστολή με σύνδεσμο',
    'share.title': 'Αντιγραφή συνδέσμου με τα τρέχοντα δεδομένα',
    'print': 'Εκτύπωση / PDF',
    'print.title': 'Εκτύπωση ή αποθήκευση ως PDF',
    'theme.aria': 'Εναλλαγή φωτεινού / σκοτεινού θέματος',
    'reset': 'Επαναφορά',
    'err.required': 'Συμπληρώστε αριθμό.',
    'err.range': 'Επιτρεπτό εύρος {min} – {max}.',
    'err.integer': 'Ακέραιος αριθμός.',
    'toast.reset': 'Οι τιμές επανήλθαν στις προεπιλογές.',
    'toast.copied': 'Ο σύνδεσμος αντιγράφηκε.',
    'prompt.copy': 'Αντιγράψτε τον σύνδεσμο:',
    'auth.account': 'Λογαριασμός',
    'auth.signout': 'Αποσύνδεση',
  },
  en: {
    'meta.description': 'YMP Electric PV design tools: shade-free row spacing (pitch), sizing of modules, inverters and strings, and single-line diagrams with PDF and DXF export.',
    'skip': 'Skip to content',
    'lang.aria': 'Language',
    'tools.aria': 'Tool',
    'tool.pitch': 'Pitch Calculator',
    'tool.pitch.sub': 'Row spacing',
    'tool.sizing': 'PV Sizing',
    'tool.sizing.sub': 'Modules, inverters, strings',
    'tool.sld': 'SLD Editor',
    'tool.sld.sub': 'Single-line, PDF, DXF',
    'tool.home': 'Tools',
    'home.title': 'Toolbox',
    'home.btn': 'Main menu',
    'home.btn.title': 'Back to the main menu',
    'share': 'Send as link',
    'share.title': 'Copy a link with the current inputs',
    'print': 'Print / PDF',
    'print.title': 'Print or save as PDF',
    'theme.aria': 'Toggle light / dark theme',
    'reset': 'Reset',
    'err.required': 'Enter a number.',
    'err.range': 'Allowed range {min} – {max}.',
    'err.integer': 'Whole number only.',
    'toast.reset': 'Inputs reset to defaults.',
    'toast.copied': 'Link copied.',
    'prompt.copy': 'Copy the link:',
    'auth.account': 'Account',
    'auth.signout': 'Sign out',
  },
});

let current = 'el';

export function setLang(lang) {
  current = LANGS.includes(lang) ? lang : 'el';
  return current;
}

export function getLang() {
  return current;
}

export function inEnglish(run) {
  const before = current;
  current = 'en';
  try { return run(); } finally { current = before; }
}

export function t(key, params = {}) {
  const s = STRINGS[current][key] ?? STRINGS.el[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in params ? String(params[k]) : `{${k}}`));
}

export function numberFormat(minFrac, maxFrac) {
  return new Intl.NumberFormat(LOCALES[current], {
    minimumFractionDigits: minFrac, maximumFractionDigits: maxFrac, useGrouping: false,
  });
}

export function parseNum(raw) {
  if (raw == null) return NaN;
  const s = String(raw).trim().replace(/\s/g, '').replace('−', '-').replace(',', '.');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  return Number(s);
}

export function applyStatic(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
  document.documentElement.lang = current;
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.content = t('meta.description');
}
