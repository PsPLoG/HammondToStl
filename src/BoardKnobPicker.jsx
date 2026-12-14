import React, { useMemo, useState } from 'react';
import { boardKnobPlan, knobGroups } from './boardKnobs.js';
import { makeHardwarePlacementCheck } from './hardwareCollisions.js';
import { HARDWARE_PRESETS, PEDALPARTS_POTS } from './hardwarePresets.js';
import { getPreset } from './presets.js';

export default function BoardKnobPicker({ parts, boards, settings, cadAssets, onApply }) {
  const [count, setCount] = useState(5);
  const [index, setIndex] = useState(0);
  const [variant, setVariant] = useState('');
  const [diameter, setDiameter] = useState(0);
  const groups = knobGroups.get(count);
  const group = groups[index];
  const plan = useMemo(() => {
    const fits = makeHardwarePlacementCheck(parts, boards, getPreset(settings.enclosure), settings, cadAssets);
    return boardKnobPlan(group, parts, settings, fits, diameter || group.diameter, variant);
  }, [group, diameter, variant, parts, boards, settings, cadAssets]);
  const types = group.points.map(point => variant || point[3]);
  const summary = [...new Set(types)].map(type =>
    HARDWARE_PRESETS.potentiometer[type].label + ' × ' + types.filter(t => t === type).length);
  return <div className="board-knobs">
    <div className="board-counts">{[1,2,3,4,5,6,7].map(n =>
      <button key={n} aria-label={n + '노브'} aria-pressed={count === n}
        onClick={() => { setCount(n); setIndex(0); }}>{n}</button>)}</div>
    <div className="board-types">{groups.map((g, i) =>
      <button key={i} aria-pressed={g === group} onClick={() => setIndex(i)}>
        <svg viewBox="-35 -8 70 72" aria-hidden="true">
          {g.points.map(([x,y], k) => <circle key={k} cx={x} cy={y + (56 - g.height) / 2} r="5" />)}
        </svg>
        <b>타입 {i + 1} · {g.rows.join('+')}</b>
        <small>{g.width} × {g.height} mm</small>
      </button>)}</div>
    <p className="micro-help">치수는 양 끝 홀 중심 간 거리입니다. {!plan.unavailable && `첫 줄은 상단에서 ${plan.firstRow} mm입니다.`}</p>
    <p className="micro-help">첫 줄 기준 세로 위치 {group.depths.join(' / ')} mm</p>
    <label>포텐셔미터 타입
      <select className="cad-select" value={variant} onChange={e => setVariant(e.target.value)}>
        <option value="">배열 기본값</option>
        {PEDALPARTS_POTS.map(key => <option key={key} value={key}>{HARDWARE_PRESETS.potentiometer[key].label}</option>)}
      </select>
    </label>
    {variant !== 'potDip' && <label>노브 지름
      <select className="cad-select" value={diameter} onChange={e => setDiameter(Number(e.target.value))}>
        <option value={0}>배열 기본 Ø{group.diameter} mm</option>
        {[14,19,23].map(d => <option key={d} value={d}>Ø{d} mm</option>)}
      </select>
    </label>}
    <p className="micro-help">{summary.join(' · ')} · 홀 Ø7 mm</p>
    {plan.errors.length > 0 && <div className="board-warning" role="status">
      {plan.errors.join(' ')} 조정 후 내보낼 수 있습니다.
    </div>}
    <button className="add-board" disabled={plan.unavailable} onClick={() => onApply(plan)}>
      {plan.unavailable ? '배치 불가' : plan.errors.length ? '간섭 확인용으로 배치' : '선택한 배열 적용'}
    </button>
  </div>;
}
