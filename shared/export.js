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

/** Render a node to a PNG data URL. */
export function renderNodeToPng(node, options = {}) {
  return toPng(node, {
    cacheBust: true,
    pixelRatio: 2,
    backgroundColor: null,
    ...options,
  });
}

/** Save a data URL as a file download. */
export function downloadDataUrl(dataUrl, filename = "listendeck-export.png") {
  const link = document.createElement("a");
  link.download = filename;
  link.href = dataUrl;
  link.click();
}

export async function exportNodeAsPng(node, filename = "listendeck-export.png", options = {}) {
  if (!node) return null;
  const dataUrl = await renderNodeToPng(node, options);
  downloadDataUrl(dataUrl, filename);
  return dataUrl;
}
