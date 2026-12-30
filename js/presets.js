// sion-cam · preset definitions
// Every preset is a set of parameters for the single-pass film shader in engine.js.
// Values were calibrated against the 20 reference photos (2026-12-30).

export const DEFAULTS = {
  // exposure / colour
  exposure: 0,          // EV stops
  gain: [1, 1, 1],      // rgb white-balance / temperature
  contrast: 1.0,        // around pivot 0.42
  gamma: 1.0,           // >1 deepens shadows
  shoulder: 0,          // highlight roll-off (0 = off, 1 = gentle, 1.6 = strong compression)
  knee: 0.45,           // where the shoulder starts
  sat: 1.0,
  lift: [0, 0, 0],      // lifted matte blacks (rgb)
  shadowTint: [0, 0, 0],
  highTint: [0, 0, 0],
  fade: 0,              // milky wash toward a colour
  fadeColor: [1, 1, 1],

  // lens / video artefacts
  bloom: 0,             // halation / glow amount
  bloomTint: [1, 0.95, 0.85],
  bloomThresh: 0.7,     // luminance where the glow starts
  bloomSpread: 1.4,     // gaussian tap spacing (quarter res px)
  soft: 0,              // soft focus mix with quarter-res blur
  ca: 0,                // chromatic aberration (radial RGB split)
  ghost: 0,             // VHS horizontal echo offset (uv)
  ghostMix: 0,
  scan: 0,              // scanline strength
  scanFreq: 210,        // scanlines across the frame height
  grain: 0,             // film grain amount
  grainSize: 1.0,       // grain cell size (relative)
  flash: 0,             // centre flash spotlight boost
  flashTint: [1, 0.95, 0.85],
  vig: 0,               // vignette amount
  vigStart: 0.55,       // where vignette begins (0 centre .. 1 corner)

  // clean matte tone (used by MUTE; identity by default so other presets are untouched)
  toneLift: 0,          // flat black lift + gain applied after grade: col = toneLift + col * hiRoll
  hiRoll: 1,            // highlight roll-off scale
  blueTint: 1,          // blue channel multiplier after tone
  dither: 1,            // sub-LSB dither against banding (0 = off)
};

export const PRESETS = [
  {
    id: 'RAW',
    name: 'RAW',
    sub: '원본',
    hint: '기준점 · 무보정',
    icon: 'raw',
  },
  {
    id: 'VHS',
    name: 'VHS',
    sub: '캠코더 · 1993',
    hint: '색수차 + 블룸 + 스캔라인',
    icon: 'vhs',
    params: {
      exposure: 0.08,
      gain: [1.045, 1.0, 0.93],
      contrast: 1.0,
      gamma: 1.02,
      shoulder: 0.8,
      knee: 0.52,
      sat: 0.8,
      lift: [0.03, 0.038, 0.048],
      shadowTint: [0.0, 0.012, 0.022],
      highTint: [0.035, 0.02, -0.005],
      fade: 0.025,
      fadeColor: [1.0, 0.96, 0.88],
      bloom: 0.36,
      bloomTint: [1.0, 0.9, 0.76],
      bloomThresh: 0.56,
      bloomSpread: 1.5,
      soft: 0.11,
      ca: 0.0095,
      ghost: 0.0045,
      ghostMix: 0.24,
      scan: 0.1,
      scanFreq: 300,
      grain: 0.045,
      grainSize: 1.15,
      vig: 0.1,
      vigStart: 0.6,
    },
  },
  {
    id: 'HAZE',
    name: 'HAZE',
    sub: '역광 · 밀키',
    hint: '밀키 블룸 + 리프티드 섀도우',
    icon: 'haze',
    params: {
      exposure: 0.17,
      gain: [1.05, 1.01, 0.95],
      contrast: 0.9,
      gamma: 1.05,
      shoulder: 1.3,
      knee: 0.46,
      sat: 0.86,
      lift: [0.062, 0.056, 0.058],
      shadowTint: [0.008, 0.003, 0.008],
      highTint: [0.03, 0.018, 0.0],
      fade: 0.035,
      fadeColor: [1.0, 0.955, 0.91],
      bloom: 0.5,
      bloomTint: [1.0, 0.93, 0.85],
      bloomThresh: 0.52,
      bloomSpread: 2.1,
      soft: 0.26,
      ca: 0.0018,
      grain: 0.028,
      grainSize: 1.0,
      vig: 0.06,
      vigStart: 0.7,
    },
  },
  {
    id: '35MM',
    name: '35MM',
    sub: '필름 · 따뜻한 매트',
    hint: '아날로그 매트 블랙 + 필름 그레인',
    icon: 'film',
    params: {
      exposure: 0.03,
      gain: [1.05, 1.02, 0.925],
      contrast: 1.07,
      gamma: 1.02,
      shoulder: 0.55,
      knee: 0.6,
      sat: 1.04,
      lift: [0.03, 0.032, 0.012],
      shadowTint: [0.018, 0.026, 0.006],
      highTint: [0.045, 0.028, 0.0],
      bloom: 0.16,
      bloomTint: [1.0, 0.84, 0.6],
      bloomThresh: 0.76,
      bloomSpread: 1.5,
      soft: 0.07,
      ca: 0.0016,
      grain: 0.075,
      grainSize: 1.0,
      vig: 0.24,
      vigStart: 0.52,
    },
  },
  {
    id: 'FLASH',
    name: 'FLASH',
    sub: '직광 플래시',
    hint: '중앙 플래시 + 청록 밤 섀도우',
    icon: 'flash',
    params: {
      exposure: 0.02,
      gain: [1.02, 1.025, 1.0],
      contrast: 1.16,
      gamma: 0.98,
      shoulder: 0.4,
      knee: 0.68,
      sat: 1.1,
      lift: [0.004, 0.016, 0.026],
      shadowTint: [0.0, 0.032, 0.044],
      highTint: [0.06, 0.036, 0.0],
      bloom: 0.55,
      bloomTint: [1.0, 0.7, 0.36],
      bloomThresh: 0.6,
      bloomSpread: 1.7,
      soft: 0.05,
      ca: 0.0026,
      grain: 0.08,
      grainSize: 1.05,
      flash: 0.5,
      flashTint: [1.0, 0.96, 0.86],
      vig: 0.4,
      vigStart: 0.42,
    },
  },
  {
    id: 'LO-FI',
    name: 'LO-FI',
    sub: '빈티지 그레인',
    hint: '굵은 그레인 + 마젠타 워시 + 소프트 포커스',
    icon: 'lofi',
    params: {
      exposure: 0.07,
      gain: [1.05, 0.965, 1.025],
      contrast: 0.95,
      gamma: 1.05,
      shoulder: 0.85,
      knee: 0.46,
      sat: 0.86,
      lift: [0.04, 0.03, 0.038],
      shadowTint: [0.02, 0.0, 0.013],
      highTint: [0.03, 0.0, 0.022],
      fade: 0.02,
      fadeColor: [1.0, 0.9, 0.95],
      bloom: 0.26,
      bloomTint: [1.0, 0.8, 0.86],
      bloomThresh: 0.54,
      bloomSpread: 1.9,
      soft: 0.3,
      ca: 0.0036,
      grain: 0.06,
      grainSize: 2.0,
      vig: 0.3,
      vigStart: 0.46,
    },
  },
  {
    id: 'MATTE',
    name: 'MATTE',
    sub: '저노출 · 웜 브라운',
    hint: '시온 오리지널 −0.8EV 다크 매트',
    icon: 'matte',
    params: {
      exposure: -0.8,
      gain: [1.035, 0.995, 0.92],
      contrast: 1.03,
      gamma: 1.04,
      shoulder: 1.55,
      knee: 0.42,
      sat: 0.8,
      lift: [0.012, 0.01, 0.008],
      shadowTint: [0.02, 0.008, 0.0],
      highTint: [0.032, 0.016, 0.0],
      bloom: 0.12,
      bloomTint: [1.0, 0.8, 0.55],
      bloomThresh: 0.74,
      bloomSpread: 1.4,
      soft: 0.05,
      ca: 0.0012,
      grain: 0.055,
      grainSize: 1.2,
      vig: 0.34,
      vigStart: 0.5,
    },
  },
  {
    id: 'MUTE',
    name: 'MUTE',
    sub: '무채색의 정석',
    hint: '그레인 0 · 깨끗한 무채색',
    icon: 'mute',
    params: {
      // ×0.70 exposure, gamma 1.18, 0.055 + arr*(0.90-0.055), sat 28%, blue ×1.02
      exposure: -0.5145731728,
      gamma: 1.18,
      sat: 0.28,
      toneLift: 0.055,
      hiRoll: 0.845,
      blueTint: 1.02,
      // 완전 깨끗한 광학 화질: grain · noise · soft · bloom · ca · ghost · scan · vig · fade · flash 모두 0
      dither: 0,
    },
  },
];

export function presetParams(preset) {
  return Object.assign({}, DEFAULTS, preset.params || {});
}

export const OVERLAYS = [
  { id: 'OFF', label: 'OFF', sub: '오버레이 없음' },
  { id: 'DATE', label: 'DATE', sub: "주황 쿼츠 날짜 · '26 12 30" },
  { id: 'VHS', label: 'VHS', sub: '캠코더 OSD · CAMERA1 / PLAY' },
  { id: 'AF', label: 'AF', sub: '검정 프레임 + 노란 AF 브래킷' },
];

export const RATIOS = [
  { id: '3:4', w: 3, h: 4 },
  { id: '4:3', w: 4, h: 3 },
  { id: '1:1', w: 1, h: 1 },
];
