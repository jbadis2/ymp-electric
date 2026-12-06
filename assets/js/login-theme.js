/**
 * YMP Electric — theme of the login page, set before the first paint (a tiny
 * blocking script in <head> of login.html). The visitor's own choice (the same
 * "ymp:theme" the tools use) wins; without one the login page opens dark.
 */
(function () {
  var theme = 'dark';
  try {
    var saved = localStorage.getItem('ymp:theme');
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch (e) { /* storage blocked → dark */ }
  document.documentElement.dataset.theme = theme;
})();
