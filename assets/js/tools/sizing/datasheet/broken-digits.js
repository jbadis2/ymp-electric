const CODE = /[\u0002-\u0008\u000b\u000c\u000e-\u001f\ue000-\uf8ff]/;
const CODES = new RegExp(CODE.source, 'g');

const marks = (text) => [...text.replace(/[\s\u0001\u00a0]/g, '')];
const broken = (item) => item.turn === 0 && CODE.test(item.str);

function seenOver(item, scanned) {
  return scanned.filter((other) => {
    const middle = other.x + other.width / 2;
    return Math.abs(other.y - item.y) < 0.5 * item.size && middle > item.x - 0.3 * item.size && middle < item.x + item.width + 0.3 * item.size;
  }).sort((a, b) => a.x - b.x).map((other) => other.str).join('');
}

export function learnedDigits(items, scanned) {
  const votes = new Map();
  for (const item of items.filter(broken)) {
    const own = marks(item.str);
    const seen = marks(seenOver(item, scanned).replace(/[\u2010-\u2015\u2212]/g, '-'));
    if (own.length !== seen.length) continue;
    own.forEach((mark, i) => {
      if (!CODE.test(mark)) return;
      if (!votes.has(mark)) votes.set(mark, new Map());
      votes.get(mark).set(seen[i], (votes.get(mark).get(seen[i]) ?? 0) + 1);
    });
  }
  const learned = new Map();
  for (const [mark, seen] of votes) {
    const total = [...seen.values()].reduce((a, b) => a + b, 0);
    const [best, count] = [...seen].sort((a, b) => b[1] - a[1])[0];
    if (count >= 3 && count >= 0.7 * total) learned.set(mark, best);
  }
  const digits = [...learned.values()].filter((value) => /\d/.test(value));
  return digits.length >= 4 && new Set(digits).size === digits.length ? learned : null;
}

export function repairedPage(page, scan) {
  const learned = learnedDigits(page.items, scan.items);
  if (!learned) return null;
  const hurt = page.items.filter(broken);
  const known = hurt.filter((item) => item.str.match(CODES).every((mark) => learned.has(mark)));
  if (known.length < 0.8 * hurt.length) return null;
  const items = page.items.map((item) => (known.includes(item) ? { ...item, str: item.str.replace(CODES, (mark) => learned.get(mark)) } : item))
    .filter((item) => !broken(item));
  return { ...page, items, doubtful: false, repaired: true };
}
