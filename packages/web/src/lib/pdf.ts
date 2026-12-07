// PDF 底图只在浏览器里渲染：PDF.js 动态加载，Worker 也跟着按需下载，
// 不把 PDF 解析塞进服务端，也不把整包 PDF.js 塞进主 chunk。
export interface PdfPageRender {
  page: number;
  pageCount: number;
  pageRotation: 0 | 90 | 180 | 270;
  width: number;
  height: number;
  blob: Blob;
}

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;

async function loadPdfjs(): Promise<typeof import('pdfjs-dist')> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [pdfjs, worker] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

function normalizedRotation(value: number): 0 | 90 | 180 | 270 {
  const normalized = ((Math.round(value) % 360) + 360) % 360;
  return normalized === 90 || normalized === 180 || normalized === 270 ? normalized : 0;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PDF 页面渲染后无法导出 PNG'));
    }, 'image/png');
  });
}

/**
 * 把 PDF 的指定页渲染成 PNG。最长边限制在 maxEdge，避免 1:1 总图把
 * 浏览器内存打满；页面自带旋转由 getViewport 一并处理，输出像素已经正向。
 */
export async function renderPdfPage(
  source: Blob,
  pageNumber: number,
  maxEdge = 4096,
): Promise<PdfPageRender> {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await source.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  try {
    const doc = await loadingTask.promise;
    const pageCount = doc.numPages;
    const page = Math.min(Math.max(1, Math.trunc(pageNumber)), pageCount);
    const pdfPage = await doc.getPage(page);
    const base = pdfPage.getViewport({ scale: 1 });
    const scale = Math.min(3, Math.max(0.5, maxEdge / Math.max(base.width, base.height)));
    const viewport = pdfPage.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    await pdfPage.render({ canvas, viewport, background: '#ffffff' }).promise;
    const blob = await canvasToBlob(canvas);
    pdfPage.cleanup();
    return {
      page,
      pageCount,
      pageRotation: normalizedRotation(pdfPage.rotate),
      width: canvas.width,
      height: canvas.height,
      blob,
    };
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }
}
