(function () {
  try {
    var fb = window.YMP_FIREBASE, key = window.YMP_KEY;
    var on = (fb && fb.config && fb.config.apiKey) || (key && key.hash);
    if (!on) return;
    if (localStorage.getItem('ymp:auth')) return;
    document.documentElement.classList.add('auth-leaving');
    location.replace('login.html');
  } catch (e) { }
})();
