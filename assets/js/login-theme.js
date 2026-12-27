(function () {
  var theme = 'dark';
  try {
    var saved = localStorage.getItem('ymp:theme');
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch (e) { }
  document.documentElement.dataset.theme = theme;
})();
