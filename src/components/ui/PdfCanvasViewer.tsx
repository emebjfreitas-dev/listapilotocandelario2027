import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface PdfCanvasViewerProps {
  pdfBytes?: Uint8Array | null;
  pdfUrl?: string;
  title?: string;
  className?: string;
  externalFallbackUrl?: string;
  onRenderError?: (message: string) => void;
}

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.25;
const ZOOM_STEP = 0.25;

function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  // PNG
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP (RIFF....WEBP)
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export const PdfCanvasViewer: React.FC<PdfCanvasViewerProps> = ({
  pdfBytes,
  pdfUrl,
  title = 'Visualização de PDF',
  className = '',
  externalFallbackUrl,
  onRenderError,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pagesHostRef = useRef<HTMLDivElement | null>(null);

  const [resolvedBytes, setResolvedBytes] = useState<Uint8Array | null>(pdfBytes || null);
  const [imageObjectUrl, setImageObjectUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [renderedPages, setRenderedPages] = useState<number>(0);
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [containerWidth, setContainerWidth] = useState<number>(0);

  // Mede a largura disponível do visor para ajustar a página proporcionalmente
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.max(240, Math.floor(el.clientWidth - 28));
      setContainerWidth((prev) => (Math.abs(prev - next) >= 12 ? next : prev));
    };

    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => updateWidth());
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  // Resolve bytes a partir da prop pdfBytes ou de pdfUrl (blob:/data:/http)
  useEffect(() => {
    let cancelled = false;

    if (pdfBytes && pdfBytes.byteLength > 0) {
      setResolvedBytes(pdfBytes);
      setErrorMsg(null);
      return;
    }

    if (!pdfUrl) {
      setResolvedBytes(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    fetch(pdfUrl)
      .then(async (res) => {
        if (!res.ok) throw new Error(`Falha ao carregar documento (HTTP ${res.status}).`);
        const buf = await res.arrayBuffer();
        if (cancelled) return;
        setResolvedBytes(new Uint8Array(buf));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível preparar o arquivo PDF para exibição.';
        setErrorMsg(msg);
        setLoading(false);
        onRenderError?.(msg);
      });

    return () => {
      cancelled = true;
    };
  }, [pdfBytes, pdfUrl, onRenderError]);

  // Renderiza o PDF em alta nitidez via pdfjs-dist diretamente em <canvas>
  useEffect(() => {
    let cancelled = false;
    let createdImageUrl = '';
    const activeRenderTasks: Array<{ cancel: () => void }> = [];
    let pdfDocRef: { cleanup: () => Promise<void>; destroy?: () => Promise<void> } | null = null;
    let loadingTaskRef: { destroy: () => Promise<void> } | null = null;

    setImageObjectUrl('');

    if (!resolvedBytes || resolvedBytes.byteLength === 0) {
      return;
    }

    const imageMime = detectImageMimeFromBytes(resolvedBytes);
    if (imageMime) {
      const imgBlob = new Blob([resolvedBytes.slice()], { type: imageMime });
      createdImageUrl = URL.createObjectURL(imgBlob);
      setImageObjectUrl(createdImageUrl);
      setNumPages(1);
      setRenderedPages(1);
      setErrorMsg(null);
      setLoading(false);
      return () => {
        if (createdImageUrl) URL.revokeObjectURL(createdImageUrl);
      };
    }

    const renderPdfPages = async () => {
      setLoading(true);
      setErrorMsg(null);
      setRenderedPages(0);

      try {
        const [pdfjsLib, workerUrlModule] = await Promise.all([
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        ]);

        if (cancelled) return;

        if (pdfjsLib.GlobalWorkerOptions) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrlModule.default;
        }

        // Clona o buffer para não desatachar a referência original (reusada pelo OCR)
        const dataCopy = new Uint8Array(resolvedBytes);
        const loadingTask = pdfjsLib.getDocument({ data: dataCopy });
        loadingTaskRef = loadingTask;
        const pdfDoc = await loadingTask.promise;
        pdfDocRef = pdfDoc;

        if (cancelled) {
          await pdfDoc.cleanup().catch(() => undefined);
          await loadingTask.destroy().catch(() => undefined);
          return;
        }

        const total = pdfDoc.numPages;
        setNumPages(total);

        const host = pagesHostRef.current;
        if (!host) return;
        host.innerHTML = '';

        const targetWidth = Math.max(260, containerWidth || host.clientWidth || 720);
        const dpr = Math.min(2, window.devicePixelRatio || 1);

        for (let pageNum = 1; pageNum <= total; pageNum++) {
          if (cancelled) break;

          const page = await pdfDoc.getPage(pageNum);
          if (cancelled) break;

          const baseViewport = page.getViewport({ scale: 1 });
          const fitScale = targetWidth / Math.max(1, baseViewport.width);
          const cssScale = fitScale * zoomScale;
          const viewport = page.getViewport({ scale: cssScale });

          const pageWrapper = document.createElement('div');
          pageWrapper.className =
            'bg-white rounded-xl shadow-[0_6px_20px_-8px_rgba(27,29,33,0.16)] overflow-hidden mx-auto flex flex-col items-center';
          pageWrapper.style.width = `${Math.floor(viewport.width)}px`;

          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
          canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;
          canvas.className = 'block bg-white';
          canvas.setAttribute('aria-label', `${title} — Página ${pageNum}`);

          pageWrapper.appendChild(canvas);

          if (total > 1) {
            const pageFooter = document.createElement('div');
            pageFooter.className =
              'w-full px-3 py-1 bg-slate-100 text-[11px] font-semibold text-slate-600 text-right tabular-nums';
            pageFooter.textContent = `Página ${pageNum} de ${total}`;
            pageWrapper.appendChild(pageFooter);
          }

          host.appendChild(pageWrapper);

          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, viewport.width, viewport.height);

          const renderTask = page.render({
            canvas,
            canvasContext: ctx,
            viewport,
          });
          activeRenderTasks.push(renderTask);

          try {
            await renderTask.promise;
          } catch (renderErr: unknown) {
            const errName =
              renderErr && typeof renderErr === 'object' && 'name' in renderErr
                ? String((renderErr as { name?: unknown }).name)
                : '';
            if (errName === 'RenderingCancelledException' || cancelled) {
              break;
            }
            throw renderErr;
          }

          if (!cancelled) {
            setRenderedPages(pageNum);
            if (pageNum === 1) {
              setLoading(false);
            }
          }
        }

        if (!cancelled) {
          setLoading(false);
        }
      } catch (err: unknown) {
        if (cancelled) return;
        const rawMsg = err instanceof Error ? err.message : String(err || '');
        const friendlyMsg = /Invalid PDF structure|Missing PDF/i.test(rawMsg)
          ? 'O arquivo vinculado não possui estrutura PDF válida ou está protegido por senha.'
          : 'Não foi possível renderizar as páginas deste documento diretamente no visor.';
        setErrorMsg(friendlyMsg);
        setLoading(false);
        onRenderError?.(friendlyMsg);
      }
    };

    void renderPdfPages();

    return () => {
      cancelled = true;
      for (const task of activeRenderTasks) {
        try {
          task.cancel();
        } catch {
          // ignore cancellation error
        }
      }
      if (pdfDocRef) {
        pdfDocRef.cleanup().catch(() => undefined);
      }
      if (loadingTaskRef) {
        loadingTaskRef.destroy().catch(() => undefined);
      }
      if (createdImageUrl) {
        URL.revokeObjectURL(createdImageUrl);
      }
    };
  }, [resolvedBytes, zoomScale, containerWidth, title, onRenderError]);

  return (
    <div
      ref={containerRef}
      className={`w-full h-full flex flex-col bg-[var(--surface-sunken)] overflow-hidden ${className}`}
    >
      {/* Barra de Controles do Visor PDF */}
      {!errorMsg && numPages > 0 && (
        <div className="px-3 py-2 bg-[var(--surface-base)] shadow-[var(--shadow-card)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] tabular-nums">
            <span>
              {numPages} {numPages === 1 ? 'página' : 'páginas'}
            </span>
            {loading && renderedPages > 0 && renderedPages < numPages && (
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                ({renderedPages}/{numPages})
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setZoomScale((z) => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))))
              }
              disabled={zoomScale <= MIN_ZOOM}
              aria-label="Reduzir zoom"
              className="w-8 h-8 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer disabled:opacity-40 transition-colors"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="min-w-[46px] text-center text-xs font-semibold text-[var(--text-primary)] tabular-nums">
              {Math.round(zoomScale * 100)}%
            </span>
            <button
              type="button"
              onClick={() =>
                setZoomScale((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))))
              }
              disabled={zoomScale >= MAX_ZOOM}
              aria-label="Ampliar zoom"
              className="w-8 h-8 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer disabled:opacity-40 transition-colors"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            {zoomScale !== 1 && (
              <button
                type="button"
                onClick={() => setZoomScale(1)}
                aria-label="Ajustar à largura"
                title="Ajustar à largura"
                className="h-8 px-2.5 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--action-primary)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Ajustar</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Área de Páginas Renderizadas */}
      <div className="relative flex-1 overflow-auto p-3 sm:p-4">
        {errorMsg ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-3.5 space-y-3 max-w-md mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] flex items-center justify-center">
              <AlertCircle className="w-6 h-6" strokeWidth={2} />
            </div>
            <p className="font-display text-sm font-bold text-[var(--text-primary)]">
              Não foi possível exibir este documento aqui
            </p>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">{errorMsg}</p>
            {externalFallbackUrl && (
              <a
                href={externalFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 px-4 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <span>Abrir no Google Drive</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        ) : imageObjectUrl ? (
          <div className="flex justify-center">
            <img
              src={imageObjectUrl}
              alt={title}
              className="max-w-full rounded-xl shadow-[0_6px_20px_-8px_rgba(27,29,33,0.16)] bg-white animate-card-enter transition-shadow duration-200"
              style={{
                width: zoomScale === 1 ? 'auto' : `${Math.round(zoomScale * 100)}%`,
              }}
            />
          </div>
        ) : (
          <>
            {loading && renderedPages === 0 && (
              <div className="h-full min-h-[240px] flex flex-col items-center justify-center gap-2.5 text-[var(--text-muted)]">
                <Loader2 className="w-7 h-7 text-[var(--action-primary)] animate-spin" />
                <span className="text-xs font-semibold">
                  Renderizando páginas do documento...
                </span>
              </div>
            )}
            <div ref={pagesHostRef} className="space-y-3.5" />
          </>
        )}
      </div>
    </div>
  );
};
