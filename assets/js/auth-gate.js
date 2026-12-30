(function () {
  try {
    var fb = window.YMP_FIREBASE;
    var on = fb && fb.config && fb.config.apiKey && fb.config.authDomain;
    if (!on) return;
    if (localStorage.getItem('ymp:auth') === '1') return;
    document.documentElement.classList.add('auth-leaving');
    location.replace(location.hash ? 'login.html' : 'assets/landing/');
  } catch (e) { }
})();
