import React, { useMemo, useRef, useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import { artworkHeight, artworkSourcePaths } from './artwork.js';
import { estimateChanges } from './colorStack.js';

export function ImageViewer({ artwork, preview, preset }) {
  const dialog = useRef(null);
  const [stage, setStage] = useState('source');
  const [zoom, setZoom] = useState(1);
  const source = useMemo(() => artworkSourcePaths(artwork), [artwork]);
  const layers = preview?.layers.filter(layer => !layer.captionColor) ?? [];
  const aspect = artworkHeight(artwork) / artwork.width;
  const original = stage === 'source';
  const paths = original ? source : stage === 'all' ? layers : layers.slice(0, Number(stage));
  const view = original ? [-0.5, -aspect / 2, 1, aspect] : [-preset.w / 2, -preset.l / 2, preset.w, preset.l];
  return <>
    <button className="view-image" onClick={() => {
      setStage('source');
      setZoom(1);
      dialog.current.showModal();
    }}><Maximize2 size={15} />이미지만 보기</button>
    <dialog className="image-viewer" aria-label="이미지 전용 뷰어" ref={dialog}
      onKeyDown={e => e.stopPropagation()}>
      <header><strong>이미지 미리보기</strong>
        <button aria-label="뷰어 닫기" onClick={() => dialog.current.close()}><X size={19} /></button>
      </header>
      <div className="view-options">
        <select aria-label="표시 단계" value={stage} onChange={e => setStage(e.target.value)}>
          <option value="source">전체 이미지</option>
          <option value="all">가공 후 이미지</option>
          {artwork.stacked && layers.map(({ colorIndex, offset, depth }, i) =>
            <option key={colorIndex} value={i + 1}>색상 {colorIndex + 1}까지 · {Math.round((offset + depth) * 5)}층</option>)}
        </select>
        <label>확대 <input type="range" min="1" max="5" step=".25" value={zoom}
          onChange={e => setZoom(Number(e.target.value))} /> {Math.round(zoom * 100)}%</label>
      </div>
      <div className="image-stage">
        {paths.length ? <svg viewBox={view.join(' ')} style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }}>
          {paths.map(({ path, fillRule, colorIndex }, i) => <path key={i} d={path}
            fill={artwork.colors?.[colorIndex] ?? artwork.color} fillRule={fillRule ?? 'evenodd'} />)}
        </svg> : <p>{preview ? '판 안에 표시할 이미지가 없습니다.' : '가공 결과를 계산하고 있습니다.'}</p>}
      </div>
    </dialog>
  </>;
}

export function PurgeEstimate({ artwork, preview }) {
  const [volume, setVolume] = useState('400');
  const layers = preview?.layers.filter(layer => !layer.captionColor) ?? [];
  const valid = volume !== '' && Number.isFinite(Number(volume)) && Number(volume) >= 0;
  const counts = estimateChanges(artwork, layers.map(l => l.colorIndex), valid ? Number(volume) : 0);
  const grams = layers.reduce((sum, layer) => sum + layer.volume, 0) * 1.24 / 1000;
  return <div className="purge-box">
    <strong>A1 mini · AMS lite</strong>
    <label>교체당 평균 퍼지 (mm³)<input type="number" min="0" step="10" value={volume}
      onChange={e => setVolume(e.target.value)} /></label>
    {layers.length ? <>
      <p>현재 이미지 소재 약 <b>{grams.toFixed(2)} g</b> · PLA 밀도 1.24 g/cm³ 기준</p>
      {Object.entries(counts).map(([mode, result]) => <div key={mode} className={mode === (artwork.stacked ? 'stacked' : 'raised') ? 'current' : ''}>
        <span>{mode === 'stacked' ? '색상별 적층' : '일반 양각'}</span>
        <b>{result.swaps}회 · {valid ? result.grams.toFixed(2) + ' g' : '—'}</b>
      </div>)}
    </> : <p>{preview ? '출력할 이미지 없음' : '계산 중…'}</p>}
    <p>이미지 안에서만 필요한 최소 교체 횟수와 예상 퍼지량입니다. 400 mm³는 예시입니다. 0.2 mm 층 기준으로 환산하며 케이스, 노브 글자, 첫 로딩, 타워는 제외합니다.</p>
    {artwork.flush && <p>매립은 케이스와 같은 층에 출력되므로 위 비교에서 제외합니다.</p>}
  </div>;
}
