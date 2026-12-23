import { useEffect, useRef, useState } from 'react';
import { BufferAttribute, BufferGeometry } from 'three';

function restore(mesh) {
  if (!mesh) return null;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.position, 3));
  geometry.setAttribute('normal', new BufferAttribute(mesh.normal, 3));
  if (mesh.index) geometry.setIndex(new BufferAttribute(mesh.index, 1));
  return { geometry };
}

export function useMeshPreview(kind, key, inputs) {
  const worker = useRef(null);
  const request = useRef(0);
  const [preview, setPreview] = useState(null);

  useEffect(() => () => {
    worker.current?.terminate();
    worker.current = null;
  }, []);

  useEffect(() => {
    if (key === null) {
      setPreview(null);
      return;
    }
    const id = ++request.current;
    let canceled = false;
    const timeout = setTimeout(() => {
      try {
        worker.current ??= new Worker(new URL('./previewMesh.worker.js', import.meta.url), { type: 'module' });
        worker.current.onmessage = ({ data }) => {
          if (canceled || data.id !== id) return;
          if (data.error) setPreview({ key, error: data.error });
          else if (kind === 'pcb') setPreview({ key, vertices: data.result.vertices });
          else if (kind === 'case') {
            setPreview({ key, shell: restore(data.result.shell), lid: restore(data.result.lid), mountingPanel: inputs.settings.mountingPanel });
          } else {
            const { layers, ...graphic } = data.result;
            const restored = layers.map(({ geometry, ...layer }) => ({ ...layer, mesh: restore(geometry) }));
            setPreview({ key, artwork: { ...graphic, panel: restore(graphic.panel), layers: restored } });
          }
        };
        worker.current.onerror = event => {
          worker.current?.terminate();
          worker.current = null;
          if (!canceled) setPreview({ key, error: event.message || '미리보기 메시를 생성하지 못했습니다.' });
        };
        worker.current.postMessage({ id, kind, ...(typeof inputs === 'function' ? inputs() : inputs) });
      } catch (error) {
        setPreview({ key, error: error.message });
      }
    }, 120);
    return () => {
      canceled = true;
      clearTimeout(timeout);
    };
    // The key identifies the geometry inputs. Display options have no effect.
  }, [kind, key]);

  useEffect(() => () => {
    preview?.shell?.geometry.dispose();
    preview?.lid?.geometry.dispose();
    preview?.artwork?.panel?.geometry.dispose();
    preview?.artwork?.layers.forEach(({ mesh }) => mesh.geometry.dispose());
  }, [preview]);
  return preview;
}
