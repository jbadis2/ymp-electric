(function () {
  try {
    var forced = /[?&]intro\b/.test(location.search);
    if (!forced && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var updated = /[?&]u=/.test(location.search);
    if (!forced && !updated && sessionStorage.getItem('ymp:intro')) return;
    sessionStorage.setItem('ymp:intro', '1');
    document.documentElement.classList.add('intro-play');
  } catch (e) { }
})();
