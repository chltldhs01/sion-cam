// sion-cam · app controller
// Minimal iPhone-style camera: swipe the viewfinder to change film presets.

import { PRESETS, presetParams, OVERLAYS, RATIOS } from './presets.js';
import { FilmEngine } from './engine.js';
import { renderOverlay } from './overlay.js';

const $ = (id) => document.getElementById(id);
const SESSION_START = Date.now();

const SAMPLES = [
  { src: 'samples/street.jpg', name: '골목 오후' },
  { src: 'samples/night.jpg', name: '비 온 밤' },
  { src: 'samples/room.jpg', name: '햇살 드는 방' },
];

const els = {
  overlayBtn: $('overlayBtn'), overlayLabel: $('overlayLabel'),
  ratioBtn: $('ratioBtn'), intensityBtn: $('intensityBtn'),
  panel: $('intensityPanel'), slider: $('intensitySlider'), sliderVal: $('intensityValue'),
  stage: $('stage'), vf: $('viewfinder'), gl: $('gl'), ov: $('ov'),
  modeChip: $('modeChip'), toast: $('toast'), toastName: $('toastName'), toastSub: $('toastSub'), flash: $('flash'),
  chips: $('chips'), galleryBtn: $('galleryBtn'), galleryThumb: $('galleryThumb'), galleryIcon: $('galleryIcon'),
  galleryInput: $('galleryInput'), shutterBtn: $('shutterBtn'), flipBtn: $('flipBtn'),
  preview: $('preview'), previewImg: $('previewImg'), previewInfo: $('previewInfo'),
  downloadLink: $('downloadLink'), shareBtn: $('shareBtn'), closePreviewBtn: $('closePreviewBtn'),
  video: $('video'), fatal: $('fatal'), sr: $('srStatus'),
};

const state = {
  preset: Math.max(0, PRESETS.findIndex((p) => p.id === 'MATTE')),
  overlay: 0,
  ratio: 0,
  intensity: 1,
  panel: false,
  facing: 'environment',
  mode: 'sample', // 'camera' | 'sample' | 'photo'
  sampleIdx: 0,
  hasStream: false,
  stream: null,
  camBusy: false,
  srcW: 864,
  srcH: 1152,
  capturing: false,
  previewShot: null,
  previewUrl: null,
  thumbUrl: null,
};

let engine = null;
let ovCtx = null;
let view = { w: 780, h: 1040, cssW: 390, cssH: 520 };
let ready = false;
let staticDirty = true;
let lastOverlayType = '';
let lastOverlayTime = -1e9;
let toastTimer = 0;

// off-screen canvases for capture
const capCanvas = document.createElement('canvas');
const capOverlay = document.createElement('canvas');

const sampleImgs = SAMPLES.map((s) => {
  const img = new Image();
  img.decoding = 'async';
  const readyP = new Promise((resolve, reject) => {
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('sample failed: ' + s.src));
    img.src = s.src;
  });
  return { img, ready: readyP };
});

/* ------------------------------------------------------------------ */
/* rendering                                                           */
/* ------------------------------------------------------------------ */

function requestRender() {
  staticDirty = true;
}

function currentCrop() {
  const r = RATIOS[state.ratio];
  const ar = r.w / r.h;
  const sa = state.srcW / state.srcH;
  if (!isFinite(sa) || sa <= 0) return [0, 0, 1, 1];
  if (Math.abs(sa - ar) < 0.002) return [0, 0, 1, 1];
  if (sa > ar) {
    const f = ar / sa;
    return [(1 - f) / 2, 0, (1 + f) / 2, 1];
  }
  const f = sa / ar;
  return [0, (1 - f) / 2, 1, (1 + f) / 2];
}

function drawNow(ts) {
  if (!engine) return;
  staticDirty = false;
  const p = presetParams(PRESETS[state.preset]);
  const seed = Math.floor((ts || performance.now()) / 83);
  engine.render({
    w: view.w,
    h: view.h,
    p,
    intensity: state.intensity,
    crop: currentCrop(),
    mirror: state.mode === 'camera' && state.facing === 'user',
    seed,
  });
  updateOverlay(ts || performance.now());
}

function updateOverlay(ts) {
  const type = OVERLAYS[state.overlay].id;
  if (type === 'OFF') {
    if (lastOverlayType !== 'OFF') {
      ovCtx.setTransform(1, 0, 0, 1, 0, 0);
      ovCtx.clearRect(0, 0, els.ov.width, els.ov.height);
      lastOverlayType = 'OFF';
    }
    return;
  }
  let due = false;
  if (type !== lastOverlayType) due = true;
  else if (type === 'VHS') due = ts - lastOverlayTime > 100;
  else if (type === 'DATE') due = ts - lastOverlayTime > 15000;
  if (!due) return;
  lastOverlayType = type;
  lastOverlayTime = ts;
  ovCtx.setTransform(1, 0, 0, 1, 0, 0);
  ovCtx.clearRect(0, 0, els.ov.width, els.ov.height);
  renderOverlay(ovCtx, els.ov.width, els.ov.height, type, {
    now: new Date(),
    startTime: SESSION_START,
    seed: Math.floor(ts / 100),
  });
}

function tick(ts) {
  if (els.preview.hidden === false) {
    requestAnimationFrame(tick);
    return;
  }
  const live =
    state.mode === 'camera' && state.hasStream && els.video.readyState >= 2 && !document.hidden;
  if (live) {
    if (engine.uploadFrame(els.video)) {
      state.srcW = engine.srcW;
      state.srcH = engine.srcH;
      drawNow(ts);
    }
  } else if (staticDirty) {
    drawNow(ts);
  }
  requestAnimationFrame(tick);
}

function layout() {
  const sw = els.stage.clientWidth;
  const sh = els.stage.clientHeight;
  if (sw < 10 || sh < 10) return;
  const r = RATIOS[state.ratio];
  const ar = r.w / r.h;
  const availW = Math.max(40, sw);
  const availH = Math.max(40, sh - 12);
  let vw, vh;
  if (availW / availH > ar) {
    vh = availH;
    vw = vh * ar;
  } else {
    vw = availW;
    vh = vw / ar;
  }
  vw = Math.round(vw);
  vh = Math.round(vh);
  els.vf.style.width = vw + 'px';
  els.vf.style.height = vh + 'px';

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let bw = Math.round(vw * dpr);
  let bh = Math.round(vh * dpr);
  const maxDim = 1280;
  const m = Math.max(bw, bh);
  if (m > maxDim) {
    const k = maxDim / m;
    bw = Math.round(bw * k);
    bh = Math.round(bh * k);
  }
  if (bw !== view.w || bh !== view.h) {
    view.w = bw;
    view.h = bh;
    lastOverlayType = '';
  }
  if (els.ov.width !== bw || els.ov.height !== bh) {
    els.ov.width = bw;
    els.ov.height = bh;
    lastOverlayType = '';
  }
  view.cssW = vw;
  view.cssH = vh;
  requestRender();
}

/* ------------------------------------------------------------------ */
/* toasts & UI sync                                                    */
/* ------------------------------------------------------------------ */

function showToast(name, sub, ms = 1000, isMsg = false) {
  els.toastName.textContent = name || '';
  els.toastSub.textContent = sub || '';
  els.toast.classList.toggle('msg', !!isMsg);
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms);
}

function buildChips() {
  els.chips.textContent = '';
  PRESETS.forEach((p, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.preset = p.id;
    b.textContent = p.name;
    b.setAttribute('aria-label', `${p.name} · ${p.sub}`);
    b.addEventListener('click', () => selectPreset(i));
    els.chips.appendChild(b);
  });
}

function syncChips(smooth = true) {
  const kids = [...els.chips.children];
  kids.forEach((chip, i) => {
    const active = i === state.preset;
    chip.classList.toggle('active', active);
    chip.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (active) {
      const cr = els.chips.getBoundingClientRect();
      const br = chip.getBoundingClientRect();
      const target = els.chips.scrollLeft + (br.left - cr.left) - (cr.width - br.width) / 2;
      try {
        els.chips.scrollTo({ left: Math.max(0, target), behavior: smooth ? 'smooth' : 'auto' });
      } catch (_) {
        els.chips.scrollLeft = Math.max(0, target);
      }
    }
  });
}

function selectPreset(idx, opts = {}) {
  const n = PRESETS.length;
  idx = ((idx % n) + n) % n;
  if (idx === state.preset && !opts.force) return;
  state.preset = idx;
  syncChips(opts.smooth !== false);
  const p = PRESETS[idx];
  showToast(p.name, p.sub, 1000);
  if (opts.bump) {
    els.vf.classList.remove('switch');
    void els.vf.offsetWidth;
    els.vf.classList.add('switch');
  }
  requestRender();
  els.sr.textContent = `프리셋 ${p.name} · ${p.sub}`;
}

function setOverlay(idx, opts = {}) {
  const n = OVERLAYS.length;
  state.overlay = ((idx % n) + n) % n;
  const o = OVERLAYS[state.overlay];
  els.overlayLabel.textContent = o.label;
  els.overlayBtn.classList.toggle('on', o.id !== 'OFF');
  lastOverlayType = '';
  if (!opts.silent) {
    if (o.id === 'OFF') showToast('OVERLAY OFF', '오버레이 꺼짐', 900, true);
    else showToast(o.id, o.sub, 1000);
  }
  requestRender();
  els.sr.textContent = `오버레이 ${o.id} · ${o.sub}`;
}

function cycleOverlay() {
  setOverlay(state.overlay + 1);
}

function setRatio(idx, opts = {}) {
  const n = RATIOS.length;
  state.ratio = ((idx % n) + n) % n;
  els.ratioBtn.textContent = RATIOS[state.ratio].id;
  lastOverlayType = '';
  layout();
  if (!opts.silent) showToast(RATIOS[state.ratio].id, '화면 비율', 800, true);
}

function cycleRatio() {
  setRatio(state.ratio + 1);
}

function setPanel(open) {
  state.panel = !!open;
  els.panel.classList.toggle('open', state.panel);
  els.panel.setAttribute('aria-hidden', state.panel ? 'false' : 'true');
  els.intensityBtn.classList.toggle('on', state.panel);
  els.intensityBtn.setAttribute('aria-expanded', state.panel ? 'true' : 'false');
  layout();
}

function setIntensity(v) {
  v = Math.max(0, Math.min(100, Number(v) || 0));
  state.intensity = v / 100;
  els.slider.value = String(Math.round(v));
  els.sliderVal.textContent = String(Math.round(v));
  els.slider.style.setProperty('--v', Math.round(v) + '%');
  requestRender();
}

/* ------------------------------------------------------------------ */
/* sources: camera / samples / imported photo                          */
/* ------------------------------------------------------------------ */

function updateModeChip() {
  const chip = els.modeChip;
  if (state.mode === 'sample') {
    chip.hidden = false;
    chip.textContent = '';
    chip.appendChild(document.createTextNode(`샘플 · ${SAMPLES[state.sampleIdx].name} `));
    const s = document.createElement('span');
    s.className = 'chip-arrow';
    s.textContent = '↻';
    chip.appendChild(s);
  } else if (state.mode === 'photo') {
    chip.hidden = false;
    chip.textContent = '불러온 사진 ×';
  } else {
    chip.hidden = true;
  }
}

async function showSample(idx) {
  const n = SAMPLES.length;
  state.sampleIdx = ((idx % n) + n) % n;
  try {
    const img = await sampleImgs[state.sampleIdx].ready;
    state.mode = 'sample';
    engine.setImage(img, img.naturalWidth, img.naturalHeight);
    state.srcW = engine.srcW;
    state.srcH = engine.srcH;
    updateModeChip();
    requestRender();
  } catch (_) {
    /* keep current view */
  }
}

function showPhoto(src) {
  state.mode = 'photo';
  engine.setImage(src, src.naturalWidth || src.width, src.naturalHeight || src.height);
  state.srcW = engine.srcW;
  state.srcH = engine.srcH;
  updateModeChip();
  requestRender();
}

function showCamera() {
  if (!state.hasStream || els.video.readyState < 2) return false;
  state.mode = 'camera';
  engine.uploadFrame(els.video);
  if (engine.hasSource) {
    state.srcW = engine.srcW;
    state.srcH = engine.srcH;
  }
  updateModeChip();
  requestRender();
  return true;
}

function stopStream() {
  if (state.stream) {
    state.stream.getTracks().forEach((t) => {
      try { t.stop(); } catch (_) {}
    });
  }
  state.stream = null;
  state.hasStream = false;
  try { els.video.srcObject = null; } catch (_) {}
}

function waitForVideo(v) {
  return new Promise((resolve) => {
    if (v.videoWidth && v.readyState >= 2) return resolve();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    v.addEventListener('loadeddata', finish, { once: true });
    v.addEventListener('resize', finish, { once: true });
    setTimeout(finish, 1800);
  });
}

async function openCamera(facing) {
  if (state.camBusy) return false;
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') return false;
  state.camBusy = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 1920 },
        height: { ideal: 1440 },
        aspectRatio: { ideal: 4 / 3 },
      },
    });
    stopStream();
    state.stream = stream;
    state.hasStream = true;
    state.facing = facing;
    stream.getVideoTracks().forEach((t) => {
      t.addEventListener('ended', () => {
        if (state.stream === stream) {
          state.hasStream = false;
          if (state.mode === 'camera') showSample(state.sampleIdx);
        }
      });
    });
    const v = els.video;
    v.srcObject = stream;
    try { await v.play(); } catch (_) {}
    await waitForVideo(v);
    if (!stream.getVideoTracks().some((t) => t.readyState === 'live')) throw new Error('camera ended');
    if (state.mode !== 'photo') {
      if (!showCamera()) {
        // the frame may arrive a moment later
        v.addEventListener('loadeddata', () => {
          if (state.stream === stream && state.mode !== 'photo') showCamera();
        }, { once: true });
      }
    }
    return true;
  } catch (_) {
    return false;
  } finally {
    state.camBusy = false;
  }
}

async function onFlip() {
  if (state.camBusy) return;
  const next = state.facing === 'environment' ? 'user' : 'environment';
  if (state.hasStream) {
    const ok = await openCamera(next);
    if (!ok) {
      showToast('카메라 전환 실패', '다시 시도해 주세요', 1200, true);
    } else if (state.mode === 'camera') {
      showToast(next === 'user' ? '전면 카메라' : '후면 카메라', next === 'user' ? '셀피 · 좌우 반전' : '기본', 800, true);
    }
  } else {
    const ok = await openCamera(next);
    if (!ok) showToast('카메라를 열 수 없어요', '샘플 사진으로 동작 중이에요', 1500, true);
  }
}

function onModeChip() {
  if (state.mode === 'sample') {
    showSample(state.sampleIdx + 1);
    showToast(SAMPLES[(state.sampleIdx) % SAMPLES.length].name, '샘플 사진', 800, true);
  } else if (state.mode === 'photo') {
    if (state.hasStream && els.video.readyState >= 2) {
      showCamera();
      showToast('카메라', '실시간으로 돌아왔어요', 800, true);
    } else {
      showSample(state.sampleIdx);
      showToast('샘플', '샘플 사진으로 돌아왔어요', 800, true);
    }
  }
}

function downscaleToMax(img, maxSide) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const m = Math.max(w, h);
  if (m <= maxSide) return img;
  const k = maxSide / m;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

async function importFile(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('decode failed'));
      img.src = url;
    });
    const src = downscaleToMax(img, 2048);
    showPhoto(src);
    showToast('사진 불러옴', '스와이프로 프리셋을 바꿔 보세요', 1200, true);
  } catch (_) {
    showToast('불러오기 실패', '이 이미지는 열 수 없어요', 1300, true);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
}

/* ------------------------------------------------------------------ */
/* capture & preview                                                   */
/* ------------------------------------------------------------------ */

function fireFlash() {
  els.flash.classList.remove('fire');
  void els.flash.offsetWidth;
  els.flash.classList.add('fire');
}

function pad2(n) { return String(n).padStart(2, '0'); }

function stamp(d) {
  return (
    d.getFullYear() +
    pad2(d.getMonth() + 1) +
    pad2(d.getDate()) +
    '_' +
    pad2(d.getHours()) +
    pad2(d.getMinutes()) +
    pad2(d.getSeconds())
  );
}

async function capture() {
  if (state.capturing || !engine) return null;
  state.capturing = true;
  els.shutterBtn.classList.add('busy');
  try {
    fireFlash();
    try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) {}

    if (state.mode === 'camera') {
      if (!engine.uploadFrame(els.video)) {
        // give a reconnecting camera a moment
        try { await els.video.play(); } catch (_) {}
        await waitForVideo(els.video);
      }
      if (!engine.uploadFrame(els.video)) throw new Error('no video frame');
      state.srcW = engine.srcW;
      state.srcH = engine.srcH;
    }

    const r = RATIOS[state.ratio];
    const ar = r.w / r.h;
    const sa = state.srcW / state.srcH;
    let cw, ch;
    if (sa > ar) {
      ch = state.srcH;
      cw = Math.round(ch * ar);
    } else {
      cw = state.srcW;
      ch = Math.round(cw / ar);
    }
    const maxSide = 2048;
    const k = Math.min(1, maxSide / Math.max(cw, ch));
    cw = Math.max(2, Math.round(cw * k));
    ch = Math.max(2, Math.round(ch * k));

    const p = presetParams(PRESETS[state.preset]);
    const seed = Math.floor(performance.now() / 83);
    const mirror = state.mode === 'camera' && state.facing === 'user';
    engine.render({ w: cw, h: ch, p, intensity: state.intensity, crop: currentCrop(), mirror, seed });

    capCanvas.width = cw;
    capCanvas.height = ch;
    const cctx = capCanvas.getContext('2d');
    cctx.drawImage(els.gl, 0, 0, cw, ch);

    const type = OVERLAYS[state.overlay].id;
    if (type !== 'OFF') {
      capOverlay.width = cw;
      capOverlay.height = ch;
      const octx = capOverlay.getContext('2d');
      octx.setTransform(1, 0, 0, 1, 0, 0);
      octx.clearRect(0, 0, cw, ch);
      renderOverlay(octx, cw, ch, type, { now: new Date(), startTime: SESSION_START, seed });
      cctx.drawImage(capOverlay, 0, 0);
    }

    const blob = await new Promise((res) => capCanvas.toBlob(res, 'image/jpeg', 0.93));
    if (!blob) throw new Error('encode failed');

    // the GL canvas now holds the capture-size frame; restore the preview size
    staticDirty = true;
    lastOverlayType = '';
    const shot = {
      blob,
      preset: PRESETS[state.preset].id,
      overlay: type,
      w: cw,
      h: ch,
      name: `sioncam_${PRESETS[state.preset].id}_${stamp(new Date())}.jpg`,
    };
    showPreview(shot);
    return shot;
  } catch (_) {
    showToast('촬영 실패', '다시 시도해 주세요', 1300, true);
    return null;
  } finally {
    state.capturing = false;
    els.shutterBtn.classList.remove('busy');
  }
}

function showPreview(shot) {
  if (state.previewUrl && state.previewUrl !== state.thumbUrl) URL.revokeObjectURL(state.previewUrl);
  const url = URL.createObjectURL(shot.blob);
  state.previewUrl = url;
  state.previewShot = shot;

  els.previewImg.src = url;
  els.downloadLink.href = url;
  els.downloadLink.download = shot.name;
  els.previewInfo.textContent = `${shot.preset}${shot.overlay !== 'OFF' ? ' · ' + shot.overlay : ''} · ${shot.w}×${shot.h}`;

  let canShare = false;
  try {
    shot.file = new File([shot.blob], shot.name, { type: 'image/jpeg' });
    canShare = !!(navigator.canShare && navigator.share && navigator.canShare({ files: [shot.file] }));
  } catch (_) {
    canShare = false;
  }
  els.shareBtn.hidden = !canShare;
  els.shareBtn.classList.toggle('primary', canShare);
  els.downloadLink.classList.toggle('primary', !canShare);
  els.preview.hidden = false;

  // latest capture becomes the gallery thumbnail
  state.thumbUrl = url;
  els.galleryThumb.src = url;
  els.galleryThumb.hidden = false;
  els.galleryIcon.style.display = 'none';
}

function closePreview() {
  els.preview.hidden = true;
  els.previewShot = null;
  staticDirty = true;
  lastOverlayType = '';
  if (state.mode === 'camera' && els.video.paused) {
    els.video.play().catch(() => {});
  }
}

async function shareShot() {
  const shot = state.previewShot;
  if (!shot || !shot.file) return;
  try {
    await navigator.share({ files: [shot.file], title: 'sion-cam' });
  } catch (_) {
    /* user cancelled or unsupported */
  }
}

/* ------------------------------------------------------------------ */
/* gestures & bindings                                                 */
/* ------------------------------------------------------------------ */

let drag = null;

function onPointerDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (e.target && e.target.closest && e.target.closest('#modeChip')) return;
  if (!els.preview.hidden) return;
  drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), dx: 0, axis: null };
  try { els.vf.setPointerCapture(e.pointerId); } catch (_) {}
}

function onPointerMove(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x0;
  const dy = e.clientY - drag.y0;
  if (!drag.axis) {
    if (Math.abs(dx) < 9 && Math.abs(dy) < 9) return;
    drag.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    if (drag.axis === 'x') els.vf.classList.add('dragging');
  }
  if (drag.axis !== 'x') return;
  drag.dx = dx;
  const tx = Math.max(-64, Math.min(64, dx * 0.24));
  els.gl.style.transform = `translate3d(${tx}px,0,0)`;
  els.ov.style.transform = `translate3d(${tx}px,0,0)`;
  const op = String(1 - Math.min(Math.abs(dx) / 900, 0.3));
  els.gl.style.opacity = op;
  els.ov.style.opacity = op;
}

function endPointerDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  els.vf.classList.remove('dragging');
  els.gl.style.transform = '';
  els.ov.style.transform = '';
  els.gl.style.opacity = '';
  els.ov.style.opacity = '';
  if (d.axis !== 'x') return;
  const dt = performance.now() - d.t0;
  const threshold = Math.min(52, Math.max(30, els.vf.clientWidth * 0.12));
  const fling = dt < 280 && Math.abs(d.dx) > 22;
  if (d.dx <= -threshold || (fling && d.dx < 0)) selectPreset(state.preset + 1);
  else if (d.dx >= threshold || (fling && d.dx > 0)) selectPreset(state.preset - 1);
}

function bindUI() {
  els.overlayBtn.addEventListener('click', cycleOverlay);
  els.ratioBtn.addEventListener('click', cycleRatio);
  els.intensityBtn.addEventListener('click', () => setPanel(!state.panel));
  els.slider.addEventListener('input', (e) => setIntensity(e.target.value));
  els.shutterBtn.addEventListener('click', capture);
  els.flipBtn.addEventListener('click', onFlip);
  els.modeChip.addEventListener('click', onModeChip);
  els.galleryBtn.addEventListener('click', () => els.galleryInput.click());
  els.galleryInput.addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) importFile(f);
  });
  els.closePreviewBtn.addEventListener('click', closePreview);
  els.shareBtn.addEventListener('click', shareShot);
  els.downloadLink.addEventListener('click', () => {
    showToast('SAVED', 'JPEG 저장', 900, true);
  });

  els.vf.addEventListener('pointerdown', onPointerDown);
  els.vf.addEventListener('pointermove', onPointerMove);
  els.vf.addEventListener('pointerup', endPointerDrag);
  els.vf.addEventListener('pointercancel', endPointerDrag);

  els.panel.addEventListener('transitionend', () => layout());

  window.addEventListener('keydown', (e) => {
    if (!els.preview.hidden) {
      if (e.key === 'Escape') closePreview();
      return;
    }
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && t.type !== 'range' && t.type !== 'file') return;
    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault();
        selectPreset(state.preset + 1, { bump: true });
        break;
      case 'ArrowLeft':
        e.preventDefault();
        selectPreset(state.preset - 1, { bump: true });
        break;
      case ' ':
      case 'Enter':
        if (document.activeElement && document.activeElement.tagName === 'BUTTON' && e.key === 'Enter') return;
        if (e.key === ' ' && document.activeElement && document.activeElement.type === 'range') return;
        e.preventDefault();
        capture();
        break;
      case 'o': case 'O': cycleOverlay(); break;
      case 'r': case 'R': cycleRatio(); break;
      case 'f': case 'F': onFlip(); break;
      case 'i': case 'I': setPanel(!state.panel); break;
      default: break;
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      staticDirty = true;
      lastOverlayType = '';
      if (state.mode === 'camera' && els.video.paused) els.video.play().catch(() => {});
    }
  });

  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => layout());
    ro.observe(els.stage);
  }
  window.addEventListener('resize', layout);
  window.addEventListener('orientationchange', () => setTimeout(layout, 120));
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (!(location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */

async function boot() {
  try {
    engine = new FilmEngine(els.gl);
  } catch (err) {
    els.fatal.hidden = false;
    els.fatal.textContent = '이 브라우저에서는 WebGL을 사용할 수 없어 필터를 켤 수 없어요. iOS Safari 최신 버전에서 열어 주세요.';
    return;
  }
  ovCtx = els.ov.getContext('2d');

  // initial UI state
  els.overlayLabel.textContent = OVERLAYS[state.overlay].label;
  els.ratioBtn.textContent = RATIOS[state.ratio].id;
  setIntensity(100);
  buildChips();
  bindUI();
  layout();

  window.__sioncam = {
    state,
    PRESETS,
    OVERLAYS,
    RATIOS,
    get view() { return view; },
    isReady: () => ready,
    setPreset: (i) => selectPreset(i, { force: true }),
    setOverlay: (i) => setOverlay(i, { silent: true }),
    setRatio: (i) => setRatio(i, { silent: true }),
    setIntensity,
    setPanel,
    showSample,
    showPhoto,
    capture,
    closePreview,
    cycleOverlay,
    cycleRatio,
  };

  registerSW();

  // 1) show a sample right away so the viewfinder is never blank
  await showSample(0);
  syncChips(false);
  showToast(PRESETS[state.preset].name, PRESETS[state.preset].sub, 1300);
  ready = true;
  document.documentElement.dataset.ready = '1';
  requestAnimationFrame((ts) => {
    drawNow(ts);
    requestAnimationFrame(tick);
  });

  // 2) then try the live camera (falls back to sample mode silently)
  const ok = await openCamera(state.facing);
  if (!ok) {
    updateModeChip();
    document.documentElement.dataset.camera = 'unavailable';
  } else {
    document.documentElement.dataset.camera = 'ready';
  }
}

boot();

document.addEventListener('DOMContentLoaded', () => {
  // module scripts are deferred; nothing else needed
});
