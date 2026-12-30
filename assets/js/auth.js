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

export const isConfigured = Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.authDomain);
export const auth = isConfigured ? getAuth(initializeApp(FIREBASE_CONFIG)) : null;

export const needsVerification = (user) => REQUIRE_VERIFIED_EMAIL && !user.emailVerified;

export function setHint(on) {
  try {
    localStorage.removeItem('ymp:auth-user');
    if (on) localStorage.setItem(HINT_KEY, '1');
    else localStorage.removeItem(HINT_KEY);
  } catch { }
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
