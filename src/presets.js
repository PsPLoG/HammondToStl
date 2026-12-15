import { setHardwarePreset } from './hardwarePresets.js';
import { setJackVariant } from './jackVariants.js';

// w/l are nominal exterior dimensions. h is BODY depth excluding the separate
// 3.2 mm default lid, while assembledH is the nominal assembled reference height.
// Rounded corners, casting drafts and lid overlaps are simplified.
export const ENCLOSURES = {
  '1590A': { code: '1590A', name: 'Mini', w: 38.5, l: 92.6, h: 27.8, assembledH: 31.0, radius: 5.3, fastenerInsetX: 5, fastenerInsetZ: 5, screwBossHeight: 10, insideReference: { width: 33.70, length: 87.80 }, class: '컴팩트' },
  '1590B': { code: '1590B', name: 'Standard', w: 60.5, l: 112.4, h: 27.8, assembledH: 31.0, radius: 6.0, fastenerInsetX: 5, fastenerInsetZ: 5.15, screwBossHeight: 11, insideReference: { width: 55.45, length: 107.05 }, class: '스탠다드' },
  '125B': { code: '125B', name: 'Tall / 1590N1-like', w: 66.4, l: 122.0, h: 36.2, assembledH: 39.4, radius: 6.5, fastenerInsetX: 5, fastenerInsetZ: 5.6, screwBossHeight: 11, class: '톨' },
  '1590BB': { code: '1590BB', name: 'Wide', w: 94.0, l: 119.5, h: 30.8, assembledH: 34.0, radius: 7.5, fastenerInsetX: 5, fastenerInsetZ: 5, screwBossHeight: 11, insideReference: { width: 87.16, length: 112.66 }, class: '와이드' },
};

export const FACES = [
  { id: 'top', label: '상판', number: '01' },
  { id: 'front', label: '전면', number: '02' },
  { id: 'back', label: '후면', number: '03' },
  { id: 'left', label: '좌측', number: '04' },
  { id: 'right', label: '우측', number: '05' },
];

export const COMPONENTS = {
  potentiometer: { label: '포텐셔미터', short: 'POT', hole: 7.5, keepout: 19.0, color: '#b2e76d', glyph: '◉', hint: 'Alpha RV16AF-41 참고 · 기본 노브 Ø19 mm' },
  audioJack: { label: '인풋 / 아웃풋 잭', short: 'JACK', hole: 9.6, keepout: 19.0, color: '#a3bcff', glyph: '◍', hint: '6.35 mm 오디오 잭 예시' },
  led: { label: 'LED', short: 'LED', hole: 5.0, keepout: 9.0, color: '#ffd381', glyph: '✳', hint: '5 mm 패널 LED 예시' },
  footswitch: { label: '풋스위치', short: 'FOOT', hole: 12.0, keepout: 25.0, color: '#ffad9b', glyph: '⊕', hint: '3PDT 풋스위치 예시' },
  toggle: { label: '토글 스위치', short: 'TOGGLE', hole: 5.0, keepout: 10.35, color: '#c8b4f9', glyph: '⌁', hint: '미니 토글 예시' },
  rotary: { label: '로터리 스위치', short: 'ROT', hole: 9, keepout: 19, color: '#dbb6ff', glyph: '◈', hint: '3단 로터리' },
  dcJack: { label: 'DC 전원 잭', short: 'DC', hole: 12.0, keepout: 19.0, color: '#8cdbd0', glyph: '⏚', hint: '패널 DC 잭 예시' },
};

// The Studio's 1590B battery layout measures from the upper edge in plan view.
const center1590B = distance => Math.round((distance - ENCLOSURES['1590B'].l / 2) * 10) / 10;
const standardParts = [
  setHardwarePreset({ id: 'led-1', type: 'led', face: 'top', u: 0, v: center1590B(10) }, 'led5'),
  setHardwarePreset({ id: 'foot-1', type: 'footswitch', face: 'top', u: 0, v: center1590B(80) }, 'foot'),
  setJackVariant({ id: 'audio-1', type: 'audioJack', jackRole: 'out', face: 'left', u: center1590B(63), v: 0 }, 'pedalparts-audio'),
  setJackVariant({ id: 'audio-2', type: 'audioJack', jackRole: 'in', face: 'right', u: center1590B(63), v: 0 }, 'pedalparts-audio'),
  setHardwarePreset({ id: 'dc-1', type: 'dcJack', face: 'right', u: center1590B(82), v: 0 }, 'dc201'),
];

export const DEFAULT_PARTS = [
  { id: 'pot-1', type: 'potentiometer', face: 'top', u: -15.2, v: -30, hole: 7.5, keepout: 19 },
  { id: 'pot-2', type: 'potentiometer', face: 'top', u: 15.2, v: -30, hole: 7.5, keepout: 19 },
  ...standardParts,
];

const optionalControls = {
  toggle: { variant: 'regularSingle', depth: 54 },
  rotary: { variant: 'rotary3', depth: 65 },
};

export function newPartDefaults(id, type, face, enclosure) {
  const reference = standardParts.find(part => part.type === type && part.face === face);
  if (enclosure === '1590B' && reference) return { ...reference, id };
  const { hole, keepout } = COMPONENTS[type];
  const part = { id, type, face, u: 0, v: 0, hole, keepout };
  const control = optionalControls[type];
  if (control) {
    if (enclosure === '1590B' && face === 'top') part.v = center1590B(control.depth);
    return setHardwarePreset(part, control.variant);
  }
  if (type === 'audioJack') return setJackVariant(part, 'pedalparts-audio');
  if (type === 'dcJack') return setHardwarePreset(part, 'dc201');
  return part;
}

export const DEFAULT_SETTINGS = {
  enclosure: '1590B',
  closure: 'screw',
  wall: 2.4,
  lidThickness: 3.2,
  edgeClearance: 3.0,
  partGap: 2.0,
  magnetDiameter: 5.0,
  magnetDepth: 2.0,
  magnetTolerance: 0.2,
  showLid: true,
  showDimensions: true,
  exploded: false,
  mountingPanel: 'top',
  xray: false,
};

// Minimum spans leave room for the corner bosses and the central lid tabs.
export const CUSTOM_LIMITS = {
  w: [36, 999], l: [36, 999], h: [15, 999], radius: [1, 12],
};

export function customDimensions(raw) {
  return Object.fromEntries(Object.entries(CUSTOM_LIMITS).map(([key, [min, max]]) => {
    const value = Number(raw?.[key]);
    return [key, Number.isFinite(value) ? Math.round(Math.max(min, Math.min(max, value)) * 10) / 10
      : ENCLOSURES['1590B'][key]];
  }));
}

export function getPreset(input) {
  const key = typeof input === 'string' ? input : input?.enclosure;
  if (key === 'custom') {
    const dimensions = customDimensions(input?.custom);
    return { ...dimensions, code: 'custom', name: '사용자 지정',
      assembledH: Math.round((dimensions.h + (input?.lidThickness ?? DEFAULT_SETTINGS.lidThickness)) * 10) / 10 };
  }
  return Object.hasOwn(ENCLOSURES, key) ? ENCLOSURES[key] : ENCLOSURES['1590B'];
}
