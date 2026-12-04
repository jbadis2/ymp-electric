/**
 * YMP Electric — shared i18n core (Greek / English).
 *
 * The shell registers its own strings here; every tool registers its strings
 * with registerStrings() (tool keys are prefixed: "pc." Pitch, "sz." Sizing).
 *
 * Static markup uses data attributes, filled by applyStatic():
 *   data-i18n="key"        → textContent
 *   data-i18n-html="key"   → innerHTML (only trusted strings from the dictionaries)
 *   data-i18n-title="key"  → title attribute
 *   data-i18n-aria="key"   → aria-label attribute
 * Dynamic texts use t(key, params) with {placeholders}.
 */

export const LANGS = /** @type {const} */ (['el', 'en']);
export const LOCALES = { el: 'el-GR', en: 'en-GB' };

const STRINGS = { el: {}, en: {} };

/** Merge a { el: {...}, en: {...} } dictionary into the global one. */
export function registerStrings(dict) {
  for (const lang of LANGS) Object.assign(STRINGS[lang], dict[lang] || {});
}

// Shell + strings shared by every tool.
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
    'home.eyebrow': 'YMP Electric · Εργαλεία',
    'home.title': 'Εργαλεία μελέτης φωτοβολταϊκών',
    'home.lead': 'Διάλεξε εργαλείο. Όλα τρέχουν στον browser σου και τα δεδομένα μένουν σε αυτόν.',
    'home.pitch': 'Απόσταση σειρών χωρίς σκίαση για επίπεδες στέγες, κεκλιμένες στέγες και προσόψεις.',
    'home.sizing': 'Πλαίσια, inverters και strings: πλήθος, ισχύς, λόγος DC/AC και όρια τάσης.',
    'home.sld': 'Μονογραμμικό σχέδιο με σύμβολα EN 60617, αυτόματη όδευση καλωδίων και εξαγωγή σε PDF και DXF για AutoCAD.',
    'home.open': 'Άνοιγμα',
    'share': 'Σύνδεσμος',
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
    'home.eyebrow': 'YMP Electric · Tools',
    'home.title': 'PV design tools',
    'home.lead': 'Pick a tool. Everything runs in your browser and your data stays there.',
    'home.pitch': 'Shade-free row spacing for flat roofs, pitched roofs and façades.',
    'home.sizing': 'Modules, inverters and strings: counts, power, DC/AC ratio and voltage limits.',
    'home.sld': 'Single-line diagrams with EN 60617 symbols, automatic cable routing, and PDF and DXF export for AutoCAD.',
    'home.open': 'Open',
    'share': 'Link',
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

/** Translate a key, replacing {name} placeholders with params. */
export function t(key, params = {}) {
  const s = STRINGS[current][key] ?? STRINGS.el[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in params ? String(params[k]) : `{${k}}`));
}

/** Locale-aware number formatter for the current language (no grouping). */
export function numberFormat(minFrac, maxFrac) {
  return new Intl.NumberFormat(LOCALES[current], {
    minimumFractionDigits: minFrac, maximumFractionDigits: maxFrac, useGrouping: false,
  });
}

/** Accepts both decimal separators ("2,5" and "2.5") and the unicode minus. */
export function parseNum(raw) {
  if (raw == null) return NaN;
  const s = String(raw).trim().replace(/\s/g, '').replace('−', '-').replace(',', '.');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  return Number(s);
}

/** Fill every element that carries a data-i18n* attribute. */
export function applyStatic(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
  document.documentElement.lang = current;
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.content = t('meta.description');
}
