/**
 * YMP Electric — sign-in core (Firebase Authentication), shared by the login
 * page (login.js) and the guard of the tools page (auth-guard.js).
 *
 * The Firebase SDK comes from Google's CDN (gstatic); the CSP of both pages
 * allows it. A small localStorage flag ("ymp:auth") remembers that this browser
 * is signed in, so the tools page can decide before the first paint whether to
 * send the visitor to login.html (auth-gate.js); Firebase then confirms it.
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signOut,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  GoogleAuthProvider,
  signInWithPopup,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
// Project settings come from firebase-config.js (a plain script loaded in <head>).
const { config: FIREBASE_CONFIG = {}, requireVerifiedEmail: REQUIRE_VERIFIED_EMAIL = true } = window.YMP_FIREBASE || {};

export const HINT_KEY = 'ymp:auth';
export const NEXT_KEY = 'ymp:next';
export const KEY_USER = 'ymp:auth-user';

/* Shared access key (access-key.js): one username + password for everyone who knows it. */
const ACCESS_KEY = window.YMP_KEY || {};
export const keyEnabled = Boolean(ACCESS_KEY.hash && ACCESS_KEY.salt);

export const isConfigured = Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.authDomain);
/** Sign-in is on with a Firebase project, a shared key, or both. */
export const signInOn = isConfigured || keyEnabled;
export const auth = isConfigured ? getAuth(initializeApp(FIREBASE_CONFIG)) : null;

/** E-mail/password accounts wait for the confirmation link; Google ones are verified. */
export const needsVerification = (user) => REQUIRE_VERIFIED_EMAIL && !user.emailVerified;

/** Remembers how this browser signed in: '1' Firebase account, 'key' shared key. */
export function setHint(on) {
  try {
    if (on) localStorage.setItem(HINT_KEY, on === 'key' ? 'key' : '1');
    else { localStorage.removeItem(HINT_KEY); localStorage.removeItem(KEY_USER); }
  } catch { /* storage blocked */ }
}
export function getHint() {
  try { return localStorage.getItem(HINT_KEY); } catch { return null; }
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** True when username + password match the shared key (compared as a PBKDF2 hash). */
export async function checkAccessKey(username, password) {
  if (!keyEnabled || !crypto?.subtle) return false;
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', enc.encode(`${username.trim().toLowerCase()}\n${password}`), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(ACCESS_KEY.salt.match(/../g).map((h) => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ACCESS_KEY.iterations }, material, 256);
  return hex(bits) === ACCESS_KEY.hash;
}

/** Language of the e-mails Firebase sends (verification, password reset). */
export function setAuthLang(lang) {
  if (auth) auth.languageCode = lang;
}

/** Calls back with the signed-in user, or null. Sign-in off (no project values): null. */
export function watchUser(cb) {
  if (!auth) { queueMicrotask(() => cb(null)); return () => {}; }
  return onAuthStateChanged(auth, cb);
}

function requireAuth() {
  if (!auth) throw Object.assign(new Error('not configured'), { code: 'ymp/not-configured' });
  return auth;
}

export const signUp = (email, password) => createUserWithEmailAndPassword(requireAuth(), email, password);
export const signIn = (email, password) => signInWithEmailAndPassword(requireAuth(), email, password);
export const resetPassword = (email) => sendPasswordResetEmail(requireAuth(), email);

export function signInGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(requireAuth(), provider);
}

/** Sends the confirmation e-mail; its "Continue" link leads back to login.html. */
export async function sendVerification(user) {
  const url = new URL('login.html', location.href).href;
  try {
    await sendEmailVerification(user, { url });
  } catch (err) {
    // domain not in the Authorized domains list → send the plain e-mail instead
    if (err?.code === 'auth/unauthorized-continue-uri' || err?.code === 'auth/invalid-continue-uri') {
      await sendEmailVerification(user);
    } else {
      throw err;
    }
  }
}

export async function signOutUser() {
  setHint(false);
  if (auth) await signOut(auth);
}
