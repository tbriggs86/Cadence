// Cadence — on-device screenshot reading (Tesseract compiled to WebAssembly, vendored).
// Images never leave the browser: the OCR engine, its worker and its language data are all
// served from this site and run locally.
let workerP = null;
let progressCb = null;

function loadScript(src) {
  return new Promise((res, rej) => {
    if (window.Tesseract) return res();
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load the text-recognition engine.'));
    document.head.append(s);
  });
}

async function getWorker() {
  if (workerP) return workerP;
  const base = new URL('../vendor/tesseract/', import.meta.url).href;
  workerP = (async () => {
    await loadScript(base + 'tesseract.min.js');
    return window.Tesseract.createWorker('eng', 1, {
      workerPath: base + 'worker.min.js', corePath: base + 'core', langPath: base + 'lang', workerBlobURL: false, gzip: true,
      logger: (m) => { if (progressCb && m.status === 'recognizing text') progressCb(m.progress); },
    });
  })();
  workerP.catch(() => { workerP = null; });
  return workerP;
}

/** Decode, scale to a readable size, and return a canvas plus a compact JPEG for encrypted storage. */
export async function prepareImage(file) {
  const bmp = await createImageBitmap(file);
  const target = Math.min(1600, Math.max(1100, bmp.width));
  const scale = target / bmp.width;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close && bmp.close();
  return canvas;
}
export const canvasToJpeg = (canvas, quality = 0.72) => new Promise((res) => canvas.toBlob((b) => res(b), 'image/jpeg', quality));

/** Returns { text, lines: [{ text, x0, y0, x1, y1 }], width, height }. */
export async function readImage(canvas, onProgress) {
  const worker = await getWorker();
  progressCb = onProgress || null;
  try {
    const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
    const lines = [];
    for (const block of data.blocks || []) for (const p of block.paragraphs || []) for (const l of p.lines || []) {
      if (!l.text || !l.text.trim() || l.confidence < 30) continue;
      lines.push({ text: l.text.trim(), x0: l.bbox.x0, y0: l.bbox.y0, x1: l.bbox.x1, y1: l.bbox.y1 });
    }
    lines.sort((a, b) => a.y0 - b.y0);
    return { text: (data.text || '').trim(), lines, width: canvas.width, height: canvas.height };
  } finally { progressCb = null; }
}

export async function shutdown() {
  if (!workerP) return;
  try { (await workerP).terminate(); } catch { /* already gone */ }
  workerP = null;
}
