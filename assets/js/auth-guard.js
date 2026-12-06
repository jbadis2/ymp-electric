/**
 * YMP Electric — guard of the tools page (index.html). Confirms the account
 * with Firebase, fills the account menu in the top bar (e-mail + sign out) and
 * sends anyone not signed in, or not yet verified, to login.html. A browser
 * that came in with the shared key (access-key.js) needs no Firebase account.
 */
import {
  isConfigured, signInOn, watchUser, needsVerification, setHint, getHint, signOutUser, NEXT_KEY, KEY_USER,
} from './auth.js?v=__BUILD__';

const $ = (sel) => document.querySelector(sel);

function toLogin() {
  setHint(false);
  try { sessionStorage.setItem(NEXT_KEY, location.hash); } catch { /* ignore */ }
  document.documentElement.classList.add('auth-leaving');
  location.replace('login.html');
}

const box = $('#account');
const btn = $('#btn-account');
const menu = $('#account-menu');

function openMenu(open) {
  menu.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
}
btn.addEventListener('click', (e) => { e.stopPropagation(); openMenu(menu.hidden); });
document.addEventListener('click', (e) => { if (!box.contains(e.target)) openMenu(false); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !menu.hidden) { openMenu(false); btn.focus(); }
});
$('#btn-signout').addEventListener('click', async () => {
  await signOutUser();
  location.replace('login.html');
});

function showAccount(name, label = name) {
  $('#account-email').textContent = label;
  $('#account-initial').textContent = (name || '?').trim().charAt(0).toUpperCase();
  btn.title = label;
  box.hidden = false;
}

const hint = getHint();
if (!signInOn) {
  // sign-in off: the tools stay open, no account menu
} else if (hint === 'key') {
  let name = '';
  try { name = localStorage.getItem(KEY_USER) || ''; } catch { /* ignore */ }
  showAccount(name || '?');
} else if (!isConfigured) {
  toLogin();                                    // only the shared key is on, and it was not used
} else {
  watchUser((user) => {
    if (!user || needsVerification(user)) { toLogin(); return; }
    setHint(true);
    showAccount(user.displayName || user.email || '', user.email || '');
  });
}
