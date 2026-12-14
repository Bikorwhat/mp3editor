'use client';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { ArrowDown, ArrowUp, LoaderCircle, Pause, Play, Plus, Square, X } from 'lucide-react';
import { Brand } from '@/components/brand';
import { Theme } from '@/components/theme';
import { time, type Job } from '@/config';
import { createEditorStore, type EditorState } from '@/features/studio/store';
import type { TrackEngine } from '@/features/studio/studio';
import { TrackWaveform, type TrackPreview } from './track-waveform';
import { isAudible, useProjectAudio, type ProjectMode } from './project-audio';
import '@/features/studio/studio.css';
import './project-editor.css';

const Studio = dynamic(() => import('@/features/studio/studio'), { ssr: false });
export type TrackEdits = Pick<EditorState, 'operations' | 'history' | 'future' | 'saved'>;
export type ProjectTrack = { key: string; title: string; status: 'waiting' | 'importing' | 'ready' | 'error'; source?: Job; localPreview?: TrackPreview; edits: TrackEdits; muted?: boolean; solo?: boolean; error?: string; stage?: string };
export function trackDuration(track: ProjectTrack) {
  let duration = track.source?.duration || 0;
  for (const op of track.edits.operations) { const start = Math.min(duration, op.start), end = Math.min(duration, op.end); if (op.type === 'trim') duration = Math.max(0, end - start); if (op.type === 'cut') duration -= Math.max(0, end - start); }
  return duration;
}
type Slots = { toolbar: HTMLElement | null; controls: HTMLElement | null; tools: HTMLElement | null };
const Lane = memo(function Lane({ track, index, active, slots, select, change, engine, busy, onPlay }: { track: ProjectTrack; index: number; active: boolean; slots: Slots; select: (key: string) => void; change: (key: string, values: Partial<ProjectTrack>) => void; engine: (key: string, control: TrackEngine | null) => void; busy: (key: string, value: boolean) => void; onPlay: (key: string) => void }) {
  const [visited, setVisited] = useState(active);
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
  return <><button className="editor-track-select" aria-label={`Select track ${index + 1}: ${track.title}`} aria-pressed={active} disabled={!track.source} onClick={() => select(track.key)}><span>TRACK {index + 1}</span><strong title={track.title}>{track.title}</strong><small>{time(trackDuration(track))} · {track.edits.operations.length} edits</small></button><div className="editor-track-wave" onPointerDownCapture={choose}>
    {visited && track.source ? <Studio source={track.source} editorStore={store.current} embedded={{ active, ...slots }} onHome={() => {}} onSave={() => {}}
      onPreview={preview => callbacks.current.change(track.key, { localPreview: preview })}
      onEngine={value => { control.current = value; if (value && pending.current !== null) { value.seek(pending.current); pending.current = null; } callbacks.current.engine(track.key, value); }}
      onBusyChange={value => callbacks.current.busy(track.key, value)} onPlay={() => callbacks.current.onPlay(track.key)} /> : track.source ? <TrackWaveform audio={track.source} preview={track.localPreview} showPlayButton={false} onPlay={() => {}} /> : <p>{track.error || track.stage || 'Waiting to import…'}</p>}
  </div></>;
});

export default function ProjectEditor({ tracks, initialTrack, title, mode, onMode, onChange, onRemove, onMove, onDone, onAdd, onRetry, imports, importing }: { tracks: ProjectTrack[]; initialTrack: string; title: string; mode: ProjectMode; onMode: (mode: ProjectMode) => void; onChange: (key: string, values: Partial<ProjectTrack>) => void; onRemove: (key: string) => void; onMove: (key: string, direction: number) => void; onDone: () => void; onAdd: () => void; onRetry: (key: string) => void; imports?: ReactNode; importing: boolean }) {
  const [selected, setSelected] = useState(initialTrack), [toolbar, setToolbar] = useState<HTMLDivElement | null>(null), [controls, setControls] = useState<HTMLDivElement | null>(null), [tools, setTools] = useState<HTMLDivElement | null>(null);
  const engines = useRef(new Map<string, TrackEngine>()), [processing, setProcessing] = useState<Record<string, boolean>>({});
  const playbackTracks = useMemo(() => tracks.filter(track => track.source).map(track => ({ ...track, duration: trackDuration(track), revision: JSON.stringify(track.edits.operations) })), [tracks]);
  const slots = useMemo(() => ({ toolbar, controls, tools }), [toolbar, controls, tools]);
  const project = useProjectAudio(playbackTracks, mode, () => engines.current.forEach(engine => engine.pause()));
  const projectPause = useRef(project.pause); projectPause.current = project.pause;
  useEffect(() => { if (!tracks.some(track => track.key === selected)) setSelected(tracks.find(track => track.source)?.key || ''); }, [tracks, selected]);
  const blocked = importing || Object.entries(processing).some(([key, value]) => value && tracks.some(track => track.key === key));
  const select = useCallback((key: string) => { engines.current.forEach(engine => engine.pause()); setSelected(key); }, []);
  const handlePlay = useCallback((key: string) => { projectPause.current(); engines.current.forEach((engine, id) => { if (id !== key) engine.pause(); }); }, []);
  const handleEngine = useCallback((key: string, value: TrackEngine | null) => { if (value) engines.current.set(key, value); else engines.current.delete(key); }, []);
  const handleBusy = useCallback((key: string, value: boolean) => setProcessing(all => all[key] === value ? all : { ...all, [key]: value }), []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest('input,textarea,select') || event.ctrlKey || event.metaKey || event.altKey) return;
      const track = tracks.find(item => item.key === selected);
      if (track && ['m', 's'].includes(event.key.toLowerCase())) { event.preventDefault(); event.stopImmediatePropagation(); onChange(track.key, event.key.toLowerCase() === 'm' ? { muted: !track.muted } : { solo: !track.solo }); return; }
      if (event.code !== 'Space' || (event.target as HTMLElement).closest('button')) return; event.preventDefault(); event.stopImmediatePropagation(); if (project.playing || project.preparing) project.pause(); else if (!blocked) void project.play(); };
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  }, [project.playing, project.preparing, blocked, project.play, tracks, selected, onChange]);
  return <div className="studio-shell studio-compact multi-track-studio project-studio"><header className="studio-header"><Brand onClick={onDone} /><span className="studio-file">{title}</span><div><button className="secondary project-add" disabled={importing} aria-label="Add tracks" onClick={onAdd}><Plus size={15} />Add tracks</button><Theme /><button className="primary" disabled={blocked} onClick={onDone}>Done editing</button></div></header>
    <main id="main" className="project-main"><div ref={setToolbar} className="project-toolbar-slot" />
      <section className="project-transport" aria-label="Project playback"><button className="play-button" aria-label={project.playing ? 'Pause project' : project.preparing ? 'Cancel project preparation' : 'Play project'} disabled={blocked && !project.playing && !project.preparing || !tracks.some(track => track.source)} onClick={() => { if (project.playing || project.preparing) project.pause(); else void project.play(); }}>{project.preparing ? <LoaderCircle className="spin" size={17} /> : project.playing ? <Pause size={17} /> : <Play size={17} />}</button><button className="icon-button" aria-label="Stop project" onClick={project.stop}><Square size={14} /></button><label className="project-mode">Arrangement<select aria-label="Project playback mode" value={mode} onChange={event => onMode(event.target.value as ProjectMode)}><option value="sequence">In order</option><option value="together">Together</option></select></label><span className="project-clock">{time(project.position)} / {time(project.duration)}</span><input aria-label="Project playhead" type="range" min={0} max={project.duration || 1} step={.01} value={Math.min(project.position, project.duration)} onChange={event => project.seek(+event.target.value)} /><small>{mode === 'sequence' ? 'Track 1 → 2 → 3' : 'All tracks from the same start'}</small></section>
      <section className="multitrack-workspace" role="region" aria-label="Track editor"><div className="multitrack-heading"><strong>Tracks <span>{tracks.length}/10</span></strong><span>Click to edit · M mute · S solo</span></div><ol className="editor-track-lanes">{tracks.map((track, index) => {
        const lane = project.layout.lanes.find(item => item.key === track.key), local = lane ? project.position - lane.start : -1;
        return <li key={track.key} className={`editor-track-lane${track.key === selected ? ' selected' : ''}${!isAudible(track, tracks) ? ' silenced' : ''}`} aria-label={`Track ${index + 1}: ${track.title}`}>
          <Lane track={track} index={index} active={track.key === selected} slots={slots} select={select} change={onChange}
            engine={handleEngine} busy={handleBusy} onPlay={handlePlay} />
          <div className="project-track-buttons"><button aria-label={`Mute track ${index + 1}`} aria-pressed={!!track.muted} disabled={!track.source} onClick={() => onChange(track.key, { muted: !track.muted })}>M</button><button aria-label={`Solo track ${index + 1}`} aria-pressed={!!track.solo} disabled={!track.source} onClick={() => onChange(track.key, { solo: !track.solo })}>S</button><button aria-label={`Move track ${index + 1} up`} disabled={importing || index === 0} onClick={() => onMove(track.key, -1)}><ArrowUp size={12} /></button><button aria-label={`Move track ${index + 1} down`} disabled={importing || index === tracks.length - 1} onClick={() => onMove(track.key, 1)}><ArrowDown size={12} /></button><button aria-label={`Remove track ${index + 1}`} disabled={importing} onClick={() => onRemove(track.key)}><X size={13} /></button>{track.status === 'error' && <button onClick={() => onRetry(track.key)}>Retry</button>}</div>
          {project.playing && local >= 0 && local <= (lane?.duration || 0) && <div className="project-lane-cursor" style={{ left: `calc(var(--project-label-width) + (100% - var(--project-label-width)) * ${local / (lane?.duration || 1)})` }} />}
        </li>;
      })}</ol>{!tracks.length && <div className="merge-empty"><strong>Add a track to keep creating.</strong><button className="secondary" onClick={onAdd}><Plus size={15} />Add links or files</button></div>}</section>
      <div ref={setControls} className="project-controls-slot" /><div ref={setTools} className="project-tools-slot" />
      {project.error && <p className="project-error" role="alert">{project.error}</p>}
    </main>{imports}</div>;
}
