'use client';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react';
import dynamic from 'next/dynamic';
import { ArrowDown, ArrowUp, Copy, Scissors, GripHorizontal, LoaderCircle, Pause, Play, Plus, Redo2, Square, Undo2, X } from 'lucide-react';
import { Brand } from '@/components/brand';
import { Theme } from '@/components/theme';
import { time, type Job } from '@/config';
import { createEditorStore, type EditorState } from '@/features/studio/store';
import type { TrackEngine } from '@/features/studio/studio';
import { TrackWaveform, type TrackPreview } from './track-waveform';
import { isAudible, snapStart, useProjectAudio } from './project-audio';
import '@/features/studio/studio.css';
import './project-editor.css';

const Studio = dynamic(() => import('@/features/studio/studio'), { ssr: false });
export type TrackEdits = Pick<EditorState, 'operations' | 'history' | 'future' | 'saved'>;
export type ProjectTrack = { savedStart?: number; start: number; key: string; title: string; status: 'waiting' | 'importing' | 'ready' | 'error'; source?: Job; localPreview?: TrackPreview; edits: TrackEdits; muted?: boolean; solo?: boolean; error?: string; stage?: string };
export function trackDuration(track: ProjectTrack) {
  let duration = track.source?.duration || 0;
  for (const op of track.edits.operations) { const start = Math.min(duration, op.start), end = Math.min(duration, op.end); if (op.type === 'trim') duration = Math.max(0, end - start); if (op.type === 'cut') duration -= Math.max(0, end - start); }
  return duration;
}
type Slots = { toolbar: HTMLElement | null; controls: HTMLElement | null; tools: HTMLElement | null };
const Lane = memo(function Lane({ track, index, active, slots, select, change, engine, busy, onPlay, timeline }: { timeline: { start: number; scale: number; blocked: boolean; nudge: (start: number) => void; drag: (event: ReactPointerEvent<HTMLButtonElement>, track: ProjectTrack) => void }; track: ProjectTrack; index: number; active: boolean; slots: Slots; select: (key: string) => void; change: (key: string, values: Partial<ProjectTrack>) => void; engine: (key: string, control: TrackEngine | null) => void; busy: (key: string, value: boolean) => void; onPlay: (key: string) => void }) {
  const [visited, setVisited] = useState(active || track.edits.operations.length > 0);
  const store = useRef<ReturnType<typeof createEditorStore> | null>(null);
  if (!store.current) { store.current = createEditorStore(); store.current.setState(track.edits); }
  const callbacks = useRef({ change, engine, busy, onPlay }); callbacks.current = { change, engine, busy, onPlay };
  const control = useRef<TrackEngine | null>(null), pending = useRef<number | null>(null);
  useEffect(() => { if (active) setVisited(true); }, [active]);
  useEffect(() => store.current!.subscribe(state => { const { operations, history, future, saved } = state; callbacks.current.change(track.key, { edits: { operations, history, future, saved } }); }), [track.key]);
  function choose(event: React.MouseEvent<HTMLDivElement>) {
    if (active || !track.source) return;
    event.preventDefault(); event.stopPropagation(); select(track.key);
    const area = event.currentTarget.querySelector('.wave-container, .track-wave-area')?.getBoundingClientRect();
    const fraction = area ? Math.max(0, Math.min(1, (event.clientX - area.left) / area.width)) : 0;
    if (control.current) control.current.seek(fraction); else pending.current = fraction;
  }
  return <><button className="editor-track-select" aria-label={`Select track ${index + 1}: ${track.title}`} aria-pressed={active} disabled={!track.source} onClick={() => select(track.key)}><span>TRACK {index + 1}</span><strong title={track.title}>{track.title}</strong><small>{time(trackDuration(track))} · {track.edits.operations.length} edits</small></button><div className="timeline-lane-content" style={{ backgroundSize: `${timeline.scale}px 100%` }}><div className="timeline-clip" style={{ left: timeline.start * timeline.scale, width: Math.max(8, trackDuration(track) * timeline.scale) }}><button className="clip-handle" aria-label={`Move clip ${index + 1}: ${track.title}`} disabled={timeline.blocked || !track.source} onPointerDown={event => timeline.drag(event, track)} onKeyDown={event => { if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) return; event.preventDefault(); timeline.nudge(event.key === 'Home' ? 0 : track.start + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1 : .1)); }}><GripHorizontal size={14} /><span>{track.title}</span><small>{timeline.start.toFixed(3)}s</small></button><div className="editor-track-wave" onPointerDownCapture={choose}>
    {visited && track.source ? <Studio source={track.source} editorStore={store.current} embedded={{ active, ...slots }} onHome={() => {}} onSave={() => {}}
      onPreview={preview => callbacks.current.change(track.key, { localPreview: preview })}
      onEngine={value => { control.current = value; if (value && pending.current !== null) { value.seek(pending.current); pending.current = null; } callbacks.current.engine(track.key, value); }}
      onBusyChange={value => callbacks.current.busy(track.key, value)} onPlay={() => callbacks.current.onPlay(track.key)} /> : track.source ? <TrackWaveform audio={track.source} preview={track.localPreview} showPlayButton={false} onPlay={() => {}} /> : <p>{track.error || track.stage || 'Waiting to import…'}</p>}
  </div></div></div></>;
});

type Move = { key: string; before: number; after: number };
export default function ProjectEditor({ tracks, initialTrack, title, onChange, onRemove, onMove, onSplit, onDuplicate, onDone, onAdd, onRetry, imports, importing }: { tracks: ProjectTrack[]; initialTrack: string; title: string; onChange: (key: string, values: Partial<ProjectTrack>) => void; onRemove: (key: string) => void; onMove: (key: string, direction: number) => void; onSplit: (key: string, offset: number) => string; onDuplicate: (key: string) => string; onDone: () => void; onAdd: () => void; onRetry: (key: string) => void; imports?: ReactNode; importing: boolean }) {
  const [selected, setSelected] = useState(initialTrack), [toolbar, setToolbar] = useState<HTMLDivElement | null>(null), [controls, setControls] = useState<HTMLDivElement | null>(null), [tools, setTools] = useState<HTMLDivElement | null>(null);
  const engines = useRef(new Map<string, TrackEngine>()), [processing, setProcessing] = useState<Record<string, boolean>>({});
  const [scale, setScale] = useState(40), [snap, setSnap] = useState(true), [draft, setDraft] = useState<{ key: string; start: number } | null>(null);
  const [past, setPast] = useState<Move[]>([]), [future, setFuture] = useState<Move[]>([]);
  const scroll = useRef<HTMLDivElement>(null), dragCleanup = useRef<(() => void) | null>(null);
  const playbackTracks = useMemo(() => tracks.filter(track => track.source).map(track => ({ ...track, duration: trackDuration(track), revision: JSON.stringify(track.edits.operations) })), [tracks]);
  const slots = useMemo(() => ({ toolbar, controls, tools }), [toolbar, controls, tools]);
  const project = useProjectAudio(playbackTracks, () => engines.current.forEach(engine => engine.pause()));
  useEffect(() => { if (!tracks.some(track => track.key === selected)) setSelected(tracks.find(track => track.source)?.key || ''); }, [tracks, selected]);
  useEffect(() => () => dragCleanup.current?.(), []);
  const blocked = importing || tracks.some(track => track.source && track.edits.operations.length > 0 && !track.localPreview) || Object.entries(processing).some(([key, value]) => value && tracks.some(track => track.key === key));
  const activeTrack = tracks.find(track => track.key === selected);
  const select = useCallback((key: string) => { engines.current.forEach(engine => engine.pause()); setSelected(key); }, []);
  const handleEngine = useCallback((key: string, value: TrackEngine | null) => { if (value) engines.current.set(key, value); else engines.current.delete(key); }, []);
  const handleBusy = useCallback((key: string, value: boolean) => setProcessing(all => all[key] === value ? all : { ...all, [key]: value }), []);
  const pauseIndividual = useCallback(() => engines.current.forEach(engine => engine.pause()), []);
  const span = Math.min(900, Math.max(30, Math.ceil((Math.max(project.duration, draft ? draft.start + trackDuration(tracks.find(track => track.key === draft.key)!) : 0) + 10) / 10) * 10));
  const tick = scale >= 40 ? 1 : scale >= 16 ? 5 : 10;
  function reveal(start: number) {
    if (scroll.current) scroll.current.scrollLeft = Math.max(0, start * scale - (scroll.current.clientWidth - 104) / 4);
  }
  function commitMove(track: ProjectTrack, start: number) {
    const after = snapStart(start, trackDuration(track), [], 0);
    if (after === track.start) return;
    project.pause(); setPast(all => [...all, { key: track.key, before: track.start, after }]); setFuture([]); onChange(track.key, { start: after }); reveal(after);
  }
  function undoMove() {
    const move = past.at(-1); if (!move || blocked) return;
    project.pause(); onChange(move.key, { start: move.before }); reveal(move.before); setPast(all => all.slice(0, -1)); setFuture(all => [...all, move]);
  }
  function redoMove() {
    const move = future.at(-1); if (!move || blocked) return;
    project.pause(); onChange(move.key, { start: move.after }); reveal(move.after); setFuture(all => all.slice(0, -1)); setPast(all => [...all, move]);
  }
  function drag(event: ReactPointerEvent<HTMLButtonElement>, track: ProjectTrack) {
    if (event.button !== 0 || blocked) return;
    event.preventDefault(); select(track.key); project.pause();
    dragCleanup.current?.();
    const handle = event.currentTarget, pointer = event.pointerId, originX = event.clientX, originScroll = scroll.current?.scrollLeft || 0;
    let next = track.start;
    const boundaries = [0, project.position, ...tracks.filter(item => item.key !== track.key && item.source).flatMap(item => [item.start, item.start + trackDuration(item)])];
    handle.setPointerCapture(pointer);
    const move = (input: PointerEvent) => {
      if (input.pointerId !== pointer) return;
      const viewport = scroll.current;
      if (viewport) {
        const bounds = viewport.getBoundingClientRect();
        if (input.clientX > bounds.right - 35) viewport.scrollLeft += 18;
        if (input.clientX < bounds.left + 140) viewport.scrollLeft -= 18;
      }
      const raw = track.start + (input.clientX - originX + (viewport?.scrollLeft || 0) - originScroll) / scale;
      next = snapStart(raw, trackDuration(track), snap && !input.altKey ? [...boundaries, Math.round(raw)] : [], snap && !input.altKey ? 8 / scale : 0);
      setDraft({ key: track.key, start: next });
    };
    const cleanup = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', finish); handle.removeEventListener('pointercancel', cancel); handle.removeEventListener('lostpointercapture', cancel); if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer); dragCleanup.current = null; };
    const finish = (input: PointerEvent) => { if (input.pointerId !== pointer) return; cleanup(); setDraft(null); commitMove(track, next); };
    const cancel = () => { cleanup(); setDraft(null); };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', finish); handle.addEventListener('pointercancel', cancel); handle.addEventListener('lostpointercapture', cancel);
    dragCleanup.current = cleanup;
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (imports || (event.target as HTMLElement).closest('input,textarea,select') || event.ctrlKey || event.metaKey || event.altKey) return;
      const track = tracks.find(item => item.key === selected);
      if (track && event.key.toLowerCase() === 'm') { event.preventDefault(); event.stopImmediatePropagation(); onChange(track.key, { muted: !track.muted }); return; }
      if (event.code !== 'Space' || (event.target as HTMLElement).closest('button')) return;
      event.preventDefault(); event.stopImmediatePropagation(); if (project.playing || project.preparing) project.pause(); else if (!blocked) void project.play();
    };
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  }, [project, blocked, tracks, selected, onChange, imports]);
  return <div className="studio-shell studio-compact multi-track-studio project-studio"><header className="studio-header"><Brand onClick={onDone} /><span className="studio-file">{title}</span><div><button className="secondary project-add" disabled={importing} aria-label="Add tracks" onClick={onAdd}><Plus size={15} />Add tracks</button><Theme /><button className="primary" disabled={blocked} onClick={onDone}>Done editing</button></div></header>
    <main id="main" className="project-main"><div ref={setToolbar} className="project-toolbar-slot" />
      <section className="project-transport" aria-label="Project playback"><button className="play-button" aria-label={project.playing ? 'Pause project' : project.preparing ? 'Cancel project preparation' : 'Play project'} disabled={blocked && !project.playing && !project.preparing || !tracks.some(track => track.source)} onClick={() => { if (project.playing || project.preparing) project.pause(); else void project.play(); }}>{project.preparing ? <LoaderCircle className="spin" size={17} /> : project.playing ? <Pause size={17} /> : <Play size={17} />}</button><button className="icon-button" aria-label="Stop project" onClick={project.stop}><Square size={14} /></button><span className="project-clock">{time(project.position)} / {time(project.duration)}</span><input aria-label="Project playhead" type="range" min={0} max={project.duration || 1} step={.001} value={Math.min(project.position, project.duration)} onChange={event => project.seek(+event.target.value)} /><small>One timeline. One song.</small></section>
      <section className="multitrack-workspace" role="region" aria-label="Track editor">
        <div className="multitrack-heading"><strong>Timeline <span>{tracks.length}/10</span></strong><div className="timeline-actions"><button aria-label="Undo clip move" disabled={blocked || !past.length} onClick={undoMove}><Undo2 size={15} /></button><button aria-label="Redo clip move" disabled={blocked || !future.length} onClick={redoMove}><Redo2 size={15} /></button><label><input type="checkbox" checked={snap} onChange={event => setSnap(event.target.checked)} />Snap</label><label>Zoom<input aria-label="Timeline zoom" type="range" min={4} max={160} step={4} value={scale} onChange={event => setScale(+event.target.value)} /></label></div></div>
        <div className="timeline-position"><div className="clip-actions"><button disabled={blocked || tracks.length >= 10 || !activeTrack?.source || project.position - activeTrack.start < .01 || project.position - activeTrack.start > trackDuration(activeTrack) - .01} title="Place the project playhead inside the selected clip" onClick={() => { project.pause(); const key = onSplit(selected, project.position - activeTrack!.start); if (key) setSelected(key); }}><Scissors size={14} />Split at playhead</button><button disabled={blocked || tracks.length >= 10 || !activeTrack?.source || activeTrack.start + 2 * trackDuration(activeTrack) > 900} onClick={() => { project.pause(); const key = onDuplicate(selected); if (key) setSelected(key); }}><Copy size={14} />Duplicate</button></div><span>Drag a clip by its title to move it.</span>{activeTrack?.source && <label>Clip start (seconds)<input aria-label="Clip start (seconds)" type="number" min={0} max={Math.max(0, 900 - trackDuration(activeTrack))} step={.001} disabled={blocked} value={draft?.key === activeTrack.key ? draft.start : activeTrack.start} onChange={event => { if (event.currentTarget.validity.valid) commitMove(activeTrack, +event.target.value); }} /></label>}</div>
        <div className="timeline-scroll" ref={scroll}><div className="timeline-canvas" style={{ width: `calc(var(--project-label-width) + ${span * scale}px)` }}>
          <div className="timeline-ruler"><span className="timeline-ruler-label">SECONDS</span><div className="timeline-ruler-time" onClick={event => project.seek((event.clientX - event.currentTarget.getBoundingClientRect().left) / scale)}>{Array.from({ length: Math.floor(span / tick) + 1 }, (_, index) => <button key={index} aria-label={`Seek to ${index * tick} seconds`} style={{ left: index * tick * scale }} onClick={event => { event.stopPropagation(); project.seek(index * tick); }}>{index * tick}s</button>)}</div></div>
          <ol className="editor-track-lanes">{tracks.map((track, index) => <li key={track.key} className={`editor-track-lane${track.key === selected ? ' selected' : ''}${!isAudible(track, tracks) ? ' silenced' : ''}`} aria-label={`Track ${index + 1}: ${track.title}`}>
            <Lane track={track} index={index} active={track.key === selected} slots={slots} select={select} change={onChange} engine={handleEngine} busy={handleBusy} onPlay={pauseIndividual} timeline={{ start: draft?.key === track.key ? draft.start : track.start, scale, blocked, nudge: value => commitMove(track, value), drag }} />
            <div className="project-track-buttons"><button aria-label={`Mute track ${index + 1}`} aria-pressed={!!track.muted} disabled={!track.source} onClick={() => onChange(track.key, { muted: !track.muted })}>M</button><button aria-label={`Move track ${index + 1} up`} disabled={importing || index === 0} onClick={() => onMove(track.key, -1)}><ArrowUp size={12} /></button><button aria-label={`Move track ${index + 1} down`} disabled={importing || index === tracks.length - 1} onClick={() => onMove(track.key, 1)}><ArrowDown size={12} /></button><button aria-label={`Remove track ${index + 1}`} disabled={importing} onClick={() => onRemove(track.key)}><X size={13} /></button>{track.status === 'error' && <button onClick={() => onRetry(track.key)}>Retry</button>}</div>
          </li>)}</ol>
          <div className="project-lane-cursor" style={{ left: `calc(var(--project-label-width) + ${project.position * scale}px)` }} />
        </div></div>{!tracks.length && <div className="merge-empty"><strong>Add a track to keep creating.</strong><button className="secondary" onClick={onAdd}><Plus size={15} />Add links or files</button></div>}
      </section><div ref={setControls} className="project-controls-slot" /><div ref={setTools} className="project-tools-slot" />
      {project.error && <p className="project-error" role="alert">{project.error}</p>}
    </main>{imports}</div>;
}
