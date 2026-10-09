import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { useThemeColors } from '@/theme';

/* pdf.js (Mozilla) is served from /pdfjs/ (copied from node_modules at build time, cached offline by
 * the service worker) and loaded on first use, so it adds nothing to the app's start-up. */

interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): {
    promise: Promise<void>;
    cancel(): void;
  };
}
interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  destroy(): Promise<void>;
}
interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(o: { data: Uint8Array }): { promise: Promise<PdfDoc> };
}

let loading: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  const w = window as unknown as { pdfjsLib?: PdfJs };
  if (w.pdfjsLib) return Promise.resolve(w.pdfjsLib);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/pdfjs/pdf.min.js';
    s.async = true;
    s.onload = () => {
      const lib = w.pdfjsLib;
      if (!lib) return reject(new Error('pdf.js missing'));
      lib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js';
      resolve(lib);
    };
    s.onerror = () => {
      loading = null;
      reject(new Error('Could not load the PDF viewer'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

const ZOOMS = [1, 1.5, 2, 3];
const pageKey = (fileId: string) => `curly-fries:pdf-page:${fileId}`;

function readSavedPage(fileId: string): number {
  try {
    return Number(localStorage.getItem(pageKey(fileId))) || 1;
  } catch {
    return 1;
  }
}

/**
 * In-app PDF viewer: pages are drawn on canvases as they scroll into view (fit to width × zoom),
 * with a page indicator and zoom buttons. The last page read is remembered per file.
 */
export function PdfViewer({ blob, fileId }: { blob: Blob; fileId: string }) {
  const colors = useThemeColors();
  const scroller = useRef<HTMLDivElement | null>(null);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [zoomIdx, setZoomIdx] = useState(0);
  const [width, setWidth] = useState(0);

  // Load the document.
  useEffect(() => {
    let cancelled = false;
    let opened: PdfDoc | null = null;
    (async () => {
      try {
        const lib = await loadPdfJs();
        const data = new Uint8Array(await blob.arrayBuffer());
        opened = await lib.getDocument({ data }).promise;
        if (!cancelled) setDoc(opened);
      } catch {
        if (!cancelled) setError('This PDF could not be opened.');
      }
    })();
    return () => {
      cancelled = true;
      void opened?.destroy();
    };
  }, [blob]);

  // Track the available width (rotation, resizing).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Lay out page placeholders and render them lazily.
  useEffect(() => {
    const el = scroller.current;
    if (!doc || !el || width === 0) return;
    let disposed = false;
    const zoom = ZOOMS[zoomIdx]!;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const tasks: { cancel(): void }[] = [];
    el.innerHTML = '';

    (async () => {
      const first = await doc.getPage(1);
      const base = first.getViewport({ scale: 1 });
      const cssWidth = (width - 16) * zoom;
      const scale = cssWidth / base.width;
      const holders: HTMLDivElement[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const holder = document.createElement('div');
        holder.dataset.page = String(n);
        holder.style.cssText = `width:${cssWidth}px;height:${base.height * scale}px;margin:8px auto;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.25)`;
        el.appendChild(holder);
        holders.push(holder);
      }

      const rendered = new Set<number>();
      const io = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const n = Number((entry.target as HTMLElement).dataset.page);
            if (rendered.has(n)) continue;
            rendered.add(n);
            void doc.getPage(n).then((p) => {
              if (disposed) return;
              const vp = p.getViewport({ scale: scale * dpr });
              const canvas = document.createElement('canvas');
              canvas.width = vp.width;
              canvas.height = vp.height;
              canvas.style.cssText = 'width:100%;height:100%;display:block';
              const holder = holders[n - 1]!;
              holder.style.height = `${vp.height / dpr}px`;
              holder.appendChild(canvas);
              const task = p.render({ canvasContext: canvas.getContext('2d')!, viewport: vp });
              tasks.push(task);
              task.promise.catch(() => {});
            });
          }
        },
        { root: el, rootMargin: '600px 0px' },
      );
      holders.forEach((h) => io.observe(h));

      // Return to where the user left off.
      const saved = Math.min(readSavedPage(fileId), doc.numPages);
      if (saved > 1) holders[saved - 1]?.scrollIntoView();

      (el as HTMLDivElement & { __io?: IntersectionObserver }).__io = io;
    })();

    return () => {
      disposed = true;
      tasks.forEach((t) => t.cancel());
      (el as HTMLDivElement & { __io?: IntersectionObserver }).__io?.disconnect();
    };
  }, [doc, width, zoomIdx, fileId]);

  // Current page from the scroll position; remembered for next time.
  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const mid = el.scrollTop + el.clientHeight / 3;
    let current = 1;
    for (const child of Array.from(el.children) as HTMLElement[]) {
      if (child.offsetTop <= mid) current = Number(child.dataset.page) || current;
      else break;
    }
    setPage(current);
    try {
      localStorage.setItem(pageKey(fileId), String(current));
    } catch {
      /* storage unavailable: just don't remember */
    }
  }, [fileId]);

  return (
    <View className="flex-1">
      <View className="flex-row items-center justify-between border-b border-[#EADFCB] px-4 py-2 dark:border-[#3A3126]">
        <Text accessibilityLiveRegion="polite" className="text-sm text-ink dark:text-ink-dark">
          {doc ? `Page ${page} of ${doc.numPages}` : error ? '' : 'Opening…'}
        </Text>
        <View className="flex-row gap-1">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom out"
            disabled={zoomIdx === 0}
            onPress={() => setZoomIdx((z) => Math.max(0, z - 1))}
            className={`h-11 w-11 items-center justify-center ${zoomIdx === 0 ? 'opacity-40' : ''}`}
          >
            <Ionicons name="remove" size={22} color={colors.ink} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom in"
            disabled={zoomIdx === ZOOMS.length - 1}
            onPress={() => setZoomIdx((z) => Math.min(ZOOMS.length - 1, z + 1))}
            className={`h-11 w-11 items-center justify-center ${zoomIdx === ZOOMS.length - 1 ? 'opacity-40' : ''}`}
          >
            <Ionicons name="add" size={22} color={colors.ink} />
          </Pressable>
        </View>
      </View>
      {error ? (
        <Text className="p-4 text-base text-ketchup">{error}</Text>
      ) : !doc ? (
        <ActivityIndicator className="mt-8" />
      ) : null}
      <div
        ref={scroller}
        onScroll={onScroll}
        role="document"
        aria-label="PDF pages"
        style={{
          flex: 1,
          overflow: 'auto',
          WebkitOverflowScrolling: 'touch',
          background: colors.canvas,
          display: error ? 'none' : 'block',
        }}
      />
    </View>
  );
}
