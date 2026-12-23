import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';

const viewKeys = ['showLid', 'exploded', 'xray', 'showDimensions'];

// State is updated immutably. Unchanged images and CAD assets are shared
// between snapshots rather than copied on every pointer move.
function equal(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
}

function changed(a, b) {
  return a.cadEdit !== b.cadEdit || !equal(a.parts, b.parts) || !equal(a.boards, b.boards) ||
    !equal(a.artworks, b.artworks) ||
    Object.keys({ ...a.settings, ...b.settings }).some(k => !viewKeys.includes(k) && !equal(a.settings[k], b.settings[k]));
}

export function useDesignHistory(snapshot, restore) {
  const history = useRef({ past: [], future: [], current: snapshot });
  const [available, setAvailable] = useState({ undo: false, redo: false });
  const refresh = h => setAvailable({ undo: !!h.past.length, redo: !!h.future.length });

  useLayoutEffect(() => {
    const h = history.current;
    if (!h.restoring && changed(h.current, snapshot)) {
      if (!h.drag || h.drag !== h.lastDrag) {
        h.past.push(h.current);
        if (h.past.length > 50) h.past.shift();
      }
      h.lastDrag = h.drag;
      h.future.length = 0;
      refresh(h);
    }
    h.restoring = false;
    h.current = snapshot;
  });

  const move = redo => {
    const h = history.current;
    const next = (redo ? h.future : h.past).pop();
    if (!next) return;
    (redo ? h.past : h.future).push(h.current);
    h.restoring = true;
    h.lastDrag = null;
    const settings = { ...next.settings };
    for (const k of viewKeys) settings[k] = h.current.settings[k];
    restore({ ...next, settings }, redo);
    refresh(h);
  };

  const shortcut = useEffectEvent(move);
  useEffect(() => {
    const h = history.current;
    const start = () => { h.drag = Symbol(); };
    const end = () => { h.drag = null; };
    const key = event => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing ||
          event.target?.isContentEditable || event.target?.matches?.('input:not([type="range"]):not([type="checkbox"]),textarea')) return;
      const k = event.key.toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      event.preventDefault();
      shortcut(k === 'y' || event.shiftKey);
    };
    window.addEventListener('pointerdown', start, true);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', start, true);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      window.removeEventListener('keydown', key);
    };
  }, []);

  return { canUndo: available.undo, canRedo: available.redo, undo: () => move(false), redo: () => move(true) };
}
