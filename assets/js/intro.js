/**
 * YMP Electric — brand intro "String".
 *
 * The symbol is one line. It grows like a snake from the bottom, bar by bar to
 * the top, glows once softly, then the overlay fades and reveals the app.
 *
 * - Plays on the first open of a visit when intro-gate.js set <html class="intro-play">.
 * - Clicking the YMP Electric logo in the top bar plays it again.
 * - A tab opened in the background waits until it is seen; leaving the tab
 *   while the intro plays ends it.
 * - A CSS failsafe hides the overlay after a few seconds even if this script never runs.
 */
(function () {
  var root = document.documentElement;
  var overlay = document.getElementById('ymp-intro');
  if (!overlay) return;

  var line = overlay.querySelector('.ymp-intro-line');    // the line and the light on its tip
  var tip = overlay.querySelector('.ymp-intro-tip');
  var tipLight = document.getElementById('ympIntroTipLight');
  var path = document.getElementById('ympIntroPath');
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  var DRAW = 1600, GLOW = 600, FADE = 400;                // ms; GLOW and FADE as in styles.css
  var WIDTH = 7, STEPS = 240;
  var TURNS = [33, 93.6, 157.4, 218.1];                   // middle of each turn, along the line
  var running = false, frame = 0, timer = 0, length = 0, times = null;

  // Moment (0 to 1) at which the tip reaches each step of the line: a gentle
  // start, a little slower through the turns, a soft landing.
  function plan() {
    length = path.getTotalLength();
    times = [0];
    for (var i = 1; i <= STEPS; i++) {
      var at = length * (i - .5) / STEPS;
      var speed = Math.min(1, .3 + at / 32) * Math.min(1, .16 + (length - at) / 52);
      TURNS.forEach(function (turn) { speed *= 1 - .4 * Math.exp(-Math.pow((at - turn) / 9, 2)); });
      times[i] = times[i - 1] + 1 / speed;
    }
    times = times.map(function (t) { return t / times[STEPS]; });
  }

  function reached(t) {
    var i = 1;
    while (i < STEPS && times[i] < t) i++;
    return length * (i - 1 + (t - times[i - 1]) / (times[i] - times[i - 1])) / STEPS;
  }

  function draw(elapsed) {
    var drawn = Math.max(.01, reached(elapsed / DRAW));
    var point = path.getPointAtLength(drawn);
    line.setAttribute('stroke-width', WIDTH * Math.min(1, elapsed / 140));
    line.setAttribute('stroke-dasharray', drawn + ' ' + (length + WIDTH));
    tipLight.setAttribute('cx', point.x);
    tipLight.setAttribute('cy', point.y);
    tip.setAttribute('opacity', Math.min(1, (length - drawn) / 36));
  }

  function finish() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    root.classList.remove('intro-play');
    overlay.classList.remove('is-lit', 'is-out');
    line.setAttribute('stroke-width', 0);
    running = false;
  }

  function glow() {
    line.setAttribute('stroke-width', WIDTH);
    line.removeAttribute('stroke-dasharray');             // the complete symbol, no dash left
    tip.setAttribute('opacity', 0);
    overlay.classList.add('is-lit');
    timer = setTimeout(function () {
      overlay.classList.add('is-out');
      timer = setTimeout(finish, FADE);
    }, GLOW);
  }

  function play() {
    if (running) return;
    running = true;
    root.classList.add('intro-play');
    if (!times) plan();
    var elapsed = 0, last = 0;
    frame = requestAnimationFrame(function tick(now) {
      // A frame counts for 50 ms at most: the line never jumps while the app loads.
      if (last) elapsed += Math.min(50, now - last);
      last = now;
      if (elapsed >= DRAW) return glow();
      draw(elapsed);
      frame = requestAnimationFrame(tick);
    });
  }

  // Clicking the logo replays the intro.
  var brand = document.querySelector('.brand');
  if (brand) {
    brand.addEventListener('click', function (e) {
      if (reducedMotion.matches || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      play();
    });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (running) finish(); }
    else if (overlay.classList.contains('is-waiting')) { overlay.classList.remove('is-waiting'); play(); }
  });

  if (!root.classList.contains('intro-play')) return;
  if (document.hidden) overlay.classList.add('is-waiting');
  else play();
})();
