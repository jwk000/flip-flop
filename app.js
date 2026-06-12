const A4_MM = { width: 210, height: 297 };

const els = {
  parts: document.querySelector("#partsInput"),
  dpi: document.querySelector("#dpiInput"),
  orientation: document.querySelector("#orientationInput"),
  autoRotate: document.querySelector("#autoRotateInput"),
  gap: document.querySelector("#gapInput"),
  metrics: document.querySelector("#metricsList"),
  foldNotice: document.querySelector("#foldNotice"),
  paperPreview: document.querySelector("#paperPreview"),
  videoInput: document.querySelector("#videoInput"),
  video: document.querySelector("#video"),
  overlay: document.querySelector("#cropOverlay"),
  timeSlider: document.querySelector("#timeSlider"),
  start: document.querySelector("#startInput"),
  end: document.querySelector("#endInput"),
  fps: document.querySelector("#fpsInput"),
  ratioW: document.querySelector("#ratioWInput"),
  ratioH: document.querySelector("#ratioHInput"),
  cropX: document.querySelector("#cropXInput"),
  cropY: document.querySelector("#cropYInput"),
  cropW: document.querySelector("#cropWInput"),
  extract: document.querySelector("#extractButton"),
  generate: document.querySelector("#generateButton"),
  downloadAll: document.querySelector("#downloadAllButton"),
  clear: document.querySelector("#clearButton"),
  animationPreview: document.querySelector("#animationPreview"),
  previewPlay: document.querySelector("#previewPlayButton"),
  downloadGif: document.querySelector("#downloadGifButton"),
  previewFps: document.querySelector("#previewFpsInput"),
  previewFrameText: document.querySelector("#previewFrameText"),
  frameStrip: document.querySelector("#frameStrip"),
  pageGrid: document.querySelector("#pageGrid"),
  pageTemplate: document.querySelector("#pageTemplate"),
  status: document.querySelector("#statusText"),
};

let frames = [];
let printPages = [];
let videoObjectUrl = "";
let cropDrag = null;
let previewTimer = 0;
let previewFrameIndex = 0;
let previewPlaying = false;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function isPowerOfTwo(value) {
  return value >= 1 && (value & (value - 1)) === 0;
}

function mmToPx(mm, dpi) {
  return Math.round((mm / 25.4) * dpi);
}

function pxToMm(px, dpi) {
  return (px / dpi) * 25.4;
}

function makePaperMm(orientation) {
  const portrait = orientation === "portrait";
  return {
    width: portrait ? A4_MM.width : A4_MM.height,
    height: portrait ? A4_MM.height : A4_MM.width,
  };
}

function getCropAspect() {
  const ratioW = Math.max(1, Number(els.ratioW.value) || 1);
  const ratioH = Math.max(1, Number(els.ratioH.value) || 1);
  return ratioW / ratioH;
}

function scoreOrientation(orientation, parts, gapMm, dpi, targetAspect) {
  const paperMm = makePaperMm(orientation);
  const grid = getFoldGrid(parts, paperMm);
  const paperPx = {
    width: mmToPx(paperMm.width, dpi),
    height: mmToPx(paperMm.height, dpi),
  };
  const gapPx = mmToPx(gapMm, dpi);
  const cellW = (paperPx.width - gapPx * (grid.cols + 1)) / grid.cols;
  const cellH = (paperPx.height - gapPx * (grid.rows + 1)) / grid.rows;
  return Math.abs(Math.log((cellW / cellH) / targetAspect));
}

function getPaperConfig() {
  const dpi = clamp(Math.round(Number(els.dpi.value) || 300), 72, 600);
  const parts = clamp(Math.round(Number(els.parts.value) || 1), 1, 128);
  const gapMm = clamp(Number(els.gap.value) || 0, 0, 10);
  let orientation = els.orientation.value;
  if (els.autoRotate.checked) {
    const targetAspect = getCropAspect();
    const portraitScore = scoreOrientation("portrait", parts, gapMm, dpi, targetAspect);
    const landscapeScore = scoreOrientation("landscape", parts, gapMm, dpi, targetAspect);
    orientation = landscapeScore < portraitScore ? "landscape" : "portrait";
  }
  const paperMm = makePaperMm(orientation);
  return { paperMm, dpi, parts, gapMm, orientation };
}

function getFoldGrid(parts, paperMm) {
  if (isPowerOfTwo(parts)) {
    let cols = 1;
    let rows = 1;
    let cellW = paperMm.width;
    let cellH = paperMm.height;
    for (let i = 1; i < parts; i *= 2) {
      if (cellH >= cellW) {
        rows *= 2;
        cellH /= 2;
      } else {
        cols *= 2;
        cellW /= 2;
      }
    }
    return { cols, rows, folded: true };
  }

  let best = { cols: parts, rows: 1, score: Infinity };
  const paperRatio = paperMm.width / paperMm.height;
  for (let rows = 1; rows <= parts; rows += 1) {
    const cols = Math.ceil(parts / rows);
    const cellRatio = (paperMm.width / cols) / (paperMm.height / rows);
    const waste = cols * rows - parts;
    const score = Math.abs(Math.log(cellRatio / paperRatio)) + waste * 0.18;
    if (score < best.score) best = { cols, rows, score };
  }
  return { cols: best.cols, rows: best.rows, folded: false };
}

function getLayout() {
  const config = getPaperConfig();
  const grid = getFoldGrid(config.parts, config.paperMm);
  const paperPx = {
    width: mmToPx(config.paperMm.width, config.dpi),
    height: mmToPx(config.paperMm.height, config.dpi),
  };
  const gapPx = mmToPx(config.gapMm, config.dpi);
  const cellPx = {
    width: Math.floor((paperPx.width - gapPx * (grid.cols + 1)) / grid.cols),
    height: Math.floor((paperPx.height - gapPx * (grid.rows + 1)) / grid.rows),
  };
  const cellMm = {
    width: pxToMm(cellPx.width, config.dpi),
    height: pxToMm(cellPx.height, config.dpi),
  };
  return { ...config, ...grid, paperPx, gapPx, cellPx, cellMm };
}

function setStatus(text) {
  els.status.textContent = text;
}

function getPreviewFps() {
  return clamp(Math.round(Number(els.previewFps.value) || 8), 1, 60);
}

function updateMetrics() {
  const layout = getLayout();
  els.metrics.innerHTML = "";
  const items = [
    ["A4 像素", `${layout.paperPx.width} x ${layout.paperPx.height}`],
    ["实际方向", layout.orientation === "portrait" ? "竖向 A4" : "横向 A4"],
    ["网格", `${layout.cols} 列 x ${layout.rows} 行`],
    ["单格毫米 S", `${layout.cellMm.width.toFixed(1)} x ${layout.cellMm.height.toFixed(1)} mm`],
    ["单格像素 S", `${layout.cellPx.width} x ${layout.cellPx.height} px`],
  ];
  for (const [label, value] of items) {
    const wrap = document.createElement("div");
    wrap.innerHTML = `<dt>${label}</dt><dd>${value}</dd>`;
    els.metrics.append(wrap);
  }
  els.foldNotice.textContent = layout.folded
    ? "当前 n 可由连续对折得到；图片会等比例铺满每个切割矩形。"
    : "当前 n 不是 2 的幂，预览使用近似网格；纯对折等分请使用 1、2、4、8、16、32 等。";
  drawPaperPreview();
}

function drawPaperPreview() {
  const layout = getLayout();
  const canvas = els.paperPreview;
  const maxH = 600;
  const scale = maxH / layout.paperPx.height;
  canvas.width = Math.round(layout.paperPx.width * scale);
  canvas.height = Math.round(layout.paperPx.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#1b1f24";
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, canvas.width - 1, canvas.height - 1);

  const gap = layout.gapPx * scale;
  const cellW = layout.cellPx.width * scale;
  const cellH = layout.cellPx.height * scale;
  ctx.strokeStyle = "#9aa4ad";
  ctx.fillStyle = "#f7f9fb";
  ctx.font = "12px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  let index = 1;
  for (let row = 0; row < layout.rows; row += 1) {
    for (let col = 0; col < layout.cols; col += 1) {
      const x = gap + col * (cellW + gap);
      const y = gap + row * (cellH + gap);
      ctx.fillRect(x, y, cellW, cellH);
      ctx.strokeRect(x, y, cellW, cellH);
      if (index <= layout.parts) {
        ctx.fillStyle = "#5f6b77";
        ctx.fillText(String(index), x + cellW / 2, y + cellH / 2);
        ctx.fillStyle = "#f7f9fb";
      }
      index += 1;
    }
  }
}

function getVideoBox() {
  const rect = els.video.getBoundingClientRect();
  const videoRatio = els.video.videoWidth / els.video.videoHeight || 1;
  const elementRatio = rect.width / rect.height || videoRatio;
  let width = rect.width;
  let height = rect.height;
  let left = 0;
  let top = 0;
  if (elementRatio > videoRatio) {
    width = rect.height * videoRatio;
    left = (rect.width - width) / 2;
  } else {
    height = rect.width / videoRatio;
    top = (rect.height - height) / 2;
  }
  return { left, top, width, height };
}

function getCrop() {
  const ratioW = Math.max(1, Number(els.ratioW.value) || 1);
  const ratioH = Math.max(1, Number(els.ratioH.value) || 1);
  const aspect = ratioW / ratioH;
  const x = clamp(Number(els.cropX.value) || 0, 0, 100);
  const y = clamp(Number(els.cropY.value) || 0, 0, 100);
  let width = clamp(Number(els.cropW.value) || 80, 1, 100);
  let height = width / aspect;
  if (height > 100) {
    height = 100;
    width = height * aspect;
  }
  const left = clamp(x, 0, 100 - width);
  const top = clamp(y, 0, 100 - height);
  return { left, top, width, height, aspect };
}

function syncCropInputs(crop) {
  els.cropX.value = crop.left.toFixed(1);
  els.cropY.value = crop.top.toFixed(1);
  els.cropW.value = crop.width.toFixed(1);
}

function drawCropOverlay() {
  const rect = els.video.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  els.overlay.width = Math.round(rect.width * devicePixelRatio);
  els.overlay.height = Math.round(rect.height * devicePixelRatio);
  els.overlay.style.height = `${rect.height}px`;
  const ctx = els.overlay.getContext("2d");
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  if (!els.video.videoWidth || !els.video.videoHeight) return;

  const box = getVideoBox();
  const crop = getCrop();
  syncCropInputs(crop);
  const x = box.left + (crop.left / 100) * box.width;
  const y = box.top + (crop.top / 100) * box.height;
  const w = (crop.width / 100) * box.width;
  const h = (crop.height / 100) * box.height;

  ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
  ctx.fillRect(box.left, box.top, box.width, box.height);
  ctx.clearRect(x, y, w, h);
  ctx.strokeStyle = "#35d6a3";
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  ctx.fillStyle = "#35d6a3";
  const handles = [
    [x, y],
    [x + w, y],
    [x, y + h],
    [x + w, y + h],
  ];
  for (const [hx, hy] of handles) ctx.fillRect(hx - 4, hy - 4, 8, 8);
}

function pointerToCropPercent(event) {
  const rect = els.overlay.getBoundingClientRect();
  const box = getVideoBox();
  return {
    x: clamp(((event.clientX - rect.left - box.left) / box.width) * 100, 0, 100),
    y: clamp(((event.clientY - rect.top - box.top) / box.height) * 100, 0, 100),
  };
}

function onCropPointerDown(event) {
  if (!els.video.videoWidth) return;
  const point = pointerToCropPercent(event);
  const crop = getCrop();
  cropDrag = {
    offsetX: point.x - crop.left,
    offsetY: point.y - crop.top,
  };
  els.overlay.setPointerCapture(event.pointerId);
}

function onCropPointerMove(event) {
  if (!cropDrag) return;
  const point = pointerToCropPercent(event);
  const crop = getCrop();
  crop.left = clamp(point.x - cropDrag.offsetX, 0, 100 - crop.width);
  crop.top = clamp(point.y - cropDrag.offsetY, 0, 100 - crop.height);
  syncCropInputs(crop);
  drawCropOverlay();
}

function onCropPointerUp(event) {
  cropDrag = null;
  try {
    els.overlay.releasePointerCapture(event.pointerId);
  } catch {
    // Pointer may already be released by the browser.
  }
}

function loadVideo(file) {
  if (videoObjectUrl) URL.revokeObjectURL(videoObjectUrl);
  videoObjectUrl = URL.createObjectURL(file);
  els.video.src = videoObjectUrl;
  els.video.load();
  frames = [];
  printPages = [];
  renderFrames();
  renderPages();
  setStatus("视频已选择");
}

function seekVideo(time) {
  return new Promise((resolve, reject) => {
    const target = clamp(time, 0, els.video.duration || 0);
    if (Math.abs(els.video.currentTime - target) < 0.001) {
      resolve();
      return;
    }
    const done = () => {
      els.video.removeEventListener("seeked", done);
      resolve();
    };
    const fail = () => {
      els.video.removeEventListener("error", fail);
      reject(new Error("视频读取失败"));
    };
    els.video.addEventListener("seeked", done, { once: true });
    els.video.addEventListener("error", fail, { once: true });
    els.video.currentTime = target;
  });
}

async function extractFrames() {
  if (!els.video.src || !els.video.videoWidth) {
    setStatus("请先选择视频");
    return;
  }

  const start = clamp(Number(els.start.value) || 0, 0, els.video.duration);
  const end = clamp(Number(els.end.value) || 0, start, els.video.duration);
  if (end <= start) {
    setStatus("结束时间需要大于开始时间");
    return;
  }

  els.extract.disabled = true;
  frames = [];
  stopPreview();
  drawAnimationPreview();
  renderFrames();
  const crop = getCrop();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const sx = Math.round((crop.left / 100) * els.video.videoWidth);
  const sy = Math.round((crop.top / 100) * els.video.videoHeight);
  const sw = Math.round((crop.width / 100) * els.video.videoWidth);
  const sh = Math.round((crop.height / 100) * els.video.videoHeight);
  canvas.width = sw;
  canvas.height = sh;

  const fps = clamp(Math.round(Number(els.fps.value) || 8), 1, 60);
  els.previewFps.value = String(fps);
  const total = Math.floor((end - start) * fps) + 1;
  for (let i = 0; i < total; i += 1) {
    const time = Math.min(start + i / fps, end);
    setStatus(`抽帧 ${i + 1}/${total} (${fps}fps)`);
    await seekVideo(time);
    ctx.drawImage(els.video, sx, sy, sw, sh, 0, 0, sw, sh);
    const frameCanvas = document.createElement("canvas");
    frameCanvas.width = sw;
    frameCanvas.height = sh;
    frameCanvas.getContext("2d").drawImage(canvas, 0, 0);
    frames.push({ time, canvas: frameCanvas });
    if (i % 8 === 0 || i === total - 1) renderFrames();
  }

  renderFrames();
  els.extract.disabled = false;
  setStatus(`已按 ${fps}fps 抽取 ${frames.length} 帧`);
  previewFrameIndex = 0;
  startPreview();
}

function drawImageCover(ctx, image, x, y, w, h) {
  const scale = Math.max(w / image.width, h / image.height);
  const dw = image.width * scale;
  const dh = image.height * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;
  ctx.drawImage(image, dx, dy, dw, dh);
}

function grayscaleCanvas(canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.round(data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
    data[i] = gray;
    data[i + 1] = gray;
    data[i + 2] = gray;
  }
  ctx.putImageData(imageData, 0, 0);
}

function generatePrintPages() {
  if (!frames.length) {
    setStatus("请先抽取图片序列");
    return;
  }
  const layout = getLayout();
  const cellsPerPage = layout.cols * layout.rows;
  printPages = [];
  for (let offset = 0; offset < frames.length; offset += cellsPerPage) {
    const page = document.createElement("canvas");
    page.width = layout.paperPx.width;
    page.height = layout.paperPx.height;
    const ctx = page.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, page.width, page.height);
    ctx.strokeStyle = "#d1d5d8";
    ctx.lineWidth = Math.max(1, Math.round(layout.dpi / 300));

    for (let i = 0; i < cellsPerPage; i += 1) {
      const frame = frames[offset + i];
      const row = Math.floor(i / layout.cols);
      const col = i % layout.cols;
      const x = layout.gapPx + col * (layout.cellPx.width + layout.gapPx);
      const y = layout.gapPx + row * (layout.cellPx.height + layout.gapPx);
      ctx.strokeRect(x, y, layout.cellPx.width, layout.cellPx.height);
      if (frame) drawImageCover(ctx, frame.canvas, x, y, layout.cellPx.width, layout.cellPx.height);
    }
    grayscaleCanvas(page);
    printPages.push(page);
  }
  renderPages();
  setStatus(`已生成 ${printPages.length} 张打印页`);
}

function renderFrames() {
  els.frameStrip.innerHTML = "";
  drawAnimationPreview();
  if (!frames.length) {
    els.frameStrip.textContent = "抽帧后会在这里显示图片序列。";
    return;
  }
  const shown = frames.slice(0, 48);
  for (const frame of shown) {
    const item = document.createElement("div");
    item.className = "thumb";
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = Math.round(160 * (frame.canvas.height / frame.canvas.width));
    canvas.getContext("2d").drawImage(frame.canvas, 0, 0, canvas.width, canvas.height);
    const label = document.createElement("span");
    label.textContent = `${frame.time.toFixed(2)}s`;
    item.append(canvas, label);
    els.frameStrip.append(item);
  }
  if (frames.length > shown.length) {
    const more = document.createElement("div");
    more.className = "thumb";
    more.textContent = `另有 ${frames.length - shown.length} 帧`;
    els.frameStrip.append(more);
  }
}

function drawAnimationPreview() {
  const canvas = els.animationPreview;
  const ctx = canvas.getContext("2d");
  const frameCount = frames.length;
  if (!frameCount) {
    canvas.width = 640;
    canvas.height = 360;
    ctx.fillStyle = "#101722";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#9aa7b6";
    ctx.font = "18px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("抽帧后可预览连续播放效果", canvas.width / 2, canvas.height / 2);
    els.previewFrameText.textContent = "0 / 0";
    els.previewPlay.textContent = "播放预览";
    return;
  }

  previewFrameIndex = previewFrameIndex % frameCount;
  const frame = frames[previewFrameIndex];
  const maxPreviewWidth = 900;
  const scale = Math.min(1, maxPreviewWidth / frame.canvas.width);
  canvas.width = Math.max(1, Math.round(frame.canvas.width * scale));
  canvas.height = Math.max(1, Math.round(frame.canvas.height * scale));
  ctx.fillStyle = "#101722";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawImageContain(ctx, frame.canvas, 0, 0, canvas.width, canvas.height);
  els.previewFrameText.textContent = `${previewFrameIndex + 1} / ${frameCount}`;
  els.previewPlay.textContent = previewPlaying ? "暂停预览" : "播放预览";
}

function drawImageContain(ctx, image, x, y, w, h) {
  const scale = Math.min(w / image.width, h / image.height);
  const dw = image.width * scale;
  const dh = image.height * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;
  ctx.drawImage(image, dx, dy, dw, dh);
}

function startPreview() {
  if (!frames.length) {
    drawAnimationPreview();
    return;
  }
  stopPreview(false);
  previewPlaying = true;
  els.previewPlay.textContent = "暂停预览";
  const tick = () => {
    if (!previewPlaying || !frames.length) return;
    drawAnimationPreview();
    previewFrameIndex = (previewFrameIndex + 1) % frames.length;
    previewTimer = window.setTimeout(tick, 1000 / getPreviewFps());
  };
  tick();
}

function stopPreview(resetButton = true) {
  if (previewTimer) {
    window.clearTimeout(previewTimer);
    previewTimer = 0;
  }
  previewPlaying = false;
  if (resetButton) drawAnimationPreview();
}

function togglePreview() {
  if (previewPlaying) {
    stopPreview();
  } else {
    startPreview();
  }
}

async function downloadPreviewGif() {
  if (!frames.length) {
    setStatus("请先抽取图片序列");
    return;
  }
  els.downloadGif.disabled = true;
  setStatus("正在生成 GIF");
  try {
    await new Promise((resolve) => setTimeout(resolve, 20));
    const blob = createPreviewGifBlob(frames, getPreviewFps());
    const link = document.createElement("a");
    link.download = "flip-flop-preview.gif";
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    setStatus(`已导出 GIF (${frames.length} 帧)`);
  } catch (error) {
    console.error(error);
    setStatus("GIF 生成失败");
  } finally {
    els.downloadGif.disabled = false;
  }
}

function createPreviewGifBlob(sourceFrames, fps) {
  const first = sourceFrames[0].canvas;
  const maxWidth = 480;
  const scale = Math.min(1, maxWidth / first.width);
  const width = Math.max(1, Math.round(first.width * scale));
  const height = Math.max(1, Math.round(first.height * scale));
  const delay = Math.max(2, Math.round(100 / fps));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const indexedFrames = sourceFrames.map((frame) => {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, width, height);
    drawImageContain(ctx, frame.canvas, 0, 0, width, height);
    return quantizeRgb332(ctx.getImageData(0, 0, width, height).data);
  });
  return new Blob([encodeGif(width, height, indexedFrames, delay)], { type: "image/gif" });
}

function quantizeRgb332(rgba) {
  const indexes = new Uint8Array(rgba.length / 4);
  for (let src = 0, dst = 0; src < rgba.length; src += 4, dst += 1) {
    const r = rgba[src] >> 5;
    const g = rgba[src + 1] >> 5;
    const b = rgba[src + 2] >> 6;
    indexes[dst] = (r << 5) | (g << 2) | b;
  }
  return indexes;
}

function makeRgb332Palette() {
  const palette = new Uint8Array(256 * 3);
  for (let index = 0; index < 256; index += 1) {
    const r = (index >> 5) & 0x07;
    const g = (index >> 2) & 0x07;
    const b = index & 0x03;
    palette[index * 3] = Math.round((r * 255) / 7);
    palette[index * 3 + 1] = Math.round((g * 255) / 7);
    palette[index * 3 + 2] = Math.round((b * 255) / 3);
  }
  return palette;
}

function encodeGif(width, height, indexedFrames, delay) {
  const parts = [];
  const pushBytes = (...bytes) => parts.push(Uint8Array.from(bytes));
  const pushText = (text) => parts.push(Uint8Array.from([...text].map((char) => char.charCodeAt(0))));
  const pushU16 = (value) => pushBytes(value & 0xff, (value >> 8) & 0xff);

  pushText("GIF89a");
  pushU16(width);
  pushU16(height);
  pushBytes(0xf7, 0x00, 0x00);
  parts.push(makeRgb332Palette());
  pushBytes(0x21, 0xff, 0x0b);
  pushText("NETSCAPE2.0");
  pushBytes(0x03, 0x01, 0x00, 0x00, 0x00);

  for (const indexes of indexedFrames) {
    pushBytes(0x21, 0xf9, 0x04, 0x00);
    pushU16(delay);
    pushBytes(0x00, 0x00);
    pushBytes(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    pushBytes(0x00, 0x08);
    parts.push(makeGifSubBlocks(lzwEncode(indexes, 8)));
  }
  pushBytes(0x3b);
  return new Blob(parts);
}

function makeGifSubBlocks(bytes) {
  const blocks = [];
  for (let offset = 0; offset < bytes.length; offset += 255) {
    const chunk = bytes.slice(offset, offset + 255);
    blocks.push(Uint8Array.from([chunk.length]), chunk);
  }
  blocks.push(Uint8Array.from([0]));
  return new Blob(blocks);
}

function lzwEncode(indexes, minCodeSize) {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  let dict = makeLzwDictionary(clearCode);
  const output = [];
  let bitBuffer = 0;
  let bitCount = 0;

  const writeCode = (code) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      output.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  };

  writeCode(clearCode);
  let phrase = String.fromCharCode(indexes[0]);
  for (let i = 1; i < indexes.length; i += 1) {
    const char = String.fromCharCode(indexes[i]);
    const candidate = phrase + char;
    if (dict.has(candidate)) {
      phrase = candidate;
      continue;
    }
    writeCode(dict.get(phrase));
    if (nextCode < 4096) {
      dict.set(candidate, nextCode);
      nextCode += 1;
      if (nextCode === 1 << codeSize && codeSize < 12) codeSize += 1;
    } else {
      writeCode(clearCode);
      dict = makeLzwDictionary(clearCode);
      codeSize = minCodeSize + 1;
      nextCode = endCode + 1;
    }
    phrase = char;
  }
  writeCode(dict.get(phrase));
  writeCode(endCode);
  if (bitCount > 0) output.push(bitBuffer & 0xff);
  return Uint8Array.from(output);
}

function makeLzwDictionary(size) {
  const dict = new Map();
  for (let i = 0; i < size; i += 1) dict.set(String.fromCharCode(i), i);
  return dict;
}

function renderPages() {
  els.pageGrid.innerHTML = "";
  if (!printPages.length) {
    els.pageGrid.textContent = "生成后会在这里显示可下载的灰度 A4 页面。";
    return;
  }
  printPages.forEach((page, index) => {
    const node = els.pageTemplate.content.firstElementChild.cloneNode(true);
    const canvas = node.querySelector("canvas");
    canvas.width = page.width;
    canvas.height = page.height;
    canvas.getContext("2d").drawImage(page, 0, 0);
    node.querySelector("span").textContent = `P${index + 1}`;
    node.querySelector("button").addEventListener("click", () => downloadCanvas(page, `flip-flop-P${index + 1}.png`));
    els.pageGrid.append(node);
  });
}

function downloadCanvas(canvas, filename) {
  const link = document.createElement("a");
  link.download = filename;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

async function downloadAllPages() {
  if (!printPages.length) {
    setStatus("没有可下载的打印页");
    return;
  }
  setStatus("正在打包 ZIP");
  const files = await Promise.all(
    printPages.map(async (page, index) => ({
      name: `flip-flop-P${index + 1}.png`,
      bytes: new Uint8Array(await canvasToBlob(page).then((blob) => blob.arrayBuffer())),
    })),
  );
  const blob = new Blob([createZip(files)], { type: "application/zip" });
  const link = document.createElement("a");
  link.download = "flip-flop-print-pages.zip";
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  setStatus(`已导出 ${printPages.length} 张打印页`);
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

function crc32(bytes) {
  let crc = -1;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ -1) >>> 0;
}

function writeU16(buffer, offset, value) {
  buffer[offset] = value & 0xff;
  buffer[offset + 1] = (value >>> 8) & 0xff;
}

function writeU32(buffer, offset, value) {
  buffer[offset] = value & 0xff;
  buffer[offset + 1] = (value >>> 8) & 0xff;
  buffer[offset + 2] = (value >>> 16) & 0xff;
  buffer[offset + 3] = (value >>> 24) & 0xff;
}

function createZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.bytes);
    const local = new Uint8Array(30 + name.length + file.bytes.length);
    writeU32(local, 0, 0x04034b50);
    writeU16(local, 4, 20);
    writeU16(local, 6, 0);
    writeU16(local, 8, 0);
    writeU32(local, 14, crc);
    writeU32(local, 18, file.bytes.length);
    writeU32(local, 22, file.bytes.length);
    writeU16(local, 26, name.length);
    local.set(name, 30);
    local.set(file.bytes, 30 + name.length);
    localParts.push(local);

    const central = new Uint8Array(46 + name.length);
    writeU32(central, 0, 0x02014b50);
    writeU16(central, 4, 20);
    writeU16(central, 6, 20);
    writeU16(central, 10, 0);
    writeU32(central, 16, crc);
    writeU32(central, 20, file.bytes.length);
    writeU32(central, 24, file.bytes.length);
    writeU16(central, 28, name.length);
    writeU32(central, 42, offset);
    central.set(name, 46);
    centralParts.push(central);
    offset += local.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  writeU32(end, 0, 0x06054b50);
  writeU16(end, 8, files.length);
  writeU16(end, 10, files.length);
  writeU32(end, 12, centralSize);
  writeU32(end, 16, offset);
  return new Blob([...localParts, ...centralParts, end]);
}

function clearAll() {
  stopPreview();
  previewFrameIndex = 0;
  frames = [];
  printPages = [];
  renderFrames();
  renderPages();
  setStatus("已清空");
}

function bindEvents() {
  [els.parts, els.dpi, els.orientation, els.autoRotate, els.gap].forEach((input) => input.addEventListener("input", updateMetrics));
  [els.ratioW, els.ratioH, els.cropX, els.cropY, els.cropW].forEach((input) =>
    input.addEventListener("input", () => {
      drawCropOverlay();
      updateMetrics();
    }),
  );
  els.videoInput.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (file) loadVideo(file);
  });
  els.video.addEventListener("loadedmetadata", () => {
    els.timeSlider.max = els.video.duration.toFixed(2);
    els.end.value = els.video.duration.toFixed(2);
    drawCropOverlay();
    setStatus(`视频时长 ${els.video.duration.toFixed(2)}s`);
  });
  els.video.addEventListener("timeupdate", () => {
    els.timeSlider.value = els.video.currentTime.toFixed(2);
  });
  els.video.addEventListener("resize", drawCropOverlay);
  els.timeSlider.addEventListener("input", () => {
    els.video.currentTime = Number(els.timeSlider.value) || 0;
  });
  els.extract.addEventListener("click", extractFrames);
  els.generate.addEventListener("click", generatePrintPages);
  els.downloadAll.addEventListener("click", downloadAllPages);
  els.clear.addEventListener("click", clearAll);
  els.previewPlay.addEventListener("click", togglePreview);
  els.downloadGif.addEventListener("click", downloadPreviewGif);
  els.previewFps.addEventListener("input", () => {
    if (previewPlaying) startPreview();
  });
  els.overlay.addEventListener("pointerdown", onCropPointerDown);
  els.overlay.addEventListener("pointermove", onCropPointerMove);
  els.overlay.addEventListener("pointerup", onCropPointerUp);
  els.overlay.addEventListener("pointercancel", onCropPointerUp);
  window.addEventListener("resize", drawCropOverlay);
}

bindEvents();
updateMetrics();
renderFrames();
renderPages();
