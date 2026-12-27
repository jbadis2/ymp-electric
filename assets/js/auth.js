import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signOut,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
const { config: FIREBASE_CONFIG = {}, requireVerifiedEmail: REQUIRE_VERIFIED_EMAIL = true } = window.YMP_FIREBASE || {};

export const HINT_KEY = 'ymp:auth';
export const KEY_USER = 'ymp:auth-user';

const ACCESS_KEY = window.YMP_KEY || {};
export const keyEnabled = Boolean(ACCESS_KEY.hash && ACCESS_KEY.salt);

export const isConfigured = Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.authDomain);
export const signInOn = isConfigured || keyEnabled;
export const auth = isConfigured ? getAuth(initializeApp(FIREBASE_CONFIG)) : null;

export const needsVerification = (user) => REQUIRE_VERIFIED_EMAIL && !user.emailVerified;

export function setHint(on) {
  try {
    if (on) localStorage.setItem(HINT_KEY, on === 'key' ? 'key' : '1');
    else { localStorage.removeItem(HINT_KEY); localStorage.removeItem(KEY_USER); }
  } catch { }
}
export function getHint() {
  try { return localStorage.getItem(HINT_KEY); } catch { return null; }
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function checkAccessKey(username, password) {
  if (!keyEnabled || !crypto?.subtle) return false;
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', enc.encode(`${username.trim().toLowerCase()}\n${password}`), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(ACCESS_KEY.salt.match(/../g).map((h) => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ACCESS_KEY.iterations }, material, 256);
  return hex(bits) === ACCESS_KEY.hash;
}

export function setAuthLang(lang) {
  if (auth) auth.languageCode = lang;
}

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

export async function sendVerification(user) {
  const url = new URL('login.html', location.href).href;
  try {
    await sendEmailVerification(user, { url });
  } catch (err) {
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
