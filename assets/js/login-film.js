const VIDEO = 'assets/video/';
const VERSION = '?v=__BUILD__';

const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const link = navigator.connection;
const box = document.querySelector('.auth-scene');
const video = box.querySelector('video');
let failed = false;
let started = false;

const saving = () => Boolean(link?.saveData) || /2g$/.test(link?.effectiveType || '');
const filmAllowed = () => !calm.matches && !saving();

function fileOf() {
  const small = window.matchMedia('(max-width: 900px)').matches
    || link?.effectiveType === '3g';
  return `${VIDEO}park-dusk${small ? '-s' : ''}.mp4${VERSION}`;
}

video.muted = true;
video.addEventListener('playing', () => { if (filmAllowed()) box.classList.add('is-playing'); });
video.addEventListener('error', () => {
  failed = true;
  box.classList.remove('is-playing');
});

function update() {
  if (!started) return;
  if (document.hidden || !filmAllowed()) {
    video.pause();
    if (!filmAllowed()) box.classList.remove('is-playing');
    return;
  }
  if (failed) return;
  if (!video.getAttribute('src')) video.src = fileOf();
  video.play().catch(() => { });
}

function start() {
  if (started) return;
  started = true;
  update();
}

document.addEventListener('visibilitychange', update);
calm.addEventListener?.('change', update);

const whenIdle = () => (window.requestIdleCallback ? requestIdleCallback(start, { timeout: 1500 }) : setTimeout(start, 200));
if (document.readyState === 'complete') whenIdle();
else window.addEventListener('load', whenIdle, { once: true });
