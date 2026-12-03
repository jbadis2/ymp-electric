/** Read PDF text from a local File, using the bundled PDF.js worker. */
const vendor = relative => new URL(`../../../vendor/pdfjs/${relative}`, import.meta.url).href;
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MAX_PAGES = 30;

export class DatasheetError extends Error {}

export async function readDatasheet(file, signal) {
  if (!file || !/\.pdf$/i.test(file.name)) throw new DatasheetError('pdf.single');
  if (file.size > MAX_FILE_SIZE) throw new DatasheetError('pdf.size');
  const data = new Uint8Array(await file.arrayBuffer());
  const signature = new TextDecoder().decode(data.subarray(0, 1024));
  if (!signature.includes('%PDF-')) throw new DatasheetError('pdf.invalid');
  signal.throwIfAborted();

  const { getDocument, GlobalWorkerOptions } = await import('../../../vendor/pdfjs/pdf.min.mjs');
  GlobalWorkerOptions.workerSrc = vendor('pdf.worker.min.mjs');
  signal.throwIfAborted();
  const task = getDocument({ data, useWasm: false, stopAtErrors: true, isEvalSupported: false });
  let destruction;
  const release = () => {
    destruction ??= task.destroy().catch(() => {});
    return destruction;
  };
  signal.addEventListener('abort', release, { once: true });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new DatasheetError('pdf.pages');
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      pages.push({ number, items });
      page.cleanup();
    }
    if (!pages.some(({ items }) => items.some(item => item.str?.trim()))) {
      throw new DatasheetError('pdf.scan');
    }
    return pages;
  } finally {
    signal.removeEventListener('abort', release);
    await release();
  }
}
