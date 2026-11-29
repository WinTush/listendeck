import { toPng } from "html-to-image";

export function startEstimatedProgress(onProgress, estimatedMs = 1200) {
  const start = performance.now();
  onProgress?.(0);
  const timer = setInterval(() => {
    const ratio = Math.min(0.95, (performance.now() - start) / estimatedMs);
    onProgress?.(ratio);
  }, 60);
  return {
    finish() {
      clearInterval(timer);
      onProgress?.(1);
    },
    stop() {
      clearInterval(timer);
    },
  };
}

export async function exportNodeAsPng(node, filename = "listendeck-export.png", options = {}) {
  if (!node) return;
  const dataUrl = await toPng(node, {
    cacheBust: true,
    pixelRatio: 2,
    backgroundColor: null,
    ...options,
  });
  const link = document.createElement("a");
  link.download = filename;
  link.href = dataUrl;
  link.click();
}
