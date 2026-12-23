/**
 * YMP Electric — the moving picture behind the login card: a camera flying
 * through a solar park, dusk in the dark theme and day in the light one.
 * The still picture (auth.css) is there from the first paint; the film is
 * fetched only when the page has loaded and is idle, and fades in once it
 * really plays. Whatever goes wrong (refused, missing, broken file), the still
 * simply stays. With reduced motion or data saving no film is fetched.
 */
const VIDEO = 'assets/video/';
const FILMS = ['dusk', 'day'];                 // scenes with a film; the others show their still
const VERSION = '?v=__BUILD__';
const SWITCH_MS = 800;                         // a little longer than the fade in auth.css

const root = document.documentElement;
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const link = navigator.connection;
const scenes = Object.fromEntries(['dusk', 'day'].map((name) => {
  const box = document.querySelector(`.auth-scene.is-${name}`);
  return [name, { name, box, video: box.querySelector('video'), failed: !FILMS.includes(name) }];
}));

const current = () => (root.dataset.theme === 'light' ? scenes.day : scenes.dusk);
const other = (scene) => (scene === scenes.day ? scenes.dusk : scenes.day);
const saving = () => Boolean(link?.saveData) || /2g$/.test(link?.effectiveType || '');
const filmAllowed = () => !calm.matches && !saving();

function fileOf(name) {
  const small = window.matchMedia('(max-width: 900px)').matches
    || link?.effectiveType === '3g';
  return `${VIDEO}park-${name}${small ? '-s' : ''}.mp4${VERSION}`;
}

for (const scene of Object.values(scenes)) {
  const { video, box } = scene;
  video.muted = true;
  video.addEventListener('playing', () => { if (filmAllowed()) box.classList.add('is-playing'); });
  video.addEventListener('error', () => {
    scene.failed = true;
    box.classList.remove('is-playing');
  });
}

/** Both films follow the same path: the new one goes on from the same spot. */
function followOn(video, from) {
  const at = from.currentTime;
  if (!at || !video.seekable.length || video.seekable.end(0) < at) return;
  video.currentTime = at;
}

function play(scene, from) {
  const { video } = scene;
  if (scene.failed || document.hidden || !filmAllowed()) return;
  if (!video.getAttribute('src')) {
    if (from) video.addEventListener('loadedmetadata', () => followOn(video, from), { once: true });
    video.src = fileOf(scene.name);
  } else if (from) followOn(video, from);
  video.play().catch(() => { /* refused or replaced: the still stays */ });
}

let started = false;
let restTimer = 0;

function update({ switched = false } = {}) {
  if (!started) return;
  clearTimeout(restTimer);
  const scene = current();
  const past = other(scene);
  if (document.hidden || !filmAllowed()) {
    for (const s of [scene, past]) {
      s.video.pause();
      if (!filmAllowed()) s.box.classList.remove('is-playing');
    }
    return;
  }
  play(scene, switched && past.box.classList.contains('is-playing') ? past.video : null);
  if (switched) restTimer = setTimeout(() => past.video.pause(), SWITCH_MS);
  else past.video.pause();
}

function start() {
  if (started) return;
  started = true;
  update();
  // the other still too, so that a theme switch has its picture at hand
  if (!saving()) for (const s of Object.values(scenes)) s.box.classList.add('is-ready');
}

new MutationObserver(() => {
  for (const s of Object.values(scenes)) s.box.classList.add('is-ready');
  update({ switched: true });
}).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
document.addEventListener('visibilitychange', () => update());
calm.addEventListener?.('change', () => update());

const whenIdle = () => (window.requestIdleCallback ? requestIdleCallback(start, { timeout: 1500 }) : setTimeout(start, 200));
if (document.readyState === 'complete') whenIdle();
else window.addEventListener('load', whenIdle, { once: true });
