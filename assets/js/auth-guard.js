import {
  isConfigured, signInOn, watchUser, needsVerification, setHint, getHint, signOutUser, KEY_USER,
} from './auth.js?v=__BUILD__';

const $ = (sel) => document.querySelector(sel);

function toLogin() {
  setHint(false);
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
} else if (hint === 'key') {
  let name = '';
  try { name = localStorage.getItem(KEY_USER) || ''; } catch { }
  showAccount(name || '?');
} else if (!isConfigured) {
  toLogin();
} else {
  watchUser((user) => {
    if (!user || needsVerification(user)) { toLogin(); return; }
    setHint(true);
    showAccount(user.displayName || user.email || '', user.email || '');
  });
}
