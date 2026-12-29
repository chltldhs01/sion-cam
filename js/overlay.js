// sion-cam · overlay renderers (canvas 2D)
// The same functions draw the live overlay canvas and the baked capture pixels.

export function rrPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rr);
    return;
  }
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

/* ------------------------------------------------------------------ */
/* DATE · orange quartz seven-segment date stamp  ('26 12 30)          */
/* ------------------------------------------------------------------ */

const SEG_MAP = {
  0: 'abcdef',
  1: 'bc',
  2: 'abged',
  3: 'abgcd',
  4: 'fgbc',
  5: 'afgcd',
  6: 'afgecd',
  7: 'abc',
  8: 'abcdefg',
  9: 'abcdfg',
};

const DATE_UNITS = { digit: 0.50 + 0.17, apos: 0.17, space: 0.36 };

function sevenSegLength(text) {
  let L = 0;
  for (const ch of text) {
    if (ch === ' ') L += DATE_UNITS.space;
    else if (ch === "'") L += DATE_UNITS.apos;
    else L += DATE_UNITS.digit;
  }
  return L - 0.17;
}

function drawSevenSegChar(ctx, ch, x, h) {
  const w = h * 0.50;
  const t = h * 0.115;
  const inset = t * 0.18;
  const r = t * 0.5;
  const midY = h * 0.5;
  const segs = SEG_MAP[ch];
  if (!segs) return w;

  const segH = (x1, x2, y) => {
    rrPath(ctx, x + x1, y - t / 2, x2 - x1, t, r);
    ctx.fill();
  };
  const segV = (xx, y1, y2) => {
    rrPath(ctx, x + xx - t / 2, y1, t, y2 - y1, r);
    ctx.fill();
  };

  const xa = t * 0.5;
  const xb = w - t * 0.5;
  const ya = t * 0.5;
  const yb = h - t * 0.5;

  if (segs.includes('a')) segH(xa + inset, xb - inset, ya);
  if (segs.includes('g')) segH(xa + inset, xb - inset, midY);
  if (segs.includes('d')) segH(xa + inset, xb - inset, yb);
  if (segs.includes('f')) segV(xa, ya + inset, midY - t * 0.5 - inset);
  if (segs.includes('b')) segV(xb, ya + inset, midY - t * 0.5 - inset);
  if (segs.includes('e')) segV(xa, midY + t * 0.5 + inset, yb - inset);
  if (segs.includes('c')) segV(xb, midY + t * 0.5 + inset, yb - inset);
  return w;
}

function sevenSegText(ctx, text, h, color, glowColor) {
  const gap = h * 0.17;
  const t = h * 0.115;
  const draw = (fill, blur) => {
    ctx.save();
    ctx.fillStyle = fill;
    if (blur) {
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = blur;
    }
    let x = 0;
    for (const ch of text) {
      if (ch === ' ') {
        x += h * DATE_UNITS.space;
      } else if (ch === "'") {
        // apostrophe: short top-left stub
        rrPath(ctx, x + t * 0.1, h * 0.02, t * 0.9, h * 0.26, t * 0.45);
        ctx.fill();
        x += h * DATE_UNITS.apos;
      } else {
        const w = drawSevenSegChar(ctx, Number(ch), x, h);
        x += w + gap;
      }
    }
    ctx.restore();
  };
  // warm glow, then crisp core
  draw(color, h * 0.26);
  draw(color, h * 0.1);
  draw('#ffb24d', 0);
}

function drawDate(ctx, W, H, opt) {
  const d = opt.now || new Date();
  const yy = String(d.getFullYear() % 100).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const text = `'${yy} ${mm} ${dd}`;
  const L = sevenSegLength(text);
  const portrait = H > W * 1.08;

  ctx.save();
  if (portrait) {
    // vertical along the right edge, reading top -> bottom, bottom-anchored
    const h = Math.min(H * 0.076, (H * 0.46) / L);
    const tw = h * L;
    const mx = W * 0.05;
    const my = H * 0.06;
    ctx.translate(W - mx, H - my - tw);
    ctx.rotate(Math.PI / 2);
    sevenSegText(ctx, text, h, '#ff8a1c', 'rgba(255,120,20,0.95)');
  } else {
    const h = Math.min(H * 0.076, (W * 0.42) / L);
    const tw = h * L;
    const mx = W * 0.05;
    const my = H * 0.065;
    ctx.translate(W - mx - tw, H - my - h);
    sevenSegText(ctx, text, h, '#ff8a1c', 'rgba(255,120,20,0.95)');
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* VHS · camcorder OSD                                                 */
/* ------------------------------------------------------------------ */

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let vhsCanvas = null;
let vhsKey = '';

function drawVHS(ctx, W, H, opt) {
  const VH = 240;
  const px = H / VH;
  const vw = Math.max(40, Math.round(W / px));
  if (!vhsCanvas) vhsCanvas = document.createElement('canvas');
  if (vhsKey !== vw + 'x' + VH) {
    vhsCanvas.width = vw;
    vhsCanvas.height = VH;
    vhsKey = vw + 'x' + VH;
  }
  const c = vhsCanvas.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, vw, VH);
  c.imageSmoothingEnabled = false;

  const now = opt.now || new Date();
  const start = opt.startTime || now.getTime();
  const el = Math.max(0, Math.floor((now.getTime() - start) / 1000));
  const tc = [
    String(Math.floor(el / 3600) % 100).padStart(2, '0'),
    String(Math.floor(el / 60) % 60).padStart(2, '0'),
    String(el % 60).padStart(2, '0'),
  ].join(':');

  const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const DAY = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const dateLine = `${MON[now.getMonth()]}.${String(now.getDate()).padStart(2, '0')}.${now.getFullYear()} ${DAY[now.getDay()]}`;
  let hh = now.getHours();
  const ampm = hh < 12 ? 'AM' : 'PM';
  hh = hh % 12; if (hh === 0) hh = 12;
  const timeLine = `${ampm} ${String(hh).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const fontOf = (s) => `700 ${s}px "Courier New", ui-monospace, Menlo, Consolas, monospace`;

  const osd = (text, x, y, size, align) => {
    c.font = fontOf(size);
    c.textBaseline = 'top';
    c.textAlign = align || 'left';
    c.fillStyle = 'rgba(0,215,235,0.82)';
    c.fillText(text, x + 1.1, y + 0.5);
    c.fillStyle = 'rgba(255,30,45,0.78)';
    c.fillText(text, x - 1.1, y - 0.3);
    c.fillStyle = 'rgba(246,249,244,0.95)';
    c.fillText(text, x, y);
  };

  // top-left block
  osd('CAMERA1', 10, 8, 16);
  osd('PLAY', 10, 25, 15);
  c.font = fontOf(15);
  const playW = c.measureText('PLAY ').width;
  // pixel play triangle with fringe
  const tri = (dx, dy, fill) => {
    c.fillStyle = fill;
    c.beginPath();
    c.moveTo(10 + playW + dx, 26 + dy);
    c.lineTo(10 + playW + dx, 36 + dy);
    c.lineTo(10 + playW + 9 + dx, 31 + dy);
    c.closePath();
    c.fill();
  };
  tri(1.1, 0.5, 'rgba(0,215,235,0.82)');
  tri(-1.1, -0.3, 'rgba(255,30,45,0.78)');
  tri(0, 0, 'rgba(246,249,244,0.95)');
  osd(tc, 10, 42, 15);

  // top-right block
  osd('SOURCE', vw - 10, 8, 13, 'right');
  osd('IPHONE', vw - 10, 22, 15, 'right');

  // bottom-left block (above the tracking band)
  osd(dateLine, 10, VH - 50, 13);
  osd(timeLine, 10, VH - 36, 13);

  // bottom tracking noise band (14 virtual rows ≈ 5.8% of height)
  const BH = 14;
  const BY = VH - BH;
  const img = c.createImageData(vw, BH);
  const data = img.data;
  const rnd = mulberry32(((opt.seed | 0) * 2654435761 + 97531) | 0);
  for (let y = 0; y < BH; y++) {
    let remain = 0;
    let val = 0;
    let alpha = 0;
    for (let x = 0; x < vw; x++) {
      const i = (y * vw + x) * 4;
      let show = false;
      if (y >= 10) {
        // thin secondary strip
        if (remain <= 0) {
          remain = 2 + Math.floor(rnd() * 10);
          const on = rnd() < 0.5;
          val = on ? 150 + rnd() * 100 : 40;
          alpha = on ? 130 + rnd() * 110 : 40;
        }
        remain--;
        show = val > 100;
      } else if (y === 0) {
        // bright top edge of the band
        show = rnd() < 0.88;
        val = 230 + rnd() * 25;
        alpha = show ? 190 + rnd() * 60 : 30;
      } else {
        if (remain <= 0) {
          remain = 1 + Math.floor(rnd() * rnd() * 26);
          const on = rnd() < 0.62;
          val = on ? 95 + rnd() * 160 : 25;
          alpha = on ? 120 + rnd() * 130 : 55;
        }
        remain--;
        show = true;
      }
      if (show) {
        data[i] = val;
        data[i + 1] = val;
        data[i + 2] = val;
        data[i + 3] = alpha;
      }
    }
  }
  c.putImageData(img, 0, BY);

  // blit chunky pixels up to the target size
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(vhsCanvas, 0, 0, W, H);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* AF · black rounded viewfinder frame + yellow AF brackets            */
/* ------------------------------------------------------------------ */

let afCanvas = null;
let afKey = '';
const AF_MASK_SCALE = 8;

function blurAlpha(data, w, h, r, passes) {
  const tmp = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    // horizontal
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0, n = 0;
        for (let k = -r; k <= r; k++) {
          const xx = x + k;
          if (xx >= 0 && xx < w) { s += data[(y * w + xx) * 4 + 3]; n++; }
        }
        tmp[y * w + x] = s / n;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0, n = 0;
        for (let k = -r; k <= r; k++) {
          const yy = y + k;
          if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++; }
        }
        data[(y * w + x) * 4 + 3] = s / n;
      }
    }
  }
}

function drawAF(ctx, W, H, opt) {
  const f = AF_MASK_SCALE;
  const mw = Math.max(16, Math.ceil(W / f));
  const mh = Math.max(16, Math.ceil(H / f));
  if (!afCanvas) afCanvas = document.createElement('canvas');
  const key = mw + 'x' + mh;
  if (afKey !== key) {
    afCanvas.width = mw;
    afCanvas.height = mh;
    afKey = key;

    const c = afCanvas.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, mw, mh);
    c.fillStyle = 'rgb(9, 12, 9)';
    c.fillRect(0, 0, mw, mh);
    // rounded opening, slightly above centre
    const cx = mw * 0.5;
    const cy = mh * 0.462;
    const ow = mw * 0.70;
    const oh = mh * 0.66;
    const rad = Math.min(ow, oh) * 0.24;
    c.globalCompositeOperation = 'destination-out';
    rrPath(c, cx - ow / 2, cy - oh / 2, ow, oh, rad);
    c.fillStyle = '#000';
    c.fill();
    c.globalCompositeOperation = 'source-over';

    const id = c.getImageData(0, 0, mw, mh);
    blurAlpha(id.data, mw, mh, Math.max(1, Math.round(mw * 0.026)), 2);
    c.putImageData(id, 0, 0);
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(afCanvas, 0, 0, W, H);
  ctx.restore();

  // yellow AF corner brackets
  const bx0 = W * 0.262, bx1 = W * 0.738;
  const by0 = H * 0.298, by1 = H * 0.632;
  const unit = Math.min(W, H);
  const arm = unit * 0.118;
  const rad = unit * 0.034;
  const lw = Math.max(2, unit * 0.0165);

  ctx.save();
  ctx.strokeStyle = 'rgba(247, 197, 24, 0.93)';
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(250, 200, 30, 0.45)';
  ctx.shadowBlur = lw * 0.86;
  const corners = [
    [bx0, by0, 1, 1],
    [bx1, by0, -1, 1],
    [bx0, by1, 1, -1],
    [bx1, by1, -1, -1],
  ];
  for (const [x, y, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x + dx * arm, y);
    ctx.lineTo(x + dx * rad, y);
    ctx.quadraticCurveTo(x, y, x, y + dy * rad);
    ctx.lineTo(x, y + dy * arm);
    ctx.stroke();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */

export function renderOverlay(ctx, W, H, type, opt = {}) {
  if (type === 'DATE') drawDate(ctx, W, H, opt);
  else if (type === 'VHS') drawVHS(ctx, W, H, opt);
  else if (type === 'AF') drawAF(ctx, W, H, opt);
}
