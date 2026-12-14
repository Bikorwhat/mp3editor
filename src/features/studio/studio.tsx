'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import WaveSurfer from 'wavesurfer.js';
import RegionsPlugin, { type Region } from 'wavesurfer.js/dist/plugins/regions.esm.js';
import TimelinePlugin from 'wavesurfer.js/dist/plugins/timeline.esm.js';
import { AudioLines, Check, ChevronLeft, CircleHelp, Headphones, LoaderCircle, Pause, Play, Redo2, Repeat2, RotateCcw, Save, Scissors, SlidersHorizontal, Undo2, Volume2, Waves, X, ZoomIn, ZoomOut } from 'lucide-react';
import { Brand } from '@/components/brand';
import { Theme } from '@/components/theme';
import { time, type Job, type Operation } from '@/config';
import { apiUrl, render, request, watch } from '@/features/convert/api';
import { processSamples, toWav } from './audio';
import { describeEdit, useEditor, type createEditorStore } from './store';
import { attachPlayhead, enableRegionDrawing } from './interactions';
import './studio.css';
export type TrackEngine = { seek: (fraction: number) => void; pause: () => void; play: () => void };
type Embedded = { active: boolean; toolbar: HTMLElement | null; controls: HTMLElement | null; tools: HTMLElement | null };
type Selection = { id: string; start: number; end: number };
type Tool = 'trim' | 'cut' | 'volume' | 'fade' | 'noise' | 'voice';
const tools: { id: Tool; label: string; icon: typeof Scissors }[] = [{ id: 'trim', label: 'Trim', icon: Scissors }, { id: 'cut', label: 'Cut', icon: Scissors }, { id: 'volume', label: 'Volume', icon: Volume2 }, { id: 'fade', label: 'Fade', icon: Waves }, { id: 'noise', label: 'Noise reduction', icon: AudioLines }, { id: 'voice', label: 'Voice level', icon: Headphones }];
export default function Studio({ source, onHome, onSave, saveLabel = 'Save & preview', backLabel = 'Back to converter', renderTracks, onCommit, onPreview, onPlay, initialSeekFraction, editorStore = useEditor, embedded, onEngine, onBusyChange }: { editorStore?: ReturnType<typeof createEditorStore>; embedded?: Embedded; onEngine?: (engine: TrackEngine | null) => void; onBusyChange?: (busy: boolean) => void; source: Job; initialSeekFraction?: number; onHome: () => void; onSave: (preview: Job) => void; saveLabel?: string; backLabel?: string; renderTracks?: (waveform: ReactNode, busy: boolean) => ReactNode; onCommit?: () => void; onPreview?: (preview: { blob: Blob; peaks: number[][]; duration: number }) => void; onPlay?: (pause: () => void) => void }) {
  const editor = useStore(editorStore), waveRef = useRef<HTMLDivElement>(null), surfer = useRef<WaveSurfer | null>(null), regions = useRef<RegionsPlugin | null>(null);
  const enabled = useRef(true); enabled.current = !embedded || embedded.active;
  const engineCallback = useRef(onEngine); engineCallback.current = onEngine;
  const pendingSeek = useRef(initialSeekFraction);
  const zoomLevel = useRef(1);
  const callbacks = useRef({ onPreview, onPlay, onBusyChange }); callbacks.current = { onPreview, onPlay, onBusyChange };
  const original = useRef<{ channels: Float32Array[]; rate: number } | null>(null), audioContext = useRef<AudioContext | null>(null);
  const [selection, setSelection] = useState<Selection[]>([]), [active, setActive] = useState(''), [tool, setTool] = useState<Tool>('trim');
  const [duration, setDuration] = useState(source.duration || 0), [position, setPosition] = useState(0), [playing, setPlaying] = useState(false), [loop, setLoop] = useState(false), [before, setBefore] = useState(false);
  const [zoom, setZoom] = useState(1), [volume, setVolume] = useState(0), [fadeIn, setFadeIn] = useState(.5), [fadeOut, setFadeOut] = useState(.5), [noise, setNoise] = useState(1), [voice, setVoice] = useState(false);
  const [busy, setBusy] = useState(true), [status, setStatus] = useState('Loading your audio…'), [error, setError] = useState(''), [help, setHelp] = useState(false);
  useEffect(() => { callbacks.current.onBusyChange?.(busy); }, [busy]);
  const [snippet, setSnippet] = useState('');
  const [hasWaveform, setHasWaveform] = useState(false);
  useEffect(() => {
    if (renderTracks && hasWaveform) waveRef.current?.closest('.editor-track-lane')?.scrollIntoView({ block: 'nearest' });
  }, [hasWaveform, source.id]);
  const [chosenIds, setChosenIds] = useState<string[]>([]), chosenRef = useRef<string[]>([]);
  const [multiSelect, setMultiSelect] = useState(false), multiRef = useRef(false), blockedRef = useRef(busy);
  multiRef.current = multiSelect; blockedRef.current = busy; zoomLevel.current = zoom;
  const loopRef = useRef(loop), selectedRef = useRef(selection), activeRef = useRef(active), generation = useRef(0), abort = useRef<AbortController | null>(null);
  const previousLayout = useRef('[]');
  const targets = selection.filter(s => chosenIds.includes(s.id));
  useEffect(() => {
    if (!editor.lastAction) return;
    const timer = setTimeout(() => editorStore.setState({ lastAction: '' }), 5000);
    return () => clearTimeout(timer);
  }, [editor.lastAction]);
  const current = targets.find(s => s.id === active) || targets[0] || selection.find(s => s.id === active) || selection[0];
  useEffect(() => { loopRef.current = loop; selectedRef.current = selection; activeRef.current = active; }, [loop, selection, active]);
  const paintRegions = useCallback(() => {
    (regions.current?.getRegions() || []).forEach((region, index) => {
      const chosen = chosenRef.current.includes(region.id);
      region.setOptions({ color: chosen ? 'rgba(255,110,110,.16)' : 'rgba(159,176,195,.10)' });
      const element = region.element;
      if (!element) return;
      const part = (element.getAttribute('part') || '').replace(/\s*selection-active/g, '');
      element.setAttribute('part', part + (chosen ? ' selection-active' : ''));
      const select = element.querySelector<HTMLButtonElement>('[data-select-region]');
      select?.setAttribute('aria-pressed', String(chosen));
      select?.setAttribute('aria-label', `Select region ${index + 1}`);
      if (select) select.textContent = `${chosen ? '\u2713 ' : ''}${index + 1}`;
      element.querySelector('[data-remove-region]')?.setAttribute('aria-label', `Remove region ${index + 1}`);
    });
  }, []);
  const chooseRegions = useCallback((ids: string[], focus?: string) => {
    chosenRef.current = ids; setChosenIds(ids);
    if (focus) setActive(focus);
    paintRegions();
  }, [paintRegions]);
  const pickRegion = useCallback((region: Region, additive: boolean) => {
    const ids = chosenRef.current;
    chooseRegions(additive ? (ids.includes(region.id) ? ids.filter(id => id !== region.id) : [...ids, region.id]) : [region.id], region.id);
  }, [chooseRegions]);
  const synchronize = useCallback(() => {
    const list = regions.current?.getRegions() || [];
    const remaining = chosenRef.current.filter(id => list.some(region => region.id === id));
    if (remaining.length !== chosenRef.current.length) chooseRegions(remaining);
    for (const region of list) for (const side of ['start', 'end'] as const) {
      const handle = region.element?.querySelector<HTMLElement>(`[part*="region-handle-${side === 'start' ? 'left' : 'right'}"]`);
      handle?.setAttribute('aria-valuenow', region[side].toFixed(2));
      handle?.setAttribute('aria-valuemin', side === 'start' ? '0' : (region.start + .01).toFixed(2));
      handle?.setAttribute('aria-valuemax', side === 'start' ? (region.end - .01).toFixed(2) : String(surfer.current?.getDuration() || 0));
    }
    setSelection(list.map(r => ({ id: r.id, start: r.start, end: r.end })));
    paintRegions();
  }, [chooseRegions, paintRegions]);
  useEffect(() => {
    const ws = WaveSurfer.create({ container: waveRef.current!, waveColor: '#6FD6D9', progressColor: '#43b2b9', cursorWidth: 0, height: 230, barWidth: 2, barGap: 2, barRadius: 2, normalize: false, autoScroll: true, interact: true, plugins: [TimelinePlugin.create({ height: 32, style: { color: '#9FB0C3', fontSize: '14px', fontFamily: 'monospace' } })] });
    surfer.current = ws;
    engineCallback.current?.({ seek: fraction => { if (ws.getDecodedData()) ws.setTime(Math.max(0, Math.min(1, fraction)) * ws.getDuration()); else pendingSeek.current = fraction; }, pause: () => ws.pause(), play: () => { void ws.play(); } });
    const rp = ws.registerPlugin(RegionsPlugin.create()); regions.current = rp;
    const disableDrag = enableRegionDrawing(ws, rp, () => blockedRef.current || !!pinch.current, (region, additive) => pickRegion(region, additive || multiRef.current), synchronize);
    const removePlayhead = attachPlayhead(ws, () => blockedRef.current || !!pinch.current);
    rp.on('region-created', r => {
      if (r.id !== 'whole-track') rp.getRegions().find(region => region.id === 'whole-track' && region.start < .01 && region.end >= ws.getDuration() - .01)?.remove();
      r.setOptions({ drag: false });
      const content = document.createElement('div');
      const select = document.createElement('button');
      select.setAttribute('part', 'region-select');
      select.type = 'button'; select.dataset.selectRegion = '';
      select.addEventListener('click', event => { event.stopPropagation(); pickRegion(r, event.shiftKey || multiRef.current); });
      const remove = document.createElement('button');
      remove.setAttribute('part', 'region-remove');
      remove.type = 'button'; remove.dataset.removeRegion = ''; remove.textContent = '\u00d7'; remove.title = 'Remove selection';
      remove.addEventListener('click', event => { event.stopPropagation(); r.remove(); });
      for (const button of [select, remove]) {
        button.addEventListener('pointerdown', event => event.stopPropagation());
        button.addEventListener('dblclick', event => event.stopPropagation());
      }
      content.append(select, remove); r.setContent(content);
      let lastTap = 0, touchStart: { x: number; y: number } | null = null;
      r.element?.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch' && event.isPrimary) touchStart = { x: event.clientX, y: event.clientY };
      });
      r.element?.addEventListener('pointerup', event => {
        if (event.pointerType !== 'touch' || !touchStart) return;
        const tap = Math.hypot(event.clientX - touchStart.x, event.clientY - touchStart.y) < 8;
        touchStart = null;
        if (!tap) { lastTap = 0; return; }
        const now = performance.now();
        if (lastTap && now - lastTap < 350) { event.preventDefault(); event.stopPropagation(); r.remove(); }
        lastTap = now;
      });
      for (const side of ['start', 'end'] as const) {
        const handle = r.element?.querySelector<HTMLElement>(`[part*="region-handle-${side === 'start' ? 'left' : 'right'}"]`);
        if (!handle) continue;
        handle.tabIndex = 0;
        handle.setAttribute('role', 'slider');
        handle.setAttribute('aria-label', `Selection ${side} marker`);
        handle.setAttribute('aria-orientation', 'horizontal');
        handle.title = `Drag the ${side} marker, or use arrow keys`;
        handle.addEventListener('pointerdown', event => { if (!chosenRef.current.includes(r.id)) pickRegion(r, event.shiftKey || multiRef.current); });
        handle.addEventListener('keydown', e => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault(); e.stopPropagation();
          const lower = side === 'start' ? 0 : r.start + .01;
          const upper = side === 'start' ? r.end - .01 : ws.getDuration();
          const delta = (e.shiftKey ? 1 : .1) * (e.key === 'ArrowLeft' ? -1 : 1);
          const next = e.key === 'Home' ? lower : e.key === 'End' ? upper : r[side] + delta;
          r.setOptions({ [side]: Math.max(lower, Math.min(upper, next)) }); synchronize();
        });
      }
      synchronize();
    });
    rp.on('region-update', synchronize); rp.on('region-updated', synchronize); rp.on('region-removed', synchronize);
    rp.on('region-clicked', (r, e) => { e.stopPropagation(); pickRegion(r, e.shiftKey || multiRef.current); });
    rp.on('region-double-clicked', (r, e) => { e.preventDefault(); e.stopPropagation(); r.remove(); });
    const pause = () => ws.pause();
    ws.on('timeupdate', setPosition); ws.on('play', () => { callbacks.current.onPlay?.(pause); setPlaying(true); }); ws.on('pause', () => setPlaying(false)); ws.on('finish', () => setPlaying(false));
    ws.on('ready', d => setDuration(d));
    ws.on('audioprocess', t => { const chosen = selectedRef.current.filter(r => chosenRef.current.includes(r.id)); const r = chosen.find(s => s.id === activeRef.current) || chosen[0]; if (loopRef.current && r && t >= r.end) ws.setTime(r.start); });
    const resize = new ResizeObserver(([entry]) => {
      ws.setOptions({ height: Math.max(embedded ? 48 : 64, Math.floor(entry.contentRect.height) - 32) });
      if (ws.getDecodedData() && ws.getDuration() && entry.contentRect.width > 0) ws.zoom(Math.max(.01, entry.contentRect.width / ws.getDuration()) * zoomLevel.current);
    });
    resize.observe(waveRef.current!);
    const context = new AudioContext({ sampleRate: 44100 }); audioContext.current = context; let disposed = false;
    fetch(apiUrl(source.url!)).then(r => { if (!r.ok) throw new Error('This file expired. Convert it again to continue.'); return r.arrayBuffer(); }).then(b => context.decodeAudioData(b)).then(buffer => { if (disposed) return; original.current = { channels: Array.from({ length: buffer.numberOfChannels }, (_, i) => new Float32Array(buffer.getChannelData(i))), rate: buffer.sampleRate }; void context.close(); setBusy(false); }).catch(e => { if (!disposed) { setError(e.message); setBusy(false); } });
    request<{ voice_model: boolean }>('/health').then(h => setVoice(h.voice_model)).catch(() => {});
    return () => { disposed = true; engineCallback.current?.(null); generation.current++; abort.current?.abort(); resize.disconnect(); disableDrag(); removePlayhead(); ws.destroy(); if (context.state !== 'closed') void context.close(); };
  }, [source.url, synchronize, pickRegion]);
  useEffect(() => {
    if (!original.current || !surfer.current) return;
    const gen = ++generation.current; abort.current?.abort(); abort.current = new AbortController();
    let stopped = false;
    const reload = async () => {
      setBusy(true); setError(''); surfer.current?.pause();
      try {
        let blob: Blob;
        const operations = before ? [] : editor.operations;
        if (operations.some(op => op.type === 'noise' || op.type === 'voice')) {
          setStatus('Rendering effect preview…'); const job = await render(source.id, operations, 'wav', true);
          const result = await watch(job.id, p => { if (!stopped) setStatus(`${p.stage} · ${Math.round(p.progress)}%`); }, abort.current!.signal);
          const res = await fetch(apiUrl(result.url!), { signal: abort.current!.signal }); if (!res.ok) throw new Error('Preview expired. Please retry.'); blob = await res.blob();
        } else {
          setStatus('Updating preview…'); const data = processSamples(original.current!.channels, original.current!.rate, operations); blob = toWav(data, original.current!.rate);
        }
        if (stopped || gen !== generation.current) return;
        const layout = JSON.stringify(operations.filter(op => op.type === 'trim' || op.type === 'cut'));
        const sameLayout = previousLayout.current === layout;
        const keepChosen = [...chosenRef.current];
        const oldTime = surfer.current?.getCurrentTime() || 0;
        const oldScroll = surfer.current?.getScroll() || 0;
        // Keep the displayed waveform and regions until the replacement is ready.
        await surfer.current!.loadBlob(blob);
        if (stopped || gen !== generation.current) return;
        previousLayout.current = layout;
        if (!sameLayout) regions.current?.clearRegions();
        const kept = regions.current?.getRegions() || [];
        if (!kept.length) { regions.current?.addRegion({ id: 'whole-track', start: 0, end: surfer.current!.getDuration(), minLength: .01, drag: false }); chooseRegions(['whole-track'], 'whole-track'); }
        else chooseRegions(keepChosen.filter(id => kept.some(r => r.id === id)), keepChosen[0]);
        const nextTime = pendingSeek.current === undefined ? oldTime : pendingSeek.current * surfer.current!.getDuration();
        pendingSeek.current = undefined;
        surfer.current?.setTime(Math.min(nextTime, surfer.current.getDuration()));
        surfer.current?.setScroll(oldScroll);
        setHasWaveform(true); setStatus('');
        if (!before) callbacks.current.onPreview?.({ blob, peaks: surfer.current!.exportPeaks(), duration: surfer.current!.getDuration() });
      } catch (e) { if (!stopped) setError((e as Error).message); } finally { if (!stopped) setBusy(false); }
    };
    void reload(); return () => { stopped = true; };
  // Initial decode sets busy=false, which allows this effect to load the waveform once.
  }, [editor.operations, before, source.id, original.current]);
  useEffect(() => { if (surfer.current?.getDecodedData() && duration) surfer.current.zoom(Math.max(.01, (waveRef.current?.clientWidth || 800) / duration) * zoom); }, [zoom, duration]);
  function apply(type: Tool = tool) {
    if (busy || before) return;
    if (selection.length && !targets.length) { setError('Click a region, or Shift-click several regions, before applying an edit.'); return; }
    const selected = selection.length ? targets : [{ id: 'all', start: 0, end: duration }];
    if ((type === 'cut' || type === 'trim') && !selection.length) { setError('Drag on the waveform to mark the part you want to keep or cut.'); return; }
    if (type === 'trim' && targets.length > 1) { setError('Trim keeps one region. Select one region, or use Cut to remove several.'); return; }
    // Reject overlapping destructive ranges; reverse order keeps later coordinates stable.
    const sorted = [...selected].sort((a, b) => a.start - b.start);
    if (sorted.some((s, i) => i > 0 && s.start < sorted[i - 1].end)) { setError('These regions overlap. Adjust the handles so each part is selected once.'); return; }
    if (type === 'cut' && selected.reduce((n, r) => n + r.end - r.start, 0) >= duration - .001) { setError('Select a smaller region so some audio remains.'); return; }
    const ops = (type === 'cut' ? sorted.reverse() : sorted).map(r => ({ type, start: r.start, end: r.end, value: type === 'volume' || type === 'voice' ? volume : type === 'noise' ? noise : type === 'fade' ? fadeIn : 0, ...(type === 'fade' ? { fadeOut } : {}) } satisfies Operation));
    editor.apply(ops); setError('');
  }
  const applyRef = useRef(apply); applyRef.current = apply;
  useEffect(() => { const key = (e: KeyboardEvent) => { if (!enabled.current) return; if ((e.target as HTMLElement).closest('input, textarea, select, button')) return; if (e.code === 'Space') { e.preventDefault(); void surfer.current?.playPause(); } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) editorStore.getState().redo(); else editorStore.getState().undo(); } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); editorStore.getState().redo(); } if (e.key === 'Delete') { e.preventDefault(); applyRef.current('cut'); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  async function save() { if (onCommit) { onCommit(); return; } setBusy(true); setError(''); try { const job = await render(source.id, editor.operations, 'wav', true); const result = await watch(job.id, p => setStatus(`${p.stage} · ${Math.round(p.progress)}%`)); onSave(result); } catch (e) { setError((e as Error).message); setBusy(false); } }
  async function previewEffect() {
    setBusy(true); setError(''); setStatus('Rendering a short effect preview…'); setSnippet('');
    const start = current?.start || 0, end = Math.min(current?.end || duration, start + 8);
    const op: Operation = { type: tool as 'noise' | 'voice', start, end, value: tool === 'noise' ? noise : volume };
    try {
      const job = await render(source.id, [...editor.operations, op], 'wav', true, [start, end]);
      const result = await watch(job.id, p => setStatus(`${p.stage} · ${Math.round(p.progress)}%`));
      setSnippet(apiUrl(result.url!));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); setStatus(''); }
  }
  function updateTime(side: 'start' | 'end', value: number) { if (!current || !Number.isFinite(value)) return; const start = side === 'start' ? value : current.start, end = side === 'end' ? value : current.end; if (start < 0 || start >= end || end > duration) return; regions.current?.getRegions().find(r => r.id === current.id)?.setOptions({ start, end }); synchronize(); }
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const toolLabel = tools.find(t => t.id === tool)!.label;
  const descriptions: Record<Tool, string> = {
    trim: 'Keep the audio between your markers.', cut: 'Remove the selection and smooth the join.',
    volume: 'Adjust the selection. A limiter keeps samples in range.', fade: 'Ease the selection in and out.',
    noise: 'Reduce steady background noise in the selection.',
    voice: voice ? 'Adjust the separated vocals without changing the music.' : 'The optional voice model is not enabled on this server.',
  };
  const wholeTrack = !selection.length || (targets.length === 1 && current.start < .01 && current.end >= duration - .01);
  const waveform = <section className="wave-workspace" aria-hidden={embedded && !embedded.active ? true : undefined} aria-label="Waveform editor" aria-busy={busy}>
          <div className="wave-caption"><span><span className="track-indicator" />{before ? 'ORIGINAL AUDIO' : 'YOUR AUDIO'}</span><span><button className="multi-select-toggle" aria-label="Select multiple regions" aria-pressed={multiSelect} onClick={() => setMultiSelect(!multiSelect)} title="Toggle multiple selection (or hold Shift)"><Check size={13} />Multi</button>{time(duration)} &middot; STEREO</span></div>
          <div ref={waveRef} className="wave-container" onTouchStart={e => { if (e.touches.length === 2) pinch.current = { distance: Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY), zoom }; }} onTouchMove={e => { if (e.touches.length === 2 && pinch.current) { const distance = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); setZoom(Math.max(1, Math.min(12, pinch.current.zoom * distance / pinch.current.distance))); } }} onTouchEnd={() => { pinch.current = null; }} />
          {busy && <div className={hasWaveform ? 'wave-update-status' : 'wave-loading'} role="status"><LoaderCircle className="spin" size={hasWaveform ? 14 : 21} />{status || 'Updating audio...'}</div>}
          <div className="wave-hint">Drag the white playhead to seek. Shift-click regions to edit together.</div>
        </section>;
  const toolbar = <>
      <div className="studio-toolbar">
        <div>
          {!embedded && <button className="icon-button" onClick={onHome} aria-label={backLabel} title={backLabel}><ChevronLeft size={20} /></button>}
          <span className="workspace-label">Studio</span><span className="nav-divider" />
          <button className="icon-button history-button" aria-label="Undo" title={editor.history.length ? `Undo ${describeEdit(editor.history.at(-1)!, editor.operations)} (Ctrl+Z)` : 'Undo (Ctrl+Z)'} onClick={editor.undo} disabled={!editor.history.length || busy}><Undo2 size={18} /><span>Undo</span></button>
          <button className="icon-button history-button" aria-label="Redo" title={editor.future.length ? `Redo ${describeEdit(editor.operations, editor.future[0])} (Ctrl+Shift+Z)` : 'Redo (Ctrl+Shift+Z)'} onClick={editor.redo} disabled={!editor.future.length || busy}><Redo2 size={18} /><span>Redo</span></button>
          <button className="icon-button" aria-label="Reset edits" title="Reset edits" onClick={() => { if (confirm('Reset all edits? You can undo this.')) editor.reset(); }} disabled={!editor.operations.length || busy}><RotateCcw size={17} /></button>
        </div>
        <div className="toolbar-right"><div className="before-after"><button className={before ? 'active' : ''} onClick={() => setBefore(true)} disabled={busy}>Before</button><button className={!before ? 'active' : ''} onClick={() => setBefore(false)} disabled={busy}>After</button></div><button className="icon-button" aria-label="Quick tips" title="Quick tips" onClick={() => setHelp(!help)} aria-expanded={help}><CircleHelp size={19} /></button></div>
      </div>
      {editor.lastAction && <div className="history-feedback" role="status" aria-live="polite">{editor.lastAction}</div>}
      {help && <aside className="tip-box"><button className="icon-button" aria-label="Close quick tips" onClick={() => setHelp(false)}><X size={17} /></button><h2>Play and select independently</h2><p>Drag the white playhead to choose where playback starts. Drag the coral markers or drag across the waveform to mark audio.</p><p>Click a region to select it. Shift-click more regions to group them, or turn on Multi on a phone. Red regions receive the edit; dim regions stay unchanged.</p><p>Use a region's cancel button, or double-click/double-tap it, to remove the selection without deleting audio. Tab to any marker and use arrow keys to move it.</p><p>Space: play/pause / Ctrl+Z: undo / Ctrl+Shift+Z: redo / Delete: cut selection. Pinch or use zoom to get closer.</p></aside>}
  </>;
  const controls = (
        <div className="studio-controls"><div className="transport">
          <div><button className="play-button" aria-label={embedded ? (playing ? 'Pause selected track' : 'Play selected track') : (playing ? 'Pause audio' : 'Play audio')} disabled={busy} onClick={() => { void surfer.current?.playPause(); }}>{playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}</button>{embedded && <small className="selected-play-label">Selected</small>}<span className="time-readout">{time(position)}<em> / {time(duration)}</em></span><button className={`icon-button ${loop ? 'toggled' : ''}`} aria-label="Loop selected region" aria-pressed={loop} onClick={() => setLoop(!loop)}><Repeat2 size={19} /></button></div>
          <div className="zoom-controls"><button className="icon-button" aria-label="Zoom out" onClick={() => setZoom(Math.max(1, zoom / 1.5))}><ZoomOut size={18} /></button><input type="range" aria-label="Waveform zoom" min={1} max={12} step={.1} value={zoom} onChange={e => setZoom(+e.target.value)} /><button className="icon-button" aria-label="Zoom in" onClick={() => setZoom(Math.min(12, zoom * 1.5))}><ZoomIn size={18} /></button></div>
        </div>
        <section className="selection-panel" aria-label="Selection timing">
          {selection.length > 1 ? <label className="region-picker">{targets.length} selected<select value={current.id} onChange={e => chooseRegions([e.target.value], e.target.value)}>{selection.map((r, i) => <option value={r.id} key={r.id}>Region {i + 1}{chosenIds.includes(r.id) ? ' (selected)' : ''}</option>)}</select></label> : <span className="selection-scope">{wholeTrack ? 'Whole track' : targets.length ? 'Selection' : 'Not selected'}<small>{current ? `${(current.end - current.start).toFixed(2)}s` : `${duration.toFixed(2)}s`}</small></span>}
          <label>Start <span className="sr-only">(seconds)</span><input aria-label="Start (seconds)" type="number" min={0} max={duration} step={.01} value={current ? +current.start.toFixed(2) : 0} disabled={!current || busy} onChange={e => updateTime('start', +e.target.value)} /></label>
          <label>End <span className="sr-only">(seconds)</span><input aria-label="End (seconds)" type="number" min={0} max={duration} step={.01} value={current ? +current.end.toFixed(2) : +duration.toFixed(2)} disabled={!current || busy} onChange={e => updateTime('end', +e.target.value)} /></label>
          <button className="icon-button" aria-label="Clear selection" title="Clear selection" disabled={busy || !selection.length} onClick={() => regions.current?.clearRegions()}><X size={17} /></button>
        </section>
        </div>
  );
  const toolsPanel = <>
      <section className="tools-panel" aria-label="Editing tools">
        <div className="tools-heading"><SlidersHorizontal size={16} />Edit audio<span>{wholeTrack ? 'Whole track' : `${targets.length} selected`}</span></div>
        <div className="tool-tabs" role="tablist" aria-label="Audio tools">{tools.map(t => <button role="tab" aria-selected={tool === t.id} key={t.id} onClick={() => { setTool(t.id); setVolume(0); setSnippet(''); }} className={tool === t.id ? 'active' : ''}><t.icon size={19} /><span>{t.label}</span></button>)}</div>
        <div className="tool-body">
          <div className="tool-settings">
          <div className="tool-description"><h2>{toolLabel}</h2><p>{descriptions[tool]}</p></div>
          {(tool === 'volume' || tool === 'voice') && <label className="slider-label">{tool === 'voice' ? 'Voice level' : 'Volume'}<span>{volume > 0 ? '+' : ''}{volume} dB</span><input type="range" aria-label={tool === 'voice' ? 'Voice level' : 'Volume'} min={-30} max={12} step={1} value={volume} onChange={e => setVolume(+e.target.value)} disabled={tool === 'voice' && !voice} /></label>}
          {tool === 'fade' && <div className="fade-fields"><label>Fade in (seconds)<input type="number" min={0} max={30} step={.1} value={fadeIn} onChange={e => setFadeIn(Math.max(0, Math.min(30, +e.target.value)))} /></label><label>Fade out (seconds)<input type="number" min={0} max={30} step={.1} value={fadeOut} onChange={e => setFadeOut(Math.max(0, Math.min(30, +e.target.value)))} /></label></div>}
          {tool === 'noise' && <label className="noise-field">Reduction<select value={noise} onChange={e => setNoise(+e.target.value)}><option value={0}>Off</option><option value={1}>Light</option><option value={2}>Medium</option><option value={3}>Strong</option></select></label>}
          {(tool === 'noise' || tool === 'voice') && <div className="effect-preview"><button className="secondary" onClick={() => void previewEffect()} disabled={busy || before || (selection.length > 0 && !targets.length) || (tool === 'voice' && !voice)}>Preview 8 seconds</button>{snippet && <audio controls src={snippet} aria-label="Short effect preview" />}</div>}
          </div>
          <button className="primary apply-tool" onClick={() => apply()} disabled={busy || before || (selection.length > 0 && !targets.length) || (tool === 'voice' && !voice)}>{tool === 'noise' || tool === 'voice' ? 'Apply & preview' : `Apply ${toolLabel.toLowerCase()}`}</button>
        </div>
      </section>
      {error && <div className="error-box studio-error" role="alert"><p>{error}</p><div><button className="text-button" onClick={editor.undo}>Undo last edit</button><button className="text-button" onClick={() => setError('')}>Dismiss</button></div></div>}
      <div className="studio-footnote"><span><Check size={14} />Original stays untouched</span><span>{editor.operations.length} edits &middot; Files expire 1 hour after import</span></div>
  </>;
  if (embedded) return <>{waveform}{embedded.active && <>{embedded.toolbar && createPortal(toolbar, embedded.toolbar)}{embedded.controls && createPortal(controls, embedded.controls)}{embedded.tools && createPortal(toolsPanel, embedded.tools)}</>}</>;
  return <div className={`studio-shell studio-compact${renderTracks ? ' multi-track-studio' : ''}`}>
    <header className="studio-header">
      <Brand onClick={onHome} />
      <span className="studio-file"><AudioLines size={17} />{source.title}</span>
      <div><Theme /><button className="primary" disabled={busy || before} onClick={() => void save()}><Save size={17} />{saveLabel}</button></div>
    </header>
    <main id="main" className="studio-main">
      {toolbar}
      <div className="studio-stage">
        {renderTracks ? renderTracks(waveform, busy) : waveform}
        {controls}
      </div>
      {toolsPanel}
    </main>
  </div>;
}
