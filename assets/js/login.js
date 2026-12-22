/**
 * YMP Electric — login page (login.html): sign in, create an account (e-mail +
 * own password, or Google), new password by e-mail, and the "confirm your
 * e-mail" step. Opens dark unless the visitor chose otherwise (login-theme.js);
 * the switch at the top changes it and remembers the choice.
 * The Google and Facebook icons are shown but do nothing yet: Google starts
 * working once the Firebase project is set up; Facebook is a placeholder.
 * After signing in, the visitor chooses a tool from the main menu.
 */
import { LANGS, setLang, getLang, t, applyStatic } from './i18n.js?v=__BUILD__';
import { errorKey } from './auth-strings.js?v=__BUILD__';
import {
  isConfigured, keyEnabled, signInOn, checkAccessKey, KEY_USER, watchUser, needsVerification, setHint, setAuthLang,
  signIn, signUp, signInGoogle, resetPassword, sendVerification, signOutUser,
} from './auth.js?v=__BUILD__';
import { createFartPlayer } from './fart-sound.js?v=__BUILD__';

const LANG_KEY = 'ymp:lang';
const THEME_KEY = 'ymp:theme';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;

const $ = (sel) => document.querySelector(sel);

/* ── language (same storage as the tools page) ─────────────────────────── */
function initialLang() {
  try {
    const stored = localStorage.getItem(LANG_KEY);
    if (LANGS.includes(stored)) return stored;
  } catch { /* ignore */ }
  return (navigator.language || '').toLowerCase().startsWith('el') ? 'el' : 'en';
}
setLang(initialLang());

/* ── theme: dark by default here (login-theme.js), the visitor may switch ── */
$('#btn-theme').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? '#0a0b0a' : '#f4f5f2');
  try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
});

/* ── views: signin · signup · reset · verify ───────────────────────────── */
const form = $('#auth-form');
const resetForm = $('#reset-form');
const verifyView = $('#verify-view');
const tabs = [...document.querySelectorAll('[data-auth-tab]')];
const fields = {
  email: $('#f-email'),
  password: $('#f-password'),
  password2: $('#f-password2'),
  resetEmail: $('#f-reset-email'),
};
let view = 'signin';
let currentUser = null;
let pollTimer = 0;

function setView(next) {
  view = next;
  const isForm = next === 'signin' || next === 'signup';
  form.hidden = !isForm;
  resetForm.hidden = next !== 'reset';
  verifyView.hidden = next !== 'verify';
  $('.auth-tabs').hidden = !isForm;
  for (const b of tabs) b.setAttribute('aria-selected', String(b.dataset.authTab === next));
  for (const el of document.querySelectorAll('[data-only]')) el.hidden = el.dataset.only !== next;
  fields.password.autocomplete = next === 'signup' ? 'new-password' : 'current-password';
  // e-mail field: in "sign in" it also takes the username of the shared key
  const takesName = next === 'signin' && keyEnabled;
  fields.email.type = takesName ? 'text' : 'email';
  fields.email.autocomplete = takesName ? 'username' : 'email';
  fields.email.inputMode = takesName ? 'text' : 'email';
  $('#f-email-label').textContent = t(takesName ? 'auth.login' : 'auth.email');
  clearErrors();
  $('#reset-done').hidden = true;
  $('#verify-msg').hidden = true;
  renderTexts();
  clearInterval(pollTimer);
  if (next === 'verify') pollTimer = setInterval(checkVerified, 4000);
}

function renderTexts() {
  const titleKey = { signin: 'auth.title.signin', signup: 'auth.title.signup', reset: 'auth.title.reset', verify: 'auth.title.verify' }[view];
  $('#auth-title').textContent = t(titleKey);
  $('#auth-submit').textContent = t(view === 'signup' ? 'auth.submit.signup' : 'auth.submit.signin');
  const takesName = view === 'signin' && keyEnabled;
  $('#f-email-label').textContent = t(takesName ? 'auth.login' : 'auth.email');
  document.title = `${t('auth.page')} · YMP Electric`;
}

/* ── errors ────────────────────────────────────────────────────────────── */
function fieldError(input, key) {
  const box = input.closest('.field');
  box.classList.add('invalid');
  box.querySelector('.field-msg').textContent = t(key);
  input.setAttribute('aria-invalid', 'true');
}
function formError(el, key) {
  el.textContent = t(key);
  el.hidden = false;
}
function clearErrors() {
  for (const box of document.querySelectorAll('.auth .field.invalid')) {
    box.classList.remove('invalid');
    box.querySelector('.field-msg').textContent = '';
    box.querySelector('input').removeAttribute('aria-invalid');
  }
  for (const el of document.querySelectorAll('.auth-error')) { el.hidden = true; el.textContent = ''; }
}
for (const input of Object.values(fields)) {
  input.addEventListener('input', () => {
    const box = input.closest('.field');
    if (!box.classList.contains('invalid')) return;
    box.classList.remove('invalid');
    box.querySelector('.field-msg').textContent = '';
    input.removeAttribute('aria-invalid');
  });
}

function busy(container, on) {
  container.setAttribute('aria-busy', String(on));
  for (const b of container.querySelectorAll('button')) b.disabled = on;
}

/* ── after sign-in: open the main menu ─────────────────────────────────── */
function goToApp(kind = true) {
  setHint(kind);
  location.replace('./');
}

/* ── sign in / create account ──────────────────────────────────────────── */
const rejectedSound = createFartPlayer();      // only when the details are wrong

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors();
  const email = fields.email.value.trim();
  const password = fields.password.value;
  // Sign in with a name instead of an e-mail → the shared access key.
  const byKey = view === 'signin' && keyEnabled && !email.includes('@');
  let ok = true;
  if (byKey) { if (!email) { fieldError(fields.email, 'auth.err.login'); ok = false; } }
  else if (!EMAIL_RE.test(email)) { fieldError(fields.email, 'auth.err.email'); ok = false; }
  if (view === 'signup') {
    if (password.length < MIN_PASSWORD) { fieldError(fields.password, 'auth.err.short'); ok = false; }
    else if (fields.password2.value !== password) { fieldError(fields.password2, 'auth.err.match'); ok = false; }
  } else if (!password) {
    fieldError(fields.password, 'auth.err.password'); ok = false;
  }
  if (!ok) { form.querySelector('[aria-invalid="true"]')?.focus(); return; }

  busy(form, true);
  if (view === 'signin') rejectedSound.arm();
  if (byKey) {
    let checked = Boolean(window.crypto?.subtle);   // false: the check itself could not run
    const match = await checkAccessKey(email, password).catch(() => { checked = false; return false; });
    if (match) {
      try { localStorage.setItem(KEY_USER, email); } catch { /* ignore */ }
      goToApp('key');
      return;
    }
    formError($('#auth-error'), 'auth.err.key');
    if (checked) rejectedSound.play();
    busy(form, false);
    return;
  }
  try {
    if (view === 'signup') {
      const { user } = await signUp(email, password);
      if (needsVerification(user)) {
        await sendVerification(user).catch(() => {});
        showVerify(user);
      }
    } else {
      await signIn(email, password);
    }
    // watchUser() takes it from here (to the tools, or to the verify step)
  } catch (err) {
    const key = errorKey(err?.code);
    formError($('#auth-error'), key);
    if (key === 'auth.err.credentials') rejectedSound.play();
  } finally {
    busy(form, false);
  }
});

$('#btn-google').addEventListener('click', async () => {
  if (!isConfigured) return;                   // shown, not working yet
  clearErrors();
  busy(form, true);
  try {
    await signInGoogle();
  } catch (err) {
    formError($('#auth-error'), errorKey(err?.code));
  } finally {
    busy(form, false);
  }
});

for (const b of tabs) b.addEventListener('click', () => { if (view !== b.dataset.authTab) setView(b.dataset.authTab); });

$('#btn-show').addEventListener('click', () => {
  const show = fields.password.type === 'password';
  for (const f of [fields.password, fields.password2]) f.type = show ? 'text' : 'password';
  $('#btn-show').setAttribute('aria-pressed', String(show));
});

/* ── new password ──────────────────────────────────────────────────────── */
$('#btn-forgot').addEventListener('click', () => {
  fields.resetEmail.value = fields.email.value.trim();
  setView('reset');
  fields.resetEmail.focus();
});
$('#btn-back').addEventListener('click', () => { setView('signin'); fields.email.focus(); });

resetForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors();
  $('#reset-done').hidden = true;
  const email = fields.resetEmail.value.trim();
  if (!EMAIL_RE.test(email)) { fieldError(fields.resetEmail, 'auth.err.email'); fields.resetEmail.focus(); return; }
  busy(resetForm, true);
  try {
    await resetPassword(email);
    $('#reset-done').textContent = t('auth.reset.sent', { email });
    $('#reset-done').hidden = false;
  } catch (err) {
    formError($('#reset-error'), errorKey(err?.code));
  } finally {
    busy(resetForm, false);
  }
});

/* ── confirm your e-mail ───────────────────────────────────────────────── */
function showVerify(user) {
  currentUser = user;
  $('#verify-email').textContent = user.email || '';
  if (view !== 'verify') setView('verify');
}

async function checkVerified({ fromUser = false } = {}) {
  if (!currentUser) return;
  try {
    await currentUser.reload();
    if (!needsVerification(currentUser)) {
      await currentUser.getIdToken(true);
      goToApp();
    } else if (fromUser) {
      $('#verify-msg').textContent = t('auth.verify.pending');
      $('#verify-msg').hidden = false;
    }
  } catch (err) {
    if (fromUser) formError($('#verify-error'), errorKey(err?.code));
  }
}

$('#btn-verified').addEventListener('click', async () => {
  clearErrors();
  $('#verify-msg').hidden = true;
  busy(verifyView, true);
  await checkVerified({ fromUser: true });
  busy(verifyView, false);
});
$('#btn-resend').addEventListener('click', async () => {
  clearErrors();
  $('#verify-msg').hidden = true;
  busy(verifyView, true);
  try {
    await sendVerification(currentUser);
    $('#verify-msg').textContent = t('auth.verify.resent');
    $('#verify-msg').hidden = false;
  } catch (err) {
    formError($('#verify-error'), errorKey(err?.code));
  } finally {
    busy(verifyView, false);
  }
});
$('#btn-other').addEventListener('click', async () => {
  await signOutUser();
  currentUser = null;
  fields.password.value = '';
  fields.password2.value = '';
  setView('signin');
});

/* ── language switch ───────────────────────────────────────────────────── */
const langBtns = [...document.querySelectorAll('[data-lang]')];
function syncLang() {
  applyStatic();
  setAuthLang(getLang());
  for (const b of langBtns) b.setAttribute('aria-pressed', String(b.dataset.lang === getLang()));
  renderTexts();
  // messages on screen were in the other language: clear them
  clearErrors();
  $('#reset-done').hidden = true;
  $('#verify-msg').hidden = true;
}
langBtns.forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.lang === getLang()) return;
  setLang(b.dataset.lang);
  try { localStorage.setItem(LANG_KEY, b.dataset.lang); } catch { /* ignore */ }
  syncLang();
}));

/* ── boot ──────────────────────────────────────────────────────────────── */
$('#year').textContent = String(new Date().getFullYear());
syncLang();
setView('signin');

if (!signInOn) location.replace('./');           // sign-in off: nothing to sign in to
else if (!isConfigured) document.documentElement.classList.remove('auth-checking');
else watchUser((user) => {
  document.documentElement.classList.remove('auth-checking');
  if (!user) { setHint(false); return; }
  if (needsVerification(user)) showVerify(user);
  else goToApp();
});
