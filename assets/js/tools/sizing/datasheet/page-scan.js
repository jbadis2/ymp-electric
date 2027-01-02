const VENDOR = new URL('../../../../vendor/tesseract/', import.meta.url).href;
export const SHARP = [4, 3.2, 4.8];
const MAX_PIXELS = 24e6;
const LANES = () => ((navigator.hardwareConcurrency ?? 2) >= 8 && (navigator.deviceMemory ?? 8) >= 8 ? 3 : (navigator.hardwareConcurrency ?? 2) >= 4 ? 2 : 1);

const linesOf = (blocks) => (blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines));

function tidy(text) {
  return text.replace(/^[|[\]_]+(?=.)|[|_]+$/g, '')
    .replace(/(?<![\d/])([1-9])\/(\d00)(?!\d)/g, '$1,$2')
    .replace(/(\d)%\/?[°º]?[CK]?$/, '$1%/°C')
    .replace(/^[iIl1]{1,3}V$/, '');
}

function itemsOf(blocks, scale) {
  const items = [];
  for (const { words, baseline } of linesOf(blocks)) {
    const heights = words.map((word) => word.bbox.y1 - word.bbox.y0).sort((a, b) => a - b);
    const size = heights[heights.length >> 1] / 0.74 / scale;
    const slope = (baseline.y1 - baseline.y0) / Math.max(1, baseline.x1 - baseline.x0);
    for (const { text, bbox, confidence } of words) {
      const str = tidy(text);
      if (!/[\p{L}\d/%+-]/u.test(str) || confidence < (/\d/.test(str) ? 5 : 20)) continue;
      const middle = (bbox.x0 + bbox.x1) / 2;
      const base = Math.abs(slope) < 0.05 && !/^[\dA-Z%.+-]+$/.test(str) ? baseline.y0 + slope * (middle - baseline.x0) : bbox.y1;
      items.push({ str, confidence, x: bbox.x0 / scale, width: (bbox.x1 - bbox.x0) / scale, y: base / scale, size, turn: 0 });
    }
  }
  return items;
}

export function foreign(blocks) {
  const words = linesOf(blocks).flatMap((line) => line.words).filter((word) => /\p{L}{4}/u.test(word.text));
  return words.length > 8 && words.filter((word) => word.confidence > 80).length < 0.62 * words.length;
}

export function scannedItems(latin, greek, scale) {
  const base = itemsOf(latin, scale);
  if (!greek) return base;
  const over = (a, b) => Math.abs(a.y - b.y) < 0.6 * b.size && Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.4 * b.width;
  const extra = itemsOf(greek, scale).filter((item) => /[\u0370-\u03ff]{3}/.test(item.str) && /[^ΑΒΕΖΗΙΚΜΝΟΡΤΥΧA-Z\d\W_]|[ΓΔΘΛΞΠΣΦΨΩ]/u.test(item.str)
    && item.confidence > 35 && !base.some((other) => over(item, other) && other.confidence > item.confidence));
  return [...base.filter((item) => /^[\d.,%/+-]+$/.test(item.str) || !extra.some((other) => over(other, item))), ...extra];
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(src));
    document.head.append(script);
  });
}

async function startWorker(language) {
  if (!window.Tesseract) await loadScript(`${VENDOR}tesseract.min.js`);
  const worker = await window.Tesseract.createWorker([language], 1, {
    workerPath: `${VENDOR}worker.min.js`, corePath: `${VENDOR}core`, langPath: `${VENDOR}lang`, workerBlobURL: false, cacheMethod: 'none',
  });
  await worker.setParameters({ tessedit_pageseg_mode: '11', user_defined_dpi: '288' });
  return worker;
}

export function pageScanner(doc) {
  const workers = new Map();
  const free = Array.from({ length: LANES() }, (_, lane) => lane);
  const waiting = [];
  let closed = false;
  const enter = () => new Promise((resolve) => {
    if (free.length) resolve(free.shift());
    else waiting.push(resolve);
  });
  const leave = (lane) => {
    if (waiting.length) waiting.shift()(lane);
    else free.push(lane);
  };
  const workerFor = (language, lane) => {
    const key = `${language}${lane}`;
    if (!workers.has(key)) workers.set(key, startWorker(language));
    return workers.get(key);
  };
  return {
    lanes: free.length,
    async scan(number, pass = 0) {
      const lane = await enter();
      try {
        if (closed) throw new Error('closed');
        return await this.read(number, pass, lane);
      } finally {
        leave(lane);
      }
    },
    async read(number, pass, lane) {
      const page = await doc.getPage(number);
      const plain = page.getViewport({ scale: 1 });
      const scale = Math.min(SHARP[pass], Math.sqrt(MAX_PIXELS / (plain.width * plain.height)));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport, background: '#ffffff' }).promise;
      const read = async (language) => (await (await workerFor(language, lane)).recognize(canvas, {}, { blocks: true })).data.blocks;
      const latin = await read('eng');
      const greek = foreign(latin) ? await read('ell') : null;
      canvas.width = 0;
      return { number, items: scannedItems(latin, greek, scale) };
    },
    async close() {
      closed = true;
      await Promise.all([...workers.values()].map((worker) => worker.then((ready) => ready.terminate()).catch(() => {})));
      workers.clear();
    },
  };
}
