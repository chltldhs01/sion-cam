// sion-cam · real-time film filter engine (WebGL 1, zero dependencies)
//
// Pipeline per frame:
//   1. quarter-res bright-pass downsample  -> bloomA
//   2. gaussian blur H/V ping-pong         -> bloomA (halation / glow)
//   3. quarter-res plain downsample        -> softA
//   4. gaussian blur H/V ping-pong         -> softA (soft focus)
//   5. main film shader: CA -> ghost -> soft -> exposure/gain -> flash -> tone
//      -> split tone -> saturation -> shoulder -> lift -> bloom -> fade
//      -> vignette -> scanlines -> grain -> intensity mix(raw, graded)

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG_DOWN = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uSrc;
uniform vec4 uCrop;
uniform float uMirror;
uniform float uBright;
uniform float uThresh;
uniform vec2 uStep;

vec2 mapUv(vec2 uv) {
  vec2 s = mix(uCrop.xy, uCrop.zw, uv);
  if (uMirror > 0.5) s.x = uCrop.x + uCrop.z - s.x;
  return clamp(s, uCrop.xy, uCrop.zw);
}
void main() {
  vec2 o = uStep;
  vec3 c = texture2D(uSrc, mapUv(vUv + vec2(-o.x, -o.y))).rgb;
  c += texture2D(uSrc, mapUv(vUv + vec2( o.x, -o.y))).rgb;
  c += texture2D(uSrc, mapUv(vUv + vec2(-o.x,  o.y))).rgb;
  c += texture2D(uSrc, mapUv(vUv + vec2( o.x,  o.y))).rgb;
  c *= 0.25;
  if (uBright > 0.5) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c *= smoothstep(uThresh, uThresh + 0.28, l);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

const FRAG_BLUR = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
void main() {
  vec3 c = texture2D(uTex, vUv).rgb * 0.227027027;
  c += (texture2D(uTex, vUv + uDir * 1.0).rgb + texture2D(uTex, vUv - uDir * 1.0).rgb) * 0.194594595;
  c += (texture2D(uTex, vUv + uDir * 2.0).rgb + texture2D(uTex, vUv - uDir * 2.0).rgb) * 0.121621622;
  c += (texture2D(uTex, vUv + uDir * 3.0).rgb + texture2D(uTex, vUv - uDir * 3.0).rgb) * 0.054054054;
  c += (texture2D(uTex, vUv + uDir * 4.0).rgb + texture2D(uTex, vUv - uDir * 4.0).rgb) * 0.016216216;
  gl_FragColor = vec4(c, 1.0);
}`;

const FRAG_MAIN = `
precision highp float;
varying vec2 vUv;

uniform sampler2D uSrc;
uniform sampler2D uBloom;
uniform sampler2D uSoftTex;
uniform float uAspect;
uniform float uTime;
uniform float uMix;
uniform vec4 uCrop;
uniform float uMirror;

uniform float uCA;
uniform float uGhost;
uniform float uGhostMix;
uniform vec3 uGain;
uniform float uExposure;
uniform float uContrast;
uniform float uGamma;
uniform float uShoulder;
uniform float uKnee;
uniform float uSat;
uniform vec3 uLift;
uniform vec3 uShadowTint;
uniform vec3 uHighTint;
uniform float uBloomAmt;
uniform vec3 uBloomTint;
uniform float uSoft;
uniform float uVig;
uniform float uVigStart;
uniform float uScan;
uniform float uScanFreq;
uniform float uGrain;
uniform float uGrainSize;
uniform float uFlash;
uniform vec3 uFlashTint;
uniform float uFade;
uniform vec3 uFadeColor;
uniform float uToneLift;
uniform float uHiRoll;
uniform float uBlueTint;
uniform float uDither;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec2 mapUv(vec2 uv) {
  vec2 s = mix(uCrop.xy, uCrop.zw, uv);
  if (uMirror > 0.5) s.x = uCrop.x + uCrop.z - s.x;
  return s;
}
vec3 srcAt(vec2 uv) {
  vec2 s = clamp(mapUv(uv), uCrop.xy, uCrop.zw);
  return texture2D(uSrc, s).rgb;
}
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 345.45));
  p += dot(p, p + 34.345);
  return fract(p.x * p.y);
}

void main() {
  vec2 uv = vUv;
  vec3 raw = srcAt(uv);
  vec3 col = raw;

  vec2 q = (uv - 0.5) * vec2(uAspect, 1.0);
  float rn = clamp(length(q) / length(vec2(uAspect * 0.5, 0.5)), 0.0, 1.4);
  vec2 cs = uCrop.zw - uCrop.xy;

  // 1. chromatic aberration (radial RGB split)
  if (uCA > 0.00001) {
    vec2 off = (uv - 0.5) * uCA * (0.3 + 0.7 * rn) * cs;
    col.r = srcAt(uv + off).r;
    col.g = raw.g;
    col.b = srcAt(uv - off).b;
  }

  // 2. VHS horizontal echo / smear
  if (uGhostMix > 0.0001) {
    vec3 g1 = srcAt(uv + vec2(uGhost, 0.0));
    vec3 g2 = srcAt(uv + vec2(uGhost * 2.2, 0.0));
    vec3 g3 = srcAt(uv - vec2(uGhost * 1.4, 0.0));
    col = mix(col, g1 * 0.5 + g2 * 0.3 + g3 * 0.2, uGhostMix);
  }

  // 3. soft focus
  if (uSoft > 0.0001) {
    col = mix(col, texture2D(uSoftTex, uv).rgb, clamp(uSoft, 0.0, 1.0));
  }

  // 4. exposure & white balance
  col = max(col, 0.0) * exp2(uExposure) * uGain;

  // 5. flash: centre spotlight boost
  if (uFlash > 0.0001) {
    float f = max(0.0, 1.0 - rn * 1.12);
    col += col * uFlash * f * f * uFlashTint;
  }

  // 6. tone: gamma, contrast, split tone, saturation
  col = pow(max(col, 0.0), vec3(uGamma));
  col = (col - 0.42) * uContrast + 0.42;
  float l = dot(col, LUMA);
  float shMask = 1.0 - smoothstep(0.0, 0.55, l);
  float hiMask = smoothstep(0.45, 1.0, l);
  col += uShadowTint * shMask + uHighTint * hiMask;
  l = dot(max(col, 0.0), LUMA);
  col = mix(vec3(l), col, uSat);
  col = max(col, 0.0);

  // 7. highlight shoulder (compressed highlights)
  vec3 x = max(col - uKnee, 0.0);
  col = col - x + x / (1.0 + x * uShoulder / max(1.0 - uKnee, 0.001));

  // 8. matte black lift
  col = uLift + col * (1.0 - uLift);

  // 8b. clean matte tone (MUTE): affine lift + muted highlight roll-off, then blue tint
  //     identity for every other preset (toneLift 0, hiRoll 1, blueTint 1)
  col = uToneLift + col * uHiRoll;
  col.b *= uBlueTint;

  // 9. bloom / halation (screen blend)
  if (uBloomAmt > 0.0001) {
    vec3 bl = texture2D(uBloom, uv).rgb * uBloomTint * uBloomAmt * exp2(uExposure) * uGain;
    col = 1.0 - (1.0 - clamp(col, 0.0, 1.0)) * (1.0 - clamp(bl, 0.0, 1.0));
  }

  // 10. milky wash
  if (uFade > 0.0001) {
    col = mix(col, uFadeColor, uFade);
  }

  // 11. vignette
  if (uVig > 0.0001) {
    col *= 1.0 - uVig * smoothstep(uVigStart, 1.0, rn);
  }

  // 12. scanlines (horizontal, fixed to the frame height)
  if (uScan > 0.0001) {
    float sl = 0.5 + 0.5 * cos(vUv.y * uScanFreq * 6.2831853);
    col *= 1.0 - uScan * sl;
  }

  // 13. film grain (luma weighted, animated by uTime)
  if (uGrain > 0.0001) {
    vec2 gc = vec2(vUv.x * uAspect, vUv.y) * (640.0 / max(uGrainSize, 0.4));
    float t = floor(uTime);
    float n = hash21(floor(gc) + vec2(t * 3.71, t * 1.37));
    float n2 = hash21(floor(gc * 0.5) + vec2(17.3 + t * 1.9, 4.1));
    n = (n * 0.68 + n2 * 0.32) - 0.5;
    float gl = dot(col, LUMA);
    float gw = mix(1.0, 0.5, smoothstep(0.3, 0.95, gl));
    col += n * uGrain * 2.0 * gw * vec3(1.0, 0.985, 0.965);
  }

  // 14. intensity: blend graded result with untouched source
  col = mix(raw, col, clamp(uMix, 0.0, 1.0));

  // ordered-ish dither against banding (uDither 0 = none, e.g. MUTE's noise-free look)
  col += (hash21(gl_FragCoord.xy + 7.0) - 0.5) * uDither / 255.0;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('shader compile failed: ' + log);
  }
  return sh;
}

function makeProgram(gl, vsSrc, fsSrc) {
  const vs = compile(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.bindAttribLocation(prog, 0, 'aPos');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error('program link failed: ' + gl.getProgramInfoLog(prog));
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  const u = {};
  const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(prog, i);
    if (info) u[info.name] = gl.getUniformLocation(prog, info.name);
  }
  return { prog, u };
}

function makeTexture(gl) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

export class FilmEngine {
  constructor(canvas) {
    this.canvas = canvas;
    const opts = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    };
    const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;

    this.main = makeProgram(gl, VERT, FRAG_MAIN);
    this.down = makeProgram(gl, VERT, FRAG_DOWN);
    this.blur = makeProgram(gl, VERT, FRAG_BLUR);

    // fullscreen quad
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // source texture
    this.srcTex = makeTexture(gl);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    this.srcW = 1;
    this.srcH = 1;
    this.hasSource = false;

    // quarter-res ping-pong targets
    this.targets = {};
    this.tw = 0;
    this.th = 0;
    this._sizedTo = { w: 0, h: 0 };
  }

  _makeTarget(w, h) {
    const gl = this.gl;
    const tex = makeTexture(gl);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, w, h };
  }

  _ensureTargets(w, h) {
    const tw = Math.max(2, Math.ceil(w / 4));
    const th = Math.max(2, Math.ceil(h / 4));
    if (this.tw === tw && this.th === th) return;
    const gl = this.gl;
    for (const k of Object.keys(this.targets)) {
      const t = this.targets[k];
      if (t) {
        gl.deleteFramebuffer(t.fbo);
        gl.deleteTexture(t.tex);
      }
    }
    this.targets = {
      bloomA: this._makeTarget(tw, th),
      bloomB: this._makeTarget(tw, th),
      softA: this._makeTarget(tw, th),
      softB: this._makeTarget(tw, th),
    };
    this.tw = tw;
    this.th = th;
  }

  /** Upload a still image (HTMLImageElement / ImageBitmap) as the source frame. */
  setImage(img, w, h) {
    const gl = this.gl;
    this.srcW = w || img.naturalWidth || img.width;
    this.srcH = h || img.naturalHeight || img.height;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.hasSource = true;
  }

  /** Upload the current video frame. */
  uploadFrame(video) {
    if (!video || video.readyState < 2 || !video.videoWidth) return false;
    const gl = this.gl;
    this.srcW = video.videoWidth;
    this.srcH = video.videoHeight;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.hasSource = true;
    return true;
  }

  /**
   * Render one frame.
   * @param {object} o
   *   w,h          output pixel size
   *   p            resolved preset params (see presets.js)
   *   intensity    0..1
   *   crop         [x0,y0,x1,y1] source uv crop (y-up)
   *   mirror       true for the front camera
   *   seed         float, grain animation seed
   */
  render(o) {
    if (!this.hasSource) return;
    const gl = this.gl;
    const w = Math.max(1, Math.round(o.w));
    const h = Math.max(1, Math.round(o.h));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const p = o.p;
    const mix = Math.max(0, Math.min(1, o.intensity == null ? 1 : o.intensity));
    const needBloom = p.bloom > 0.0001 && mix > 0.001;
    const needSoft = p.soft > 0.0001 && mix > 0.001;

    if (needBloom || needSoft) this._ensureTargets(w, h);
    const crop = o.crop || [0, 0, 1, 1];
    const mirror = o.mirror ? 1 : 0;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const drawQuad = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // --- quarter-res passes ---
    if (needBloom || needSoft) {
      const T = this.targets;
      const tw = this.tw;
      const th = this.th;

      const runDown = (target, bright, thresh) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
        gl.viewport(0, 0, tw, th);
        gl.useProgram(this.down.prog);
        const u = this.down.u;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
        gl.uniform1i(u.uSrc, 0);
        gl.uniform4f(u.uCrop, crop[0], crop[1], crop[2], crop[3]);
        gl.uniform1f(u.uMirror, mirror);
        gl.uniform1f(u.uBright, bright ? 1 : 0);
        gl.uniform1f(u.uThresh, thresh);
        gl.uniform2f(u.uStep, 0.5 / tw, 0.5 / th);
        drawQuad();
      };
      const runBlur = (target, srcTex, dx, dy) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
        gl.viewport(0, 0, tw, th);
        gl.useProgram(this.blur.prog);
        const u = this.blur.u;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.uniform1i(u.uTex, 0);
        gl.uniform2f(u.uDir, dx / tw, dy / th);
        drawQuad();
      };

      if (needBloom) {
        runDown(T.bloomA, true, p.bloomThresh);
        runBlur(T.bloomB, T.bloomA.tex, p.bloomSpread, 0);
        runBlur(T.bloomA, T.bloomB.tex, 0, p.bloomSpread);
      }
      if (needSoft) {
        runDown(T.softA, false, 0);
        runBlur(T.softB, T.softA.tex, 1.5, 0);
        runBlur(T.softA, T.softB.tex, 0, 1.5);
      }
    }

    // --- main pass to canvas ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.main.prog);
    const u = this.main.u;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.uniform1i(u.uSrc, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, needBloom ? this.targets.bloomA.tex : this.srcTex);
    gl.uniform1i(u.uBloom, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, needSoft ? this.targets.softA.tex : this.srcTex);
    gl.uniform1i(u.uSoftTex, 2);

    gl.uniform1f(u.uAspect, w / h);
    gl.uniform1f(u.uTime, o.seed || 0);
    gl.uniform1f(u.uMix, mix);
    gl.uniform4f(u.uCrop, crop[0], crop[1], crop[2], crop[3]);
    gl.uniform1f(u.uMirror, mirror);

    gl.uniform1f(u.uCA, p.ca);
    gl.uniform1f(u.uGhost, p.ghost);
    gl.uniform1f(u.uGhostMix, p.ghostMix);
    gl.uniform3fv(u.uGain, p.gain);
    gl.uniform1f(u.uExposure, p.exposure);
    gl.uniform1f(u.uContrast, p.contrast);
    gl.uniform1f(u.uGamma, p.gamma);
    gl.uniform1f(u.uShoulder, p.shoulder);
    gl.uniform1f(u.uKnee, p.knee);
    gl.uniform1f(u.uSat, p.sat);
    gl.uniform3fv(u.uLift, p.lift);
    gl.uniform3fv(u.uShadowTint, p.shadowTint);
    gl.uniform3fv(u.uHighTint, p.highTint);
    gl.uniform1f(u.uBloomAmt, needBloom ? p.bloom : 0);
    gl.uniform3fv(u.uBloomTint, p.bloomTint);
    gl.uniform1f(u.uSoft, needSoft ? p.soft : 0);
    gl.uniform1f(u.uVig, p.vig);
    gl.uniform1f(u.uVigStart, p.vigStart);
    gl.uniform1f(u.uScan, p.scan);
    gl.uniform1f(u.uScanFreq, p.scanFreq);
    gl.uniform1f(u.uGrain, p.grain);
    gl.uniform1f(u.uGrainSize, p.grainSize);
    gl.uniform1f(u.uFlash, p.flash);
    gl.uniform3fv(u.uFlashTint, p.flashTint);
    gl.uniform1f(u.uFade, p.fade);
    gl.uniform3fv(u.uFadeColor, p.fadeColor);
    gl.uniform1f(u.uToneLift, p.toneLift);
    gl.uniform1f(u.uHiRoll, p.hiRoll);
    gl.uniform1f(u.uBlueTint, p.blueTint);
    gl.uniform1f(u.uDither, p.dither);

    drawQuad();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}
