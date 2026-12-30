import {
  isConfigured, watchUser, needsVerification, setHint, signOutUser,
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

if (isConfigured) {
  watchUser((user) => {
    if (!user || needsVerification(user)) { toLogin(); return; }
    setHint(true);
    showAccount(user.displayName || user.email || '', user.email || '');
  });
}
