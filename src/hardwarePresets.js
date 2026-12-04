// PedalParts Drilling Studio, HARDWARE catalog. Dimensions are in millimetres.
// Body measurements describe the drawing footprint. Side-view entries include
// the length along the mounting axis and are not panel-face rectangles.
export const PEDALPARTS_SOURCE = 'https://www.pedalparts.co.kr/data/PedalDrillingStudio/index.html';
export const PEDALPARTS_POTS = ['pot16', 'potDip', 'potSolder'];

export const HARDWARE_PRESETS = {
  potentiometer: {
    alpha: { label: 'Alpha RV16AF-41 · 16 mm', hole: 7.5, keepout: 19, body: [17, 23], bodyOffset: 2.8, knobs: [14, 19, 23], knob: 19 },
    pot16: { label: 'PedalParts 16 mm ㄱ자 DIP', hole: 7, keepout: 19, body: [17, 24], bodyOffset: 3.5, knobs: [14, 19, 23], knob: 19,
      source: 'https://www.pedalparts.co.kr/goods/goods_view.php?goodsNo=186786549' },
    pot9: { label: 'PedalParts 9 mm 미니 가변저항', hole: 7, keepout: 19, body: [9, 12], bodyOffset: 1.9, knobs: [14, 19, 23], knob: 19 },
    potDip: { label: 'PedalParts 9 mm 미니 DIP', hole: 7, keepout: 7.4, body: [12.71, 14.21], bodyOffset: 0.75, knob: 7.35 },
    potSolder: { label: 'PedalParts 16 mm 납땜형', hole: 7, keepout: 19, body: [17, 21], bodyOffset: 2, knobs: [14, 19, 23], knob: 19,
      source: 'https://www.pedalparts.co.kr/goods/goods_view.php?goodsNo=186785535' },
    pushPull: { label: 'PedalParts 푸시풀 팟 · 측면도', hole: 8, keepout: 19.4, body: [51, 19], sideView: true, knob: 19.35 },
  },
  rotary: {
    rotary3: { label: 'PedalParts 3단 로터리', hole: 9, keepout: 19, body: [16.35, 16.35], knobs: [14, 19], knob: 19 },
    rotary4: { label: 'PedalParts 4단 로터리', hole: 9, keepout: 19, body: [16.35, 16.35], knobs: [14, 19], knob: 19 },
  },
  toggle: {
    miniSingle: { label: '미니 싱글', hole: 5, keepout: 10.35, body: [5, 8] },
    miniDual: { label: '미니 듀얼', hole: 5, keepout: 10.35, body: [9, 8] },
    regularSingle: { label: '일반 싱글', hole: 6, keepout: 10.35, body: [7, 13] },
    regularDual: { label: '일반 듀얼', hole: 6, keepout: 10.35, body: [12, 13] },
    toggle3: { label: '3PDT 토글', hole: 6, keepout: 10.35, body: [18, 13] },
    toggle4: { label: '4PDT 토글', hole: 6, keepout: 10.35, body: [23, 13] },
    dipSingle: { label: '미니딥 싱글', hole: 5, keepout: 6.35, body: [5, 8] },
    dipDual: { label: '미니딥 듀얼', hole: 5, keepout: 6.35, body: [9, 8] },
  },
  footswitch: {
    foot: { label: '일반 3PDT 풋스위치', hole: 12, keepout: 24, body: [19.5, 17] },
    momentary: { label: '모멘터리 풋스위치 · 홀 실측 입력', hole: 0, keepout: 17.35, body: [17.35, 29.01], bodyOffset: -4.17 },
  },
  led: {
    led5: { label: '5 mm LED', hole: 5, keepout: 9, body: [5, 5] },
    led3: { label: '3 mm LED', hole: 3, keepout: 3, body: [3, 3] },
    plasticHolder: { label: 'LED 플라스틱 홀더', hole: 6, keepout: 8.35, body: [8.35, 8.35] },
    metalHolder: { label: 'LED 메탈 홀더', hole: 8, keepout: 10.35, body: [14.27, 12.35] },
  },
  dcJack: {
    dc022: { label: 'DC-022 · 기존 참고 모델', hole: 12, keepout: 19 },
    dc201: { label: 'PedalParts DC201', hole: 12, keepout: 16.38, body: [18.89, 16.38], sideView: true },
    miniDc: { label: 'PedalParts mini DC', hole: 8, keepout: 10.35, body: [17.35, 10.35], sideView: true },
    lumberg: { label: 'Lumberg DC', hole: 13, keepout: 16.35, body: [19.35, 16.35], sideView: true },
  },
};

export const DEFAULT_HARDWARE = {
  potentiometer: 'alpha', rotary: 'rotary3', toggle: 'miniSingle',
  footswitch: 'foot', led: 'led5', dcJack: 'dc022',
};

export function hardwarePreset(part) {
  const variants = HARDWARE_PRESETS[part.type];
  if (!variants) return undefined;
  return variants[Object.hasOwn(variants, part.hardwareVariant) ? part.hardwareVariant : DEFAULT_HARDWARE[part.type]];
}

export function knobDiameter(part) {
  const spec = hardwarePreset(part);
  return spec?.knobs?.includes(part.knobDiameter) ? part.knobDiameter : (spec?.knob ?? 0);
}

export function clearanceDiameter(part) {
  return Math.max(part.keepout, knobDiameter(part));
}

export function setHardwarePreset(part, key) {
  const variants = HARDWARE_PRESETS[part.type];
  if (!variants || !Object.hasOwn(variants, key)) return part;
  const spec = variants[key];
  return { ...part, hardwareVariant: key, knobDiameter: undefined, hole: spec.hole, keepout: spec.keepout };
}

export function setKnobDiameter(part, diameter) {
  const spec = hardwarePreset(part);
  if (!spec?.knobs?.includes(diameter)) return part;
  const keepout = part.keepout === spec.keepout || part.keepout === knobDiameter(part)
    ? Math.max(part.hole, diameter) : part.keepout;
  return { ...part, knobDiameter: diameter, keepout };
}

export function panelBody(part) {
  const spec = hardwarePreset(part);
  if (!spec?.body || spec.sideView || (part.face !== 'top' && part.face !== 'lid')) return null;
  const [width, height] = spec.body;
  const angle = (part.potAngle ?? 0) * Math.PI / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const halfWidth = (width * Math.abs(cos) + height * Math.abs(sin)) / 2;
  const halfHeight = (width * Math.abs(sin) + height * Math.abs(cos)) / 2;
  const offset = spec.bodyOffset ?? 0;
  const u = part.u - offset * sin;
  const v = part.v + offset * cos;
  return { left: u - halfWidth, right: u + halfWidth, top: v - halfHeight, bottom: v + halfHeight };
}
