/**
 * YMP Electric — brand intro "plasma" (design: ChatGPT, ymp-electric-plasma.html).
 *
 * The mark and "YMP" settle in, plasma filaments discharge from the sun mark
 * towards "electric", which lights up on impact. Then the overlay fades and
 * reveals the app. Runs only when intro-gate.js set <html class="intro-play">;
 * otherwise the overlay is removed straight away. A CSS failsafe hides the
 * overlay after a few seconds even if this script never runs.
 */
(function () {
  var root = document.documentElement;
  var overlay = document.getElementById('ymp-intro');
  if (!overlay) return;

  function finish() {
    root.classList.remove('intro-play');
    overlay.remove();
  }
  if (!root.classList.contains('intro-play')) { overlay.remove(); return; }

  var logo = overlay.querySelector('.ymp-intro-lockup');
  var mark = logo.querySelector('.ymp-intro-mark');
  var letters = logo.querySelector('.ymp-intro-letters');
  var discharge = logo.querySelector('.ymp-intro-discharge');
  var filaments = Array.prototype.slice.call(discharge.querySelectorAll('.ymp-intro-filament'));
  var wisps = Array.prototype.slice.call(discharge.querySelectorAll('.ymp-intro-afterglow'));

  var arcs = [
    { offset: 0, arch: -9, amp: 10, tail: 0.51, width: 1.55, alpha: 1 },
    { offset: 20, arch: 22, amp: 14, tail: 0.46, width: 0.95, alpha: 0.82 },
    { offset: 33, arch: -26, amp: 12, tail: 0.40, width: 0.82, alpha: 0.75 },
    { offset: 52, arch: 7, amp: 19, tail: 0.34, width: 0.68, alpha: 0.63 },
  ];
  var launch = 250;
  var travel = 440;
  var impact = launch + travel;
  var settle = impact + 340;   // last filament frame
  var hold = 380;              // keep the finished logo on screen
  var fade = 420;              // must match the CSS opacity transition
  var clamp = function (v) { return Math.max(0, Math.min(1, v)); };
  var geometry;

  function measure() {
    var bounds = logo.getBoundingClientRect();
    var origin = mark.getBoundingClientRect();
    var target = letters.getBoundingClientRect();
    discharge.setAttribute('viewBox', '0 0 ' + bounds.width + ' ' + bounds.height);
    geometry = {
      startX: origin.left - bounds.left + origin.width * 0.83,
      startY: origin.top - bounds.top + origin.height * 0.49,
      endX: target.left - bounds.left + target.width * 0.045,
      endY: target.top - bounds.top + target.height * 0.55,
      unit: origin.width / 96,
    };
  }

  function filamentPath(start, end, arc, time, index) {
    var g = geometry;
    var samples = 24;
    var path = '';
    for (var point = 0; point <= samples; point++) {
      var progress = start + (end - start) * point / samples;
      var envelope = Math.pow(Math.sin(progress * Math.PI), 0.7);
      var flicker = 0.58 * Math.sin(progress * 56 + index * 2.4 - time * 0.022)
        + 0.26 * Math.sin(progress * 111 - index * 1.3 + time * 0.018);
      var x = g.startX + (g.endX - g.startX) * progress;
      var y = g.startY + (g.endY - g.startY) * progress + g.unit * envelope * (arc.arch + arc.amp * flicker);
      path += (point === 0 ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2);
    }
    return path;
  }

  function renderFilaments(elapsed) {
    arcs.forEach(function (arc, index) {
      var raw = (elapsed - launch - arc.offset) / travel;
      var head = clamp(raw);
      var tail = clamp(raw - arc.tail);
      var opacity = arc.alpha * clamp(raw * 8) * clamp((1 + arc.tail - raw) / arc.tail);
      var line = filaments[index];
      line.setAttribute('d', head > tail ? filamentPath(tail, head, arc, elapsed, index) : '');
      line.setAttribute('stroke-width', Math.max(0.54, arc.width * geometry.unit));
      line.setAttribute('opacity', opacity);
    });
  }

  function renderWisps(elapsed) {
    var progress = clamp((elapsed - impact) / 210);
    var g = geometry;
    wisps.forEach(function (wisp, index) {
      var spread = (index + 2.2) * 13 * progress * g.unit;
      var bend = Math.sin(index * 2.2 + 1) * spread * 0.42;
      wisp.setAttribute('d', 'M' + (g.endX + spread * 0.2) + ' ' + g.endY
        + ' Q' + (g.endX + spread * 0.5) + ' ' + (g.endY + bend * 0.15) + ', '
        + (g.endX + spread * 0.71) + ' ' + (g.endY + bend * 0.49)
        + ' L' + (g.endX + spread) + ' ' + (g.endY + bend));
      wisp.setAttribute('stroke-width', Math.max(0.55, g.unit * 0.85));
      wisp.setAttribute('opacity', elapsed < impact ? 0 : 0.75 * (1 - progress));
    });
  }

  function fadeOut() {
    overlay.classList.add('is-out');
    setTimeout(finish, fade);
  }

  function play() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      logo.classList.add('playing', 'lit');
      setTimeout(fadeOut, 600);
      return;
    }
    measure();
    logo.classList.add('playing');
    var started = performance.now();
    var lit = false;
    function tick(now) {
      var elapsed = now - started;
      renderFilaments(elapsed);
      if (elapsed >= impact) renderWisps(elapsed);
      if (!lit && elapsed >= impact) { logo.classList.add('lit'); lit = true; }
      if (elapsed < settle) requestAnimationFrame(tick);
      else setTimeout(fadeOut, hold);
    }
    requestAnimationFrame(tick);
  }

  // Start once the brand font is ready, so the filaments hit the right letters.
  var started = false;
  function start() { if (!started) { started = true; play(); } }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(start);
    setTimeout(start, 700);   // do not wait for slow font loading
  } else {
    start();
  }
  if (window.ResizeObserver) new ResizeObserver(function () { if (geometry) measure(); }).observe(logo);
})();
