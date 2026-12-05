/**
 * YMP Electric — terms-of-use gate. Tiny blocking script in <head>: decides
 * before the first paint whether the visitor has accepted the current version
 * of the Terms of Use. If not, <html class="terms-pending"> hides every part of
 * the page except the terms dialog (built by terms.js), so no tool can be seen
 * or used before acceptance — deep links (#tool=…) included.
 *
 * Keep TERMS_VERSION in step with the VERSION constant in terms.js: raising it
 * asks every visitor to accept again.
 */
(function () {
  var TERMS_VERSION = '1.0';
  var accepted = false;
  try {
    var rec = JSON.parse(localStorage.getItem('ymp:terms') || 'null');
    accepted = !!(rec && rec.version === TERMS_VERSION);
  } catch (e) { /* storage blocked → ask on every visit */ }
  if (!accepted) document.documentElement.classList.add('terms-pending');
})();
