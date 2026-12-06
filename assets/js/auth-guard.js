/**
 * YMP Electric — guard of the tools page (index.html). Confirms the account
 * with Firebase, fills the account menu in the top bar (e-mail + sign out) and
 * sends anyone not signed in, or not yet verified, to login.html.
 */
import { isConfigured, watchUser, needsVerification, setHint, signOutUser, NEXT_KEY } from './auth.js?v=__BUILD__';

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

// Sign-in off (no Firebase project yet): the tools stay open, no account menu.
if (isConfigured) watchUser((user) => {
  if (!user || needsVerification(user)) { toLogin(); return; }
  setHint(true);
  const email = user.email || '';
  $('#account-email').textContent = email;
  $('#account-initial').textContent = (user.displayName || email || '?').trim().charAt(0).toUpperCase();
  btn.title = email;
  box.hidden = false;
});
