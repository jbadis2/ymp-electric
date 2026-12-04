/**
 * YMP Electric — brand intro "plasma pro" (design: ChatGPT, ymp-electric-plasma-pro.html).
 *
 * The sun mark charges, a branching discharge runs from the mark to "electric",
 * the letters switch on one after another and sparks fly off the impact point.
 * Then the overlay fades and reveals the app.
 *
 * - Plays on the first open of a visit when intro-gate.js set <html class="intro-play">.
 * - Clicking the YMP Electric logo in the top bar plays it again, with sound.
 * - Sound: one short soft "tsaf" on impact, synthesised with Web Audio (no audio file).
 *   Browsers only allow sound after the visitor has clicked something, so the
 *   automatic intro stays silent unless the browser already allows audio.
 * - A CSS failsafe hides the overlay after a few seconds even if this script never runs.
 */
(function () {
  var root = document.documentElement;
  var overlay = document.getElementById('ymp-intro');
  if (!overlay) return;

  var logo = overlay.querySelector('.ymp-intro-lockup');
  var mark = logo.querySelector('.ymp-intro-mark');
  var letters = logo.querySelector('.ymp-intro-letters');
  var discharge = logo.querySelector('.ymp-intro-discharge');
  var filaments = Array.prototype.slice.call(discharge.querySelectorAll('.ymp-intro-filament'));
  var leader = discharge.querySelector('.ymp-intro-leader');
  var launchHalo = discharge.querySelector('.ymp-intro-halo-launch');
  var impactHalo = discharge.querySelector('.ymp-intro-halo-impact');
  var sparkGroup = discharge.querySelector('.ymp-intro-sparks');
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Main discharge [progress along the line, offset in mark units]. The forks
  // leave from vertices of the trunk and fade in place.
  var trunk = [
    [0, 0], [.07, -4], [.12, -15], [.19, -10], [.23, 3], [.29, -4],
    [.35, 7], [.42, 3], [.46, -12], [.52, -7], [.57, -14],
    [.63, 2], [.69, -2], [.76, 11], [.81, 5], [.89, 11], [.94, -4], [1, 0],
  ];
  var forks = [
    { start: .19, delay: 16, points: [[.19, -10], [.24, -23], [.28, -20], [.32, -31], [.37, -34]] },
    { start: .42, delay: 23, points: [[.42, 3], [.45, 17], [.5, 14], [.55, 25], [.60, 27]] },
    { start: .69, delay: 12, points: [[.69, -2], [.73, -13], [.78, -10], [.84, -27]] },
  ];
  var sparks = [
    [34, -36, 7], [58, -22, 8], [91, -16, 11], [124, -22, 6],
    [33, 38, 6], [69, 25, 10], [108, 38, 8], [134, 13, 6],
    [-24, -23, 8], [-15, 23, 6], [50, -46, 7], [83, 49, 5],
  ].map(function (s, index) {
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('class', 'ymp-intro-afterglow');
    sparkGroup.appendChild(path);
    return { path: path, x: s[0], y: s[1], length: s[2], delay: (index % 4) * 17 };
  });

  var launch = 350;
  var travel = 340;
  var impact = launch + travel;
  var settle = impact + 410;   // last animation frame
  var hold = 380;              // keep the finished logo on screen
  var fade = 420;              // must match the CSS opacity transition
  var clamp = function (v) { return Math.max(0, Math.min(1, v)); };
  var geometry;
  var frame;
  var running = false;

  function measure() {
    var bounds = logo.getBoundingClientRect();
    var origin = mark.getBoundingClientRect();
    var target = letters.getBoundingClientRect();
    discharge.setAttribute('viewBox', '0 0 ' + bounds.width + ' ' + bounds.height);
    geometry = {
      startX: origin.left - bounds.left + origin.width * .83,
      startY: origin.top - bounds.top + origin.height * .49,
      endX: target.left - bounds.left + target.width * .042,
      endY: target.top - bounds.top + target.height * .57,
      unit: origin.width / 96,
    };
  }

  /* ── drawing ────────────────────────────────────────────────────────── */
  function filamentPath(points, head, tail) {
    if (tail === undefined) tail = points[0][0];
    var g = geometry;
    function project(command, progress, offset) {
      var x = g.startX + (g.endX - g.startX) * progress;
      var y = g.startY + (g.endY - g.startY) * progress + g.unit * offset;
      return command + x.toFixed(2) + ' ' + y.toFixed(2);
    }
    if (head <= tail) return '';
    var path = '';
    for (var i = 1; i < points.length; i++) {
      var previous = points[i - 1][0], height = points[i - 1][1];
      var progress = points[i][0], offset = points[i][1];
      if (tail >= progress) continue;
      var slope = (offset - height) / (progress - previous);
      if (!path) path = project('M', tail, height + (tail - previous) * slope);
      if (head < progress) return path + project('L', head, height + (head - previous) * slope);
      path += project('L', progress, offset);
    }
    return path;
  }

  function renderFilaments(elapsed) {
    var unit = geometry.unit;
    var progress = clamp((elapsed - launch) / travel);
    var coreFade = clamp(1 - (elapsed - impact) / 135);
    var core = filaments[0];
    core.setAttribute('d', coreFade > 0 ? filamentPath(trunk, progress) : '');
    core.setAttribute('stroke-width', Math.max(.85, 1.65 * unit));
    core.setAttribute('opacity', coreFade * clamp(progress * 10));

    var leaderFade = clamp(1 - (elapsed - impact) / 54);
    leader.setAttribute('d', leaderFade > 0 ? filamentPath(trunk, progress, Math.max(0, progress - .095)) : '');
    leader.setAttribute('stroke-width', Math.max(1.05, 2.15 * unit));
    leader.setAttribute('opacity', leaderFade * clamp(progress * 16));

    forks.forEach(function (fork, index) {
      var age = elapsed - launch - travel * fork.start - fork.delay;
      var end = fork.points[fork.points.length - 1][0];
      var head = fork.start + (end - fork.start) * clamp(age / 59);
      var fadeOut = clamp(1 - (age - 59) / 92);
      var line = filaments[index + 1];
      line.setAttribute('d', fadeOut > 0 ? filamentPath(fork.points, head) : '');
      line.setAttribute('stroke-width', Math.max(.53, .9 * unit));
      line.setAttribute('opacity', .84 * clamp(age / 21) * fadeOut);
    });
  }

  function renderSparks(elapsed) {
    var g = geometry;
    sparks.forEach(function (spark) {
      var raw = (elapsed - impact - spark.delay) / 360;
      if (raw < 0 || raw >= 1) { spark.path.setAttribute('d', ''); return; }
      var speed = 1 - Math.pow(1 - raw, 2.4);
      var x = g.endX + spark.x * speed * g.unit;
      var y = g.endY + (spark.y * speed + 17 * raw * raw) * g.unit;
      var trail = spark.length * (1 - raw) * g.unit * Math.sign(spark.x);
      spark.path.setAttribute('d', 'M' + (x - trail) + ' ' + (y - trail * .14)
        + ' Q' + (x - trail * .35) + ' ' + y + ' ' + x + ' ' + y);
      spark.path.setAttribute('stroke-width', Math.max(.55, g.unit * 1.25));
      spark.path.setAttribute('opacity', clamp(raw * 22) * Math.pow(1 - raw, 1.75));
    });
  }

  function drawHalo(halo, x, y, rx, ry, opacity) {
    halo.setAttribute('cx', x);
    halo.setAttribute('cy', y);
    halo.setAttribute('rx', rx);
    halo.setAttribute('ry', ry);
    halo.setAttribute('opacity', opacity);
  }

  function renderHalos(elapsed) {
    var g = geometry;
    var charging = clamp((elapsed - 190) / 315);
    var released = clamp((elapsed - impact) / 375);
    var shimmer = .52 + .16 * Math.sin(elapsed * .08);
    drawHalo(launchHalo, g.startX, g.startY, (18 + charging * 37) * g.unit,
      (16 + charging * 18) * g.unit, Math.sin(Math.PI * charging) * shimmer);
    drawHalo(impactHalo, g.endX + released * 37 * g.unit, g.endY, (26 + released * 107) * g.unit,
      (14 + released * 33) * g.unit, elapsed < impact ? 0 : .95 * Math.pow(1 - released, 1.72));
  }

  function clearDrawing() {
    filaments.forEach(function (p) { p.setAttribute('d', ''); });
    leader.setAttribute('d', '');
    sparks.forEach(function (s) { s.path.setAttribute('d', ''); });
    launchHalo.setAttribute('opacity', 0);
    impactHalo.setAttribute('opacity', 0);
  }

  /* ── sound: soft electric discharge (Web Audio) ─────────────────────── */
  var audio = null;
  var noise = null;

  function audioContext(fromClick) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audio && !fromClick) {
      // Do not even try when the browser would block it (keeps the console clean).
      var allowed = navigator.getAutoplayPolicy
        ? navigator.getAutoplayPolicy('audiocontext') === 'allowed'
        : !!(navigator.userActivation && navigator.userActivation.hasBeenActive);
      if (!allowed) return null;
    }
    try { audio = audio || new AC(); } catch (e) { return null; }
    return audio;
  }

  // One short, soft "tsaf" when the discharge hits "electric": a burst of noise
  // whose band falls from bright ("ts") to breathy ("af"). No hum, no machine.
  function dischargeSound(ctx) {
    var at = ctx.currentTime + .02 + impact / 1000;

    if (!noise) {
      noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * .5), ctx.sampleRate);
      var data = noise.getChannelData(0);
      for (var n = 0; n < data.length; n++) data[n] = Math.random() * 2 - 1;
    }

    var out = ctx.createGain();
    out.gain.setValueAtTime(.0001, at);
    out.gain.exponentialRampToValueAtTime(.32, at + .004);
    out.gain.exponentialRampToValueAtTime(.08, at + .05);
    out.gain.exponentialRampToValueAtTime(.0001, at + .2);
    out.connect(ctx.destination);

    var band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = .8;
    band.frequency.setValueAtTime(7000, at);
    band.frequency.exponentialRampToValueAtTime(1300, at + .15);
    band.connect(out);

    var src = ctx.createBufferSource();
    src.buffer = noise;
    src.connect(band);
    src.start(at);
    src.stop(at + .22);
  }

  /* ── playback ───────────────────────────────────────────────────────── */
  function finish() {
    cancelAnimationFrame(frame);
    root.classList.remove('intro-play');
    overlay.classList.remove('is-out');
    logo.classList.remove('playing', 'lit');
    clearDrawing();
    running = false;
  }

  function fadeOut() {
    overlay.classList.add('is-out');
    setTimeout(finish, fade);
  }

  function animate(ctx) {
    clearDrawing();
    logo.classList.remove('playing', 'lit');
    measure();
    void logo.offsetWidth;   // restart the CSS entrance on replay
    logo.classList.add('playing');
    if (ctx) { try { dischargeSound(ctx); } catch (e) { /* silent intro */ } }
    var started = performance.now();
    var lit = false;
    function tick(now) {
      var elapsed = now - started;
      renderFilaments(elapsed);
      renderHalos(elapsed);
      if (elapsed >= impact) renderSparks(elapsed);
      if (!lit && elapsed >= impact) { logo.classList.add('lit'); lit = true; }
      if (elapsed < settle) frame = requestAnimationFrame(tick);
      else setTimeout(fadeOut, hold);
    }
    frame = requestAnimationFrame(tick);
  }

  function play(fromClick) {
    if (running) return;
    running = true;
    root.classList.add('intro-play');
    var ctx = audioContext(fromClick);
    if (ctx && ctx.state !== 'running') {
      var go = function () { if (!go.done) { go.done = true; animate(ctx.state === 'running' ? ctx : null); } };
      ctx.resume().then(go, go);
      setTimeout(go, 250);   // never hold the animation for the audio
    } else {
      animate(ctx);
    }
  }

  // Clicking the logo replays the intro, now with sound (a click unlocks audio).
  var brand = document.querySelector('.brand');
  if (brand) {
    brand.addEventListener('click', function (e) {
      if (reducedMotion.matches || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      play(true);
    });
  }

  if (!root.classList.contains('intro-play')) return;

  // First open: start once the brand font is ready, so the discharge hits the right letters.
  var begun = false;
  function start() { if (!begun) { begun = true; play(false); } }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(start);
    setTimeout(start, 700);   // do not wait for slow font loading
  } else {
    start();
  }
  if (window.ResizeObserver) new ResizeObserver(function () { if (running && geometry) measure(); }).observe(logo);
})();
