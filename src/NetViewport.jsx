import React, { useEffect, useRef, useState } from 'react';
import { Hand, Minus, Plus, Maximize2, BoxSelect } from 'lucide-react';
import { netPoint, zoomAt } from './netEditing.js';

const home = { scale:1, x:0, y:0 };
const additive = e => e.shiftKey || e.ctrlKey || e.metaKey;
const point = (svg, e) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());

export default function NetViewport({ children, bounds, preset, panel, parts, ids, select, editing, onFace, board, onBoardMove }) {
  const svg = useRef(null);
  const gesture = useRef(null);
  const touches = useRef(new Map());
  const [view, setView] = useState(home);
  const [mode, setMode] = useState('select');
  const [space, setSpace] = useState(false);
  const [rect, setRect] = useState(null);
  const [left,top,width,height] = bounds;
  const zoom = factor => setView(v => zoomAt(v, factor, left+width/2, top+height/2));
  const pan = mode === 'pan' || space;
  useEffect(() => {
    const node = svg.current;
    const wheel = e => {
      e.preventDefault();
      if (gesture.current || e.buttons) return;
      const { x,y } = point(node, e);
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      setView(v => zoomAt(v, Math.exp(-delta * (e.ctrlKey ? .01 : .002)), x, y));
    };
    const key = e => {
      if (e.code !== 'Space' || e.target.closest?.('input,textarea,select,[contenteditable=true]')) return;
      if (e.type === 'keydown' && !node.matches(':hover')) return;
      e.preventDefault();
      setSpace(e.type === 'keydown');
    };
    const blur = () => { setSpace(false); touches.current.clear(); gesture.current = null; setRect(null); };
    node.addEventListener('wheel', wheel, { passive:false });
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', blur);
    return () => {
      node.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', blur);
    };
  }, []);
  const pinch = () => {
    const [a,b] = touches.current.values();
    return { x:(a.x+b.x)/2, y:(a.y+b.y)/2, distance:Math.max(.01,Math.hypot(a.x-b.x,a.y-b.y)) };
  };
  const down = e => {
    const p = point(svg.current,e);
    if (e.pointerType === 'touch') touches.current.set(e.pointerId,p);
    const multi = touches.current.size >= 2;
    const move = pan || e.button === 1;
    if (!multi && !move && ((editing && mode !== 'box') || e.button !== 0 ||
      (mode !== 'box' && e.target.closest('.component-marker,.pcb-footprint,.pcb-handle,.artwork-drag-frame,.artwork-move-handle,.artwork-resize-handle,[data-opposite]')))) return;
    e.stopPropagation();
    e.preventDefault();
    svg.current.setPointerCapture(e.pointerId);
    if (multi) {
      for (const id of touches.current.keys()) svg.current.setPointerCapture(id);
      setRect(null);
      gesture.current = { type:'pinch', start:pinch(), view };
      return;
    }
    const face = e.target.closest('[data-face]')?.dataset.face;
    gesture.current = { type:move ? 'pan' : 'box', start:p, view, face, add:additive(e), id:e.pointerId };
  };
  const drag = e => {
    const g = gesture.current;
    if (!g && !touches.current.size) return;
    const p = point(svg.current,e);
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId,p);
    if (!g || (g.type !== 'pinch' && g.id !== e.pointerId)) return;
    e.stopPropagation();
    if (g.type === 'box') {
      setRect({ x:Math.min(p.x,g.start.x), y:Math.min(p.y,g.start.y), width:Math.abs(p.x-g.start.x), height:Math.abs(p.y-g.start.y) });
    } else {
      const q = g.type === 'pinch' ? pinch() : p;
      const next = g.type === 'pinch' ? zoomAt(g.view,q.distance/g.start.distance,g.start.x,g.start.y) : g.view;
      setView({ ...next, x:next.x+q.x-g.start.x, y:next.y+q.y-g.start.y });
    }
  };
  const end = e => {
    touches.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g || (g.type !== 'pinch' && g.id !== e.pointerId)) return;
    gesture.current = null;
    setRect(null);
    if (g.type !== 'box' || e.type !== 'pointerup') return;
    const p = point(svg.current,e);
    const matches = parts.filter(part => {
      const [u,v] = netPoint(part,preset,panel);
      const x = u*g.view.scale+g.view.x, y = v*g.view.scale+g.view.y;
      return (x-p.x)*(x-g.start.x) <= 0 && (y-p.y)*(y-g.start.y) <= 0;
    });
    if (matches.length || g.face) onFace(matches.at(-1)?.face ?? g.face,true);
    select([...new Set([...(g.add ? ids : []), ...matches.map(part => part.id)])]);
    if (mode === 'box') setMode('select');
  };
  return <div className="diagram-wrap">
    <div className="net-controls">
      <button aria-label="축소" disabled={view.scale <= .5} onClick={() => zoom(.8)}><Minus size={15}/></button>
      <button title="100%로 초기화" onClick={() => setView(home)}>{Math.round(view.scale*100)}%</button>
      <button aria-label="확대" disabled={view.scale >= 8} onClick={() => zoom(1.25)}><Plus size={15}/></button>
      <button title="전체 보기" aria-label="전체 보기" onClick={() => setView(home)}><Maximize2 size={14}/></button>
      <button title="화면 이동 (Space)" aria-label="화면 이동" aria-pressed={pan} onClick={() => setMode(mode === 'pan' ? 'select' : 'pan')}><Hand size={15}/></button>
      <button title="영역 선택" aria-pressed={mode === 'box'} onClick={() => setMode(mode === 'box' ? 'select' : 'box')}><BoxSelect size={15}/>영역 선택</button>
      {ids.length > 1 && <button onClick={() => select([])}>{ids.length}개 해제</button>}
    </div>
    <svg ref={svg} className="face-svg net-viewport" viewBox={bounds.join(' ')} aria-label="케이스 전개도"
      data-mode={pan ? 'pan' : mode} onPointerDownCapture={down} onPointerMoveCapture={drag}
      onPointerUpCapture={end} onPointerCancelCapture={end}>
      <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>{children}</g>
      {rect && <rect {...rect} fill="#148573" fillOpacity=".12" stroke="#148573" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none"/>}
    </svg>
    {board ? <div className="net-height">
      <label htmlFor="net-board-height">기판 높이 Y</label>
      <input id="net-board-height" type="range" min="0" max={preset.h} step="0.1" value={board.bottomY}
        onChange={e => onBoardMove(board.id, { bottomY: Number(e.target.value) })}/>
      <output htmlFor="net-board-height">{board.bottomY.toFixed(1)} mm</output>
    </div> :
      <div className="diagram-footer"><span>휠 · 핀치 확대/축소</span><span>Space + 드래그 이동</span><span>Shift + 클릭 다중 선택</span></div>}
  </div>;
}
