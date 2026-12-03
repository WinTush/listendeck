// Saving a story slide as a 1080×1920 PNG, with alt text to copy.

import { downloadDataUrl, renderNodeToPng } from "../shared/export.js";
import { escapeHtml } from "./util.js";

function waitForImages(root, timeoutMs = 3000) {
  const images = Array.from(root.querySelectorAll("img")).filter((img) => img.getAttribute("src"));
  const each = images.map(
    (img) =>
      new Promise((resolve) => {
        if (img.complete) return resolve();
        img.addEventListener("load", resolve, { once: true });
        img.addEventListener("error", resolve, { once: true });
      })
  );
  return Promise.race([Promise.all(each), new Promise((r) => setTimeout(r, timeoutMs))]);
}

/**
 * Render the slide on screen into a full-size 9:16 card.
 * @returns {Promise<string>} PNG data URL
 */
export async function renderSlidePng({ stage, background, title, username }) {
  const host = document.createElement("div");
  host.className = "yim-export-host";
  host.innerHTML = `
    <div class="yim-export-card">
      <div class="yim-story-bg" ${background ? `style="background-image:url('${background}')"` : ""}></div>
      <div class="yim-story-bar">
        <div class="yim-story-brand">
          <span class="yim-story-brand-title">${escapeHtml(title)}</span>
          <span class="yim-story-brand-user">@${escapeHtml(username)}</span>
        </div>
      </div>
      <div class="yim-story-stage yim-slide-canvas"></div>
      <div class="yim-export-foot">listendeck.vercel.app</div>
    </div>`;
  const slide = stage.firstElementChild?.cloneNode(true);
  if (slide) {
    slide.classList.add("is-in", "is-export");
    slide.querySelectorAll("[data-no-export]").forEach((el) => el.remove());
    slide.querySelectorAll(".is-flipped").forEach((el) => el.classList.remove("is-flipped"));
    host.querySelector(".yim-story-stage").appendChild(slide);
  }
  document.body.appendChild(host);
  try {
    await Promise.all([waitForImages(host), document.fonts?.ready]);
    await new Promise((r) => requestAnimationFrame(() => r()));
    const card = host.querySelector(".yim-export-card");
    return await renderNodeToPng(card, {
      pixelRatio: 1,
      width: 1080,
      height: 1920,
      filter: (node) => !(node instanceof HTMLImageElement && !node.getAttribute("src")),
    });
  } finally {
    host.remove();
  }
}

async function dataUrlToFile(dataUrl, name) {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], name, { type: "image/png" });
}

/**
 * Hand the image to the phone's share sheet when it can take files,
 * otherwise download it.
 * @returns {Promise<"shared" | "downloaded" | "cancelled">}
 */
export async function deliverPng(dataUrl, fileName, { preferShareSheet = true } = {}) {
  const touch = window.matchMedia?.("(pointer: coarse)").matches;
  if (preferShareSheet && touch && navigator.canShare) {
    try {
      const file = await dataUrlToFile(dataUrl, fileName);
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        return "shared";
      }
    } catch (err) {
      if (err?.name === "AbortError") return "cancelled";
    }
  }
  downloadDataUrl(dataUrl, fileName);
  return "downloaded";
}

/**
 * Same as deliverPng, for a video or any other file.
 * @param {Blob} blob
 * @param {string} fileName
 * @returns {Promise<"shared" | "downloaded" | "cancelled">}
 */
export async function deliverBlob(blob, fileName) {
  const touch = window.matchMedia?.("(pointer: coarse)").matches;
  if (touch && navigator.canShare) {
    try {
      const file = new File([blob], fileName, { type: blob.type || "application/octet-stream" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        return "shared";
      }
    } catch (err) {
      if (err?.name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = fileName;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return "downloaded";
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
    }
    area.remove();
    return ok;
  }
}

/** Toast body: what happened, the alt text and buttons to copy it and the link. */
export function altToastHtml(status, alt, kind = "Image") {
  const lead = status === "shared" ? "Shared." : `${kind} saved.`;
  return `
    <div class="yim-toast-body">
      <strong>${lead}</strong>
      <p class="yim-toast-alt"><span>Alt text:</span> ${escapeHtml(alt)}</p>
      <div class="yim-toast-actions">
        <button type="button" class="yim-toast-btn" data-copy="alt">Copy alt text</button>
        <button type="button" class="yim-toast-btn" data-copy="link">Copy link</button>
        <button type="button" class="yim-toast-btn is-quiet" data-copy="close" aria-label="Dismiss">Done</button>
      </div>
    </div>`;
}

/** Wire the toast's buttons. */
export function bindAltToast(toast, { alt, link }) {
  toast.querySelectorAll("[data-copy]").forEach((btn) =>
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const what = btn.dataset.copy;
      if (what === "close") {
        toast.hidden = true;
        return;
      }
      const ok = await copyText(what === "alt" ? alt : link);
      btn.textContent = ok ? "Copied" : "Copy failed";
    })
  );
}
