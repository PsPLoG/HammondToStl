import { PEDALPARTS_SOURCE } from './hardwarePresets.js';

// Drill dimensions remain independent of the reference and imported CAD models.
export const JACK_VARIANTS = Object.freeze({
  box: Object.freeze({
    id: 'box', label: '박스잭 · PJ-612A (기본 참고 모델)',
    hole: 9.6, keepout: 19,
    source: 'https://wwwcmnip.3dcontentcentral.com/download-model.aspx?catalogid=171&id=3045911',
    note: '6.35 mm 금속 나사부와 너트, 납땜 단자가 있는 PJ-612A 계열 외형 참고 모델입니다. 원본 CAD는 3D ContentCentral 로그인 후 직접 연결할 수 있습니다.',
  }),
  'pedalparts-audio': Object.freeze({
    id: 'pedalparts-audio', label: 'PedalParts 인풋 / 아웃풋 잭',
    hole: 10, keepout: 16.38, body: [35.34, 16.38],
    source: PEDALPARTS_SOURCE,
    note: 'PedalParts 측면 도면 기준으로 만든 3D 참고 모델입니다.',
  }),
  'pedalparts-turtle': Object.freeze({
    id: 'pedalparts-turtle', label: 'PedalParts 거북잭',
    hole: 12, keepout: 20, body: [36, 20],
    source: PEDALPARTS_SOURCE,
    note: 'PedalParts 측면 도면 기준입니다.',
  }),
  'box-amphenol': Object.freeze({
    id: 'box-amphenol', label: '박스잭 · Amphenol ACJS-MHOM (실제 STEP)',
    hole: 10, keepout: 20,
    source: 'https://github.com/whbeers/noise_floor/blob/master/hardware/noise_floor.pretty/ACJS-MHOM.stp',
    note: '밀폐형 6.35mm 스테레오 Amphenol ACJS-MHOM. PJ-612A와 다른 제품이며 홀 Ø10mm는 시제품 확인용 참고값입니다.',
  }),
  turtle: Object.freeze({
    id: 'turtle', label: '거북잭 · RPJ-303 6핀 (CAD 직접 연결)',
    hole: 11.2, keepout: 20,
    source: 'https://www.elecloud.co.kr/product/list.html?cate_no=27',
    note: 'RPJ-303 실물과 동일한 STEP은 아직 확보하지 못했습니다. 다른 제품을 RPJ-303이라고 표시하지 않습니다.',
  }),
  'turtle-pj609ba': Object.freeze({
    id: 'turtle-pj609ba', label: '거북잭 · HOOYA PJ-609BA 6핀 (실제 VRML)',
    hole: 11.2, keepout: 20,
    source: 'https://github.com/dvhx/perfect-pedal-layout/blob/master/kicad/footprints/wrl/jack_6.35mm_female.wrl',
    note: '실제 이펙터 PCB의 HOOYA PJ-609BA 6핀 6.35mm 오디오 잭 원본. RPJ-303과 다른 모델입니다. 홀 Ø는 실물 도면으로 확인하세요.',
  }),
});
export function savedJackVariant(part, version) {
  if (!(version >= 4) &&
      ((part.id === 'audio-1' && part.jackType === 'box-amphenol') ||
       (part.id === 'audio-2' && part.jackType === 'turtle-pj609ba'))) return 'box';
  return JACK_VARIANTS[part.jackType] ? part.jackType : 'box';
}
export function jackVariant(part) {
  return JACK_VARIANTS[part?.jackType] || JACK_VARIANTS.box;
}
export function setJackVariant(part, kind) {
  const spec = JACK_VARIANTS[kind] || JACK_VARIANTS.box;
  return { ...part, jackType: spec.id, hole: spec.hole, keepout: spec.keepout };
}
