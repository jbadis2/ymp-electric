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

export const isConfigured = Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.authDomain);
export const auth = isConfigured ? getAuth(initializeApp(FIREBASE_CONFIG)) : null;

/** E-mail/password accounts wait for the confirmation link; Google ones are verified. */
export const needsVerification = (user) => REQUIRE_VERIFIED_EMAIL && !user.emailVerified;

export function setHint(on) {
  try {
    if (on) localStorage.setItem(HINT_KEY, '1');
    else localStorage.removeItem(HINT_KEY);
  } catch { /* storage blocked */ }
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
