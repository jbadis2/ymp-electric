/**
 * YMP Electric — intro gate. Loaded as a tiny blocking script in <head> so the
 * decision is made before the first paint (no flash of the page or the intro).
 *
 * The brand intro (the "String" symbol draws itself; runs in intro.js) plays
 * once per browser session. It is skipped for prefers-reduced-motion, and can
 * be forced with ?intro in the URL. The overlay hides itself through CSS even
 * if intro.js fails to run.
 */
(function () {
  try {
    var forced = /[?&]intro\b/.test(location.search);
    if (!forced && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var updated = /[?&]u=/.test(location.search);   // shell.js just moved to a newer build, cutting the intro
    if (!forced && !updated && sessionStorage.getItem('ymp:intro')) return;
    sessionStorage.setItem('ymp:intro', '1');
    document.documentElement.classList.add('intro-play');
  } catch (e) { /* storage blocked → no intro */ }
})();
