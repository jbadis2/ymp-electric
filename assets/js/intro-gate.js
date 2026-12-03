/**
 * YMP Electric — intro gate. Loaded as a tiny blocking script in <head> so the
 * decision is made before the first paint (no flash of the page or the intro).
 *
 * The brand intro (design: ChatGPT, "plasma"; runs in intro.js) plays once per
 * browser session. It is skipped for prefers-reduced-motion, and can be forced
 * with ?intro in the URL. The overlay hides itself through CSS even if the
 * module scripts fail to run.
 */
(function () {
  try {
    var forced = /[?&]intro\b/.test(location.search);
    if (!forced && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!forced && sessionStorage.getItem('ymp:intro')) return;
    sessionStorage.setItem('ymp:intro', '1');
    document.documentElement.classList.add('intro-play');
  } catch (e) { /* storage blocked → no intro */ }
})();
