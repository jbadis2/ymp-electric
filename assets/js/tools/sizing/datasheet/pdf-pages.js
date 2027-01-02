const VENDOR = new URL('../../../../vendor/pdfjs/', import.meta.url).href;
const MAX_PAGES = 120;

let library;

async function loadPdfLibrary() {
  library ??= import(`${VENDOR}pdf.min.mjs`).then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = `${VENDOR}pdf.worker.min.mjs`;
    return lib;
  }).catch((error) => {
    library = undefined;
    throw error;
  });
  return library;
}

export async function openPdf(data, lib) {
  const pdf = lib ?? await loadPdfLibrary();
  const task = pdf.getDocument({
    data, cMapUrl: `${VENDOR}cmaps/`, cMapPacked: true, standardFontDataUrl: `${VENDOR}standard_fonts/`, wasmUrl: `${VENDOR}wasm/`,
    useSystemFonts: true, disableFontFace: true, verbosity: 0,
  });
  return { doc: await task.promise, close: () => task.destroy() };
}

export async function pagesOf(doc) {
  const pages = [];
  for (let number = 1; number <= Math.min(doc.numPages, MAX_PAGES); number++) {
    const page = await doc.getPage(number);
    const { transform } = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    pages.push({ number, items: items.filter((item) => item.str).map((item) => place(item, transform)) });
    page.cleanup();
  }
  return pages;
}

export async function pdfPages(data, lib) {
  const { doc, close } = await openPdf(data, lib);
  try {
    return await pagesOf(doc);
  } finally {
    await close();
  }
}

function place({ str, width, transform: t }, v) {
  const a = v[0] * t[0] + v[2] * t[1];
  const b = v[1] * t[0] + v[3] * t[1];
  const c = v[0] * t[2] + v[2] * t[3];
  const d = v[1] * t[2] + v[3] * t[3];
  return {
    str, width,
    x: v[0] * t[4] + v[2] * t[5] + v[4],
    y: v[1] * t[4] + v[3] * t[5] + v[5],
    size: Math.hypot(c, d) || Math.hypot(a, b),
    turn: ((Math.round(Math.atan2(b, a) / (Math.PI / 2)) % 4) + 4) % 4,
  };
}
