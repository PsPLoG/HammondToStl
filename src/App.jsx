import NetViewport from './NetViewport.jsx';
import { moveSelection, wallAtPointer, pairedJack, mirrorJack, linkJacks, syncMovedJacks } from './netEditing.js';
import { DEFAULT_COMPONENT_LIMIT, randomComponents, tallest } from './pcbComponents.js';
import { useDesignHistory } from './useDesignHistory.js';
import { netMatrix, netDelta, flipWallPart } from './faceNet.js';
import PCBModel from './PCBModel.jsx';
import CutoutEditor from './CutoutEditor.jsx';
import { ImageViewer, PurgeEstimate } from './ImageViewer.jsx';
import { colorOrder, stackPlan } from './colorStack.js';
import { captionArtwork, knobText } from './knobText.js';
import FilamentColor from './FilamentColor.jsx';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Html } from '@react-three/drei';
import * as THREE from 'three';
import {
  Box, BoxSelect, Check, ChevronDown, CircleHelp, Copy, Download, Eye, EyeOff,
  FileDown, FileJson, Grip, ImagePlus, Info, Layers3, Magnet, Maximize2, Minus, MousePointer2,
  MoveHorizontal, MoveVertical, Plus, FlipVertical2, Shuffle, RotateCcw, Undo2, Redo2, Save, Trash2, Upload,
  WandSparkles, X, AlertTriangle, Crosshair, Ruler, CircleDot, CircleCheck,
} from 'lucide-react';
import { COMPONENTS, DEFAULT_PARTS, DEFAULT_SETTINGS, ENCLOSURES, CUSTOM_LIMITS, customDimensions, FACES, getPreset, newPartDefaults } from './presets.js';
import {
  mm, round1, clamp, faceSize, safePosition, moveWithSnap, layoutIssues,
  edgeDistances, nearestNeighbor, distribute, findOpenSpot, overlappingHoles, partMount, partWorld, assemblyIssues,
} from './layout.js';
import { buildShell, buildLid, buildArtwork, modelToSTL, export3MF, downloadBlob, FASTENER_SPEC, makeCornerWebGeometry } from './geometry.js';
import { getFastenerLayout, getCornerWebs, interiorCompliance } from './fasteners.js';
import { pcbSpan, makePCB, sanitizePCB, movePCB, checkPCBLayout } from './pcb.js';
import BoardKnobPicker from './BoardKnobPicker.jsx';
import { knobPresetOptions } from './knobPresets.js';
import {
  DEFAULT_HARDWARE, HARDWARE_PRESETS, PEDALPARTS_POTS, PEDALPARTS_SOURCE, clearanceDiameter,
  hardwarePreset, knobDiameter, panelBody, setHardwarePreset, setKnobDiameter,
} from './hardwarePresets.js';
import { hasPartReference, makePartReference } from './partModels.js';
import { CAD_CATALOG, loadCatalogCad, loadLocalCad, makeMountedCadPart } from './externalCad.js';
import { pcbObstacles, needsMeasuredDepth, checkHardwareCollisions, makeHardwarePlacementCheck } from './hardwareCollisions.js';
import { JACK_VARIANTS, jackVariant, savedJackVariant, setJackVariant } from './jackVariants.js';
import { previewCameraPose } from './previewTransforms.js';
import { ARTWORK_NOZZLES, ARTWORK_RESOLUTIONS, artworkHeight, artworkImportOptions, artworkSourcePaths, fitArtwork, readArtwork, sanitizeArtwork } from './artwork.js';
import { keepArtworkColors, restoreInterior } from './artworkPalette.js';
import { useMeshPreview } from './useMeshPreview.js';
import { faceScreenClearances, lidDatumHeight, lidDatumScreenY } from './faceReference.js';
import './styles.css';

const STORAGE_KEY = 'pedalform_project_v1';
const FACE_LABELS = Object.fromEntries(FACES.map(f => [f.id, f.label]));
const faceLabel = (face, settings) => face === 'top' && settings.mountingPanel === 'lid' ? '하판' : FACE_LABELS[face];
const FACES_SET = new Set(FACES.map(f => f.id));
const COMP_SET = new Set(Object.keys(COMPONENTS));
const idGen = () => (globalThis.crypto?.randomUUID?.() ?? `part-${Date.now()}-${Math.random().toString(16).slice(2)}`);
const componentCode = part => part.jackRole?.toUpperCase() ?? COMPONENTS[part.type].short;

function readLocalProject() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const json = JSON.parse(raw);
    if (!Array.isArray(json.parts) || !json.settings) return null;
    return sanitizeProject(json);
  } catch { return null; }
}

function sanitizeProject(json) {
  const s = { ...DEFAULT_SETTINGS, ...(json.settings ?? {}) };
  if (s.enclosure !== 'custom' && !Object.hasOwn(ENCLOSURES, s.enclosure)) s.enclosure = '1590B';
  if (s.custom || s.enclosure === 'custom') s.custom = customDimensions(s.custom);
  if (!['screw', 'magnet'].includes(s.closure)) s.closure = 'screw';
  s.mountingPanel = s.mountingPanel === 'lid' ? 'lid' : 'top';
  delete s.flipPreview;
  s.wall = clamp(Number(s.wall) || DEFAULT_SETTINGS.wall, 2, 5);
  s.lidThickness = clamp(Number(s.lidThickness) || DEFAULT_SETTINGS.lidThickness, 2.6, 6);
  const edgeClearance = Number(s.edgeClearance ?? DEFAULT_SETTINGS.edgeClearance);
  s.edgeClearance = clamp(Number.isFinite(edgeClearance) ? edgeClearance : DEFAULT_SETTINGS.edgeClearance, 0, 10);
  const partGap = Number(s.partGap);
  s.partGap = clamp(Number.isFinite(partGap) ? partGap : DEFAULT_SETTINGS.partGap, 0, 10);
  s.magnetDiameter = clamp(Number(s.magnetDiameter) || DEFAULT_SETTINGS.magnetDiameter, 3, 8);
  s.magnetDepth = clamp(Number(s.magnetDepth) || DEFAULT_SETTINGS.magnetDepth, 1, 3.2);
  s.magnetTolerance = clamp(Number(s.magnetTolerance) || DEFAULT_SETTINGS.magnetTolerance, 0, 0.8);
  const used = new Set();
  const p = (Array.isArray(json.parts) ? json.parts : []).filter(x => x && COMP_SET.has(x.type) && FACES_SET.has(x.face)).slice(0, 60).map(x => {
    let id = String(x.id || idGen());
    if (used.has(id)) id = idGen();
    used.add(id);
    const variants = HARDWARE_PRESETS[x.type];
    const hardwareVariant = variants && Object.hasOwn(variants, x.hardwareVariant) ? x.hardwareVariant : undefined;
    const jackType = x.type === 'audioJack' ? savedJackVariant(x, json.version) : undefined;
    const jackRole = jackType && (x.jackRole === 'in' || x.jackRole === 'out') ? x.jackRole : undefined;
    const spec = hardwarePreset({ type: x.type, hardwareVariant });
    const dimensions = JACK_VARIANTS[jackType] ?? spec ?? COMPONENTS[x.type];
    const hole = dimensions.hole === 0 && !Number(x.hole)
      ? 0 : clamp(Number(x.hole) || dimensions.hole, 1, 32);
    const keepout = clamp(Number(x.keepout) || dimensions.keepout, hole, 45);
    const knobDiameter = spec?.knobs?.includes(x.knobDiameter) ? x.knobDiameter : undefined;
    const potAngle = x.type === 'potentiometer' && [0, 90, 180, 270].includes(x.potAngle) ? x.potAngle : undefined;
    return { id, ...(jackType && typeof x.mirrorId === 'string' && { mirrorId: x.mirrorId }),
      ...(Number(x.insideDepth) > 0 && { insideDepth: clamp(Number(x.insideDepth), 0, 999) }), ...(x.type === "potentiometer" && x.caption && { caption: knobText(x) }), type: x.type, hardwareVariant, knobDiameter, potAngle, jackType, jackRole, face: x.face,
      u: Number.isFinite(Number(x.u)) ? Number(x.u) : 0, v: Number.isFinite(Number(x.v)) ? Number(x.v) : 0, hole, keepout };
  });
  for (const part of p) {
    if (part.mirrorId && !pairedJack(p, part)) delete part.mirrorId;
  }
  const boardPreset = getPreset(s);
  const usedBoards = new Set(used);
  const boards = (Array.isArray(json.boards) ? json.boards : []).filter(Boolean).slice(0, 10).map(raw => {
    const board = sanitizePCB(raw, boardPreset, s);
    if (usedBoards.has(board.id)) board.id = idGen();
    usedBoards.add(board.id);
    return board;
  });
  const saved = json.artworks ?? { [s.mountingPanel]: json.artwork };
  return { settings: s, parts: p, boards, artworks: {
    top: sanitizeArtwork(saved.top, boardPreset), lid: sanitizeArtwork(saved.lid, boardPreset),
  } };
}

function SurfaceMode({ flush, onChange }) {
  return <label className="artwork-select">표면 처리
    <select value={flush ? 'flush' : 'raised'} onChange={e => onChange(e.target.value === 'flush')}>
      <option value="raised">양각</option>
      <option value="flush">매립 · 표면과 같은 높이</option>
    </select>
  </label>;
}

function CaptionEditor({ part, onUpdate, maxDepth }) {
  const caption = knobText(part);
  const edit = patch => onUpdate(part.id, { caption: { ...caption, ...patch } });
  return <div className="inspector-section caption-editor">
    <h4>노브 텍스트</h4>
    <input className="cad-select" aria-label="노브 텍스트" maxLength={24} placeholder="예: GAIN" value={caption.text}
      onChange={e => edit({ text: e.target.value })} />
    {caption.text.trim() && <>
      <div className="two-fields">
        <NumberField label="좌우 이동" value={caption.x} min={-100} max={100} onCommit={x => edit({ x })} />
        <NumberField label="상하 이동" value={caption.y} min={-100} max={100} onCommit={y => edit({ y })} />
        <NumberField label="글자 높이" value={caption.size} min={1} max={10} onCommit={size => edit({ size })} />
        <NumberField label={caption.flush ? '매립 깊이' : '양각 높이'} value={caption.flush ? Math.min(caption.depth, maxDepth) : caption.depth}
          min={0.2} max={caption.flush ? maxDepth : 2} onCommit={depth => edit({ depth })} />
      </div>
      <SurfaceMode flush={caption.flush} onChange={flush => edit({ flush })} />
      <FilamentColor label="글자 색상" value={caption.color} onChange={color => edit({ color })} />
      <p className="micro-help">노브 중심 기준입니다. 이미지와 겹치면 글자가 우선합니다. 글자를 지우면 삭제됩니다. 출력은 3MF를 사용하세요.</p>
    </>}
  </div>;
}

function maxInlay(settings) {
  return Math.min(2, round1((settings.mountingPanel === 'lid' ? settings.lidThickness : settings.wall) - 0.4));
}

function NumberField({ label, value, onCommit, min = -999, max = 999, step = 0.1, suffix = 'mm', disabled = false }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft);
    if (!Number.isFinite(n) || draft.trim() === '') {
      setDraft(String(value));
      return;
    }
    const next = round1(clamp(n, min, max));
    setDraft(String(next));
    onCommit(next);
  };
  return (
    <label className="number-field">
      <span>{label}</span>
      <div className="number-input-wrap">
        <input type="number" inputMode="decimal" step={step} min={Number.isFinite(min) ? min : undefined} max={Number.isFinite(max) ? max : undefined} value={draft}
          disabled={disabled} onChange={e => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        <span className="unit">{suffix}</span>
      </div>
    </label>
  );
}

function SegmentedTabs({ items, value, onChange, dense = false }) {
  return <div className={`segmented ${dense ? 'dense' : ''}`} role="tablist">
    {items.map(item => <button key={item.value} className={value === item.value ? 'active' : ''}
      onClick={() => onChange(item.value)} role="tab" aria-selected={value === item.value}>{item.label}</button>)}
  </div>;
}

function Drawing({ unfolded, onFace, graphics, editing, onArtworkSelect, onArtworkChange, ...props }) {
  const { settings, face } = props;
  const main = settings.mountingPanel;
  const opposite = otherPanel(main);
  const imageProps = panel => ({
    artwork: graphics[panel].artwork,
    artworkPreview: graphics[panel].artworkPreview,
    onArtworkSelect: () => onArtworkSelect(panel),
    onArtworkChange: patch => onArtworkChange(patch, panel),
  });
  if (!unfolded) return <FaceDiagram {...props} {...imageProps(main)} />;
  const preset = getPreset(settings);
  const { w, l, h } = preset;
  const width = 2*w + 2*h + 36;
  const oppositeX = w + h + 4;
  const height = l + 2*h + 32;
  return <NetViewport key={[w,l,h,main].join('-')} bounds={[-w/2-h-16,-height/2,width,height]}
    preset={preset} panel={main} parts={props.parts} ids={props.selectedIds} select={props.selectGroup}
    editing={editing} onFace={onFace} board={props.boards.find(b => b.id === props.selectedBoardId)}
    onBoardMove={props.onBoardMove}>
      {FACES.map(({id}) => {
        const matrix = netMatrix(id, preset, settings.mountingPanel);
        const [a,b,c,d,x,y] = matrix;
        const active = id === face && (id !== 'top' || editing !== opposite);
        const side = id === 'left' || id === 'right';
        const labelX = x;
        const labelY = side ? -l/2-7 : y + Math.sign(y)*(h/2+7);
        return <g key={id} data-face={id} onPointerDownCapture={() => { onFace(id, true); if (editing && id === 'top') onArtworkSelect(main); }}>
          <g transform={`matrix(${matrix.join(' ')})`} style={{'--upright': `matrix(${a},${c},${b},${d},0,0)`}}>
            <FaceDiagram {...props} face={id} net active={active} {...(id === 'top' ? imageProps(main) : {})} />
          </g>
          {id !== 'top' && <text transform={`translate(${labelX} ${labelY})`}
            textAnchor="middle" dominantBaseline="middle" fontSize="4" fontWeight="700"
            fill={active ? '#087867' : '#577977'} onPointerDown={() => onFace(id)} style={{cursor:'pointer'}}>
            {faceLabel(id, settings)}
          </text>}
        </g>;
      })}
      <g data-opposite="" transform={`translate(${oppositeX} 0)`} onPointerDownCapture={() => onArtworkSelect(opposite)}>
        {/* Folding across the right wall reverses both exterior axes. */}
        <g transform="rotate(180)">
          <FaceDiagram {...props} {...imageProps(opposite)} face="top" net reversePanel active={editing === opposite}
          settings={{...settings, mountingPanel: opposite}} parts={[]} boards={[]} overlaps={[]} onSelect={() => {}} />
        </g>
        <text y={-l/2-7} textAnchor="middle" fontSize="4" fontWeight="700" fill="#087867" style={{cursor:'pointer'}}>
          {panelName(opposite)} · 180°
        </text>
      </g>
  </NetViewport>;
}

function FaceDiagram({ selectedIds, selectGroup, moveGroup, net, reversePanel, active, settings, parts, face, selectedId, onSelect, onMove, showGuides, boards, selectedBoardId, onBoardSelect, onBoardMove, artwork, artworkPreview, onArtworkSelect, onArtworkChange, overlaps, invalidParts }) {
  const svgRef = useRef(null);
  const artworkMoveRef = useRef(null);
  const dragging = useRef(null);
  const [snaps, setSnaps] = useState(null);
  const [artworkDrag, setArtworkDrag] = useState(null);
  const d = faceSize(settings, face);
  const depthDirection = settings.mountingPanel === 'lid' ? -1 : 1;
  const preset = useMemo(() => getPreset(settings), [settings.enclosure, settings.custom, settings.lidThickness]);
  const { rows, outline, maskWidth, maskHeight, vectorGroups, layers } = artwork ?? {};
  const sourcePaths = useMemo(() => (rows || outline || layers) ?
    artworkSourcePaths({ rows, outline, maskWidth, maskHeight, vectorGroups, layers }) : [],
  [rows, outline, maskWidth, maskHeight, vectorGroups, layers]);
  const shownArtwork = artworkDrag ?? artwork;
  const exactArtwork = artworkDrag ? null : artworkPreview;
  const handleX = x => clamp(x, -d.width / 2 - 3, d.width / 2 + 3);
  const handleY = y => clamp(y, -d.height / 2 - 5, d.height / 2 + 3);
  const artworkHalfHeight = shownArtwork ? artworkHeight(shownArtwork) / 2 : 0;
  const focused = parts.find(p => p.id === selectedId && p.face === face) ?? null;
  const inFace = parts.filter(p => p.face === face);
  const datumY = lidDatumScreenY(face, preset);
  const fasteners = face === 'top' ? getFastenerLayout(preset, settings) : null;
  const margin = Math.max(15, d.width * 0.18, d.height * 0.08);
  const vb = [-d.width / 2 - margin, -d.height / 2 - margin, d.width + margin * 2, d.height + margin * 2];
  const defId = reversePanel ? "diagram-opposite" : `diagram-${face}`;
  const grid = [];
  for (let x = -Math.floor(d.width / 10) * 10; x < d.width / 2; x += 10) {
    if (x > -d.width / 2) grid.push(<line key={`x${x}`} x1={x} y1={-d.height / 2} x2={x} y2={d.height / 2} className="grid-major" />);
  }
  for (let y = -Math.floor(d.height / 10) * 10; y < d.height / 2; y += 10) {
    if (y > -d.height / 2) grid.push(<line key={`y${y}`} x1={-d.width / 2} y1={y} x2={d.width / 2} y2={y} className="grid-major" />);
  }
  const toLocal = e => {
    const svg = svgRef.current;
    if (!svg) return { u: 0, v: 0 };
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const m = svg.getScreenCTM();
    if (!m) return { u: 0, v: 0 };
    const q = p.matrixTransform(m.inverse());
    return { u: q.x, v: q.y };
  };
  const startDrag = (e, part) => {
    if (e.button !== 0 || dragging.current) return;
    e.preventDefault(); e.stopPropagation();
    svgRef.current?.focus({ preventScroll: true });
    const multi = net && !reversePanel && (e.shiftKey || e.ctrlKey || e.metaKey);
    const included = selectedIds.includes(part.id);
    if (multi) {
      selectGroup(included ? selectedIds.filter(id => id !== part.id) : [...selectedIds, part.id]);
      return;
    }
    const pairOnly = selectedIds.length === 2 && selectedIds.includes(pairedJack(parts, part)?.id);
    const group = net && included && selectedIds.length > 1 && !pairOnly;
    if (!group) onSelect(part.id);
    const raw = toLocal(e);
    dragging.current = { kind: 'part', group: group ? { parts, raw, ids:selectedIds } : null, pointerId: e.pointerId, id: part.id, offU: part.u - raw.u, offV: part.v - raw.v };
    svgRef.current?.setPointerCapture(e.pointerId);
  };
  const startBoardDrag = (e, board) => {
    if (e.button !== 0 || dragging.current) return;
    e.preventDefault(); e.stopPropagation();
    onBoardSelect(board.id);
    const raw = toLocal(e);
    dragging.current = { kind: face === 'top' ? 'board' : 'boardHeight',
      startV: raw.v, startY: board.bottomY, pointerId: e.pointerId, id: board.id, offU: board.x - raw.u, offV: board.z - raw.v * depthDirection };
    svgRef.current?.setPointerCapture(e.pointerId);
  };
  const startArtworkDrag = (e, resize = false) => {
    if (e.button !== 0 || dragging.current) return;
    e.stopPropagation();
    e.preventDefault();
    onArtworkSelect();
    (resize ? e.currentTarget : artworkMoveRef.current)?.focus({ preventScroll: true });
    const raw = toLocal(e);
    dragging.current = { kind: 'artwork', start: artwork, raw, resize, pointerId: e.pointerId };
    svgRef.current?.setPointerCapture(e.pointerId);
  };
  const artworkDragPosition = ({ start, raw, resize }, p) => {
    const du = p.u - raw.u;
    const dv = p.v - raw.v;
    if (du === 0 && dv === 0) return null;
    const aspect = artworkHeight(start) / start.width;
    const patch = resize ? { width: round1(start.width + 2 * (du + dv * aspect) / (1 + aspect ** 2)) } :
      { u: round1(start.u + du), v: round1(start.v + dv) };
    const next = fitArtwork({ ...start, ...patch });
    return next.u !== start.u || next.v !== start.v || next.width !== start.width ? next : null;
  };
  const updateDrag = e => {
    const drag = dragging.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const p = toLocal(e);
    if (drag.kind === 'artwork') {
      drag.latest = artworkDragPosition(drag, p);
      setArtworkDrag(drag.latest);
      return;
    }
    if (drag.kind === 'boardHeight') {
      onBoardMove(drag.id, { bottomY: round1(clamp(drag.startY + drag.startV - p.v, 0, preset.h)) });
      return;
    }
    if (drag.kind === 'board') {
      const board = boards.find(b => b.id === drag.id);
      if (!board) return;
      const moved = movePCB(board, p.u + drag.offU, p.v * depthDirection + drag.offV, preset, settings);
      onBoardMove(board.id, { x: moved.x, z: moved.z });
      setSnaps(null);
      return;
    }
    if (drag.group) {
      const [a,b,c,d] = netMatrix(face, preset, settings.mountingPanel);
      const du = p.u - drag.group.raw.u, dv = p.v - drag.group.raw.v;
      moveGroup(drag.group.parts, drag.group.ids, a*du+c*dv, b*du+d*dv);
      return;
    }
    const target = parts.find(x => x.id === drag.id);
    if (!target) return;
    const hit = net && face !== 'top' ? wallAtPointer(face, p, preset, settings.mountingPanel) : { face, ...p };
    if (!hit) return;
    const same = hit.face === face;
    const partner = pairedJack(parts, target);
    const moved = moveWithSnap({ ...target, face: hit.face },
      hit.u + (same ? drag.offU : 0), hit.v + (same ? drag.offV : 0),
      partner ? parts.filter(other => other !== partner) : parts, settings, e.shiftKey);
    setSnaps(same ? { u: moved.snappedU, v: moved.snappedV } : null);
    onMove(drag.id, { face: hit.face, u: moved.u, v: moved.v });
  };
  const endDrag = event => {
    if (event.type === 'lostpointercapture' && event.target !== event.currentTarget) return;
    const drag = dragging.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragging.current = null;
    if (drag.kind === 'artwork') {
      const next = event.type === 'pointerup' ? artworkDragPosition(drag, toLocal(event)) : drag.latest;
      if (next) onArtworkChange({ u: next.u, v: next.v, width: next.width });
      setArtworkDrag(null);
    }
    setSnaps(null);
  };
  const moveArtworkWithKey = event => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    const step = (event.shiftKey ? 5 : 0.5) * (reversePanel ? -1 : 1);
    onArtworkChange({ u: artwork.u + move[0] * step, v: artwork.v + move[1] * step });
  };
  const resizeArtworkWithKey = event => {
    const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
    if (!direction && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    event.stopPropagation();
    const width = direction ? artwork.width + direction * (event.shiftKey ? 5 : 0.5) :
      event.key === 'Home' ? 0.1 : preset.w;
    onArtworkChange({ width: round1(width) });
  };
  const e = focused ? faceScreenClearances(focused, d) : null;
  const neighbor = focused ? nearestNeighbor(focused, parts) : null;
  const textSize = clamp(Math.min(d.width, d.height) * 0.105, 2.9, 4.2);
  const r = focused ? clearanceDiameter(focused) / 2 : 0;
  const diagram = (
      <svg ref={svgRef} tabIndex={-1} className={net ? 'net-face' : 'face-svg'}
        {...(net ? { x:-d.width/2, y:-d.height/2, width:d.width, height:d.height } : {})}
        viewBox={(net ? [-d.width/2,-d.height/2,d.width,d.height] : vb).join(' ')} preserveAspectRatio="xMidYMid meet"
        aria-label={`${faceLabel(face, settings)} ${reversePanel ? "이미지" : "부품 위치"} 편집기`}
        onPointerMove={updateDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
        onPointerDown={e => { if (net || e.target === e.currentTarget) onSelect(null); }}>
        <defs>
          <pattern id={`${defId}-grid`} width="5" height="5" patternUnits="userSpaceOnUse"><path d="M 5 0 L 0 0 0 5" fill="none" stroke="#d6dfdf" strokeWidth=".16" /></pattern>
          <clipPath id={`${defId}-clip`}><rect x={-d.width/2} y={-d.height/2} width={d.width} height={d.height} rx={d.radius} /></clipPath>
          <marker id={`${defId}-dot`} markerWidth="3" markerHeight="3" refX="1.5" refY="1.5"><circle cx="1.5" cy="1.5" r="1.2" fill="#328b81" /></marker>
        </defs>
        <rect x={-d.width/2 - 1} y={-d.height/2 - 1} width={d.width + 2} height={d.height + 2} rx={d.radius+1} fill="#d8e1df" />
        <rect x={-d.width/2} y={-d.height/2} width={d.width} height={d.height} rx={d.radius} fill={net && active ? '#f0fff9' : '#fafdfe'} stroke={net && active ? '#148573' : '#9bb7b4'} strokeWidth={net && active ? 1.4 : .38} />
        <g clipPath={`url(#${defId}-clip)`}>
          <rect x={-d.width/2} y={-d.height/2} width={d.width} height={d.height} fill={`url(#${defId}-grid)`} />
          {grid}
          {face === 'top' && shownArtwork && <g>
              <rect className="artwork-drag-frame" x={shownArtwork.u - shownArtwork.width / 2} y={shownArtwork.v - artworkHalfHeight}
                width={shownArtwork.width} height={2 * artworkHalfHeight}
                onPointerDown={e => startArtworkDrag(e)}>
                <title>드래그 또는 방향키로 이미지 이동</title>
              </rect>
              {exactArtwork ? <g pointerEvents="none">
                {exactArtwork.layers.filter(layer => !layer.captionColor).map(({ path, colorIndex }) => <path key={colorIndex} aria-label="가공 이미지"
                  d={path} fill={artwork.colors?.[colorIndex] ?? artwork.color} fillRule="evenodd" />)}
                {exactArtwork.thinPath && <path aria-label="노즐보다 가는 영역" d={exactArtwork.thinPath} fill="#d32232" fillRule="evenodd" />}
              </g> : <g aria-label="가공 이미지 배치" pointerEvents="none"
                transform={`translate(${shownArtwork.u} ${shownArtwork.v}) scale(${shownArtwork.width})`}>
                {sourcePaths.map(({ path, fillRule, colorIndex }, index) => <path key={index}
                  d={path} fill={artwork.colors?.[colorIndex] ?? artwork.color} fillRule={fillRule} />)}
              </g>}
          </g>}
          {face === 'top' && artworkPreview?.layers.filter(layer => layer.captionColor).map(layer =>
            <path key={layer.colorIndex} d={layer.path} fill={layer.captionColor} fillRule="evenodd" pointerEvents="none" />)}
          {face === 'top' && boards.map(board => {
            const invalid = invalidParts.has(board.id);
            const shown = { u: board.x, v: board.z * depthDirection };
            return <g key={board.id} className="pcb-footprint" role="button" aria-label={board.name + ' 위치 이동'}
              onPointerDown={ev => startBoardDrag(ev, board)}>
              <rect x={shown.u - board.width/2} y={shown.v - board.length/2}
                width={board.width} height={board.length} rx="0.8"
                fill={invalid ? '#ed233b' : selectedBoardId === board.id ? '#66cda0' : '#8dccb1'}
                fillOpacity={selectedBoardId === board.id ? .35 : .19}
                stroke={invalid ? '#ed233b' : selectedBoardId === board.id ? '#16885b' : '#50a486'}
                strokeWidth={selectedBoardId === board.id ? .8 : .42}
                strokeDasharray={selectedBoardId === board.id ? '0' : '2 1.5'} />
              <text x={shown.u} y={shown.v - (net && selectedBoardId === board.id ? 6 : 0)} textAnchor="middle" fontSize="3.2" fill="#1e8062" fontWeight="800" pointerEvents="none">{board.name}{board.flipped ? ' ↓' : ''}</text>
              <text x={shown.u} y={shown.v + (net && selectedBoardId === board.id ? 8 : 4)} textAnchor="middle" fontSize="2.3" fill="#1e8062" pointerEvents="none">{board.width.toFixed(0)} × {board.length.toFixed(0)} mm</text>
            </g>;
          })}
          {fasteners?.centers.map(([x,z], i) => {
            const shown = { u: x, v: z * depthDirection };
            return <g key={`post-${i}`} className="fastener-footprint" pointerEvents="none">
              <circle cx={shown.u} cy={shown.v} r={fasteners.radius} />
              <circle cx={shown.u} cy={shown.v} r={settings.closure === 'screw' ? FASTENER_SPEC.screwPilot / 2 : (settings.magnetDiameter + settings.magnetTolerance) / 2} className="fastener-bore" />
            </g>;
          })}
          <line x1={-d.width/2} y1="0" x2={d.width/2} y2="0" className="centerline" pointerEvents="none" />
          <line x1="0" y1={-d.height/2} x2="0" y2={d.height/2} className="centerline" pointerEvents="none" />
          {focused && showGuides && <g pointerEvents="none">
            {snaps && snaps.u !== null && <line x1={snaps.u} y1={-d.height/2} x2={snaps.u} y2={d.height/2} className="snapline" />}
            {snaps && snaps.v !== null && <line x1={-d.width/2} y1={snaps.v} x2={d.width/2} y2={snaps.v} className="snapline" />}
            <g className="measurement">
              <line x1={-d.width/2} y1={focused.v} x2={focused.u-r} y2={focused.v} />
              <line x1={focused.u+r} y1={focused.v} x2={d.width/2} y2={focused.v} />
              <line x1={focused.u} y1={-d.height/2} x2={focused.u} y2={focused.v-r} />
              <line x1={focused.u} y1={focused.v+r} x2={focused.u} y2={d.height/2} />
              {e.left > 3 && <text x={(-d.width/2+focused.u-r)/2} y={focused.v-2.1} textAnchor="middle">{e.left}</text>}
              {e.right > 3 && <text x={(d.width/2+focused.u+r)/2} y={focused.v-2.1} textAnchor="middle">{e.right}</text>}
              {e.top > 3 && <text x={focused.u + 2.4} y={(-d.height/2+focused.v-r)/2} dominantBaseline="middle">{e.top}</text>}
              {e.bottom > 3 && <text x={focused.u + 2.4} y={(d.height/2+focused.v+r)/2} dominantBaseline="middle">{e.bottom}</text>}
              {neighbor && neighbor.dist > 0.01 && (() => {
                const target = neighbor.part;
                const dx = (target.u - focused.u)/neighbor.dist;
                const dy = (target.v - focused.v)/neighbor.dist;
                const ax = focused.u + dx*r, ay = focused.v + dy*r;
                const bx = target.u - dx*clearanceDiameter(neighbor.part)/2;
                const by = target.v - dy*clearanceDiameter(neighbor.part)/2;
                return <>
                  <line x1={ax} y1={ay} x2={bx} y2={by} className={neighbor.gap < settings.partGap ? 'measure-danger' : 'neighbor-line'} />
                  <text x={(ax+bx)/2} y={(ay+by)/2-2.6} textAnchor="middle" className={neighbor.gap < settings.partGap ? 'measure-danger-text' : 'neighbor-text'}>{neighbor.gap} mm</text>
                </>;
              })()}
            </g>
            {!net && datumY !== null && <g className="lid-height-guide" pointerEvents="none">
              <line x1={focused.u} y1={focused.v} x2={focused.u} y2={datumY} />
              <text x={focused.u + 2} y={(focused.v + datumY)/2 - 1.3}>{lidDatumHeight(focused, preset).toFixed(1)} mm</text>
            </g>}
          </g>}
          {inFace.map(p => {
            const meta = COMPONENTS[p.type];
            const active = selectedIds.includes(p.id);
            const invalid = invalidParts.has(p.id);
            const body = panelBody(p);
            const radius = clearanceDiameter(p) / 2;
            return <g key={p.id} onPointerDown={ev => startDrag(ev, p)} role="button" aria-pressed={active} aria-label={`${meta.label} 선택 및 드래그`} className={`component-marker ${active ? 'selected' : ''}`}>
              <circle cx={p.u} cy={p.v} r={radius} fill={invalid ? '#ffe0df' : meta.color} fillOpacity={active ? 0.28 : 0.16} stroke={invalid ? '#de6660' : active ? '#1d8077' : '#849e9e'} strokeWidth={active ? 0.65 : 0.3} strokeDasharray={active ? '0' : '1.4 1.1'} />
              {body && <rect x={body.left} y={body.top} width={body.right - body.left} height={body.bottom - body.top}
                fill="none" stroke={invalid ? '#de6660' : '#638182'} strokeWidth=".3" strokeDasharray="1 .8" aria-label="내부 몸체 외곽" />}
              <circle cx={p.u} cy={p.v} r={p.hole/2} fill="#273b43" stroke={invalid ? '#ef555b' : active ? '#a8ef90' : '#fff'} strokeWidth={active || invalid ? 0.75 : 0.45} />
              <circle cx={p.u} cy={p.v} r={Math.max(5, radius)} fill="transparent" />
              <text x={p.u} y={p.v+1.1} textAnchor="middle" fill="white" fontWeight="800" fontSize={Math.min(3.2, p.hole*0.43)} pointerEvents="none">{p.jackRole ? componentCode(p) : meta.short === 'FOOT' ? 'FS' : meta.short === 'TOGGLE' ? 'T' : meta.short.slice(0,2)}</text>
              {active && <circle cx={p.u} cy={p.v} r={radius + 1.65} fill="none" stroke="#288b7e" strokeWidth=".35" strokeDasharray="1.1 1.2" pointerEvents="none" />}
            </g>;
          })}
          {overlaps.filter(overlap => overlap.part.face === face).map(({ id, points }) =>
            <polygon key={id} aria-label="겹친 홀 영역" points={points.map(point => point.join(',')).join(' ')}
              fill="#ed233b" pointerEvents="none" />)}
          {net && !reversePanel && boards.filter(b => b.id === selectedBoardId).map(board => {
            const side = face === 'left' || face === 'right';
            const u = side ? board.z : board.x;
            const span = side ? board.length : board.width;
            const v = preset.h / 2 - board.bottomY - board.thickness / 2;
            const plan = face === 'top';
            const cursor = plan ? 'move' : side ? 'ew-resize' : 'ns-resize';
            return <g key={board.id} className="pcb-handle" style={{cursor}}
              transform={`translate(${plan ? board.x : u} ${plan ? board.z * depthDirection : v})`}
              onPointerDown={e => startBoardDrag(e, board)}
              aria-label={plan ? '기판 평면 이동' : faceLabel(face, settings) + ' 기판 높이 조절'}>
              <title>{plan ? '드래그로 기판 위치 이동' : '드래그로 하판 기준 높이 조절'}</title>
              {!plan && <>
                <rect x={-span/2} y={-board.thickness/2} width={span} height={board.thickness}
                  fill="#208967" stroke="#064d40" strokeWidth=".3" pointerEvents="none" />
                <rect x={-span/2} y="-2" width={span} height="4" fill="transparent"/>
              </>}
              <circle r="4.8" fill="#116b59" stroke="#fff" strokeWidth=".55"/>
              <path d="M0 -3V3 M-1.4 -1.6L0 -3L1.4 -1.6 M-1.4 1.6L0 3L1.4 1.6"
                fill="none" stroke="white" strokeWidth=".65" pointerEvents="none"/>
              {plan && <path d="M-3 0H3 M-1.6 -1.4L-3 0L-1.6 1.4 M1.6 -1.4L3 0L1.6 1.4"
                fill="none" stroke="white" strokeWidth=".65" pointerEvents="none"/>}
            </g>;
          })}
        </g>
        {face === 'top' && shownArtwork && <g ref={artworkMoveRef} className="artwork-move-handle"
          role="button" tabIndex={0} aria-label="가공 이미지 위치 이동"
          transform={`translate(${handleX(shownArtwork.u)} ${handleY(shownArtwork.v - artworkHalfHeight - 5)})`}
          onPointerDown={e => startArtworkDrag(e)} onKeyDown={moveArtworkWithKey}>
          <title>위쪽 핸들을 드래그하거나 방향키로 이미지 이동</title>
          <rect x="-6" y="-5" width="12" height="10" fill="transparent" />
          <rect className="artwork-move-knob" x="-4" y="-3.5" width="8" height="7" rx="1" />
          <path d="M -2.35 0 H 2.35 M 0 -2.35 V 2.35 M -1.45 -.85 L -2.35 0 L -1.45 .85 M 1.45 -.85 L 2.35 0 L 1.45 .85 M -.85 -1.45 L 0 -2.35 L .85 -1.45 M -.85 1.45 L 0 2.35 L .85 1.45" />
        </g>}
        {face === 'top' && shownArtwork && <g className="artwork-resize-handle" tabIndex={0}
          role="slider" aria-label="가공 이미지 너비 조절" aria-valuemin={0.1}
          aria-valuemax={Math.max(100, shownArtwork.width)} aria-valuenow={shownArtwork.width}
          aria-valuetext={`${round1(shownArtwork.width)} mm`}
          transform={`translate(${handleX(shownArtwork.u + shownArtwork.width / 2)} ${handleY(shownArtwork.v + artworkHalfHeight)})`}
          onPointerDown={e => startArtworkDrag(e, true)} onKeyDown={resizeArtworkWithKey}>
          <title>드래그 또는 방향키로 이미지 크기 조절</title>
          <rect x="0" y="0" width="8" height="8" fill="transparent" />
          <rect className="artwork-resize-knob" x="0" y="0" width="5.2" height="5.2" rx=".7" />
          <path d="M 1.5 1.5 L 3.7 3.7 M 2.25 3.7 H 3.7 V 2.25" />
        </g>}
        {!net && datumY !== null && <g className="lid-datum" pointerEvents="none">
          <line x1={-d.width/2} y1={datumY} x2={d.width/2} y2={datumY} />
          <text x={-d.width/2 + 2} y={datumY + 4}>하판 접합 기준 Y=0</text>
        </g>}
        {!net && <g className="dimension-text" fontSize={textSize}>
          <text x="0" y={-d.height/2-6.5} textAnchor="middle">{mm(d.width)}</text>
          <text x={-d.width/2-8} y="0" textAnchor="middle" transform={`rotate(-90 ${-d.width/2-8} 0)`}>{mm(d.height)}</text>
          <text x={d.width/2 + 2} y={d.height/2 + 7} textAnchor="end" fontSize={textSize*.82}>1 unit = 1 mm</text>
        </g>}
      </svg>
  );
  if (net) return diagram;
  return (
    <div className="diagram-wrap">
      <div className="diagram-intro"><MousePointer2 size={14} /> 드래그해 위치 지정 <span className="shortcut">Shift = 스냅 해제 · 방향키 이동</span></div>
      {diagram}
      <div className="diagram-footer"><span><i className="diagram-dot filled" /> 절삭 홀</span><span>하판 기준 · 홀/가이드 동기화</span><span><i className="diagram-dot outlined" /> 부품 간섭 영역</span><span><i className="diagram-line" /> 실시간 치수</span>{face === 'top' && <><span className="fastener-legend">◌ 하판 체결부 투영</span><span className="pcb-legend">▧ PCB 내부 투영</span></>}</div>
    </div>
  );
}

// Diagnostics: this translucent overlay uses EXACTLY the web solids added to
// the export CSG. It is a visualization only and is not exported as another STL.
function CornerFillOverlay({ preset, settings }) {
  const meshes = useMemo(() => {
    const height = getFastenerLayout(preset, settings).bossHeight;
    return getCornerWebs(preset, settings).map(web => makeCornerWebGeometry(web, height));
  }, [preset, settings.wall, settings.closure, settings.magnetDiameter, settings.magnetTolerance]);

  useEffect(() => () => meshes.forEach(geometry => geometry.dispose()), [meshes]);

  return <group>
    {meshes.map((geometry, index) => <mesh key={index} geometry={geometry} renderOrder={10}>
      <meshBasicMaterial color="#8eff73" transparent opacity={0.56}
        depthTest={true} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>)}
  </group>;
}

function MountedPart({ part, preset, wall, onLid, asset }) {
  const mount = useMemo(() => {
    const mounted = onLid ? { ...part, face: 'lid' } : part;
    const model = asset ? makeMountedCadPart(mounted, preset, wall, asset) : makePartReference(mounted, preset, wall);
    return model && { position: model.position, quaternion: model.quaternion, children: [...model.children] };
  }, [part, preset, wall, onLid, asset]);
  useEffect(() => () => {
    if (!mount || asset) return;
    for (const child of mount.children) child.traverse(node => {
      if (node.isMesh) {
        node.geometry.dispose();
        node.material.dispose();
      }
    });
  }, [mount, asset]);
  if (!mount) return null;
  return <group name={`mounted-part:${part.id}`} position={mount.position} quaternion={mount.quaternion}>
    {mount.children.map(child => <primitive key={child.uuid} object={child} />)}
  </group>;
}

function ArtworkWarning({ path, thinPath, preset, height, onLid }) {
  const texture = useMemo(() => {
    // Rasterize the same planar warning as the editor. Tiny disconnected
    // slivers can produce long triangles when extruded as a solid overlay.
    const canvas = document.createElement('canvas');
    const scale = 2048 / Math.max(preset.w, preset.l);
    canvas.width = Math.ceil(preset.w * scale);
    canvas.height = Math.ceil(preset.l * scale);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.setTransform(canvas.width / preset.w, 0, 0, canvas.height / preset.l, canvas.width / 2, canvas.height / 2);
    context.clip(new Path2D(path), 'evenodd');
    context.fillStyle = '#d32232';
    context.fill(new Path2D(thinPath), 'evenodd');
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }, [path, thinPath, preset]);
  useEffect(() => () => texture?.dispose(), [texture]);
  if (!texture) return null;
  return <mesh name="artwork-width-warning" position={[0, height + (onLid ? -0.01 : 0.01), 0]}
    rotation={[onLid ? Math.PI / 2 : -Math.PI / 2, 0, 0]}>
    <planeGeometry args={[preset.w, preset.l]} />
    <meshBasicMaterial map={texture} transparent alphaTest={0.03} depthWrite={false} toneMapped={false} />
  </mesh>;
}

function HoleOverlap({ overlap, preset, settings, lidOffset }) {
  const { part, thickness } = partMount(overlap.part, settings);
  const vertices = overlap.points.flatMap(([u, v]) => partWorld({ ...part, u, v }, preset, thickness, thickness / 2 + 0.06).position);
  const reverse = ['top', 'lid', 'left', 'front'].includes(part.face);
  const indices = Array.from({ length: overlap.points.length - 2 }, (_, i) =>
    reverse ? [0, i + 2, i + 1] : [0, i + 1, i + 2]).flat();
  return <mesh name="hole-overlap" position={[0, part.face === 'lid' ? lidOffset : 0, 0]} renderOrder={12} raycast={() => null}>
    <bufferGeometry>
      <bufferAttribute attach="attributes-position" args={[new Float32Array(vertices), 3]} />
      <bufferAttribute attach="index" args={[new Uint16Array(indices), 1]} />
    </bufferGeometry>
    <meshBasicMaterial color="#ed233b" depthWrite={false} transparent opacity={0.9} depthTest={false} />
  </mesh>;
}

function VisibleModel({ model, settings, preset, parts, selectedId, onSelect, onFace, boards, selectedBoardId, onBoardSelect, showCornerFill, showParts, cadAssets, showArtworkWarning, wire, overlaps, invalidParts }) {
  if (!model?.shell || !model?.lid) return null;
  const onLid = settings.mountingPanel === 'lid';
  const lidOffset = settings.exploded ? -14 : 0;
  const clickShell = e => {
    e.stopPropagation();
    const normal = e.face?.normal;
    if (!normal) return;
    const { x, y, z } = normal;
    if (Math.abs(y) > Math.max(Math.abs(x), Math.abs(z))) {
      if (!onLid) onFace('top');
    } else if (Math.abs(z) > Math.abs(x)) onFace(z > 0 ? 'front' : 'back');
    else onFace(x > 0 ? 'right' : 'left');
  };
  const renderPart = source => {
    const { part, thickness } = partMount(source, settings);
    const mountedOnLid = part.face === 'lid';
    if (mountedOnLid && !settings.showLid) return null;
    const { position, rotation } = partWorld(part, preset, thickness, thickness / 2 + 1.3);
    const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
    const selected = source.id === selectedId;
    const invalid = invalidParts.has(source.id);
    const select = e => { e.stopPropagation(); onSelect(source.id); onFace(source.face, true); };
    const labelPosition = selected ? partWorld(part, preset, thickness, thickness / 2 + 6.5).position : null;
    return <group key={source.id} position={[0, mountedOnLid ? lidOffset : 0, 0]}>
      {showParts && <MountedPart part={source} preset={preset} wall={thickness} onLid={mountedOnLid} asset={cadAssets[source.id]} />}
      <mesh name={invalid ? 'hole-warning' : undefined} position={position} quaternion={orientation} onClick={select}>
        <torusGeometry args={[source.hole / 2 + 1.1, selected || invalid ? 0.62 : 0.35, 7, 32]} />
        <meshBasicMaterial color={invalid ? '#ed233b' : selected ? '#baff78' : '#72c1b6'} transparent opacity={selected || invalid ? 1 : .56} depthWrite={false} />
      </mesh>
      {selected && <Html position={labelPosition} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
        <div className="three-label">{componentCode(source)} <b>{source.hole ? 'Ø ' + source.hole.toFixed(1) : '홀 실측 필요'}</b></div>
      </Html>}
    </group>;
  };
  return <>
    <group name="enclosure-panels">
      <mesh name="enclosure-shell" geometry={model.shell.geometry} onClick={clickShell}>
        <meshStandardMaterial color="#8ca4a5" metalness={0.47} roughness={0.36} side={THREE.DoubleSide} flatShading
          transparent={!!settings.xray} opacity={settings.xray ? .24 : 1} depthWrite={!settings.xray} />
      </mesh>
      {settings.showLid && <mesh name="enclosure-lid" geometry={model.lid.geometry} position={[0, lidOffset, 0]} onClick={onLid ? e => { e.stopPropagation(); onFace('top'); } : undefined}>
        <meshStandardMaterial color="#6b888b" metalness={0.38} roughness={0.42} side={THREE.DoubleSide} flatShading />
      </mesh>}
      {wire && <mesh geometry={model.shell.geometry}>
        <meshBasicMaterial color="#487779" wireframe transparent opacity={0.22} depthTest={false} />
      </mesh>}
      {showCornerFill && <CornerFillOverlay preset={preset} settings={settings} />}
    </group>
    {model.pcbOverlap?.length > 0 && <mesh name="pcb-overlap" renderOrder={13} raycast={() => null}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[model.pcbOverlap, 3]} />
      </bufferGeometry>
      <meshBasicMaterial color="#ff1736" toneMapped={false} side={THREE.DoubleSide}
        transparent opacity={0.9} depthTest={false} depthWrite={false} />
    </mesh>}
    {boards.map(board => <PCBModel key={board.id} board={board} selected={board.id === selectedBoardId} onSelect={onBoardSelect} />)}
    {Object.values(model.graphics).map(({ imagePanel, artworkPreview: preview, decoration }) => {
      const lid = imagePanel === 'lid';
      if (!preview || (lid && !settings.showLid)) return null;
      return <group key={imagePanel} position={[0, lid ? lidOffset : 0, 0]}>
        {preview.layers.map(({ mesh, colorIndex, captionColor }) => <mesh key={colorIndex} name="panel-artwork" geometry={mesh.geometry}>
          <meshStandardMaterial color={captionColor ?? decoration.colors?.[colorIndex] ?? decoration.color} roughness={0.7}
            transparent={!!decoration.backlit && !captionColor} opacity={decoration.backlit && !captionColor ? 0.55 : 1} />
        </mesh>)}
        {(decoration.thinMode === 'warn' || showArtworkWarning) && preview.thinPath &&
          <ArtworkWarning path={preview.path} thinPath={preview.thinPath} preset={preset} onLid={lid}
            height={lid ? -settings.lidThickness - decoration.surfaceHeight : preset.h + decoration.surfaceHeight} />}
      </group>;
    })}
    {parts.map(renderPart)}
    {overlaps.filter(({ part }) => !onLid || settings.showLid || part.face !== 'top').map(overlap =>
      <HoleOverlap key={overlap.id} overlap={overlap} preset={preset} settings={settings} lidOffset={lidOffset} />)}
  </>;
}

function PreviewOrbit({ preset, flipped }) {
  const controlsRef = useRef(null);
  useLayoutEffect(() => {
    const controls = controlsRef.current;
    const { target, position, up } = previewCameraPose(preset, flipped);
    controls.target.set(...target);
    controls.object.position.set(...position);
    controls.object.up.set(...up);
    controls.update();
  }, [preset, flipped]);
  return <OrbitControls ref={controlsRef} makeDefault enableDamping minDistance={50} maxDistance={Math.max(470, Math.hypot(preset.w, preset.l, preset.h) * 4)} maxPolarAngle={Math.PI * 0.88} />;
}

function ModelPreview({ model, settings, preset, parts, selectedId, onSelect, onFace, computing, boards, selectedBoardId, onBoardSelect, cadAssets, showArtworkWarning, overlaps, invalidParts }) {
  const [cameraReset, setCameraReset] = useState(0);
  const onLid = settings.mountingPanel === 'lid';
  const [wire, setWire] = useState(false);
  const [showCornerFill, setShowCornerFill] = useState(false);
  const [showParts, setShowParts] = useState(true);
  return <div className="preview-content">
    {computing && <div className="preview-floating" role="status">모델 갱신 중…</div>}
    <div className="preview-actions">
      <button title="카메라 초기화" onClick={() => setCameraReset(n => n+1)}><RotateCcw size={16} /></button>
      <button title="장착 부품 3D 모델 표시" aria-pressed={showParts} className={showParts ? 'active' : ''} onClick={() => setShowParts(v => !v)}><Box size={16} /></button>
      <button title="와이어프레임 전환" className={wire ? 'active' : ''} onClick={() => setWire(x => !x)}><Grip size={16} /></button>
      <button title="코너 보강부 강조 표시 (녹색 = 실제 CSG에 사용하는 채움 형상)" aria-pressed={showCornerFill}
        className={showCornerFill ? 'active' : ''} onClick={() => setShowCornerFill(x => !x)}><Layers3 size={16} /></button>
    </div>
    <div className="preview-viewport">
      <Canvas camera={{ fov: 39, near: 0.1, far: 10000 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
        <color attach="background" args={['#e5eceb']} />
        <ambientLight intensity={1.55} />
        <directionalLight position={[110, 170, 90]} intensity={2.4} />
        <directionalLight position={[-100, 50, -80]} intensity={0.9} />
        <VisibleModel model={model} preset={preset} settings={settings} parts={parts} selectedId={selectedId} onSelect={onSelect} onFace={onFace} boards={boards} selectedBoardId={selectedBoardId} onBoardSelect={onBoardSelect} showCornerFill={showCornerFill} showParts={showParts} cadAssets={cadAssets} showArtworkWarning={showArtworkWarning} wire={wire} overlaps={overlaps} invalidParts={invalidParts} />
        <gridHelper args={[Math.max(200, preset.l * 2, preset.w * 2), 20, '#9db4b3', '#cedbd9']} position={[0, onLid ? preset.h + 21 : -21, 0]} />
        <PreviewOrbit key={`${onLid}:${cameraReset}`} preset={preset} flipped={onLid} />
      </Canvas>
    </div>
    {model?.error && <div className="preview-error"><AlertTriangle size={15} /> {model.error}</div>}
    <div className="preview-bottom"><span>드래그로 회전 · 휠로 확대</span><span>{showParts ? '3D 부품 ' + parts.filter(p => hasPartReference(p) || !!cadAssets[p.id]).length + '/' + parts.length + '개 표시 · 내부 보기로 케이스 안쪽 확인' : '부품 모델 숨김'}</span></div>
  </div>;
}

function TopMenu({ onImage, settings, setSettings, face, parts, onAdd, boards, cadAssets, selectedBoardId, onSelectBoard, onAddBoard, onRemoveBoard, onPreset }) {
  const [open, setOpen] = useState(null);
  const [patternMode, setPatternMode] = useState(true);
  const [knobVariant, setKnobVariant] = useState('auto');
  const menuRef = useRef(null);
  const preset = useMemo(() => getPreset(settings), [settings.enclosure, settings.custom, settings.lidThickness]);
  const mounts = getFastenerLayout(preset, settings);
  const specFit = interiorCompliance(preset, settings);
  const knobPlans = useMemo(() => {
    if (open !== 'presets' || patternMode) return [];
    const fitsHardware = makeHardwarePlacementCheck(parts, boards, preset, settings, cadAssets);
    return Array.from({ length: 6 }, (_, i) =>
      knobPresetOptions(i + 1, parts, settings, fitsHardware, knobVariant));
  }, [open, parts, boards, preset, settings, cadAssets, knobVariant, patternMode]);
  useEffect(() => {
    const closeOutside = event => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setOpen(null);
    };
    const closeOnEscape = event => {
      if (event.key === 'Escape') setOpen(null);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);
  const set = patch => {
    setSettings(settings => ({ ...settings, ...patch }));
  };
  const addAndClose = type => { onAdd(type); setOpen(null); };
  const presetAndClose = result => { onPreset(result); setOpen(null); };
  const selectBoardAndClose = id => { onSelectBoard(id); setOpen(null); };
  return <nav className="top-navigation" ref={menuRef} aria-label="케이스 설계 도구">
    <div className="top-nav-track">
      <div className="top-menu-slot">
        <button type="button" className={'top-menu-trigger ' + (open === 'case' ? 'active' : '')}
          onClick={() => setOpen(current => current === 'case' ? null : 'case')}
          aria-expanded={open === 'case'} aria-controls="menu-case">
          <Box size={16} className="top-menu-icon" />
          <span className="top-menu-label">케이스</span>
          <span className="top-menu-note">{settings.enclosure === 'custom' ? '사용자 지정' : settings.enclosure}</span>
          <ChevronDown size={14} className="top-menu-chevron" />
        </button>
        {open === 'case' && <div className="top-menu-panel" id="menu-case" role="region" aria-label="케이스 설정">
<div className="aside-head"><h2>케이스 설정</h2></div>
      <div className="case-options">
        {Object.values(ENCLOSURES).map(p => <button className={`case-option ${settings.enclosure === p.code ? 'chosen' : ''}`} key={p.code} onClick={() => set({ enclosure: p.code })}>
          <span className="case-thumb"><span style={{ width: `${30 + p.w / 8}px`, height: `${24 + p.l / 15}px` }} /></span>
          <strong>{p.code}</strong><small>{p.name}</small>
          {settings.enclosure === p.code && <Check size={14} className="case-check" />}
        </button>)}
      </div>
      <button type="button" className="custom-case" aria-pressed={settings.enclosure === 'custom'}
        onClick={() => set({ enclosure: 'custom', custom: customDimensions(settings.custom ?? preset) })}>
        <Ruler size={15}/> 사용자 지정 {settings.enclosure === 'custom' && <Check size={15}/>}
      </button>
      {settings.enclosure === 'custom' && <>
        <div className="two-fields">
          {Object.entries({ w: '외부 가로', l: '외부 세로', h: '본체 높이', radius: '모서리 반지름' }).map(([key, label]) =>
            <NumberField key={key} label={label} value={preset[key]} min={CUSTOM_LIMITS[key][0]} max={CUSTOM_LIMITS[key][1]}
              onCommit={value => setSettings(current => ({ ...current,
                custom: customDimensions({ ...current.custom, [key]: value }) }))} />)}
        </div>
        <p className="micro-help">본체 높이는 하판을 제외합니다. 치수를 바꿔도 부품의 중심 기준 좌표는 유지됩니다.</p>
      </>}
      <div className="two-fields"><NumberField label="벽 두께" value={settings.wall} min={2} max={5} onCommit={wall => setSettings(s => ({ ...s, wall }))} /><NumberField label="하판 두께" value={settings.lidThickness} min={2.6} max={6} onCommit={lidThickness => setSettings(s => ({ ...s, lidThickness }))} /></div>
      <div className="case-measure"><Ruler size={14} /> <span>{preset.w} × {preset.l} × {round1(preset.h + settings.lidThickness)} <b>mm (조립)</b></span></div>
      <div className={`interior-readout ${!specFit.passes ? 'interior-warning' : ''}`}>
        <span className="interior-title"><Ruler size={13} /> 내부 사용 공간 · 평면 기준</span>
        <div><span>중앙 내경</span><b>{mounts.insideWidth.toFixed(1)} × {mounts.insideLength.toFixed(1)} mm</b></div>
        <div><span>코너 기둥 사이</span><b>{mounts.cornerClearWidth.toFixed(1)} × {mounts.cornerClearLength.toFixed(1)} mm</b></div>
        <div><span>{settings.closure === 'screw' ? '나사 기둥' : '자석 기둥'}</span><b>Ø {(mounts.radius * 2).toFixed(1)} mm · 외벽 {(mounts.outerSkin).toFixed(1)} mm+</b></div>
        {specFit.measured && <p>{specFit.passes ? '✓ ' : '⚠ '}하몬드 도면의 중앙 내경 {specFit.targetWidth} × {specFit.targetLength} mm {specFit.passes ? '확보' : '미달'} (평면 치수만 비교)</p>}
      </div>
<h3>하판 체결 방식</h3>
      <div className="closure-options">
        <button onClick={() => set({ closure: 'screw' })} className={`closure-option ${settings.closure === 'screw' ? 'chosen' : ''}`}>
          <span className="closure-icon">✳</span><span><b>슬림 M3 나사</b><small>Ø6mm 기둥 · 벽/상판 일체형 보강</small></span><span className="radio-dot" />
        </button>
        <button onClick={() => set({ closure: 'magnet' })} className={`closure-option ${settings.closure === 'magnet' ? 'chosen' : ''}`}>
          <Magnet size={21} /><span><b>네오디뮴 자석</b><small>본체 / 하판 4쌍 포켓</small></span><span className="radio-dot" />
        </button>
      </div>
      {settings.closure === 'magnet' && <div className="setting-pair">
        <NumberField label="자석 지름" value={settings.magnetDiameter} min={3} max={8} onCommit={n => set({ magnetDiameter: n })} />
        <NumberField label="자석 두께" value={settings.magnetDepth} min={1} max={2.6} onCommit={n => set({ magnetDepth: n })} />
        <NumberField label="포켓 여유" value={settings.magnetTolerance} min={0} max={.8} onCommit={n => set({ magnetTolerance: n })} />
      </div>}
        <h3>배치 간격</h3>
        <div className="two-fields"><NumberField label="벽 여유" value={settings.edgeClearance} min={0} max={10} onCommit={edgeClearance => setSettings(s => ({ ...s, edgeClearance }))} /><NumberField label="부품 간격" value={settings.partGap} min={0} max={10} onCommit={partGap => setSettings(s => ({ ...s, partGap }))} /></div>
        <details className="print-notes"><summary>출력 전 확인 사항</summary><div className="engineering-notes"><Info size={15}/><span>슬림 M3 기둥은 하몬드 도면의 <b>평면 내경 및 코너 여유를 참고해 설계</b>했습니다. 전체 내부 높이·내벽 구배와 제조사 제품의 기계적 호환성을 검증한 것은 아닙니다. 특히 3D 프린트 M3 나사는 강도가 낮을 수 있어 테스트 출력 후 금속 M3 나사 사용도 고려하세요.</span></div></details>
        </div>}
      </div>
      <div className="top-menu-slot">
        <button type="button" className="top-menu-trigger" onClick={() => { setOpen(null); onImage(); }}>
          <ImagePlus size={16} className="top-menu-icon" />
          <span className="top-menu-label">이미지</span>
        </button>
      </div>
      <div className="top-menu-slot">
        <button type="button" className={'top-menu-trigger ' + (open === 'components' ? 'active' : '')}
          onClick={() => setOpen(current => current === 'components' ? null : 'components')}
          aria-expanded={open === 'components'} aria-controls="menu-components">
          <Plus size={16} className="top-menu-icon" />
          <span className="top-menu-label">부품 추가</span>
          <span className="top-menu-note">{faceLabel(face, settings)}</span>
          <ChevronDown size={14} className="top-menu-chevron" />
        </button>
        {open === 'components' && <div className="top-menu-panel" id="menu-components" role="region" aria-label="부품 라이브러리">
<div className="aside-head"><h2>부품 라이브러리</h2><p>선택한 면에 부품을 추가하세요.</p></div>
      <div className="component-palette">
        {Object.entries(COMPONENTS).map(([type, m]) => {
          const part = newPartDefaults('', type, face, settings.enclosure);
          const variant = part.jackType ? jackVariant(part) : hardwarePreset(part);
          return <button key={type} className="palette-item" onClick={() => addAndClose(type)} title={`${variant?.label ?? m.hint} · 홀 Ø${part.hole} mm`}>
            <span className="palette-symbol" style={{ '--color': m.color }}>{m.glyph}</span>
            <span className="palette-name"><b>{m.label}</b><small>Ø {part.hole.toFixed(1)} mm</small></span>
            <Plus size={16} className="palette-plus" />
          </button>;
        })}
      </div>
      <div className="palette-hint"><Info size={14} /> 기본 홀 지름은 예시입니다. 실부품 데이터시트에 맞게 변경하세요.</div>
        </div>}
      </div>
      <div className="top-menu-slot align-right">
        <button type="button" className={'top-menu-trigger ' + (open === 'presets' ? 'active' : '')}
          onClick={() => setOpen(current => current === 'presets' ? null : 'presets')}
          aria-expanded={open === 'presets'} aria-controls="menu-presets">
          <WandSparkles size={16} className="top-menu-icon" />
          <span className="top-menu-label">노브 프리셋</span>
          <span className="top-menu-note">1–7</span>
          <ChevronDown size={14} className="top-menu-chevron" />
        </button>
        {open === 'presets' && <div className="top-menu-panel" id="menu-presets" role="region" aria-label="노브 프리셋">
<div className="aside-head"><h2>노브 프리셋</h2>
        <p>선택한 판의 노브를 중앙선에 맞춰 배치합니다. 나머지 부품은 기존 위치를 유지합니다.</p></div>
      <div className="board-counts">
        <button aria-pressed={patternMode} onClick={() => setPatternMode(true)}>배열 선택</button>
        <button aria-pressed={!patternMode} onClick={() => setPatternMode(false)}>자동 배치</button>
      </div>
      {patternMode ? <BoardKnobPicker parts={parts} boards={boards} settings={settings}
        cadAssets={cadAssets} onApply={presetAndClose} /> : <>
      <label className="number-field"><span>포텐셔미터 타입</span>
        <select className="cad-select" value={knobVariant} onChange={event => setKnobVariant(event.target.value)}>
          <option value="auto">자동 선택 · 기본 5·6노브는 공간에 맞춤</option>
          <option value="">기존 부품 타입 유지</option>
          {PEDALPARTS_POTS.map(key => <option key={key} value={key}>{HARDWARE_PRESETS.potentiometer[key].label}</option>)}
        </select>
      </label>
      <div className="knob-presets">
        {knobPlans.map((result, index) => {
          const count = index + 1;
          const vertical = result.rowDepths
            ? `위쪽 끝에서 ${result.rowDepths.map(mm).join(', ')}`
            : result.rowPitch ? mm(result.rowPitch) : '한 줄';
          if (result.needsAdjustment) {
            return <div key={count} className="knob-unavailable">
              <span>{count} 노브</span><small>공간 부족</small>
              {result.mini && <button type="button" onClick={() => presetAndClose(result.mini)}>
                {count}개 미니 DIP로 배치
              </button>}
            </div>;
          }
          return <button key={count} type="button" onClick={() => presetAndClose(result)}
            title={`위에서부터 ${result.rows.join(', ')}개 · 첫 줄 ${mm(result.firstRow)} · 가로 ${result.pitch ? mm(result.pitch) : '한 열'} · 세로 ${vertical}`}>
            <span className="knob-pattern" aria-hidden="true">
              {result.rows.map((length, row) => <span key={row}>
                {Array.from({ length }, (_, column) => <i key={column} />)}
              </span>)}
            </span>
            <span>{count} <small>노브</small></span>
            {result.automaticVariant && <small>{HARDWARE_PRESETS.potentiometer[result.automaticVariant].label}</small>}
          </button>;
        })}
      </div>
      </>}
        </div>}
      </div>
      <div className="top-menu-slot align-right">
        <button type="button" className={'top-menu-trigger ' + (open === 'pcb' ? 'active' : '')}
          onClick={() => setOpen(current => current === 'pcb' ? null : 'pcb')}
          aria-expanded={open === 'pcb'} aria-controls="menu-pcb">
          <Layers3 size={16} className="top-menu-icon" />
          <span className="top-menu-label">PCB</span>
          <span className="top-menu-note">{boards.length + '장'}</span>
          <ChevronDown size={14} className="top-menu-chevron" />
        </button>
        {open === 'pcb' && <div className="top-menu-panel" id="menu-pcb" role="region" aria-label="PCB 배치">
<div className="aside-head"><h2>기판 배치</h2>
        <p>내부에 가상 PCB를 넣어 공간과 간섭을 확인하세요.</p></div>
      <button className="add-board" onClick={onAddBoard}><Plus size={16} /> PCB 추가</button>
      {boards.length > 0 && <div className="pcb-list">{boards.map(board =>
        <div key={board.id} className={'pcb-list-item ' + (selectedBoardId === board.id ? 'active' : '')}>
          <button onClick={() => selectBoardAndClose(board.id)}><Layers3 size={16} />
            <span><b>{board.name}</b><small>{board.width.toFixed(1)} × {board.length.toFixed(1)} mm</small></span></button>
          <button className="pcb-remove" onClick={() => onRemoveBoard(board.id)} title="PCB 삭제"><Trash2 size={14} /></button>
        </div>)}</div>}
      <div className="palette-hint"><Info size={14} /> PCB는 공간 검토용 모형입니다. 추가 후 PCB 속성에서 기판 종류와 돌출 높이를 설정하세요.</div>
        </div>}
      </div>
    </div>
  </nav>;
}

function Inspector({ onPair, checkStatus, selected, parts, settings, onUpdate, onDuplicate, onDelete, issues, cadAssets, onCatalogCad, onLocalCad, onRemoveCad, onAdjustCad, cadLoading, cadErrors }) {
  const selectedPreset = getPreset(settings);
  const d = selected ? faceScreenClearances(selected, faceSize(settings, selected.face)) : null;
  const next = selected ? nearestNeighbor(selected, parts) : null;
  const partner = pairedJack(parts, selected);
  const candidates = selected?.type === 'audioJack' ? parts.filter(p =>
    p.type === 'audioJack' && p.id !== selected.id && (!pairedJack(parts, p) || p === partner)) : [];
  const defaultPartner = candidates.find(p => p.jackRole && p.jackRole !== selected?.jackRole) ?? candidates[0];
  const selectedIssues = issues.filter(issue => issue.id === selected?.id);
  const issueCount = issues.length;
  const spec = selected && hardwarePreset(selected);
  const body = selected?.type === 'audioJack' ? jackVariant(selected).body : spec?.body;
  return <>
    {!selected ? <div className="empty-inspector"><div className="empty-inspector-icon"><MousePointer2 size={25} /></div><h3>부품을 선택하세요</h3><p>2D 도면에서 부품을 클릭하면<br />좌표, 가공 치수, 벽 간격이 표시됩니다.</p></div> : <div className="inspector-body">
      <div className="selected-meta"><div className="inspector-symbol" style={{ '--accent': COMPONENTS[selected.type].color }}>{COMPONENTS[selected.type].glyph}</div><div><h3>{COMPONENTS[selected.type].label}</h3><small>{faceLabel(selected.face, settings)} · {componentCode(selected)}</small></div></div>
      <div className="inspector-section"><h4><Crosshair size={15} /> 위치 </h4><div className="two-fields">
        <NumberField label="화면 X / U" value={selected.u} onCommit={u => onUpdate(selected.id, { u })} />
        <NumberField label="화면 Y / V" value={selected.v} onCommit={v => onUpdate(selected.id, { v })} />
      </div>
      {selected.face !== 'top' && <div className="two-fields">
        <NumberField label="하판 접합면 기준 홀 중심 높이" value={lidDatumHeight(selected, selectedPreset)} min={0} max={selectedPreset.h} onCommit={height => onUpdate(selected.id, { v: round1(selectedPreset.h / 2 - height) })} />
      </div>}
      <p className="micro-help">하판이 본체와 맞닿는 면을 Y=0 mm로 사용합니다.</p></div>
      {selected.type === 'potentiometer' && selected.face === 'top' &&
        <CaptionEditor key={selected.id} part={selected} onUpdate={onUpdate} maxDepth={maxInlay(settings)} />}
      {selected.type === 'audioJack' && <div className="inspector-section"><h4><Box size={15} /> 인풋/아웃풋 잭 타입</h4>
        <label className="jack-mirror">
          <input type="checkbox" checked={!!partner} disabled={!candidates.length}
            onChange={e => onPair(selected.id, e.target.checked ? defaultPartner.id : null)} />
          IN/OUT 좌우 대칭 이동
        </label>
        {candidates.length > 1 && <select className="cad-select" aria-label="대칭 이동할 잭" value={partner?.id ?? ''}
          onChange={e => onPair(selected.id, e.target.value || null)}>
          <option value="">대칭 이동 끄기</option>
          {candidates.map(p => <option key={p.id} value={p.id}>{componentCode(p)} · {faceLabel(p.face,settings)} ({p.u}, {p.v})</option>)}
        </select>}
        <p className="micro-help">{!candidates.length ? '연결할 오디오 잭을 추가하세요.' :
          '선택한 잭을 기준으로 좌우 벽은 같은 위치에, 전면·후면은 같은 면의 좌우 대칭 위치에 맞춥니다.'}</p>
        <select className="cad-select" value={jackVariant(selected).id} onChange={event => { onUpdate(selected.id, setJackVariant({ ...selected, insideDepth: undefined }, event.target.value)); onRemoveCad(selected.id); }}>
          {Object.values(JACK_VARIANTS).map(variant => <option key={variant.id} value={variant.id}>{variant.label}</option>)}
        </select>
        <p className="micro-help">{jackVariant(selected).note}</p>
        <a href={jackVariant(selected).source} target="_blank" rel="noopener noreferrer" className="micro-help">제품 CAD / 원본 자료 확인하기 ↗</a>
        <p className="micro-help">타입 변경 시 관통 홀 Ø와 기본 간섭 범위가 함께 변경됩니다. 개인 실측 후 수정할 수 있습니다.</p>
      </div>}
      {spec && <div className="inspector-section">
        <h4><Box size={15} /> 부품 프리셋</h4>
        <select aria-label="부품 프리셋" className="cad-select"
          value={selected.hardwareVariant ?? DEFAULT_HARDWARE[selected.type]} onChange={event => {
            onUpdate(selected.id, setHardwarePreset({ ...selected, insideDepth: undefined }, event.target.value));
            onRemoveCad(selected.id);
          }}>
          {Object.entries(HARDWARE_PRESETS[selected.type]).map(([id, variant]) =>
            <option key={id} value={id}>{variant.label}</option>)}
        </select>
        {spec.knobs && <label className="number-field"><span>외부 노브 지름</span>
          <select className="cad-select" value={knobDiameter(selected)} onChange={event =>
            onUpdate(selected.id, setKnobDiameter(selected, Number(event.target.value)))}>
            {spec.knobs.map(diameter => <option key={diameter} value={diameter}>Ø {diameter} mm</option>)}
          </select>
        </label>}
        {selected.type === 'potentiometer' && spec.body && !spec.sideView && <label className="number-field">
          <span>단자 방향</span>
          <select className="cad-select" value={selected.potAngle ?? 0}
            onChange={event => onUpdate(selected.id, { potAngle: Number(event.target.value) })}>
            {[0, 90, 180, 270].map(angle => <option key={angle} value={angle}>{angle}°</option>)}
          </select>
        </label>}
        <a href={spec.source ?? PEDALPARTS_SOURCE} target="_blank" rel="noopener noreferrer" className="micro-help">부품 도면 및 자료 ↗</a>
      </div>}
      {body && <p className="micro-help">{(spec?.sideView || selected.type === 'audioJack') ? '측면 도면' : '내부 몸체'} {body.join(' × ')} mm</p>}
      <div className="inspector-section"><h4><CircleDot size={15} /> 가공 지름</h4><div className="two-fields">
        <NumberField label="관통 홀 Ø" value={selected.hole} min={1} max={32} onCommit={hole => onUpdate(selected.id, { hole, keepout: Math.max(hole, selected.keepout) })} />
        <NumberField label="간섭 영역 Ø" value={selected.keepout} min={selected.hole} max={45} onCommit={keepout => onUpdate(selected.id, { keepout })} />
      </div><p className="micro-help">{selected.hole === 0
        ? '내보내기 전에 실측한 홀 지름을 입력하세요.'
        : '원형 간섭 영역과 상판 내부 몸체 외곽을 각각 검사합니다.'}</p></div>
      <details className="inspector-section cad-details"><summary>3D 부품 모델 · CAD</summary>
        {selected.type === 'audioJack' && selected.jackType === 'turtle' && !cadAssets[selected.id] &&
          <div className="cad-legacy-hint"><p className="micro-help">이 부품은 정확한 CAD가 연결되지 않아 3D에서 숨겨져 있습니다. 아래 버튼을 누르면 <b>다른 제품임을 명시한 실제 CAD 모델</b>로 전환할 수 있습니다.</p>
          <button type="button" onClick={() => { onUpdate(selected.id, setJackVariant(selected, 'turtle-pj609ba')); onRemoveCad(selected.id); }}>
            HOOYA 실물 6핀 잭 VRML 사용
          </button></div>}
        <p className="micro-help">STEP/STP, IGES/IGS, BREP, STL, OBJ, GLB, WRL/VRML 파일을 불러올 수 있습니다.</p>
        {!cadAssets[selected.id] && selected.type === 'dcJack' && hasPartReference(selected) &&
          (selected.hardwareVariant === 'dc201'
            ? <p className="micro-help">측면 도면 기준 흰색 DC201 참고 모델입니다.</p>
            : <p className="micro-help">기본 모델은 흰색 DC-022 2.1 mm 참고 모델입니다. <a href="https://www.taydaelectronics.com/datasheets/A-2237.pdf" target="_blank" rel="noopener noreferrer">치수 도면</a></p>)}
        {!cadAssets[selected.id] && selected.type === 'potentiometer' && hasPartReference(selected) &&
          <p className="micro-help">부품과 단자 외형을 재현한 참고 모델입니다. PCB 체결 치수는 실부품과 확인하세요.</p>}
        {!cadAssets[selected.id] && needsMeasuredDepth(selected) && <>
          <NumberField label="내벽에서 안쪽 돌출 깊이" min={0} max={999} value={selected.insideDepth ?? 0}
            onCommit={insideDepth => onUpdate(selected.id, { insideDepth })} />
          <p className="micro-help">{selected.insideDepth > 0 ? '실측 깊이와 몸체 치수(없으면 간섭 지름)로 직육면체 범위를 검사합니다.' : '깊이 0 mm는 내부 3D 검사에서 제외됩니다. 실측 깊이를 입력하거나 CAD를 연결하세요.'}</p>
        </>}
        <select className="cad-select" value={cadAssets[selected.id]?.id || ''} disabled={!!cadLoading[selected.id]} onChange={event => event.target.value ? onCatalogCad(selected, event.target.value) : onRemoveCad(selected.id)}>
          <option value="">{hasPartReference(selected) ? '기본 참고 모델' : 'CAD 없음 — 3D 모형 숨김'}</option>
          {cadAssets[selected.id]?.id === 'local' && <option value="local">{cadAssets[selected.id].label}</option>}
          {(CAD_CATALOG[selected.type] || []).filter(entry => selected.type !== 'audioJack' || !entry.jackType || entry.jackType === selected.jackType).map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select>
        <label className="cad-upload"><Upload size={14} /> CAD 파일 직접 가져오기 <input type="file" accept=".step,.stp,.iges,.igs,.brep,.stl,.obj,.glb,.wrl,.vrml" disabled={!!cadLoading[selected.id]} onChange={event => { const file = event.target.files?.[0]; if (file) onLocalCad(selected, file); event.target.value = ''; }} /></label>
        {cadLoading[selected.id] && <p className="micro-help">원본 CAD 다운로드 및 3D 변환 중… (STEP은 시간이 걸릴 수 있습니다)</p>}
        {cadErrors[selected.id] && <div className="cad-load-error" role="alert"><p className="micro-help">CAD 표시 실패: {cadErrors[selected.id]}</p>
          {(CAD_CATALOG[selected.type] || []).filter(item => selected.type !== 'audioJack' || item.jackType === selected.jackType).slice(0,1).map(item => <button key={item.id} type="button" onClick={() => onCatalogCad(selected, item.id)}>원본 CAD 다시 불러오기</button>)}
        </div>}
        {cadAssets[selected.id] && <><p className="micro-help">선택: {cadAssets[selected.id].label}</p><p className="micro-help">외형: {cadAssets[selected.id].dimensions.map(n => n.toFixed(1)).join(' × ')} mm · 원본 좌표 기준</p><p className="micro-help">원본 CAD 좌표축 기준으로 장착 축과 패널 밖 돌출량을 조정하세요.</p><select className="cad-select" value={cadAssets[selected.id].axis} onChange={event => onAdjustCad(selected.id, { axis: event.target.value })}>{['+x','-x','+y','-y','+z','-z'].map(axis => <option key={axis} value={axis}>패널 바깥 방향: {axis}</option>)}</select><div className="two-fields"><NumberField label="바깥 돌출 mm" value={cadAssets[selected.id].outside} min={-60} max={60} onCommit={outside => onAdjustCad(selected.id,{outside})} /><NumberField label="가로 보정 mm" value={cadAssets[selected.id].offsetX} min={-60} max={60} onCommit={offsetX => onAdjustCad(selected.id,{offsetX})} /><NumberField label="세로 보정 mm" value={cadAssets[selected.id].offsetZ} min={-60} max={60} onCommit={offsetZ => onAdjustCad(selected.id,{offsetZ})} /><NumberField label="장착축 회전" value={cadAssets[selected.id].panelRotation ?? 0} min={-360} max={360} step={1} suffix="°" onCommit={panelRotation => onAdjustCad(selected.id,{panelRotation})} /></div><button type="button" onClick={() => onRemoveCad(selected.id)}>CAD 모델 연결 해제</button></>}
      </details>
      <div className="inspector-section"><h4><Ruler size={15} /> 벽과의 거리 </h4>
        <div className="clearance-map"><div className="cleared top-gap">{d.top.toFixed(1)}</div><div className="h-clear"><span className="cleared">{d.left.toFixed(1)}</span><span className="center-indicator">Ø {clearanceDiameter(selected).toFixed(1)}</span><span className="cleared">{d.right.toFixed(1)}</span></div><div className="cleared bottom-gap">{d.bottom.toFixed(1)}</div></div>
        <div className="distance-legend">모든 수치는 부품 <b>간섭 영역의 끝</b> 기준 (mm)</div>
        {next && <div className="neighbor-stat"><span>가장 가까운 부품</span><strong className={next.gap < settings.partGap ? 'danger' : ''}>{next.gap.toFixed(1)} mm</strong></div>}
      </div>
      {selectedIssues.length ? selectedIssues.map(({ error }, index) =>
        <div key={index} className="inspector-alert"><AlertTriangle size={15} /><span>{error}</span></div>) :
        <div className="inspector-ok"><CircleCheck size={15} /><span>현재 부품의 기본 간격 조건 통과</span></div>}
      <div className="inspect-actions"><button onClick={() => onDuplicate(selected.id)}><Copy size={15} /> 복제</button><button className="delete" onClick={() => onDelete(selected.id)}><Trash2 size={15} /> 삭제</button></div>
    </div>}
    <div className="inspector-bottom"><div className="inspector-bottom-top"><span>LAYOUT CHECK</span><strong>{issueCount === 0 ? checkStatus : `${issueCount} ISSUES`}</strong></div><p>{issueCount ? '배치 경고가 있어도 STL·3MF를 내보낼 수 있습니다. 출력 전에 간격을 확인하세요.' : '설계된 부품 간 기본 간격이 확인되었습니다.'}</p></div>
  </>;
}

function PCBInspector({ checkStatus, board, pcbIssues, preset, settings, onUpdate, onDelete, issueCount }) {
  const components = board.kind === 'random' ? randomComponents(board) : [];
  const peak = tallest(components);
  const { low, high } = pcbSpan(board);
  const clearance = preset.h - settings.wall - high;
  const shuffle = () => onUpdate(board.id, {
    kind: 'random', seed: Math.floor(Math.random() * 4294967296), componentHeight: 0,
  });
  const boardIssues = pcbIssues.filter(i => i.id === board.id || i.relatedId === board.id);
  return <>
    <div className="inspector-body">
      <div className="selected-meta"><div className="pcb-inspector-icon"><Layers3 size={24} /></div>
        <div><span>SELECTED CIRCUIT BOARD</span><h3>{board.name}</h3><small>내부 공간 검토용 가상 기판</small></div></div>
      <div className="inspector-section">
        <label className="artwork-select">기판 모델
          <select value={board.kind} onChange={e => {
            const kind = e.target.value;
            if (kind === 'random') return shuffle();
            onUpdate(board.id, { kind, componentHeight: kind === 'pedal' ? 11 : 0, solderHeight: kind === 'pedal' ? 1.5 : 0 });
          }}>
            <option value="blank">기본 PCB</option>
            <option value="perf">만능기판 · 2.54 mm 피치</option>
            <option value="pedal">페달 회로 예시 · DIP-8</option>
            <option value="random">랜덤 부품 기판</option>
          </select>
        </label>
        <button type="button" className="pcb-random" aria-pressed={!!board.flipped}
          onClick={() => onUpdate(board.id, { flipped: !board.flipped })}>
          <FlipVertical2 size={15}/>PCB 뒤집기 · 부품면 {board.flipped ? '아래 ↓' : '위 ↑'}
        </button>
        <button type="button" className="pcb-random" onClick={shuffle}>
          <Shuffle size={15}/>{peak ? '부품 다시 배치' : '부품 랜덤 배치'}
        </button>
        <div className="pcb-heights" aria-live="polite">
          {peak && <><span>{components.length}개 중 최대 돌출 · {peak.name}</span><strong>{peak.height.toFixed(1)} mm</strong></>}
          <span>하판 접합면 기준 최고점</span><b>{high.toFixed(1)} mm</b>
          <span>{clearance < 0 ? '상판 초과' : '상판까지 여유'}</span>
          <b className={clearance < 0.6 - 1e-3 ? 'danger' : ''}>{Math.abs(clearance).toFixed(1)} mm</b>
          <span>{low < 0 ? '하판 초과' : '하판까지 여유'}</span>
          <b className={low < 1.7 - 1e-3 ? 'danger' : ''}>{Math.abs(low).toFixed(1)} mm</b>
        </div>
        <div className="two-fields">
          {peak ? <NumberField label="최대 부품 높이" value={board.maxComponentHeight ?? DEFAULT_COMPONENT_LIMIT}
            min={0.1} max={100} onCommit={maxComponentHeight => onUpdate(board.id, { maxComponentHeight })} /> :
            <NumberField label={board.flipped ? '아래쪽 부품 높이' : '위쪽 부품 높이'} value={board.componentHeight} min={0} max={100} onCommit={componentHeight => onUpdate(board.id,{componentHeight})} />}
          <NumberField label={board.flipped ? '위쪽 납땜' : '아래쪽 납땜'} value={board.solderHeight} min={0} max={20} onCommit={solderHeight => onUpdate(board.id,{solderHeight})} />
        </div>
        <p className="micro-help">{peak ? '최대 부품 높이는 기판 부품면 기준입니다. 설정한 높이를 초과하는 예시 부품만 낮춰 간섭을 검사합니다. 기판 크기를 바꾸면 배치가 달라집니다.' : '부품 배치는 예시입니다. 간섭 검사는 기판 전체 면적에 돌출 높이를 적용합니다. 모델을 바꾸면 높이가 초기화됩니다.'}</p>
      </div>
      <div className="inspector-section"><h4><Ruler size={15} /> 실물 기판 크기</h4><div className="two-fields">
        <NumberField label="너비 X" value={board.width} min={8} max={Math.max(8,preset.w-2*settings.wall-1.6)} onCommit={width => onUpdate(board.id,{width})} />
        <NumberField label="길이 Z" value={board.length} min={8} max={Math.max(8,preset.l-2*settings.wall-1.6)} onCommit={length => onUpdate(board.id,{length})} />
        <NumberField label="두께" value={board.thickness} min={.8} max={4} onCommit={thickness => onUpdate(board.id,{thickness})} />
      </div></div>
      <div className="inspector-section"><h4><Crosshair size={15} /> 내부 위치</h4><div className="two-fields">
        <NumberField label="중심 X" value={board.x} onCommit={x => onUpdate(board.id,{x})} />
        <NumberField label="중심 Z" value={board.z} onCommit={z => onUpdate(board.id,{z})} />
        <NumberField label="하판 위 높이 Y" value={board.bottomY} min={0} max={preset.h} onCommit={bottomY => onUpdate(board.id,{bottomY})} />
      </div><p className="micro-help">하판 접합면 Y=0 기준, 상판 내부 천장 Y={(preset.h-settings.wall).toFixed(1)} mm</p></div>
      {boardIssues.length ? boardIssues.map(({ error }, index) => <div key={index} className="inspector-alert"><AlertTriangle size={15} /><span>{error}</span></div>) :
        <div className="inspector-ok"><CircleCheck size={15} /><span>내벽·기둥·다른 PCB와의 기본 간섭 검사 통과</span></div>}
      <p className="micro-help">전개도 중앙의 십자 손잡이로 기판을 이동하고, 벽면의 화살표를 드래그해 높이를 조절하세요.</p>
      <div className="inspect-actions"><button className="delete" onClick={() => onDelete(board.id)}><Trash2 size={15} /> PCB 삭제</button></div>
    </div>
    <div className="inspector-bottom"><div className="inspector-bottom-top"><span>LAYOUT CHECK</span><strong>{issueCount === 0 ? checkStatus : issueCount + ' ISSUES'}</strong></div><p>STL 출력에는 기판을 포함하지 않습니다.</p></div>
  </>;
}

const panelName = panel => panel === 'lid' ? '하판' : '상판';
const otherPanel = panel => panel === 'lid' ? 'top' : 'lid';
const emptyArt = { top: null, lid: null };
const importDefaults = images => ({ top: artworkImportOptions(images.top), lid: artworkImportOptions(images.lid) });

function usePanelGraphic(imagePanel, artworkDraft, labels, caseKey, preset, settings, cuts) {
  const captions = settings.mountingPanel === imagePanel ? labels : [];
  const fillIndex = artworkDraft?.fillIndex;
  const repaired = useMemo(() => Number.isInteger(fillIndex) ? restoreInterior(artworkDraft, fillIndex) : null,
    [artworkDraft?.layers, artworkDraft?.maskWidth, artworkDraft?.maskHeight, fillIndex]);
  const artwork = useMemo(() => repaired ? { ...artworkDraft, layers: repaired.layers } : artworkDraft,
    [artworkDraft, repaired]);
  const artworkSourceKey = useMemo(() => artwork && JSON.stringify([
    artwork.rows, artwork.outline, artwork.maskWidth, artwork.maskHeight, artwork.vectorGroups, artwork.layers,
  ]), [artwork?.rows, artwork?.outline, artwork?.maskWidth, artwork?.maskHeight, artwork?.vectorGroups, artwork?.layers]);
  const decoration = artwork || captions.length ? {
    ...(artwork ?? { layers: [] }), captions,
    surfaceHeight: artwork?.stacked ? stackPlan(artwork).at(-1).end / 5 : artwork && !artwork.flush ? Math.max(...(artwork.depths ?? [artwork.relief])) : 0,
  } : null;
  const graphicKey = decoration && JSON.stringify([caseKey, artwork?.u, artwork?.v, artwork?.width,
    artwork?.relief, artwork?.flush, artwork?.backlit, artwork?.stacked, artwork?.order, artwork?.depths, artwork?.nozzle, artwork?.thinMode, captions]) + artworkSourceKey;
  const graphicPreview = useMeshPreview('artwork', graphicKey, { preset, settings, parts: cuts, artwork: decoration, imagePanel });
  const artworkPreview = graphicPreview?.key === graphicKey ? graphicPreview.artwork : null;
  return { imagePanel, artwork, artworkPreview, decoration, fillIndex, repaired,
    computing: Boolean(decoration && graphicPreview?.key !== graphicKey),
    error: graphicPreview?.key === graphicKey && graphicPreview.error };
}

export default function App() {
  const [initial] = useState(readLocalProject);
  const [settings, setSettings] = useState(() => initial?.settings ?? { ...DEFAULT_SETTINGS });
  const [parts, setParts] = useState(() => initial?.parts ?? DEFAULT_PARTS.map(p => ({ ...p })));
  const [boards, setBoards] = useState(() => initial?.boards ?? []);
  const [imagePanel, setImagePanel] = useState(settings.mountingPanel);
  const [artworks, setArtworks] = useState(initial?.artworks ?? emptyArt);
  const [imports, setImports] = useState(() => importDefaults(artworks));
  const [originals, setOriginals] = useState(emptyArt);
  const artworkOriginal = originals[imagePanel];
  const artworkImport = imports[imagePanel];
  const setArtworkOriginal = value => setOriginals(all => ({ ...all, [imagePanel]: value }));
  const setArtworkImport = value => setImports(all => ({ ...all, [imagePanel]: value }));
  const setArtwork = (value, panel = imagePanel) => setArtworks(all => ({
    ...all, [panel]: typeof value === 'function' ? value(all[panel]) : value,
  }));
  const [artworkLoading, setArtworkLoading] = useState(false);
  const [showThickenWarning, setShowThickenWarning] = useState(false);
  const artworkInput = useRef(null);
  const [imageTab, setImageTab] = useState(false);
  const inspectorRef = useRef(null);
  const openInspector = image => {
    setImageTab(image);
    requestAnimationFrame(() => {
      const panel = inspectorRef.current;
      panel?.querySelector('[aria-selected="true"]')?.focus({ preventScroll: true });
      if (window.matchMedia('(max-width: 1180px)').matches) panel?.scrollIntoView({ block: 'start' });
    });
  };
  useLayoutEffect(() => {
    if (inspectorRef.current) inspectorRef.current.scrollTop = 0;
  }, [imageTab]);
  const artworkRequest = useRef(0);
  const [cadEdit, setCadEdit] = useState(0);
  const [cadAssets, setCadAssets] = useState({});
  const [cadLoading, setCadLoading] = useState({});
  const [cadErrors, setCadErrors] = useState({});
  const activeAutoCadRequest = useRef(new Map());
  const activeManualCadRequest = useRef(new Map());
  const [selectedBoardId, setSelectedBoardId] = useState(null);
  const [unfolded, setUnfolded] = useState(true);
  const [activeFace, setActiveFace] = useState('top');
  const [selectedIds, setSelectedIds] = useState(['foot-1']);
  const selectedId = selectedIds.at(-1) ?? null;
  const setSelectedId = id => setSelectedIds(id ? [id] : []);
  const selectGroup = ids => {
    setSelectedIds(ids);
    setSelectedBoardId(null);
    if (ids.length) setImageTab(false);
  };
  const moveGroup = (base, ids, dx, dy) => setParts(syncMovedJacks(moveSelection(base, ids, settings, dx, dy), ids));
  const [notification, setNotification] = useState(null);
  const [showIssues, setShowIssues] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const preset = useMemo(() => getPreset(settings), [settings.enclosure, settings.custom, settings.lidThickness]);
  const pcbIssues = useMemo(() => checkPCBLayout(boards, preset, settings, getFastenerLayout(preset, settings)), [boards, preset, settings]);
  const cadPending = parts.some(p => cadLoading[p.id]);
  const unchecked = parts.filter(p => !cadAssets[p.id] && needsMeasuredDepth(p) && !p.insideDepth);
  const checkStatus = cadPending ? 'LOADING' : unchecked.length ? 'PARTIAL' : 'PASS';
  const hardwareIssues = useMemo(() => checkHardwareCollisions(parts, boards, preset, settings, cadAssets),
    [parts, boards, preset, settings, cadAssets]);
  const issues = useMemo(() => [...layoutIssues(parts, settings), ...assemblyIssues(settings), ...pcbIssues, ...hardwareIssues], [parts, settings, pcbIssues, hardwareIssues]);
  const overlaps = useMemo(() => overlappingHoles(parts), [parts]);
  const invalidParts = useMemo(() => new Set(issues.flatMap(issue => [issue.id, issue.relatedId])), [issues]);
  // PCB intersections have their own 3D overlay. Keep the hole ring for
  // independent layout errors only, retaining both warnings in the drawing.
  const invalidHoles = useMemo(() => new Set(issues.filter(issue => !issue.relatedId).map(issue => issue.id)), [issues]);
  const selected = parts.find(p => p.id === selectedId) ?? null;
  const selectedBoard = boards.find(b => b.id === selectedBoardId) ?? null;
  const selectPart = id => { if (id) setImageTab(false); setSelectedId(id); setSelectedBoardId(null); };
  const selectBoard = id => { setImageTab(false); setSelectedId(null); setSelectedBoardId(id); setActiveFace('top'); };
  const chooseMountingPanel = mountingPanel => {
    if (mountingPanel === settings.mountingPanel) return;
    setImagePanel(mountingPanel);
    setParts(list => list.map(flipWallPart));
    // Keep the PCB footprint aligned with the controls, retaining its lid standoff.
    setBoards(list => list.map(board => ({ ...board, z: board.z ? -board.z : 0 })));
    setSelectedId(selected?.face === 'top' ? selected.id : null);
    setSettings(previous => ({ ...previous, mountingPanel, showLid: true, exploded: false }));
    setActiveFace('top');
  };
  const onFace = (face, preserveSelection = false) => {
    setActiveFace(face);
    if (!preserveSelection) { setSelectedId(null); setSelectedBoardId(null); }
  };
  const notify = (text, tone = 'info') => setNotification({ text, tone });
  const stopAutoCad = id => {
    const request = activeAutoCadRequest.current.get(id);
    if (request) activeAutoCadRequest.current.set(id, { id: request.id });
  };
  const loadManualCad = async (part, load) => {
    stopAutoCad(part.id);
    const request = Symbol();
    activeManualCadRequest.current.set(part.id, request);
    const isCurrent = () => activeManualCadRequest.current.get(part.id) === request;
    setCadLoading(previous => ({...previous, [part.id]: true}));
    setCadErrors(previous => ({...previous, [part.id]: null}));
    try {
      const asset = await load();
      if (!isCurrent()) return;
      setCadEdit(n => n + 1);
      setCadAssets(previous => ({...previous, [part.id]: asset}));
      notify('CAD 로드 성공: ' + asset.label);
    } catch(error) {
      if (!isCurrent()) return;
      setCadErrors(previous => ({...previous, [part.id]: error.message}));
      notify('CAD 로드 실패: ' + error.message, 'error');
    } finally {
      if (isCurrent()) {
        activeManualCadRequest.current.delete(part.id);
        setCadLoading(previous => ({...previous, [part.id]: false}));
      }
    }
  };
  const onCatalogCad = (part, id) => loadManualCad(part, () => loadCatalogCad(part.type, id));
  const onLocalCad = (part, file) => loadManualCad(part, () => loadLocalCad(file));
  const onRemoveCad = id => {
    if (cadAssets[id]) setCadEdit(n => n + 1);
    stopAutoCad(id);
    activeManualCadRequest.current.delete(id);
    setCadAssets(previous => { const next={...previous}; delete next[id]; return next; });
    setCadLoading(previous => ({...previous, [id]: false}));
    setCadErrors(previous => ({...previous, [id]: null}));
  };
  const clearProjectCad = () => {
    activeAutoCadRequest.current.clear();
    activeManualCadRequest.current.clear();
    setCadAssets({});
    setCadLoading({});
    setCadErrors({});
  };
  const onAdjustCad = (id, patch) => {
    if (!cadAssets[id] || Object.keys(patch).every(k => cadAssets[id][k] === patch[k])) return;
    setCadEdit(n => n + 1);
    setCadAssets(previous => ({ ...previous, [id]: { ...previous[id], ...patch } }));
  };

  // Autoload only exact, third-party STEP files. If a real CAD download fails,
  // keep the component hidden rather than rendering an invented placeholder.
  useEffect(() => {
    const partIds = new Set(parts.map(part => part.id));
    for (const id of activeAutoCadRequest.current.keys()) {
      if (!partIds.has(id)) activeAutoCadRequest.current.delete(id);
    }
    for (const part of parts) {
      const variant = part.hardwareVariant ?? DEFAULT_HARDWARE[part.type];
      const id = part.type === 'potentiometer' && variant === 'alpha' ? 'alpha-rv16af-41-15r1'
        : part.type === 'footswitch' && variant === 'foot' ? 'alpha-sf17020'
        : part.type === 'audioJack' && part.jackType === 'box-amphenol' ? 'amphenol-acjs-mhom'
        : part.type === 'audioJack' && part.jackType === 'turtle-pj609ba' ? 'hooya-pj609ba' : null;
      if (activeAutoCadRequest.current.get(part.id)?.id === id) continue;
      const request = { id };
      activeAutoCadRequest.current.set(part.id, request);
      if (!id) {
        setCadLoading(previous => previous[part.id] ? { ...previous, [part.id]: false } : previous);
        continue;
      }
      setCadLoading(previous => ({ ...previous, [part.id]: true }));
      loadCatalogCad(part.type, id)
        .then(asset => {
          if (activeAutoCadRequest.current.get(part.id) !== request) return;
          setCadAssets(previous => previous[part.id] && previous[part.id].id !== id ? previous : { ...previous, [part.id]: asset });
          setCadErrors(previous => ({ ...previous, [part.id]: null }));
        })
        .catch(error => {
          if (activeAutoCadRequest.current.get(part.id) !== request) return;
          setCadErrors(previous => ({ ...previous, [part.id]: error.message }));
          setNotification({ text: '원본 CAD 다운로드 실패 (' + part.id + '): ' + error.message, tone: 'error' });
        })
        .finally(() => {
          if (activeAutoCadRequest.current.get(part.id) === request)
            setCadLoading(previous => ({ ...previous, [part.id]: false }));
        });
    }
  }, [parts]);

  const importArtwork = async (file, options, previousSource, edit = previousSource?.edit) => {
    const request = ++artworkRequest.current;
    setArtworkLoading(true);
    try {
      const next = await readArtwork(file, preset, edit ? { ...options, keepWhite: true, smoothing: edit.options.smooth } : options);
      if (request !== artworkRequest.current) return;
      setArtworkOriginal({ file, options, colors: next.colors, edit });
      setArtwork(previous => previous ? fitArtwork({
        ...next, width: previous.width, u: previous.u, v: previous.v,
        backlit: previous.backlit, flush: previous.flush, relief: previous.relief, color: previous.color,
        ...(next.colors && previous.colors && previousSource?.colors && {
          stacked: next.colors.length > 1 && previous.stacked,
          order: colorOrder({ colors: next.colors, order: previous.order }),
          depths: previous.depths && keepArtworkColors(next.colors, previousSource.colors, previous.depths, previous.relief),
          colors: keepArtworkColors(next.colors, previousSource.colors, previous.colors),
        }),
        nozzle: previous.nozzle, thinMode: previous.thinMode,
      }) : next);
      setActiveFace('top');
      if (!previousSource) setImageTab(true);
      notify(previousSource ? '이미지 설정을 적용했습니다.' : '이미지를 추가했습니다.');
    } catch (error) {
      if (request === artworkRequest.current) {
        if (previousSource) setArtworkImport(previousSource.options);
        notify(error.message, 'error');
        return error.message;
      }
    } finally {
      if (request === artworkRequest.current) setArtworkLoading(false);
    }
  };
  const addArtwork = event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) importArtwork(file, artworkImport);
  };
  const updateArtworkImport = patch => {
    const options = { ...artworkImport, ...patch };
    setArtworkImport(options);
    if (artworkOriginal) importArtwork(artworkOriginal.file, options, artworkOriginal);
  };
  const replaceArtwork = (patch, panel = imagePanel) => setArtwork(previous => previous &&
    fitArtwork({ ...previous, ...patch }), panel);
  const clearArtworkSource = () => {
    ++artworkRequest.current;
    setArtworkOriginal(null);
    setArtworkLoading(false);
  };
  const removeArtwork = () => {
    clearArtworkSource();
    setArtwork(null);
  };

  const history = useDesignHistory({
    settings, parts, boards, artworks, originals, imports, imagePanel, imageTab,
    selectedIds, selectedBoardId, activeFace, cadAssets, cadEdit,
    cadRequests: new Map(activeAutoCadRequest.current), cadLoading, cadErrors,
  }, (entry, redo) => {
    ++artworkRequest.current;
    setArtworkLoading(false);
    activeManualCadRequest.current.clear();
    activeAutoCadRequest.current.clear();
    for (const [id, request] of entry.cadRequests) {
      if (!entry.cadLoading[id]) activeAutoCadRequest.current.set(id, { id: request.id });
    }
    setCadEdit(entry.cadEdit);
    setCadAssets(entry.cadAssets);
    setCadLoading({});
    setCadErrors(entry.cadErrors);
    setSettings(entry.settings);
    setParts([...entry.parts]);
    setBoards(entry.boards);
    setArtworks(entry.artworks);
    setOriginals(entry.originals);
    setImports(entry.imports);
    setImagePanel(entry.imagePanel);
    setImageTab(entry.imageTab);
    if (entry.selectedIds.length > 1) setUnfolded(true);
    setSelectedIds(entry.selectedIds);
    setSelectedBoardId(entry.selectedBoardId);
    setActiveFace(entry.activeFace);
    notify(redo ? '다시 실행했습니다.' : '수정을 되돌렸습니다.');
  });

  // Keep edit operations entirely local; no project data goes to a server.
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 5, settings, parts, boards, artworks })); }
    catch { /* Browser may disallow local storage; JSON export still works. */ }
  }, [settings, parts, boards, artworks]);

  const cuts = useMemo(() => parts.map(({ face, u, v, hole }) => ({ face, u, v, hole })), [parts]);
  const caseKey = JSON.stringify({
    enclosure: settings.enclosure, dimensions: [preset.w, preset.l, preset.h, preset.radius], closure: settings.closure,
    wall: settings.wall, lidThickness: settings.lidThickness, mountingPanel: settings.mountingPanel,
    magnetDiameter: settings.magnetDiameter, magnetDepth: settings.magnetDepth,
    magnetTolerance: settings.magnetTolerance, parts: cuts,
  });
  const captions = useMemo(() => parts.filter(p => p.face === 'top' && p.type === 'potentiometer' && p.caption?.text)
    .map(captionArtwork).filter(Boolean), [parts]);
  const casePreview = useMeshPreview('case', caseKey, { preset, settings, parts: cuts });
  const graphics = {
    top: usePanelGraphic('top', artworks.top, captions, caseKey, preset, settings, cuts),
    lid: usePanelGraphic('lid', artworks.lid, captions, caseKey, preset, settings, cuts),
  };
  const mainGraphic = graphics[settings.mountingPanel];
  const { artwork, artworkPreview, fillIndex, repaired } = graphics[imagePanel];
  const imageOrder = artwork ? colorOrder(artwork) : [];
  const bands = artwork?.stacked ? stackPlan(artwork, artworkPreview
    ? artworkPreview.layers.map(l => l.colorIndex) : imageOrder) : [];
  const moveColor = (position, delta) => {
    const order = [...imageOrder];
    const target = position + delta;
    [order[position], order[target]] = [order[target], order[position]];
    replaceArtwork({ order });
  };
  const currentCase = casePreview?.mountingPanel === settings.mountingPanel ? casePreview : null;
  const overlapKey = useMemo(() => pcbIssues.length || hardwareIssues.some(issue => issue.relatedId)
    ? { pcbIssues, hardwareIssues } : null, [pcbIssues, hardwareIssues]);
  const collisionPreview = useMeshPreview('pcb', overlapKey, () => ({
    preset, settings, parts: cuts, boards, checkCase: pcbIssues.some(issue => !issue.relatedId),
    obstacles: pcbObstacles(parts, preset, settings, cadAssets, hardwareIssues),
  }));
  const computing = casePreview?.key !== caseKey || graphics.top.computing || graphics.lid.computing ||
    (overlapKey !== null && collisionPreview?.key !== overlapKey);
  const model = {
    pcbOverlap: collisionPreview?.key === overlapKey ? collisionPreview?.vertices : null,
    shell: graphics.top.artworkPreview?.panel ?? currentCase?.shell,
    lid: graphics.lid.artworkPreview?.panel ?? currentCase?.lid,
    graphics,
    error: (casePreview?.key === caseKey && casePreview.error) || graphics.top.error || graphics.lid.error ||
      (collisionPreview?.key === overlapKey && collisionPreview?.error),
  };

  const updatePart = (id, patch) => {
    if (patch.face) setActiveFace(patch.face);
    setParts(list => {
      const next = list.map(p => p.id === id ? { ...p, ...patch } : p);
      return 'u' in patch || 'v' in patch || 'face' in patch ? mirrorJack(next, id) : next;
    });
  };
  const updateBoard = (id, patch) => setBoards(list => list.map(b => b.id === id ? { ...b, ...patch } : b));
  const dragBoard = (id, patch) => {
    if (patch.bottomY !== undefined) return updateBoard(id, patch);
    setBoards(list => list.map(b => b.id === id ? movePCB(b, patch.x ?? b.x, patch.z ?? b.z, preset, settings) : b));
  };
  const addBoard = () => {
    if (boards.length >= 10) { notify('PCB는 최대 10장까지 추가할 수 있습니다.', 'error'); return; }
    const next = makePCB(preset, settings, boards.length, idGen());
    setBoards(list => [...list, next]);
    selectBoard(next.id);
    setSettings(s => ({ ...s, xray: true }));
    notify('PCB를 추가했습니다. 2D 도면에서 배치하세요.');
  };
  const removeBoard = id => {
    setBoards(list => list.filter(b => b.id !== id));
    setSelectedBoardId(null);
    notify('PCB를 삭제했습니다.');
  };
  const setKnobPreset = result => {
    if (result.needsAdjustment) return;
    const nextParts = new Map(result.parts.map(part => [part.id, part]));
    for (const part of parts) {
      const next = nextParts.get(part.id);
      if (!next || next.hardwareVariant !== part.hardwareVariant) onRemoveCad(part.id);
    }
    setParts(result.parts);
    setImageTab(false);
    setSelectedId(result.parts.find(p => p.type === 'potentiometer' && p.face === 'top')?.id ?? null);
    setSelectedBoardId(null);
    setActiveFace('top');
    if (result.errors?.length) {
      notify('원본 좌표를 적용했습니다. 표시된 간섭을 조정하세요.', 'error');
    } else if (result.automaticVariant) {
      notify(`${result.count}노브를 ${HARDWARE_PRESETS.potentiometer[result.automaticVariant].label}로 배치했습니다.`);
    } else {
      notify(result.count + '노브 프리셋을 적용했습니다.');
    }
  };
  const addPart = (type) => {
    const meta = COMPONENTS[type];
    const seed = newPartDefaults(idGen(), type, activeFace, settings.enclosure);
    const oriented = settings.mountingPanel === 'lid' && ['left', 'right'].includes(activeFace)
      ? flipWallPart(seed) : seed;
    const newPart = findOpenSpot(oriented, parts, settings, makeHardwarePlacementCheck(parts, boards, preset, settings, cadAssets, () => false));
    if (!newPart) { notify('이 면에 부품을 추가할 여유 공간이 없습니다.', 'error'); return; }
    setParts(list => [...list, newPart]);
    selectPart(newPart.id);
    notify(`${meta.label} 추가됨 · ${faceLabel(activeFace, settings)}`);
  };
  const deletePart = (id) => {
    onRemoveCad(id);
    setParts(list => list.filter(p => p.id !== id).map(p => p.mirrorId === id ? { ...p, mirrorId: undefined } : p));
    setSelectedId(null);
    notify('부품이 삭제되었습니다.');
  };
  const deleteGroup = () => {
    selectedIds.forEach(onRemoveCad);
    setParts(list => list.filter(p => !selectedIds.includes(p.id))
      .map(p => selectedIds.includes(p.mirrorId) ? { ...p, mirrorId: undefined } : p));
    selectGroup([]);
    notify(`부품 ${selectedIds.length}개를 삭제했습니다.`);
  };
  const duplicatePart = (id) => {
    const original = parts.find(p => p.id === id);
    if (!original) return;
    const dup = findOpenSpot({ ...original, mirrorId: undefined, id: idGen(), u: original.u + clearanceDiameter(original), v: original.v + 10 }, parts, settings,
      makeHardwarePlacementCheck(parts, boards, preset, settings, cadAssets, () => false));
    if (!dup) { notify('이 면에 부품을 복제할 여유 공간이 없습니다.', 'error'); return; }
    setParts(list => [...list, dup]);
    selectPart(dup.id);
    notify('부품을 복제했습니다.');
  };
  const autoSpace = (screenAxis) => {
    let axis = screenAxis;
    const selection = selectedIds.length > 1 ? selectedIds : null;
    const face = selection ? selected.face : activeFace;
    if (selection && parts.some(p => selection.includes(p.id) && p.face !== face)) {
      notify('균등 배치는 같은 면의 부품끼리만 가능합니다.', 'error');
      return;
    }
    const fitsHardware = makeHardwarePlacementCheck(parts, boards, preset, settings, cadAssets,
      p => p.face === face && (!selection || selection.includes(p.id)));
    if (unfolded && ['left','right'].includes(face)) axis = axis === 'u' ? 'v' : 'u';
    const result = distribute(parts, face, axis, settings, fitsHardware, selection);
    if (result.error) { notify(result.error, 'error'); return; }
    const movedIds = result.parts.filter(p => p.face === face && (!selection || selection.includes(p.id))).map(p => p.id);
    setParts(syncMovedJacks(result.parts, movedIds));
    notify(`${faceLabel(face, settings)} · ${screenAxis === 'u' ? '가로' : '세로'} 균등 간격 ${mm(result.gap)}`);
  };
  const projectJson = () => JSON.stringify({ format: 'pedalform-enclosure', version: 5, settings, parts, boards, artworks }, null, 2);
  const saveJson = () => {
    downloadBlob(new Blob([projectJson()], { type: 'application/json;charset=utf-8' }), `pedalform_${settings.enclosure}_layout.json`);
    notify('프로젝트 JSON을 다운로드했습니다.');
  };
  const loadJson = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const json = sanitizeProject(JSON.parse(await file.text()));
      clearArtworkSource();
      clearProjectCad();
      setImagePanel(json.settings.mountingPanel);
      setArtworks(json.artworks);
      setOriginals(emptyArt);
      setImports(importDefaults(json.artworks));
      setImageTab(false);
      setSettings(json.settings); setParts(json.parts); setBoards(json.boards); setActiveFace('top'); setSelectedId(null); setSelectedBoardId(null);
      notify('프로젝트를 불러왔습니다.');
    } catch {
      notify('프로젝트 파일을 읽지 못했습니다. JSON 형식을 확인하세요.', 'error');
    }
    event.target.value = '';
  };
  const reset = () => {
    if (!window.confirm('현재 프로젝트를 초기화할까요? 로컬 저장 내용도 덮어써집니다.')) return;
    clearProjectCad();
    setSettings({ ...DEFAULT_SETTINGS });
    setParts(DEFAULT_PARTS.map(p => ({ ...p })));
    setBoards([]); setSelectedBoardId(null);
    clearArtworkSource();
    setImagePanel(DEFAULT_SETTINGS.mountingPanel);
    setOriginals(emptyArt);
    setArtworks(emptyArt);
    setImports(importDefaults(emptyArt));
    setImageTab(false); setActiveFace('top'); setSelectedId('foot-1');
    notify('기본 설계를 복원했습니다.');
  };
  const exportAll = () => {
    setBusy(true);
    notify('STL 파일을 생성하고 있습니다.');
    // Allow the pending/loading state to paint before the expensive CSG work.
    window.setTimeout(async () => {
      let shell = null; let lid = null;
      try {
        shell = await buildShell(preset, settings, parts);
        lid = await buildLid(preset, settings, parts);
        modelToSTL(shell, lid, settings.closure, `pedalform_${settings.enclosure}`, preset.h, settings.lidThickness);
        notify('본체·하판' + (settings.closure === 'screw' ? '·나사 4개' : '') + ' STL을 ZIP으로 다운로드했습니다.', 'success');
      } catch (e) {
        notify(`STL 내보내기 오류: ${e.message}`, 'error');
      } finally {
        shell?.geometry.dispose(); lid?.geometry.dispose(); setBusy(false);
      }
    }, 50);
  };
  const exportBambu = () => {
    setBusy(true);
    window.setTimeout(async () => {
      let shell = null, lid = null, relief = [];
      try {
        shell = await buildShell(preset, settings, parts);
        lid = await buildLid(preset, settings, parts);
        for (const { imagePanel: panel, decoration, artwork } of Object.values(graphics)) {
          if (!decoration) continue;
          const graphic = await buildArtwork(preset, parts, decoration, { settings, imagePanel: panel });
          if (graphic.panelMesh) {
            if (panel === 'lid') { lid.geometry.dispose(); lid = graphic.panelMesh; }
            else { shell.geometry.dispose(); shell = graphic.panelMesh; }
          }
          if (graphic.clipped) throw new Error('이미지 또는 글자가 모두 잘렸습니다. 위치와 크기를 확인하세요.');
          relief.push(...graphic.layers.map(({ mesh, colorIndex, captionColor }) => ({ mesh, panel,
            colorIndex: captionColor || artwork?.layers ? colorIndex : undefined, color: captionColor ?? artwork.colors?.[colorIndex] ?? artwork.color })));
        }
        if (relief.filter(layer => layer.colorIndex < 0).length < captions.length)
          throw new Error('잘려서 사라진 노브 글자가 있습니다. 위치와 크기를 확인하세요.');
        export3MF(shell, lid, 'pedalform_' + settings.enclosure, relief, null, settings.mountingPanel);
        notify(relief.length ? '3MF를 다운로드했습니다. Bambu Studio에서 각 이미지·글자 파트의 필라멘트를 지정할 수 있습니다.' :
          artwork ? '3MF를 다운로드했습니다. 노즐 기준보다 가는 이미지 전체를 제외했습니다.' :
            'Bambu Studio용 3MF를 다운로드했습니다.', 'success');
      } catch (error) {
        notify('3MF 오류: ' + error.message, 'error');
      } finally {
        shell?.geometry.dispose(); lid?.geometry.dispose();
        relief.forEach(({ mesh }) => mesh.geometry.dispose());
        setBusy(false);
      }
    }, 50);
  };
  const currentParts = parts.filter(p => p.face === activeFace);
  useEffect(() => {
    const onKey = e => {
      if (unfolded && !imageTab && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' &&
          !e.target.closest?.('input,textarea,select,[contenteditable=true]') &&
          (e.target.closest?.('#drawing') || document.querySelector('.net-viewport:hover'))) {
        e.preventDefault();
        selectGroup(parts.map(p => p.id));
        return;
      }
      if (imageTab || e.target instanceof HTMLSelectElement || (!selectedId && !selectedBoardId) || e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target?.isContentEditable) return;
      if (e.key === 'Escape') { selectGroup([]); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (selectedBoardId) removeBoard(selectedBoardId);
        else if (selectedIds.length > 1) deleteGroup();
        else deletePart(selectedId);
        return;
      }
      const direction = { ArrowUp:[0,-1], ArrowDown:[0,1], ArrowLeft:[-1,0], ArrowRight:[1,0] }[e.key];
      if (!direction) return;
      e.preventDefault();
      const delta = e.shiftKey ? 5 : 0.5;
      const [du, dv] = direction.map(axis => axis * delta);
      if (selectedBoardId) {
        const board = boards.find(b => b.id === selectedBoardId);
        if (!board) return;
        dragBoard(board.id, { x: board.x + du, z: board.z + (settings.mountingPanel === 'lid' ? -dv : dv) });
        return;
      }
      if (selectedIds.length > 1) return moveGroup(parts, selectedIds, du, dv);
      const part = parts.find(p => p.id === selectedId);
      if (!part) return;
      const [u,v] = unfolded ? netDelta(netMatrix(part.face, getPreset(settings), settings.mountingPanel), du, dv) : [du,dv];
      const moved = moveWithSnap(part, part.u + u, part.v + v, parts, settings, true);
      updatePart(selectedId, { u:moved.u, v:moved.v });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [unfolded, imageTab, selectedIds, selectedBoardId, settings, parts, boards]);

  return <div className="app-shell">
    <header id="design-tools" className="topbar">
      <div className="topbar-main">
      <div className="brand"><div className="brand-logo"><Box size={21} strokeWidth={2.2} /></div><div className="brand-word">PEDAL<span>FORM</span><small>ENCLOSURE STUDIO</small></div></div>
      <h1 className="project-title">{settings.enclosure === 'custom' ? '사용자 지정' : settings.enclosure} <span>{preset.w} × {preset.l} × {round1(preset.h + settings.lidThickness)} mm</span></h1>
      <div className="header-actions">
        <input type="file" ref={fileRef} accept=".json,application/json" onChange={loadJson} hidden />
        <button className="top-btn subtle history-btn" aria-label="되돌리기" title="되돌리기 (⌘/Ctrl + Z)"
          disabled={!history.canUndo} onClick={history.undo}><Undo2 size={17} /></button>
        <button className="top-btn subtle history-btn" aria-label="다시 실행" title="다시 실행 (⌘/Ctrl + Shift + Z)"
          disabled={!history.canRedo} onClick={history.redo}><Redo2 size={17} /></button>
        <button className="top-btn subtle" onClick={reset} title="초기화"><RotateCcw size={16} /> <span>초기화</span></button>
        <button className="top-btn subtle" onClick={() => fileRef.current?.click()} title="프로젝트 불러오기"><Upload size={16} /> <span>불러오기</span></button>
        <button className="top-btn subtle" onClick={saveJson} title="프로젝트 저장"><Save size={16} /> <span>설계 저장</span></button>
        <button aria-label="3MF 다운로드" className="top-btn export-color" disabled={busy || cadPending || artworkLoading} onClick={exportBambu} title="이미지와 글자 포함 · 3MF 다운로드"><FileDown size={16}/> 3MF</button>
        <button aria-label="STL 다운로드" className="top-btn export-shell" disabled={busy || cadPending} onClick={exportAll} title="케이스만 · STL ZIP 다운로드">
          <Download size={17} /> {busy ? '생성 중...' : 'STL'}
        </button>
      </div>
      </div>
      <TopMenu onImage={() => openInspector(true)} settings={settings} setSettings={setSettings} face={activeFace} parts={parts} onAdd={addPart}
        boards={boards} cadAssets={cadAssets} selectedBoardId={selectedBoardId} onSelectBoard={selectBoard}
        onAddBoard={addBoard} onRemoveBoard={removeBoard} onPreset={setKnobPreset} />
    </header>

    <nav className="workspace-links" aria-label="작업 영역 바로가기">
      <a href="#design-tools">도구</a>
      <a href="#drawing">2D 도면</a>
      <a href="#preview">3D 보기</a>
      <button onClick={() => openInspector(true)}>이미지</button>
      <button onClick={() => openInspector(false)}>속성</button>
    </nav>
    <div className="app-layout">
      <main className="workbench">
        <div className="design-summary">
          <span>부품 <b>{parts.length}</b> · PCB <b>{boards.length}</b></span>
          <div role="status" className={issues.length || unchecked.length || cadPending ? 'check-warn' : 'check-ok'}>
            {issues.length ? <button className="issue-toggle" aria-expanded={showIssues} aria-controls="layout-warnings"
              onClick={() => setShowIssues(open => !open)}>
              <AlertTriangle size={15}/>배치 경고 {issues.length}건 · {issues[0].error}
              <ChevronDown size={15}/>
            </button> :
              cadPending ? 'CAD 로딩 중 · 간섭 검사 대기' :
              unchecked.length ? <span title={unchecked.map(p => COMPONENTS[p.type].label).join(', ')}>내부 3D 미검사 {unchecked.length}개 · 깊이 입력 또는 CAD 연결 필요</span> :
              <><CircleCheck size={15} />배치 검증 통과</>}
          </div>
        </div>
        {issues.length > 0 && <section id="layout-warnings" className="layout-warnings" hidden={!showIssues}>
          <NumberField label="벽 여유" value={settings.edgeClearance} min={0} max={10}
            onCommit={edgeClearance => setSettings(s => ({ ...s, edgeClearance }))}/>
          <p>벽 여유는 부품 간섭 영역의 끝부터 면 경계까지의 거리입니다. 0 mm로 설정해도 3D 충돌 검사는 유지됩니다. 경고가 있어도 현재 배치 그대로 내보낼 수 있습니다.</p>
          {issues.map(({ id, error }, index) => {
            const part = parts.find(p => p.id === id);
            const board = boards.find(b => b.id === id);
            const target = part ? `${faceLabel(part.face, settings)} · ${componentCode(part)} (${part.u}, ${part.v})` : board?.name;
            return target ? <button key={index} onClick={() => {
              if (part) { selectPart(id); onFace(part.face, true); }
              else selectBoard(id);
            }}><b>{target}</b> {error}</button> : <p key={index}>{error}</p>;
          })}
        </section>}
        <div className="design-panels">
          <section id="drawing" className="drawing-panel">
            <div className="panel-top">
              <h2><BoxSelect size={17} />2D 도면</h2>
              <div className="editor-tools"><button aria-pressed={unfolded} className={unfolded ? 'active' : ''} onClick={() => { setUnfolded(v => !v); if (selectedIds.length > 1) selectGroup([]); }}>전개도</button></div>
              <div className="editor-tools" role="group" aria-label="가공할 판">
              <button className={settings.mountingPanel === 'top' ? 'active' : ''}
                aria-pressed={settings.mountingPanel === 'top'} onClick={() => chooseMountingPanel('top')}>상판 가공</button>
              <button className={settings.mountingPanel === 'lid' ? 'active' : ''}
                aria-pressed={settings.mountingPanel === 'lid'} onClick={() => chooseMountingPanel('lid')}>하판 가공</button>
            </div>
            </div>
            <div className="face-tabs">
              {FACES.map(f => <button key={f.id} onClick={() => onFace(f.id)} className={activeFace === f.id ? 'active' : ''}><span>{f.number}</span>{faceLabel(f.id, settings)}<b className={issues.some(i => parts.some(p => p.id === i.id && p.face === f.id)) ? 'has-issue' : ''}>{parts.filter(p => p.face === f.id).length}</b></button>)}
            </div>
            <div className="editor-tools"><button onClick={() => autoSpace('u')} title="간섭 영역 기준 가로 균등 배치"><MoveHorizontal size={16} />{selectedIds.length > 1 ? '선택 가로 균등' : '가로 균등'}</button><button onClick={() => autoSpace('v')} title="간섭 영역 기준 세로 균등 배치"><MoveVertical size={16} />{selectedIds.length > 1 ? '선택 세로 균등' : '세로 균등'}</button>
              <button className={`guides-toggle ${settings.showDimensions ? 'active' : ''}`} onClick={() => setSettings(s => ({ ...s, showDimensions: !s.showDimensions }))} title="거리 가이드 표시 전환">{settings.showDimensions ? <Eye size={16} /> : <EyeOff size={16} />} 거리 가이드</button>
            </div>
            <Drawing selectedIds={selectedIds} selectGroup={selectGroup} moveGroup={moveGroup} unfolded={unfolded} onFace={onFace} settings={settings} parts={parts} face={activeFace} selectedId={selectedId} onSelect={selectPart} onMove={updatePart} showGuides={settings.showDimensions} boards={boards} selectedBoardId={selectedBoardId} onBoardSelect={selectBoard} onBoardMove={dragBoard} graphics={graphics} editing={imageTab && imagePanel} onArtworkSelect={panel => { setImagePanel(panel); setImageTab(true); }} onArtworkChange={replaceArtwork} overlaps={overlaps} invalidParts={invalidParts} />
            <div className="panel-footnote"><span>{faceLabel(activeFace, settings)} / {currentParts.length}개 부품</span><span className="mono">{faceSize(settings, activeFace).width.toFixed(1)} × {faceSize(settings, activeFace).height.toFixed(1)} mm</span></div>
          </section>
          <section id="preview" className="model-panel">
            <div className="panel-top"><h2><Box size={17} />3D 미리보기</h2>
            <div className="model-toolbar"><button aria-pressed={settings.showLid} onClick={() => setSettings(s => ({ ...s, showLid: !s.showLid }))} className={settings.showLid ? 'active' : ''}>{settings.showLid ? <Eye size={15} /> : <EyeOff size={15} />} 하판</button><button aria-pressed={settings.exploded} disabled={!settings.showLid} onClick={() => setSettings(s => ({ ...s, exploded: !s.exploded }))} className={settings.exploded ? 'active' : ''}><Layers3 size={15} /> 분해도</button><button aria-pressed={settings.xray} onClick={() => setSettings(s => ({ ...s, xray: !s.xray }))} className={settings.xray ? 'active' : ''}><Eye size={15} /> 내부 보기</button></div></div>
            <ModelPreview model={model} computing={computing} settings={settings} preset={preset} parts={parts} selectedId={selectedId} onSelect={selectPart} onFace={onFace} boards={boards} selectedBoardId={selectedBoardId} onBoardSelect={selectBoard} cadAssets={cadAssets} showArtworkWarning={showThickenWarning} overlaps={overlaps} invalidParts={invalidHoles} />

          </section>
        </div>
        {mainGraphic.artworkPreview && mainGraphic.artworkPreview.layers.filter(layer => layer.captionColor).length < captions.length &&
          <p className="artwork-width-warning" role="status">노브 글자가 잘려서 사라졌습니다. 위치와 크기를 확인하세요.</p>}
        {notification && <div className={`toast ${notification.tone}`} role="status"><span>{notification.tone === 'error' ? <AlertTriangle size={17}/> : <CircleCheck size={17}/>}</span>{notification.text}<button onClick={() => setNotification(null)} aria-label="알림 닫기"><X size={15}/></button></div>}
      </main>
      <aside id="part-inspector" ref={inspectorRef} className="inspector">
        <div className="inspector-tabs" role="tablist" aria-label="설계 속성"
          onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            openInspector(event.key === 'Home' ? false : event.key === 'End' ? true : !imageTab);
          }}>
          <button role="tab" id="part-tab" aria-selected={!imageTab} aria-controls="part-properties"
            tabIndex={imageTab ? -1 : 0} onClick={() => setImageTab(false)}>
            <Ruler size={15} />{selectedBoard ? 'PCB 속성' : '부품 속성'}
          </button>
          <button role="tab" id="image-tab" aria-selected={imageTab} aria-controls="artwork"
            tabIndex={imageTab ? 0 : -1} onClick={() => setImageTab(true)}>
            <ImagePlus size={15} />이미지
          </button>
        </div>
        <section role="tabpanel" id="part-properties" aria-labelledby="part-tab" hidden={imageTab}>
      {selectedIds.length > 1 ? <div className="inspector-body">
        <div className="inspector-section"><h4><BoxSelect size={16}/>부품 {selectedIds.length}개 선택</h4>
          <p className="micro-help">드래그 또는 방향키로 함께 이동합니다. Shift + 클릭으로 선택을 바꿀 수 있습니다.</p>
          {parts.filter(p => selectedIds.includes(p.id)).map(p =>
            <button className="net-item" key={p.id} onClick={() => { selectPart(p.id); onFace(p.face, true); }}>
              {faceLabel(p.face, settings)} · {COMPONENTS[p.type].label} ({p.u}, {p.v})</button>)}
          <div className="inspect-actions"><button onClick={() => selectGroup([])}>선택 해제</button>
            <button className="delete" onClick={deleteGroup}><Trash2 size={15}/>선택 삭제</button></div>
        </div>
      </div> : selectedBoard ? <PCBInspector checkStatus={checkStatus} board={selectedBoard} pcbIssues={issues} settings={settings} preset={preset} onUpdate={updateBoard} onDelete={removeBoard} issueCount={issues.length} /> :
        <Inspector onPair={(id, other) => setParts(list => linkJacks(list, id, other))} checkStatus={checkStatus} selected={selected} parts={parts} settings={settings} onUpdate={updatePart} onDuplicate={duplicatePart} onDelete={deletePart} issues={issues} cadAssets={cadAssets} onCatalogCad={onCatalogCad} onLocalCad={onLocalCad} onRemoveCad={onRemoveCad} onAdjustCad={onAdjustCad} cadLoading={cadLoading} cadErrors={cadErrors} />}
        </section>
        <section id="artwork" role="tabpanel" aria-labelledby="image-tab" hidden={!imageTab} className="artwork-controls">
          <div className="editor-tools panel-images" role="group" aria-label="이미지 대상 판">
            {['top','lid'].map(panel => <button key={panel} disabled={artworkLoading} aria-pressed={imagePanel === panel}
              className={imagePanel === panel ? 'active' : ''} onClick={() => setImagePanel(panel)}>
              {panelName(panel)} 이미지 {artworks[panel] && <Check size={13}/>}
            </button>)}
          </div>
          <div className="artwork-heading">
            <strong><ImagePlus size={16} /> {panelName(imagePanel)} 이미지</strong>
            {artwork && <button type="button" onClick={removeArtwork}><Trash2 size={15} /> 이미지 삭제</button>}
          </div>
            <div className="editor-tools image-import" role="group" aria-label="이미지 가져오기">
              <input type="file" ref={artworkInput} accept=".png,.jpg,.jpeg,.webp,.svg" aria-label="가공 이미지 파일" onChange={addArtwork} hidden />
              <button type="button" disabled={artworkLoading} onClick={() => artworkInput.current?.click()}>{artwork ? '이미지 교체' : '이미지 추가'}</button>
              <label>색상 <select aria-label="이미지 색상 모드" value={artworkImport.colorLimit} disabled={artworkLoading}
                onChange={event => updateArtworkImport({ colorLimit: Number(event.target.value) })}>
                <option value={4}>최대 4색</option><option value={1}>단색</option>
              </select></label>
              <details className="image-advanced"><summary>추출 옵션</summary><label>해상도 <select aria-label="이미지 해상도" title="윤곽을 추출할 이미지의 긴 변" value={artworkImport.resolution} disabled={artworkLoading}
                onChange={event => updateArtworkImport({ resolution: Number(event.target.value) })}>
                {ARTWORK_RESOLUTIONS.map(resolution => <option key={resolution} value={resolution}>최대 {resolution} px</option>)}
              </select></label>
              <label>색 추출 <select aria-label="색 추출 알고리즘" value={artworkImport.paletteMethod} disabled={artworkLoading || artworkImport.colorLimit === 1}
                onChange={event => updateArtworkImport({ paletteMethod: event.target.value })}>
                <option value="dominant">대표색 우선</option>
                <option value="medianCut">미디언 컷</option>
                <option value="kMeans">K-평균</option>
              </select></label>
              {artworkImport.colorLimit > 1 && !artworkOriginal?.edit && <label><input type="checkbox" checked={!!artworkImport.keepWhite} disabled={artworkLoading}
                onChange={e => updateArtworkImport({ keepWhite: e.target.checked })} />흰색 배경도 색상으로 포함</label>}
              </details>
              {artworkLoading && <span className="tool-label" role="status">이미지 처리 중</span>}
            </div>
          {!artwork && <p>PNG, JPG, WebP, SVG · 최대 10 MB</p>}
          {artwork && <>
          {artwork.layers && <div className="repair-image">
            <label className="artwork-select">내부 빈틈 채우기
              <select value={fillIndex ?? ''} onChange={e => replaceArtwork({
                fillIndex: e.target.value === '' ? undefined : Number(e.target.value),
              })}>
                <option value="">원래 투명 영역 유지</option>
                {artwork.colors.map((color, i) => <option key={i} value={i}>색상 {i + 1} · {color.toUpperCase()}</option>)}
              </select>
            </label>
            {Number.isInteger(fillIndex) && <p role="status">{repaired ?
              `내부 빈틈 ${repaired.pixels.toLocaleString()}픽셀을 채웠습니다. 의도한 투명 영역도 확인하세요.` : '외곽과 분리된 빈틈이 없습니다.'}</p>}
          </div>}
          <CutoutEditor key={imagePanel} artwork={artwork} original={artworkOriginal} busy={artworkLoading}
            apply={(file, edit) => importArtwork(file, artworkImport, artworkOriginal ?? { options: artworkImport, colors: artwork.colors }, edit)} />
          <ImageViewer key={imagePanel} artwork={artwork} preview={artworkPreview} preset={preset} />
          <div className="artwork-fields">
            <NumberField label="이미지 너비" value={round1(artwork.width)} min={0.1} max={Infinity} onCommit={width => replaceArtwork({ width })} />
            <NumberField label="이미지 중심 X" value={round1(artwork.u)} min={-Infinity} max={Infinity} onCommit={u => replaceArtwork({ u })} />
            <NumberField label="이미지 중심 Z" value={round1(artwork.v)} min={-Infinity} max={Infinity} onCommit={v => replaceArtwork({ v })} />
            <label className="artwork-select">표면 처리
              <select value={artwork.backlit ? 'backlit' : artwork.stacked ? 'stack' : artwork.flush ? 'flush' : 'raised'}
                onChange={e => replaceArtwork({ stacked: e.target.value === 'stack', backlit: e.target.value === 'backlit', flush: ['flush', 'backlit'].includes(e.target.value) })}>
                <option value="raised">양각</option>
                <option value="flush">매립</option>
                <option value="backlit">투명 필라멘트 · LED 투과</option>
                {artwork.colors?.length > 1 && <option value="stack">색상별 적층</option>}
              </select>
            </label>
            {artwork.backlit && <p>그림 전체가 판 안쪽까지 이어집니다. 3MF를 열고 각 이미지 파트에 투명 필라멘트를 지정하세요. 벽이나 기판이 빛을 가리지 않도록 LED 위치를 확인하세요.</p>}
            <label className="artwork-select">노즐 지름 <select value={artwork.nozzle} onChange={event => replaceArtwork({ nozzle: Number(event.target.value) })}>
              {ARTWORK_NOZZLES.map(diameter => <option key={diameter} value={diameter}>{diameter} mm</option>)}
            </select></label>
            <label className="artwork-select">가는 선 처리 <select value={artwork.thinMode} onChange={event => replaceArtwork({ thinMode: event.target.value })}>
              <option value="warn">빨간색 표시</option>
              <option value="hide">미리보기와 3MF에서 제외</option>
              <option value="thicken">선택한 노즐에 맞게 굵게</option>
            </select></label>
            {artwork.stacked && <div className="stack-help">
              <b>아래에서 위로 · {bands.at(-1)?.end ?? 0}층</b>
              <p>첫 색이 위 색의 밑면까지 채웁니다. 배경색을 목록 첫 번째에 두고 글자색을 마지막에 두세요. 이미지가 위를 향하도록 출력하세요. 노브 글자는 별도 설정입니다.</p>
            </div>}
            {(artwork.stacked ? imageOrder : imageOrder.map((_, i) => i)).map((index, position) => {
              const color = artwork.colors?.[index] ?? artwork.color;
              const band = bands.find(b => b.colorIndex === index);
              const max = artwork.flush ? maxInlay({ ...settings, mountingPanel: imagePanel }) : 2;
              const depths = (artwork.colors ?? [color]).map((_, i) => artwork.depths?.[i] ?? artwork.relief);
              const depth = artwork.stacked ? Math.round(depths[index] * 5) / 5 : Math.min(max, depths[index]);
              const changeDepth = next => replaceArtwork(artwork.colors
                ? { depths: depths.map((d, i) => i === index ? next : d) } : { relief: next });
              return <div className="color-depth" key={index}>
                {artwork.stacked && <div className="band-title">
                  <strong>{band ? `${band.start === 0 ? '배경 · ' : ''}${band.start + 1}–${band.end}층` : '출력 영역 없음'}</strong>
                  <button disabled={!position} onClick={() => moveColor(position, -1)} aria-label={`색상 ${index + 1} 먼저 쌓기`}>↑ 먼저</button>
                  <button disabled={position === imageOrder.length - 1} onClick={() => moveColor(position, 1)} aria-label={`색상 ${index + 1} 나중에 쌓기`}>↓ 나중</button>
                </div>}
                <FilamentColor label={artwork.colors ? `이미지 색상 ${index + 1}` : '이미지 색상'}
                  value={color} onChange={next => replaceArtwork(artwork.colors
                    ? { colors: artwork.colors.map((current, i) => i === index ? next : current) }
                    : { color: next })} />
                {artwork.backlit ? <div className="band-height">투과 두께<b>{imagePanel === 'lid' ? settings.lidThickness : settings.wall} mm</b></div> :
                <div className="depth-inputs">
                  {artwork.stacked ? <div className="band-height">색상 두께<b>{depth.toFixed(1)} mm</b></div> :
                  <NumberField label={artwork.flush ? '매립 깊이' : '양각 높이'} value={depth}
                    min={0.2} max={max} onCommit={changeDepth} />}
                  <label className="artwork-select">층수 (0.2 mm)
                    <select aria-label={`색상 ${index + 1} 층수`} value={depth} onChange={e => changeDepth(Number(e.target.value))}>
                      {!Number.isInteger(depth * 5) && <option value={depth}>직접 지정</option>}
                      {Array.from({ length: Math.floor(max * 5) }, (_, i) =>
                        <option key={i} value={(i + 1) / 5}>{i + 1}층</option>)}
                    </select>
                  </label>
                </div>}
              </div>;
            })}
          </div>
          {artwork.colors?.length > 1 && <PurgeEstimate artwork={artwork} preview={artworkPreview} />}
          <p>위쪽 핸들로 이동하고 오른쪽 아래에서 크기를 조절하세요. 이미지와 글자는 3MF에만 포함됩니다.</p>
          {!artworkOriginal && <p>저장된 이미지의 색상 모드, 추출 알고리즘, 해상도를 바꾸려면 원본 파일을 다시 올려 주세요.</p>}
          <p>판 밖으로 넘친 부분은 자동으로 잘립니다. <button type="button" className="artwork-center" onClick={() => replaceArtwork({ u: 0, v: 0 })}>가운데 정렬</button></p>
          {(artworkPreview?.clipped || artworkPreview?.imageClipped) && <p role="status">가공할 판에 남은 이미지가 없습니다. 위치나 너비를 바꿔 주세요.</p>}
          {artworkPreview?.removed && <p role="status">선택한 노즐 기준으로 가는 영역을 미리보기와 3MF에서 제외합니다.</p>}
          {artworkPreview?.thickened && <p role="status">가는 영역을 굵게 보정했습니다. 3MF에도 적용됩니다.</p>}
          {artworkPreview?.hasThin && <p className="artwork-width-warning" role="status">{artwork.thinMode === 'thicken' ?
            '2D의 빨간색은 보정 후에도 노즐 기준보다 가는 영역입니다.' :
            '빨간색은 선택한 노즐로 출력이 어려운 영역입니다.'}</p>}
          {artworkPreview?.hasThin && artwork.thinMode === 'thicken' && <label className="artwork-warning-toggle">
            <input type="checkbox" checked={showThickenWarning} onChange={event => setShowThickenWarning(event.target.checked)} />
            3D에도 가는 영역 표시
          </label>}
          </>}
        </section>
      </aside>
    </div>
  </div>;
}
