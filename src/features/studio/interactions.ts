import type WaveSurfer from 'wavesurfer.js';
import type RegionsPlugin from 'wavesurfer.js/dist/plugins/regions.esm.js';
import type { Region } from 'wavesurfer.js/dist/plugins/regions.esm.js';

/** Own marker gestures before WaveSurfer's region/waveform drag listeners see them. */
export function attachSelectionMarkers(ws: WaveSurfer, region: Region, blocked: () => boolean, onSelect: (additive: boolean) => void, onUpdate: () => void) {
  const cleanups: (() => void)[] = [];
  for (const side of ['start', 'end'] as const) {
    const handle = region.element?.querySelector<HTMLElement>(`[part*="region-handle-${side === 'start' ? 'left' : 'right'}"]`);
    if (!handle) continue;
    handle.tabIndex = 0;
    handle.draggable = false;
    handle.setAttribute('role', 'slider');
    handle.setAttribute('aria-label', `Selection ${side} marker`);
    handle.setAttribute('aria-orientation', 'horizontal');
    handle.title = `Drag the ${side} marker, or use arrow keys`;
    let gesture: { pointer: number; x: number; value: number; start: number; end: number; width: number; duration: number } | null = null;
    const clamp = (value: number) => {
      const lower = side === 'start' ? 0 : region.start + .01;
      const upper = side === 'start' ? region.end - .01 : ws.getDuration();
      return Math.max(lower, Math.min(upper, value));
    };
    const move = (event: PointerEvent) => {
      if (!gesture || gesture.pointer !== event.pointerId) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (blocked()) return;
      const value = gesture.value + (event.clientX - gesture.x) / gesture.width * gesture.duration;
      region.setOptions({ [side]: clamp(value) }); onUpdate();
    };
    const finish = (event: PointerEvent) => {
      if (!gesture || gesture.pointer !== event.pointerId) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.type === 'pointerup') move(event);
      else { region.setOptions({ start: gesture.start, end: gesture.end }); onUpdate(); }
      gesture = null;
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    };
    const down = (event: PointerEvent) => {
      // Stop parent drag listeners even while this editor is inactive or rendering.
      event.preventDefault(); event.stopImmediatePropagation();
      if (blocked() || !event.isPrimary || event.button !== 0 || gesture) return;
      gesture = { pointer: event.pointerId, x: event.clientX, value: region[side], start: region.start, end: region.end, width: Math.max(1, ws.getWrapper().getBoundingClientRect().width), duration: ws.getDuration() };
      onSelect(event.shiftKey);
      handle.setPointerCapture(event.pointerId);
    };
    const key = (event: KeyboardEvent) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      if (blocked()) return;
      const delta = (event.shiftKey ? 1 : .1) * (event.key === 'ArrowLeft' ? -1 : 1);
      const value = event.key === 'Home' ? 0 : event.key === 'End' ? ws.getDuration() : region[side] + delta;
      onSelect(false); region.setOptions({ [side]: clamp(value) }); onUpdate();
    };
    const suppress = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };
    handle.addEventListener('pointerdown', down, true);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
    handle.addEventListener('keydown', key);
    for (const type of ['click', 'dblclick', 'dragstart']) handle.addEventListener(type, suppress, true);
    cleanups.push(() => {
      const pointer = gesture?.pointer; gesture = null;
      if (pointer !== undefined && handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      handle.removeEventListener('pointerdown', down, true);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', finish);
      handle.removeEventListener('pointercancel', finish);
      handle.removeEventListener('lostpointercapture', finish);
      handle.removeEventListener('keydown', key);
      for (const type of ['click', 'dblclick', 'dragstart']) handle.removeEventListener(type, suppress, true);
    });
  }
  return () => cleanups.forEach(cleanup => cleanup());
}

/** The playhead lives in the waveform's scrolling coordinate system. */
export function attachPlayhead(ws: WaveSurfer, blocked: () => boolean) {
  const wrapper = ws.getWrapper();
  const head = document.createElement('div');
  head.setAttribute('part', 'playhead');
  const line = document.createElement('div');
  line.setAttribute('part', 'playhead-line');
  const grip = document.createElement('div');
  grip.setAttribute('part', 'playhead-handle');
  grip.setAttribute('role', 'slider');
  grip.setAttribute('aria-label', 'Playhead');
  grip.setAttribute('aria-orientation', 'horizontal');
  grip.setAttribute('aria-valuemin', '0');
  grip.tabIndex = 0;
  grip.textContent = '\u25b6';
  grip.title = 'Drag to seek. Arrow keys move 0.1s; Shift moves 1s.';
  head.append(line, grip); wrapper.append(head);
  let pointer: number | null = null, resume = false;
  function update() {
    const duration = ws.getDuration(), time = ws.getCurrentTime();
    head.style.left = `${duration ? Math.min(100, time / duration * 100) : 0}%`;
    const width = wrapper.clientWidth;
    const x = duration ? Math.min(width, time / duration * width) : 0;
    grip.style.left = `${Math.max(0, Math.min(width - 44, x - 22)) - x}px`;
    grip.setAttribute('aria-valuenow', time.toFixed(2));
    grip.setAttribute('aria-valuemax', String(duration));
    grip.setAttribute('aria-valuetext', `${time.toFixed(2)} seconds`);
  }
  function seek(event: PointerEvent) {
    const rect = wrapper.getBoundingClientRect();
    ws.setTime(Math.max(0, Math.min(ws.getDuration(), (event.clientX - rect.left) / Math.max(1, rect.width) * ws.getDuration())));
  }
  for (const target of [line, grip]) {
    target.addEventListener('pointerdown', event => {
      if (blocked() || !event.isPrimary || event.button !== 0) return;
      event.preventDefault(); event.stopPropagation();
      pointer = event.pointerId; resume = ws.isPlaying(); ws.pause();
      target.setPointerCapture(event.pointerId);
    });
    target.addEventListener('pointermove', event => {
      if (event.pointerId !== pointer) return;
      event.preventDefault(); event.stopPropagation(); seek(event);
    });
    const release = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      event.preventDefault(); event.stopPropagation();
      if (event.type !== 'pointercancel') seek(event);
      pointer = null;
      if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
      if (resume) void ws.play();
    };
    target.addEventListener('pointerup', release);
    target.addEventListener('pointercancel', release);
    target.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); });
    target.addEventListener('dblclick', event => { event.preventDefault(); event.stopPropagation(); });
  }
  grip.addEventListener('keydown', event => {
    if (blocked() || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const delta = (event.shiftKey ? 1 : .1) * (event.key === 'ArrowLeft' ? -1 : 1);
    ws.setTime(event.key === 'Home' ? 0 : event.key === 'End' ? ws.getDuration() : Math.max(0, Math.min(ws.getDuration(), ws.getCurrentTime() + delta)));
  });
  const off = [ws.on('timeupdate', update), ws.on('ready', update), ws.on('resize', update), ws.on('zoom', update)];
  update();
  return () => { off.forEach(unsubscribe => unsubscribe()); head.remove(); };
}

/** Separate a click on a region from a drag that draws a new range. */
export function enableRegionDrawing(ws: WaveSurfer, regions: RegionsPlugin, blocked: () => boolean, onSelect: (region: Region, additive: boolean) => void, onUpdate: () => void) {
  const wrapper = ws.getWrapper();
  let gesture: { pointer: number; x: number; y: number; start: number; shift: boolean; region?: Region } | null = null;
  let suppressClick = false;
  const at = (clientX: number) => {
    const rect = wrapper.getBoundingClientRect();
    return Math.max(0, Math.min(ws.getDuration(), (clientX - rect.left) / Math.max(1, rect.width) * ws.getDuration()));
  };
  const down = (event: PointerEvent) => {
    if (blocked() || !event.isPrimary || event.button !== 0 || !ws.getDuration()) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, [role="slider"], [part*="region-handle"], [part*="playhead"]')) return;
    gesture = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start: at(event.clientX), shift: event.shiftKey };
  };
  const move = (event: PointerEvent) => {
    if (!gesture || gesture.pointer !== event.pointerId) return;
    if (blocked()) { up(event); return; }
    if (!gesture.region && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 5) return;
    event.preventDefault(); event.stopPropagation();
    if (!wrapper.hasPointerCapture(event.pointerId)) wrapper.setPointerCapture(event.pointerId);
    const end = at(event.clientX), start = Math.min(gesture.start, end), finish = Math.max(gesture.start, end);
    if (finish - start < .01) return;
    if (!gesture.region) {
      gesture.region = regions.addRegion({ start, end: finish, minLength: .01, drag: false, color: 'rgba(255,110,110,.16)' });
      onSelect(gesture.region, gesture.shift);
    } else gesture.region.setOptions({ start, end: finish });
    onUpdate();
    suppressClick = true;
  };
  const up = (event: PointerEvent) => {
    if (!gesture || gesture.pointer !== event.pointerId) return;
    gesture = null;
    if (wrapper.hasPointerCapture(event.pointerId)) wrapper.releasePointerCapture(event.pointerId);
    setTimeout(() => { suppressClick = false; }, 0);
  };
  const click = (event: MouseEvent) => { if (suppressClick) { event.preventDefault(); event.stopImmediatePropagation(); } };
  wrapper.addEventListener('pointerdown', down);
  wrapper.addEventListener('pointermove', move);
  wrapper.addEventListener('pointerup', up);
  wrapper.addEventListener('pointercancel', up);
  wrapper.addEventListener('click', click, true);
  return () => {
    wrapper.removeEventListener('pointerdown', down); wrapper.removeEventListener('pointermove', move);
    wrapper.removeEventListener('pointerup', up); wrapper.removeEventListener('pointercancel', up);
    wrapper.removeEventListener('click', click, true);
  };
}
