import React, { useEffect, useRef, useState } from 'react';
import { Eraser, Undo2, Redo2, X } from 'lucide-react';
import { artworkSourcePaths, artworkHeight } from './artwork.js';

async function editPixels(artwork, file) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (file) {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = 768 / Math.max(image.naturalWidth, image.naturalHeight);
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    } finally {
      URL.revokeObjectURL(url);
    }
  } else {
    const ratio = artworkHeight(artwork) / artwork.width;
    const size = artwork.layers ? Math.min(768, artwork.maskWidth) : Math.min(768, 768 / ratio);
    canvas.width = Math.max(1, Math.round(size));
    canvas.height = Math.max(1, Math.round(size * ratio));
    ctx.translate(canvas.width/2, canvas.height/2);
    ctx.scale(canvas.width, canvas.height / ratio);
    for (const { path, fillRule, colorIndex } of artworkSourcePaths(artwork)) {
      ctx.fillStyle = artwork.colors?.[colorIndex] ?? artwork.color;
      ctx.fill(new Path2D(path), fillRule);
    }
  }
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

const defaults = { tolerance: 12, edge: .7, smooth: 2, shift: 0 };
const tools = [['pick','배경 선택'],['keep','보호·복원'],['erase','지우개']];

export default function CutoutEditor({ artwork, original, apply, busy }) {
  const dialog = useRef(null), canvas = useRef(null), drag = useRef(null);
  const [image, setImage] = useState(null);
  const [tool, setTool] = useState('pick');
  const [radius, setRadius] = useState(5);
  const [zoom, setZoom] = useState(1);
  const [options, setOptions] = useState(defaults);
  const [strokes, setStrokes] = useState([]);
  const [redo, setRedo] = useState([]);
  const [mask, setMask] = useState(null);
  const [view, setView] = useState('result');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [hover, setHover] = useState(null);

  async function open() {
    dialog.current.showModal();
    setError('');
    setZoom(1);
    setTool('pick');
    setView('result');
    setMask(null);
    setOptions(original?.edit?.options ?? defaults);
    setStrokes(original?.edit?.strokes ?? []);
    setRedo([]);
    try {
      const pixels = original?.edit?.image ?? await editPixels(artwork, original?.file);
      if (dialog.current.open) setImage(pixels);
    } catch { setError('이미지를 읽을 수 없습니다. 원본 파일을 다시 열어 주세요.'); }
  }

  useEffect(() => {
    if (!image) return;
    setWorking(true);
    setError('');
    const worker = new Worker(new URL('./cutout.worker.js', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => worker.postMessage({ image, strokes, options }), 70);
    worker.onmessage = ({ data }) => {
      setWorking(false);
      setError(data.error ?? '');
      setMask(data.mask ?? null);
    };
    worker.onerror = () => { setWorking(false); setError('영역을 계산하지 못했습니다. 선택을 되돌려 주세요.'); };
    return () => { clearTimeout(timer); worker.terminate(); };
  }, [image, strokes, options]);

  function paint(target, output = false) {
    if (!image || !target) return;
    const pixels = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
    if (mask && (output || view !== 'source')) {
      for (let i = 0; i < mask.length; i++) {
        const j = i*4;
        if (!output && view === 'overlay') {
          const tint = (1 - mask[i]/255) * .65;
          for (let c = 0; c < 3; c++) pixels.data[j+c] = pixels.data[j+c] * (1-tint) + [255,30,79][c]*tint;
        } else pixels.data[j+3] = mask[i];
      }
    }
    target.getContext('2d').putImageData(pixels, 0, 0);
  }
  useEffect(() => { paint(canvas.current); }, [image, mask, view]);

  function point(e) {
    const box = canvas.current.getBoundingClientRect();
    return [Math.max(0, Math.min(image.width-1, Math.floor((e.clientX-box.left)*image.width/box.width))),
      Math.max(0, Math.min(image.height-1, Math.floor((e.clientY-box.top)*image.height/box.height)))];
  }
  function move(e) {
    const [x,y] = point(e);
    setHover([x,y]);
    const stroke = drag.current;
    if (!stroke || stroke.tool === 'pick') return;
    const [a,b] = stroke.points.at(-1);
    const steps = Math.ceil(Math.hypot(x-a,y-b) / Math.max(1, radius/2));
    const ctx = canvas.current.getContext('2d');
    ctx.fillStyle = tool === 'keep' ? '#28cc92b0' : '#ff435eb0';
    for (let i = 1; i <= steps; i++) {
      const p = [Math.round(a+(x-a)*i/steps), Math.round(b+(y-b)*i/steps)];
      stroke.points.push(p);
      ctx.beginPath();
      ctx.arc(...p, radius, 0, Math.PI*2);
      ctx.fill();
    }
  }
  function finish(e) {
    if (!drag.current) return;
    move(e);
    const stroke = drag.current;
    drag.current = null;
    setStrokes(list => [...list, stroke]);
    setRedo([]);
    if (view === 'source') setView('result');
  }
  function undo() {
    if (!strokes.length) return;
    setRedo([...redo, strokes.at(-1)]);
    setStrokes(strokes.slice(0,-1));
  }
  function repeat() {
    if (!redo.length) return;
    setStrokes([...strokes, redo.at(-1)]);
    setRedo(redo.slice(0,-1));
  }
  async function commit() {
    const output = document.createElement('canvas');
    output.width = image.width;
    output.height = image.height;
    paint(output, true);
    const blob = await new Promise(resolve => output.toBlob(resolve));
    if (!blob) return setError('편집 결과를 만들 수 없습니다.');
    const file = new File([blob], 'cutout.png', { type: 'image/png' });
    const message = await apply(file, { strokes, options, image });
    if (message) setError(message);
    else dialog.current.close();
  }
  const control = (key, label, min, max, step) => <label>{label} <output>{options[key]}</output>
    <input type="range" aria-label={label} min={min} max={max} step={step} value={options[key]}
      onChange={e => setOptions({ ...options, [key]: Number(e.target.value) })} /></label>;

  return <>
    <button className="view-image" disabled={busy} onClick={open}><Eraser size={15}/>배경 제거 · 경계 보정</button>
    <dialog className="image-viewer cutout" ref={dialog} aria-label="배경 제거" onClose={() => {
      setImage(null); setMask(null); setHover(null); drag.current = null;
    }} onCancel={e => { if (busy) e.preventDefault(); }} onKeyDown={e => {
      e.stopPropagation();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) repeat(); else undo();
      }
    }}>
      <header><strong>배경 제거</strong>
        <button disabled={busy} aria-label="편집 닫기" onClick={() => dialog.current.close()}><X size={18}/></button>
      </header>
      <div className="cut-tools">
        {tools.map(([id,label]) => <button key={id} aria-pressed={tool === id} onClick={() => setTool(id)}>{label}</button>)}
        <button aria-label="실행 취소" disabled={!strokes.length} onClick={undo}><Undo2 size={16}/></button>
        <button aria-label="다시 실행" disabled={!redo.length} onClick={repeat}><Redo2 size={16}/></button>
        <select aria-label="마스크 보기" value={view} onChange={e => setView(e.target.value)}>
          <option value="result">제거 결과</option><option value="overlay">삭제 영역 표시</option><option value="source">원본 비교</option>
        </select>
        <label>확대 <input type="range" min="1" max="6" step=".25" value={zoom} onChange={e => setZoom(+e.target.value)}/></label>
      </div>
      <div className="image-stage">
        {image && <div className="cut-space" style={{width: zoom*100+'%', height: zoom*100+'%'}}>
          <div style={{aspectRatio: image.width+'/'+image.height, width: `min(100cqw, ${100*image.width/image.height}cqh)`, position:'relative'}}>
            <canvas ref={canvas} width={image.width} height={image.height} aria-label="배경 선택 캔버스"
              onPointerDown={e => {
                if (e.button !== 0 || drag.current || busy) return;
                const p = point(e);
                if (tool === 'pick' && image.data[(p[1]*image.width+p[0])*4+3] < 128) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { tool, radius, points: [p] };
              }} onPointerMove={move} onPointerUp={finish} onPointerLeave={() => setHover(null)}
              onPointerCancel={() => { drag.current = null; paint(canvas.current); }} />
            {hover && tool !== 'pick' && <i style={{ left: 100*hover[0]/image.width+'%', top: 100*hover[1]/image.height+'%',
              width: 200*radius/image.width+'%' }} />}
          </div>
        </div>}
      </div>
      <div className="cut-settings">
        {control('tolerance','색상 허용 오차',1,60,1)}
        {control('edge','경계 보호',0,1,.05)}
        {control('smooth','경계 부드럽게',0,6,1)}
        {control('shift','경계 축소 / 확장',-.4,.4,.05)}
        <label>브러시 반경 <output>{radius}px</output><input type="range" min="1" max="40" value={radius} onChange={e => setRadius(+e.target.value)}/></label>
      </div>
      <p>배경을 클릭하세요. 남길 부분은 보호·복원으로 칠하고, 떨어진 배경은 추가로 클릭하세요.</p>
      <p>{original?.file && !original.edit ? '원본 파일' : original?.edit ? '편집 전 이미지' : '저장된 색상 윤곽'} 기준 · 적용하면 색상을 다시 추출합니다.</p>
      <footer className="cut-tools">
        <button disabled={busy} onClick={() => { setStrokes([]); setRedo([]); setOptions(defaults); setView('result'); }}>처음으로</button>
        <span role="status">{error || (working ? '선택 계산 중…' : '')}</span>
        <button disabled={busy || working || !mask || !mask.some(v => v >= 128)} onClick={commit}>{busy ? '처리 중…' : '적용'}</button>
      </footer>
    </dialog>
  </>;
}
