/**
 * YMP Electric — sign-in gate. A tiny blocking script in <head> of index.html,
 * run before anything is painted: a browser that has never signed in goes
 * straight to login.html (the address after # is kept, to come back to it).
 * With no Firebase project (firebase-config.js) and no shared key
 * (access-key.js), sign-in is off and nothing happens.
 * A signed-in browser opens the tools at once; auth-guard.js then confirms the
 * account with Firebase and sends the visitor to login.html if it is not valid.
 */
(function () {
  try {
    var fb = window.YMP_FIREBASE, key = window.YMP_KEY;
    var on = (fb && fb.config && fb.config.apiKey) || (key && key.hash);
    if (!on) return;                                       // sign-in off
    if (localStorage.getItem('ymp:auth')) return;
    sessionStorage.setItem('ymp:next', location.hash);
    document.documentElement.classList.add('auth-leaving');
    location.replace('login.html');
  } catch (e) { /* storage blocked → auth-guard.js decides */ }
})();
