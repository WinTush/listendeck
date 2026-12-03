import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { renderBlurredNoiseLayer } from "../shared/export-bg.js";

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1920;
const VIDEO_DURATION_MS = 10000;
const VIDEO_FPS = 30;
const TOTAL_FRAMES = (VIDEO_DURATION_MS / 1000) * VIDEO_FPS;
const FRAME_DURATION_US = Math.round(1_000_000 / VIDEO_FPS);
const VIDEO_BITRATE = 8_000_000;
const STATIC_ENTRANCE_END_MS = 1750;
const FONT_SANS = "'Onest', sans-serif";
const FONT_NUM = "'Inter', 'Onest', sans-serif";
const ACCENT_DOT_COLOR = "#5B52B6";

const AVC_CODEC_CANDIDATES = [
  "avc1.4D0028",
  "avc1.420028",
  "avc1.640028",
  "avc1.4D0032",
  "avc1.420032",
  "avc1.640032",
];

const RECORDER_MIME_CANDIDATES = [
  { mimeType: "video/mp4;codecs=avc1.42E01E", ext: "mp4" },
  { mimeType: "video/mp4;codecs=avc1.4D401F", ext: "mp4" },
  { mimeType: "video/mp4", ext: "mp4" },
  { mimeType: "video/webm;codecs=vp9", ext: "webm" },
  { mimeType: "video/webm;codecs=vp8", ext: "webm" },
  { mimeType: "video/webm", ext: "webm" },
];

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function easeOutSmooth(progress) {
  const t = clamp01(progress);
  let u = t;
  for (let i = 0; i < 5; i++) {
    const inv = 1 - u;
    const x = 3 * inv * inv * u * 0.22 + 3 * inv * u * u * 0.36 + u * u * u;
    const dx = 3 * inv * inv * 0.22 + 6 * inv * u * (0.36 - 0.22) + 3 * u * u * (1 - 0.36);
    if (Math.abs(dx) < 1e-6) break;
    u = clamp01(u - (x - t) / dx);
  }
  const inv = 1 - u;
  return 3 * inv * inv * u + 3 * inv * u * u + u * u * u;
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("en-US");
}

function cleanReportTitle(value) {
  if (!value) return "";
  const cleaned = String(value).replace(/\s*\([^)]*\)/g, "").trim();
  return cleaned || String(value).trim();
}

function truncateTextToWidth(ctx, text, maxWidth) {
  const source = String(text || "");
  if (!source || ctx.measureText(source).width <= maxWidth) return source;
  const ellipsis = "...";
  let low = 0;
  let high = source.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(source.slice(0, mid).trimEnd() + ellipsis).width <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return source.slice(0, low).trimEnd() + ellipsis;
}

function getCardPalette(isLight, blob1, blob2) {
  if (isLight) {
    return {
      bg: "#ffffff",
      text: "#000000",
      textDim: "#000000",
      surface: "rgba(0, 0, 0, 0.05)",
      border: "rgba(0, 0, 0, 0.1)",
      ringInnerBg: "#ffffff",
      barBg: "#f0f0f5",
      barBorder: "#dcdce4",
      collageShadeTop: "rgba(255, 255, 255, 0.48)",
      collageShadeMid: "rgba(255, 255, 255, 0.2)",
      blob1: blob1 || "#7c3aed",
      blob2: blob2 || "#4f46e5",
    };
  }
  return {
    bg: "#000000",
    text: "#ffffff",
    textDim: "#ffffff",
    surface: "rgba(255, 255, 255, 0.08)",
    border: "rgba(255, 255, 255, 0.14)",
    ringInnerBg: "#18181f",
    barBg: "#18181f",
    barBorder: "#2a2a35",
    collageShadeTop: "rgba(0, 0, 0, 0.42)",
    collageShadeMid: "rgba(0, 0, 0, 0.16)",
    blob1: blob1 || "#7c3aed",
    blob2: blob2 || "#4f46e5",
  };
}

function drawRoundedRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawImageCover(ctx, image, x, y, width, height) {
  if (!image || !image.naturalWidth || !image.naturalHeight) return;
  const imgRatio = image.naturalWidth / image.naturalHeight;
  const boxRatio = width / height;
  let sx = 0;
  let sy = 0;
  let sw = image.naturalWidth;
  let sh = image.naturalHeight;
  if (imgRatio > boxRatio) {
    sw = image.naturalHeight * boxRatio;
    sx = (image.naturalWidth - sw) / 2;
  } else {
    sh = image.naturalWidth / boxRatio;
    sy = (image.naturalHeight - sh) / 2;
  }
  ctx.drawImage(image, sx, sy, sw, sh, x, y, width, height);
}

function appendCacheBust(url) {
  try {
    const parsed = new URL(url, window.location.href);
    parsed.searchParams.set("_ldv", "1");
    return parsed.toString();
  } catch {
    return url;
  }
}

function loadCorsImageOnce(src, timeoutMs) {
  return new Promise((resolve) => {
    const img = new Image();
    const isDataUrl = src.startsWith("data:") || src.startsWith("blob:");
    if (!isDataUrl) {
      img.crossOrigin = "anonymous";
    }
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.onload = () => finish(img.naturalWidth > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

async function loadCorsImage(url, timeoutMs = 7000) {
  if (!url) return null;
  const isDataUrl = url.startsWith("data:") || url.startsWith("blob:");
  if (isDataUrl) {
    return loadCorsImageOnce(url, timeoutMs);
  }
  const withCacheBust = await loadCorsImageOnce(appendCacheBust(url), timeoutMs);
  if (withCacheBust) return withCacheBust;
  return loadCorsImageOnce(url, timeoutMs);
}

function loadServiceLogoImage(svgMarkup, color) {
  if (!svgMarkup || !svgMarkup.includes("<svg")) return Promise.resolve(null);
  const coloredSvg = svgMarkup.replace(/currentColor/g, color);
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(coloredSvg)}`;
  return loadCorsImage(dataUrl, 2000);
}

function drawStoryChrome(ctx, { titleText, service, serviceLogoImg, palette }) {
  ctx.save();
  ctx.fillStyle = palette.text;
  ctx.font = `800 56px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(titleText, 80, 182);

  if (service === "listendeck") {
    ctx.font = `800 44px ${FONT_SANS}`;
    const word = "listendeck";
    const dot = ".";
    const dotWidth = ctx.measureText(dot).width;
    const wordWidth = ctx.measureText(word).width;
    const startX = 1000 - (wordWidth + dotWidth);
    ctx.fillStyle = palette.text;
    ctx.fillText(word, startX, 182);
    ctx.fillStyle = ACCENT_DOT_COLOR;
    ctx.fillText(dot, startX + wordWidth, 182);
  } else if (serviceLogoImg) {
    const targetHeight = 40;
    const targetWidth = (serviceLogoImg.naturalWidth / serviceLogoImg.naturalHeight) * targetHeight;
    ctx.drawImage(serviceLogoImg, 1000 - targetWidth, 182 - targetHeight / 2, targetWidth, targetHeight);
  }

  ctx.globalAlpha = 0.4;
  ctx.fillStyle = palette.text;
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("listendeck.vercel.app", CARD_WIDTH / 2, CARD_HEIGHT - 54);
  ctx.restore();
}

function drawFullCollageFrame(ctx, collageBuffer, rowImages, elapsedMs, palette) {
  const collageHeight = 780;
  const bctx = collageBuffer.getContext("2d");
  bctx.clearRect(0, 0, CARD_WIDTH, collageHeight);

  const tileSize = 320;
  const gap = 26;
  const step = tileSize + gap;
  const rowPeriod = 4 * step;
  const loopProgress = (elapsedMs % VIDEO_DURATION_MS) / VIDEO_DURATION_MS;

  bctx.save();
  bctx.translate(CARD_WIDTH / 2, collageHeight / 2);
  bctx.rotate((-14 * Math.PI) / 180);
  bctx.translate(-CARD_WIDTH / 2, -collageHeight / 2);

  for (let rowIdx = 0; rowIdx < 3; rowIdx++) {
    const tiles = rowImages[rowIdx];
    const rowY = -120 + rowIdx * step;
    const moveRight = rowIdx % 2 === 0;
    const offsetX = moveRight ? -(1 - loopProgress) * rowPeriod : -loopProgress * rowPeriod;

    for (let colIdx = -2; colIdx <= 9; colIdx++) {
      const tileX = -140 + offsetX + colIdx * step;
      if (tileX + tileSize < -420 || tileX > CARD_WIDTH + 420) continue;
      const tileImg = tiles[((colIdx % 4) + 4) % 4];

      bctx.save();
      drawRoundedRectPath(bctx, tileX, rowY, tileSize, tileSize, 38);
      bctx.fillStyle = palette.surface;
      bctx.fill();
      bctx.clip();
      if (tileImg) {
        drawImageCover(bctx, tileImg, tileX, rowY, tileSize, tileSize);
      }
      bctx.restore();
    }
  }
  bctx.restore();

  bctx.save();
  bctx.globalCompositeOperation = "source-atop";
  const shadeGrad = bctx.createLinearGradient(0, 0, 0, collageHeight);
  shadeGrad.addColorStop(0, palette.collageShadeTop);
  shadeGrad.addColorStop(0.45, palette.collageShadeMid);
  shadeGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
  bctx.fillStyle = shadeGrad;
  bctx.fillRect(0, 0, CARD_WIDTH, collageHeight);

  bctx.globalCompositeOperation = "destination-in";
  const maskGrad = bctx.createLinearGradient(0, 0, 0, collageHeight);
  maskGrad.addColorStop(0, "rgba(0, 0, 0, 0.9)");
  maskGrad.addColorStop(0.28, "rgba(0, 0, 0, 0.55)");
  maskGrad.addColorStop(0.62, "rgba(0, 0, 0, 0.18)");
  maskGrad.addColorStop(0.96, "rgba(0, 0, 0, 0)");
  maskGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
  bctx.fillStyle = maskGrad;
  bctx.fillRect(0, 0, CARD_WIDTH, collageHeight);
  bctx.restore();

  ctx.drawImage(collageBuffer, 0, 0);
}

function drawFullRecapFrame(ctx, assets, elapsedMs, palette) {
  drawFullCollageFrame(ctx, assets.collageBuffer, assets.collageRows, elapsedMs, palette);

  drawStoryChrome(ctx, {
    titleText: "Year in Music",
    service: assets.service,
    serviceLogoImg: assets.serviceLogoImg,
    palette,
  });

  const periodProgress = easeOutSmooth(elapsedMs / 700);
  const periodShiftY = (1 - periodProgress) * 44;

  ctx.save();
  ctx.globalAlpha = periodProgress;
  ctx.translate(0, periodShiftY);

  ctx.fillStyle = palette.text;
  ctx.font = `800 80px ${FONT_SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(assets.headingText, CARD_WIDTH / 2, 540);

  const metricPrefix = `${assets.minutesText} minutes · `;
  const userHandle = `@${assets.username}`;
  ctx.font = `500 35.2px ${FONT_SANS}`;
  const prefixWidth = ctx.measureText(metricPrefix).width;
  ctx.font = `700 35.2px ${FONT_SANS}`;
  const handleWidth = ctx.measureText(userHandle).width;
  const subStartX = (CARD_WIDTH - (prefixWidth + handleWidth)) / 2;

  ctx.textAlign = "left";
  ctx.font = `500 35.2px ${FONT_SANS}`;
  ctx.fillStyle = palette.textDim;
  ctx.fillText(metricPrefix, subStartX, 636);

  ctx.font = `700 35.2px ${FONT_SANS}`;
  ctx.fillStyle = palette.blob1;
  ctx.fillText(userHandle, subStartX + prefixWidth, 636);
  ctx.restore();

  const colPositions = [
    { x: 80, y: 785 },
    { x: 576, y: 785 },
    { x: 80, y: 1225 },
    { x: 576, y: 1225 },
  ];
  const colWidth = 424;

  assets.fullBlocks.forEach((block, blockIdx) => {
    const delayMs = 120 + blockIdx * 120;
    const progress = easeOutSmooth((elapsedMs - delayMs) / 650);
    if (progress <= 0) return;

    const pos = colPositions[blockIdx];
    ctx.save();
    ctx.globalAlpha = progress;
    ctx.translate(0, (1 - progress) * 44);
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    ctx.fillStyle = palette.text;
    ctx.font = `900 37.6px ${FONT_SANS}`;
    ctx.fillText(block.heading.toUpperCase(), pos.x, pos.y);

    block.rows.forEach((row, rowIdx) => {
      const rowY = pos.y + 68 + rowIdx * 102;
      ctx.fillStyle = palette.textDim;
      ctx.font = `900 34.4px ${FONT_NUM}`;
      ctx.fillText(String(rowIdx + 1), pos.x, rowY + 2);

      const textX = pos.x + 52;
      const textMaxW = colWidth - 52;

      ctx.fillStyle = palette.text;
      ctx.font = `700 37.6px ${FONT_SANS}`;
      ctx.fillText(truncateTextToWidth(ctx, row.name, textMaxW), textX, rowY);

      ctx.fillStyle = palette.textDim;
      ctx.font = `500 27.2px ${FONT_SANS}`;
      ctx.fillText(truncateTextToWidth(ctx, row.sub, textMaxW), textX, rowY + 46);
    });

    ctx.restore();
  });
}

function drawTopChartFrame(ctx, assets, elapsedMs, palette) {
  drawStoryChrome(ctx, {
    titleText: `Year in Music ${assets.year}`,
    service: assets.service,
    serviceLogoImg: assets.serviceLogoImg,
    palette,
  });

  ctx.save();
  ctx.fillStyle = palette.text;
  ctx.font = `800 80px ${FONT_SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(assets.headingText, CARD_WIDTH / 2, 310);
  ctx.restore();

  let cursorY = 478;
  assets.topRows.forEach((row, idx) => {
    const isFirst = idx === 0;
    const avatarSize = isFirst ? 224 : 184;
    const delayMs = 100 + idx * 120;
    const progress = easeOutSmooth((elapsedMs - delayMs) / 650);

    if (progress > 0) {
      const shiftX = (1 - progress) * -64;
      const centerY = cursorY + avatarSize / 2;

      ctx.save();
      ctx.globalAlpha = progress;
      ctx.translate(shiftX, 0);

      ctx.fillStyle = isFirst ? palette.text : palette.textDim;
      ctx.font = `900 ${isFirst ? 54.4 : 48}px ${FONT_NUM}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(idx + 1), 110, centerY);

      const avatarX = 176;
      const avatarY = cursorY;
      const radius = assets.squircle ? (isFirst ? 44 : 36) : avatarSize / 2;

      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
      ctx.shadowBlur = 32;
      ctx.shadowOffsetY = 14;
      drawRoundedRectPath(ctx, avatarX, avatarY, avatarSize, avatarSize, radius);
      ctx.fillStyle = palette.bg;
      ctx.fill();
      ctx.restore();

      ctx.save();
      drawRoundedRectPath(ctx, avatarX, avatarY, avatarSize, avatarSize, radius);
      ctx.clip();
      if (row.image) {
        drawImageCover(ctx, row.image, avatarX, avatarY, avatarSize, avatarSize);
      } else {
        ctx.fillStyle = palette.surface;
        ctx.fillRect(avatarX, avatarY, avatarSize, avatarSize);
      }
      ctx.restore();

      const metaX = avatarX + avatarSize + 36;
      const metaMaxW = 1000 - metaX;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";

      ctx.fillStyle = palette.text;
      ctx.font = `${isFirst ? 800 : 700} ${isFirst ? 57.6 : 49.6}px ${FONT_SANS}`;
      ctx.fillText(truncateTextToWidth(ctx, row.title, metaMaxW), metaX, centerY - (isFirst ? 22 : 19));

      ctx.fillStyle = palette.textDim;
      ctx.font = `500 ${isFirst ? 36.8 : 33.6}px ${FONT_SANS}`;
      ctx.fillText(truncateTextToWidth(ctx, row.sub, metaMaxW), metaX, centerY + (isFirst ? 30 : 27));

      ctx.restore();
    }

    cursorY += avatarSize + 56;
  });
}

function drawOpeningRings(ctx, elapsedMs, palette, drawCenterContent) {
  const cx = CARD_WIDTH / 2;
  const cy = 830;

  const midRaw = clamp01((elapsedMs - 180) / 750);
  const midScale = 0.84 + 0.16 * easeOutSmooth(midRaw);
  const midAlpha = clamp01(midRaw / 0.2);

  const outerRaw = clamp01((elapsedMs - 360) / 800);
  const outerScale = 0.72 + 0.28 * easeOutSmooth(outerRaw);
  const outerAlpha = clamp01(outerRaw / 0.2);

  const contentAlpha = easeOutSmooth((elapsedMs - 200) / 700);

  if (outerAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = outerAlpha;
    ctx.translate(cx, cy);
    ctx.scale(outerScale, outerScale);
    ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
    ctx.shadowBlur = 80;
    ctx.shadowOffsetY = 28;
    drawRoundedRectPath(ctx, -310, -310, 620, 620, 140);
    ctx.fillStyle = palette.blob1;
    ctx.fill();
    ctx.restore();
  }

  if (midAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = midAlpha;
    ctx.translate(cx, cy);
    ctx.scale(midScale, midScale);
    ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
    ctx.shadowBlur = 48;
    ctx.shadowOffsetY = 18;
    drawRoundedRectPath(ctx, -266, -266, 532, 532, 98);
    ctx.fillStyle = palette.blob2;
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = palette.ringInnerBg === "#ffffff" ? "rgba(0, 0, 0, 0.14)" : "rgba(0, 0, 0, 0.4)";
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 20;
  drawRoundedRectPath(ctx, -224, -224, 448, 448, 72);
  ctx.fillStyle = palette.ringInnerBg;
  ctx.fill();
  ctx.restore();

  if (contentAlpha > 0) {
    ctx.save();
    ctx.translate(cx, cy);
    drawRoundedRectPath(ctx, -224, -224, 448, 448, 72);
    ctx.clip();
    ctx.globalAlpha = contentAlpha;
    drawCenterContent(ctx);
    ctx.restore();
  }

  return contentAlpha;
}

function drawMinutesClubFrame(ctx, assets, elapsedMs, palette) {
  drawStoryChrome(ctx, {
    titleText: `Year in Music ${assets.year}`,
    service: assets.service,
    serviceLogoImg: assets.serviceLogoImg,
    palette,
  });

  ctx.save();
  ctx.fillStyle = palette.text;
  ctx.font = `800 80px ${FONT_SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("TIME LISTENED", CARD_WIDTH / 2, 310);
  ctx.restore();

  const contentAlpha = drawOpeningRings(ctx, elapsedMs, palette, (rctx) => {
    rctx.textAlign = "center";
    rctx.textBaseline = "middle";
    let numSize = 105.6;
    rctx.font = `900 ${numSize}px ${FONT_NUM}`;
    const maxW = 384;
    const measured = rctx.measureText(assets.minutesText).width;
    if (measured > maxW) {
      numSize = Math.floor((numSize * maxW) / measured);
      rctx.font = `900 ${numSize}px ${FONT_NUM}`;
    }
    rctx.fillStyle = palette.text;
    rctx.fillText(assets.minutesText, 0, -24);

    rctx.fillStyle = palette.textDim;
    rctx.font = `600 40px ${FONT_SANS}`;
    rctx.fillText("minutes", 0, 56);
  });

  if (contentAlpha <= 0) return;

  ctx.save();
  ctx.globalAlpha = contentAlpha;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  ctx.fillStyle = palette.textDim;
  ctx.font = `700 26.4px ${FONT_SANS}`;
  ctx.fillText("YOUR LISTENING CLUB", CARD_WIDTH / 2, 1300);

  ctx.fillStyle = palette.text;
  ctx.font = `800 73.6px ${FONT_SANS}`;
  ctx.fillText(truncateTextToWidth(ctx, assets.clubTitle, 920), CARD_WIDTH / 2, 1344);

  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(80, 1480);
  ctx.lineTo(1000, 1480);
  ctx.stroke();

  const metrics = [
    { value: assets.hoursText, label: "HOURS" },
    { value: assets.listensText, label: "LISTENS" },
    { value: assets.dailyAvgText, label: "DAILY AVG" },
  ];
  const colW = 920 / 3;
  metrics.forEach((metric, idx) => {
    const mx = 80 + colW * idx + colW / 2;
    ctx.fillStyle = palette.text;
    ctx.font = `900 54.4px ${FONT_NUM}`;
    ctx.fillText(metric.value, mx, 1528);

    ctx.fillStyle = palette.textDim;
    ctx.font = `600 24.8px ${FONT_SANS}`;
    ctx.fillText(metric.label, mx, 1598);
  });

  ctx.restore();
}

function drawObsessionFrame(ctx, assets, elapsedMs, palette) {
  drawStoryChrome(ctx, {
    titleText: `Year in Music ${assets.year}`,
    service: assets.service,
    serviceLogoImg: assets.serviceLogoImg,
    palette,
  });

  ctx.save();
  ctx.fillStyle = palette.text;
  ctx.font = `800 80px ${FONT_SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("OBSESSION", CARD_WIDTH / 2, 310);
  ctx.restore();

  const contentAlpha = drawOpeningRings(ctx, elapsedMs, palette, (rctx) => {
    if (assets.obsessionImage) {
      drawImageCover(rctx, assets.obsessionImage, -224, -224, 448, 448);
    }
  });

  if (contentAlpha <= 0) return;

  ctx.save();
  ctx.globalAlpha = contentAlpha;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  ctx.fillStyle = palette.textDim;
  ctx.font = `700 26.4px ${FONT_SANS}`;
  ctx.fillText("MOST CONSECUTIVE DAYS", CARD_WIDTH / 2, 1295);

  ctx.fillStyle = palette.text;
  ctx.font = `800 73.6px ${FONT_SANS}`;
  ctx.fillText(truncateTextToWidth(ctx, assets.obsessionTitle, 920), CARD_WIDTH / 2, 1340);

  if (assets.obsessionArtist) {
    ctx.fillStyle = palette.textDim;
    ctx.font = `500 36.8px ${FONT_SANS}`;
    ctx.fillText(truncateTextToWidth(ctx, assets.obsessionArtist, 920), CARD_WIDTH / 2, 1432);
  }

  ctx.fillStyle = palette.text;
  ctx.font = `900 54.4px ${FONT_NUM}`;
  ctx.fillText(assets.obsessionPlaysText, CARD_WIDTH / 2, 1528);

  ctx.fillStyle = palette.textDim;
  ctx.font = `600 24.8px ${FONT_SANS}`;
  ctx.fillText("PLAYS", CARD_WIDTH / 2, 1598);
  ctx.restore();
}

function drawTopGenresFrame(ctx, assets, elapsedMs, palette) {
  drawStoryChrome(ctx, {
    titleText: `Year in Music ${assets.year}`,
    service: assets.service,
    serviceLogoImg: assets.serviceLogoImg,
    palette,
  });

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  ctx.fillStyle = palette.text;
  ctx.font = `800 80px ${FONT_SANS}`;
  ctx.fillText("TOP GENRES", CARD_WIDTH / 2, 310);

  if (assets.genresSubtitle) {
    ctx.fillStyle = palette.textDim;
    ctx.font = `500 35.2px ${FONT_SANS}`;
    ctx.fillText(truncateTextToWidth(ctx, assets.genresSubtitle, 920), CARD_WIDTH / 2, 408);
  }
  ctx.restore();

  const genres = assets.genres;
  const colCount = Math.max(1, genres.length);
  const gap = 24;
  const totalWidth = 920;
  const barWidth = (totalWidth - gap * (colCount - 1)) / colCount;
  const chartBottom = 1756;
  const maxChartHeight = 1140;
  const maxPct = Math.max(...genres.map((g) => g.pct), 1);

  genres.forEach((genre, idx) => {
    const rank = idx + 1;
    const delayMs = 100 + idx * 120;
    const rawRise = clamp01((elapsedMs - delayMs) / 1100);
    const riseProgress = easeOutSmooth(rawRise);
    const barAlpha = clamp01(rawRise / 0.15);
    const pctProgress = easeOutSmooth((elapsedMs - delayMs) / 550);

    const targetPctHeight = (30 + (genre.pct / maxPct) * 58) / 100;
    const targetHeight = Math.max(280, Math.round(maxChartHeight * targetPctHeight));
    const currentHeight = targetHeight * riseProgress;
    const barX = 80 + idx * (barWidth + gap);
    const barY = chartBottom - currentHeight;

    let fillColor = palette.barBg;
    let strokeColor = palette.barBorder;
    let textColor = palette.text;
    if (rank === 1) {
      fillColor = palette.blob1;
      strokeColor = null;
      textColor = "#ffffff";
    } else if (rank === 2) {
      fillColor = palette.blob2;
      strokeColor = null;
      textColor = "#ffffff";
    }

    if (currentHeight > 2 && barAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = barAlpha;
      drawRoundedRectPath(ctx, barX, barY, barWidth, currentHeight, 36);
      ctx.fillStyle = fillColor;
      ctx.fill();
      if (strokeColor) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = strokeColor;
        ctx.stroke();
      }
      ctx.clip();

      ctx.fillStyle = textColor;
      ctx.globalAlpha = barAlpha * 0.78;
      ctx.font = `900 28px ${FONT_NUM}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(`#${rank}`, barX + barWidth / 2, barY + 30);

      ctx.globalAlpha = barAlpha;
      ctx.font = `800 37.6px ${FONT_SANS}`;
      const maxLabelLength = Math.min(520, Math.max(80, targetHeight - 110));
      const labelText = truncateTextToWidth(ctx, genre.name, maxLabelLength);

      ctx.save();
      ctx.translate(barX + barWidth / 2, chartBottom - 34);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText, 0, 0);
      ctx.restore();

      ctx.restore();
    }

    if (pctProgress > 0) {
      ctx.save();
      ctx.globalAlpha = pctProgress;
      ctx.fillStyle = palette.text;
      ctx.font = `900 36px ${FONT_NUM}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(`${genre.pct}%`, barX + barWidth / 2, barY - 18);
      ctx.restore();
    }
  });
}

async function prepareAssets({
  exportType,
  wrappedData,
  username,
  year,
  service,
  serviceLogoSvg,
  customArtistImage,
  obsessionCover,
  genres,
  palette,
}) {
  const serviceLogoImg = service && service !== "listendeck" && service !== "none"
    ? await loadServiceLogoImage(serviceLogoSvg, palette.text)
    : null;

  const base = {
    year,
    username,
    service,
    serviceLogoImg,
    headingText: wrappedData.storyHeading || `${year} IN MUSIC`,
    minutesText: wrappedData.stats.minutes,
    hoursText: formatNumber(wrappedData.stats.totalHours ?? Math.round((wrappedData.stats.totalMinutes || 0) / 60)),
    listensText: wrappedData.stats.listens,
    dailyAvgText: wrappedData.stats.dailyAvg,
    clubTitle: wrappedData.stats.club || "Listener Club",
  };

  if (exportType === "full_recap") {
    const albumCovers = (wrappedData.albums || []).slice(0, 10).map((al) => al.cover).filter(Boolean);
    const fallbackCovers = [
      ...(wrappedData.tracks || []).map((t) => t.cover),
      ...(wrappedData.artists || []).map((a) => a.cover),
      wrappedData.heroCover,
    ].filter(Boolean);
    const primaryPool = Array.from(new Set(albumCovers));
    const secondaryPool = Array.from(new Set(fallbackCovers)).filter((url) => !primaryPool.includes(url));

    const loadUrls = async (urls) => {
      const entries = await Promise.all(urls.map(async (url) => await loadCorsImage(url)));
      return entries.filter(Boolean);
    };

    let loadedPool = await loadUrls(primaryPool);
    if (loadedPool.length < 6 && secondaryPool.length) {
      const extraLoaded = await loadUrls(secondaryPool.slice(0, 12));
      loadedPool = [...loadedPool, ...extraLoaded];
    }

    const collageRows = [[], [], []];
    for (let i = 0; i < 12; i++) {
      collageRows[Math.floor(i / 4)].push(loadedPool.length ? loadedPool[i % loadedPool.length] : null);
    }

    const collageBuffer = document.createElement("canvas");
    collageBuffer.width = CARD_WIDTH;
    collageBuffer.height = 780;

    const fullBlocks = [
      {
        heading: "Top Artists",
        rows: (wrappedData.artists || []).slice(0, 3).map((artist) => ({
          name: artist.title,
          sub: `${formatNumber(artist.plays)} streams`,
        })),
      },
      {
        heading: "Top Songs",
        rows: (wrappedData.tracks || []).slice(0, 3).map((track) => ({
          name: cleanReportTitle(track.title),
          sub: track.subtitle || `${formatNumber(track.plays)} streams`,
        })),
      },
      {
        heading: "Top Albums",
        rows: (wrappedData.albums || []).slice(0, 3).map((album) => ({
          name: cleanReportTitle(album.title),
          sub: album.subtitle || `${formatNumber(album.plays)} streams`,
        })),
      },
      {
        heading: "Top Genres",
        rows: (genres || []).slice(0, 3).map((genre) => ({
          name: genre.name,
          sub: `${genre.pct}% of year`,
        })),
      },
    ];

    return { ...base, collageBuffer, collageRows, fullBlocks };
  }

  if (exportType === "top_artists" || exportType === "top_songs" || exportType === "top_albums") {
    const isArtists = exportType === "top_artists";
    const isSongs = exportType === "top_songs";
    const sourceList = isArtists
      ? wrappedData.artists
      : isSongs
        ? wrappedData.tracks
        : wrappedData.albums;
    const topFive = (sourceList || []).slice(0, 5);
    const images = await Promise.all(
      topFive.map((entry, idx) => {
        const src = isArtists && idx === 0 && customArtistImage ? customArtistImage : entry.cover;
        return loadCorsImage(src);
      })
    );

    const topRows = topFive.map((entry, idx) => {
      const playsLabel = `${formatNumber(entry.plays)} plays`;
      const showArtist = !isArtists && entry.subtitle;
      return {
        title: showArtist ? cleanReportTitle(entry.title) : entry.title,
        sub: showArtist ? `${entry.subtitle} · ${playsLabel}` : playsLabel,
        image: images[idx],
      };
    });

    return {
      ...base,
      headingText: isArtists ? "TOP ARTISTS" : isSongs ? "TOP SONGS" : "TOP ALBUMS",
      squircle: !isArtists,
      topRows,
    };
  }

  if (exportType === "obsession") {
    const title = wrappedData.stats.obsessionTrack || wrappedData.stats.obsession || "—";
    const artist = wrappedData.stats.obsessionArtist || "";
    const matchedTrack = (wrappedData.tracks || []).find(
      (track) =>
        track.title.toLowerCase() === title.toLowerCase() &&
        (!artist || track.subtitle.toLowerCase() === artist.toLowerCase())
    );
    const plays = Number(wrappedData.stats.obsessionPlays || matchedTrack?.plays || 0);
    const obsessionImage = await loadCorsImage(obsessionCover);
    return {
      ...base,
      obsessionImage,
      obsessionTitle: cleanReportTitle(title),
      obsessionArtist: artist,
      obsessionPlaysText: plays > 0 ? formatNumber(plays) : "—",
    };
  }

  if (exportType === "top_genres") {
    const safeGenres = genres && genres.length ? genres : [{ name: wrappedData.stats.vibe || "Eclectic", pct: 100 }];
    const topGenre = safeGenres[0];
    return {
      ...base,
      genres: safeGenres,
      genresSubtitle: topGenre ? `${topGenre.name} led your year at ${topGenre.pct}%` : "",
    };
  }

  return base;
}

async function resolveWebCodecsConfig() {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") {
    return null;
  }
  const accelerationModes = ["prefer-hardware", "no-preference"];
  for (const hardwareAcceleration of accelerationModes) {
    for (const codec of AVC_CODEC_CANDIDATES) {
      const candidate = {
        codec,
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        bitrate: VIDEO_BITRATE,
        framerate: VIDEO_FPS,
        hardwareAcceleration,
        avc: { format: "avc" },
      };
      try {
        const support = await VideoEncoder.isConfigSupported(candidate);
        if (support.supported) {
          return support.config || candidate;
        }
      } catch {
      }
    }
  }
  return null;
}

function createAbortError() {
  return new DOMException("Export cancelled", "AbortError");
}

async function encodeWithWebCodecs(canvas, renderFrame, isContinuous, encoderConfig, onProgress, signal) {
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: "avc",
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      frameRate: VIDEO_FPS,
    },
    fastStart: "in-memory",
  });

  let encodeError = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err;
    },
  });

  encoder.configure(encoderConfig);

  let settledRendered = false;

  try {
    for (let frameIdx = 0; frameIdx < TOTAL_FRAMES; frameIdx++) {
      if (signal?.aborted) throw createAbortError();
      if (encodeError) throw encodeError;
      const elapsedMs = (frameIdx * 1000) / VIDEO_FPS;

      if (isContinuous || !settledRendered) {
        renderFrame(elapsedMs);
        if (!isContinuous && elapsedMs >= STATIC_ENTRANCE_END_MS) {
          settledRendered = true;
        }
      }

      const timestamp = Math.round((frameIdx * 1_000_000) / VIDEO_FPS);
      const frame = new VideoFrame(canvas, {
        timestamp,
        duration: FRAME_DURATION_US,
      });
      encoder.encode(frame, { keyFrame: frameIdx % (VIDEO_FPS * 2) === 0 });
      frame.close();

      while (encoder.encodeQueueSize > 8 && !encodeError) {
        if (signal?.aborted) throw createAbortError();
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (frameIdx % 10 === 0) {
        onProgress?.((frameIdx + 1) / TOTAL_FRAMES);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    if (signal?.aborted) throw createAbortError();
    await encoder.flush();
    if (encodeError) throw encodeError;
    if (signal?.aborted) throw createAbortError();
  } finally {
    if (encoder.state !== "closed") {
      encoder.close();
    }
  }

  muxer.finalize();
  onProgress?.(1);
  return {
    blob: new Blob([target.buffer], { type: "video/mp4" }),
    ext: "mp4",
  };
}

function pickRecorderFormat() {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("Video export is not supported in this browser.");
  }
  for (const candidate of RECORDER_MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
      return candidate;
    }
  }
  return { mimeType: "", ext: "webm" };
}

async function encodeWithMediaRecorder(canvas, renderFrame, onProgress, signal) {
  if (signal?.aborted) throw createAbortError();
  const format = pickRecorderFormat();
  renderFrame(0);

  const stream = canvas.captureStream(VIDEO_FPS);
  const recorderOptions = format.mimeType
    ? { mimeType: format.mimeType, videoBitsPerSecond: VIDEO_BITRATE }
    : { videoBitsPerSecond: VIDEO_BITRATE };
  const recorder = new MediaRecorder(stream, recorderOptions);
  const chunks = [];

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  let stopped = false;
  let aborted = false;
  let safetyTimeout = null;

  const recordingFinished = new Promise((resolve, reject) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      if (aborted) {
        reject(createAbortError());
        return;
      }
      resolve(new Blob(chunks, { type: recorder.mimeType || format.mimeType || "video/webm" }));
    };
    recorder.onerror = (event) => {
      stream.getTracks().forEach((track) => track.stop());
      reject(event.error || new Error("Video recording failed."));
    };
  });

  const handleAbort = () => {
    if (stopped) return;
    stopped = true;
    aborted = true;
    clearTimeout(safetyTimeout);
    if (recorder.state !== "inactive") {
      recorder.stop();
    } else {
      stream.getTracks().forEach((track) => track.stop());
    }
  };

  signal?.addEventListener("abort", handleAbort, { once: true });

  recorder.start(250);
  const startTime = performance.now();

  const stopRecording = () => {
    if (stopped) return;
    stopped = true;
    renderFrame(VIDEO_DURATION_MS);
    onProgress?.(1);
    setTimeout(() => {
      if (recorder.state !== "inactive") {
        recorder.stop();
      }
    }, 80);
  };

  safetyTimeout = setTimeout(stopRecording, VIDEO_DURATION_MS + 350);

  const stepFrame = (now) => {
    if (stopped) return;
    if (signal?.aborted) {
      handleAbort();
      return;
    }
    const elapsed = Math.min(VIDEO_DURATION_MS, Math.max(0, now - startTime));
    renderFrame(elapsed);
    onProgress?.(elapsed / VIDEO_DURATION_MS);
    if (elapsed >= VIDEO_DURATION_MS) {
      clearTimeout(safetyTimeout);
      stopRecording();
      return;
    }
    requestAnimationFrame(stepFrame);
  };

  requestAnimationFrame(stepFrame);

  try {
    const blob = await recordingFinished;
    return {
      blob,
      ext: blob.type.includes("mp4") ? "mp4" : format.ext,
    };
  } finally {
    clearTimeout(safetyTimeout);
    signal?.removeEventListener("abort", handleAbort);
  }
}

export async function exportAnimatedWrappedCard({
  exportType,
  wrappedData,
  username,
  year,
  isLight,
  blob1,
  blob2,
  service,
  serviceLogoSvg,
  customArtistImage,
  obsessionCover,
  genres,
  fileNameBase,
  onProgress,
  signal,
}) {
  if (signal?.aborted) throw createAbortError();
  const palette = getCardPalette(isLight, blob1, blob2);

  await Promise.all([
    document.fonts?.ready,
    document.fonts?.load(`900 48px ${FONT_NUM}`).catch(() => {}),
    document.fonts?.load(`800 48px ${FONT_SANS}`).catch(() => {}),
  ]);

  const meshCanvas = renderBlurredNoiseLayer(CARD_WIDTH, CARD_HEIGHT, {
    blob1: { color: palette.blob1 },
    blob2: { color: palette.blob2 },
  });

  const assets = await prepareAssets({
    exportType,
    wrappedData,
    username,
    year,
    service,
    serviceLogoSvg,
    customArtistImage,
    obsessionCover,
    genres,
    palette,
  });

  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");

  const renderFrame = (elapsedMs) => {
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    ctx.drawImage(meshCanvas, 0, 0);

    if (exportType === "full_recap") {
      drawFullRecapFrame(ctx, assets, elapsedMs, palette);
    } else if (exportType === "top_artists" || exportType === "top_songs" || exportType === "top_albums") {
      drawTopChartFrame(ctx, assets, elapsedMs, palette);
    } else if (exportType === "minutes_club") {
      drawMinutesClubFrame(ctx, assets, elapsedMs, palette);
    } else if (exportType === "obsession") {
      drawObsessionFrame(ctx, assets, elapsedMs, palette);
    } else if (exportType === "top_genres") {
      drawTopGenresFrame(ctx, assets, elapsedMs, palette);
    }
  };

  if (signal?.aborted) throw createAbortError();
  const isContinuous = exportType === "full_recap";
  const webCodecsConfig = await resolveWebCodecsConfig();
  if (signal?.aborted) throw createAbortError();

  const result = webCodecsConfig
    ? await encodeWithWebCodecs(canvas, renderFrame, isContinuous, webCodecsConfig, onProgress, signal)
    : await encodeWithMediaRecorder(canvas, renderFrame, onProgress, signal);

  if (signal?.aborted) throw createAbortError();

  const objectUrl = URL.createObjectURL(result.blob);
  const link = document.createElement("a");
  link.download = `${fileNameBase}.${result.ext}`;
  link.href = objectUrl;
  link.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export const STORY_VIDEO = Object.freeze({ width: CARD_WIDTH, height: CARD_HEIGHT, durationMs: VIDEO_DURATION_MS, fps: VIDEO_FPS });

/**
 * Encode a 1080×1920 canvas animation as an MP4 (WebCodecs), or as whatever
 * MediaRecorder offers when WebCodecs isn't there.
 * @param {HTMLCanvasElement} canvas
 * @param {(elapsedMs: number) => void} renderFrame draws the frame at that time
 * @returns {Promise<{blob: Blob, ext: string}>}
 */
export async function encodeCanvasVideo(canvas, renderFrame, { onProgress, signal } = {}) {
  if (signal?.aborted) throw createAbortError();
  const config = await resolveWebCodecsConfig();
  if (signal?.aborted) throw createAbortError();
  return config
    ? encodeWithWebCodecs(canvas, renderFrame, true, config, onProgress, signal)
    : encodeWithMediaRecorder(canvas, renderFrame, onProgress, signal);
}
