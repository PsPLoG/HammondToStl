import { Html } from '@react-three/drei';
import { randomComponents, tallest } from './pcbComponents.js';
import React, { useMemo, useEffect } from 'react';
import * as THREE from 'three';

// Tile one copper land across the two broad faces, keeping the grid centered.
function PerfBoard({ board, selected }) {
  const map = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = selected ? '#319780' : '#166454';
    ctx.fillRect(0, 0, 64, 64);
    for (const [radius, color] of [[23, '#e9b65e'], [12, '#132326']]) {
      ctx.beginPath();
      ctx.arc(32, 32, radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(board.width / 2.54, board.length / 2.54);
    texture.offset.set((1-texture.repeat.x)/2, (1-texture.repeat.y)/2);
    return texture;
  }, [board.width, board.length, selected]);
  useEffect(() => () => map.dispose(), [map]);
  return [0,1,2,3,4,5].map(i => i === 2 || i === 3
    ? <meshStandardMaterial key={i} attach={`material-${i}`} map={map} />
    : <meshStandardMaterial key={i} attach={`material-${i}`} color="#206452" />);
}

function Block({ at, size, color = '#c7cbc8' }) {
  return <mesh position={at}><boxGeometry args={size}/><meshStandardMaterial color={color}/></mesh>;
}

function PedalCircuit({ board }) {
  const scale = Math.min(1, board.width / 32, board.length / 44);
  return <group position={[0,board.thickness,0]} scale={[scale,board.componentHeight/11,scale]}>
    <Block at={[0,2,0]} size={[6.5,3.6,10]} color="#20252b"/>
    <Block at={[-2,3.85,-3.8]} size={[.8,.1,.8]}/>
    {[-1,1].map(side => <group key={side}>
      {[-3,-1,1,3].map(i => <Block key={i} at={[side*3.81,1,i*1.27]} size={[1.2,2,.55]}/>)}
      {[-12,-6,0,6].map(z => <group key={z} position={[side*10,0,z]}>
        <Block at={[0,.45,0]} size={[9,.8,.55]}/>
        <Block at={[0,1.4,0]} size={[6,2.4,2.4]} color="#66b0d7"/>
        {[-2,-1,1,2].map(x => <Block key={x} at={[x,1.4,0]} size={[.38,2.5,2.5]} color={x===2?'#eac477':'#61342b'}/>)}
      </group>)}
      <group position={[side*9,0,15]}>
        <mesh position={[0,5.4,0]}><cylinderGeometry args={[4,4,10.8,32]}/><meshStandardMaterial color="#193148"/></mesh>
        <mesh position={[0,10.9,0]}><cylinderGeometry args={[3.6,3.6,.2,32]}/><meshStandardMaterial color="#cdd1d2"/></mesh>
      </group>
    </group>)}
    <Block at={[0,3,-16]} size={[9,6,4]} color="#cc5940"/>
  </group>;
}

function RandomCircuit({ board, selected }) {
  const parts = useMemo(() => randomComponents(board), [board.width, board.length, board.seed, board.maxComponentHeight]);
  const peak = tallest(parts);
  return <group position={[0, board.thickness, 0]}>
    {parts.map((p, i) => {
      const w = p.rotated ? p.length : p.width;
      const l = p.rotated ? p.width : p.length;
      // Scale the pins and body together for low height limits.
      const h = p.type === 'dip' ? Math.max(4, p.height) : p.height;
      return <group key={i} position={[p.x, 0, p.z]} scale={[1, p.height/h, 1]} rotation={[0, p.rotated ? Math.PI/2 : 0, 0]}>
        {p.type === 'dip' ? <>
          <Block at={[0, h/2 + .3, 0]} size={[6.4, h - .6, l]} color={p.color}/>
          {[-1,1].flatMap(side => [-3,-1,1,3].map(pin =>
            <Block key={side + '-' + pin} at={[side*3.6, .8, pin*1.27]} size={[.8,1.6,.6]}/>))}
        </> : <Block at={[0,h/2,0]} size={[w,h,l]} color={p.color}/>}
        {p.type === 'resistor' && [-1,1].map(side =>
          <Block key={side} at={[side*1.3,h/2,0]} size={[.6,h+.01,l]}/>)}
        {p.type === 'trim' && <Block at={[0,h,0]} size={[3,.01,.6]} color="#efbc58"/>}
        {p.type === 'relay' && [-2,0,2].map(z =>
          <Block key={z} at={[-1,h,z]} size={[5,.01,.45]} color="#b3cee5"/>)}
      </group>;
    })}
    {selected && peak && <Html position={[peak.x, peak.height, peak.z]} center style={{pointerEvents:'none'}} zIndexRange={[9,0]}>
      <span className="pcb-peak">{board.flipped ? '아래로' : '최고'} {peak.height.toFixed(1)} mm</span>
    </Html>}
  </group>;
}

export default function PCBModel({ board, selected, onSelect }) {
  const { width, length, thickness, componentHeight, solderHeight } = board;
  return <group name={`pcb:${board.id}`} position={[board.x, board.bottomY + (board.flipped ? thickness : 0), board.z]}
    rotation={[board.flipped ? Math.PI : 0, 0, 0]}
    onClick={event => { event.stopPropagation(); onSelect(board.id); }}>
    <mesh position={[0,thickness/2,0]}>
      <boxGeometry args={[width,thickness,length]}/>
      {board.kind === 'perf' ? <PerfBoard board={board} selected={selected}/> :
        <meshStandardMaterial color={selected ? '#55c99a' : '#167754'}/>}
    </mesh>
    {board.kind === 'random' && <RandomCircuit board={board} selected={selected}/> }
    {board.kind === 'pedal' && componentHeight > 0 && <PedalCircuit board={board}/>}
    {[[board.kind === 'random' ? 0 : componentHeight,thickness+componentHeight/2],[solderHeight,-solderHeight/2]].map(([height,y],i) =>
      height > 0 && (selected || i || board.kind !== 'pedal') ? <mesh key={i} position={[0,y,0]}>
        <boxGeometry args={[width,height,length]}/>
        <meshBasicMaterial color="#53cecd" transparent opacity={.14} depthWrite={false}/>
      </mesh> : null)}
  </group>;
}
