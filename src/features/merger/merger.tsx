'use client';
import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ArrowDown, ArrowUp, AudioLines, Check, Combine, Download, FileAudio, Link2, LoaderCircle, Plus, RotateCcw, Scissors, Upload, X } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import { SiteFooter } from '@/components/site-footer';
import { config, time, type Job, type Operation } from '@/config';
import { apiUrl, request, watch } from '@/features/convert/api';
import { DownloadSheet } from '@/features/export/download-sheet';
import type { ProjectTrack } from './project-editor';
import { isAudible, type ProjectMode } from './project-audio';
import { TrackWaveform, type TrackPreview } from './track-waveform';
import './merger.css';

const ProjectEditor = dynamic(() => import('./project-editor'), { ssr: false, loading: () => <div className="studio-loading"><LoaderCircle className="spin" />Opening track editor...</div> });
type TrackInput = { url: string; file?: never } | { file: File; url?: never };
type Track = ProjectTrack & { input?: TrackInput; preview?: Job };
const emptyEdits = () => ({ operations: [] as Operation[], history: [] as Operation[][], future: [] as Operation[][], saved: '[]' });
function editedDuration(duration: number, operations: Operation[]) {
  for (const op of operations) {
    const start = Math.min(duration, op.start), end = Math.min(duration, op.end);
    if (op.type === 'trim') duration = Math.max(0, end - start);
    if (op.type === 'cut') duration -= Math.max(0, end - start);
  }
  return duration;
}

export default function Merger() {
  const [tracks, setTracks] = useState<Track[]>([]), [links, setLinks] = useState(''), [files, setFiles] = useState<File[]>([]);
  const [rights, setRights] = useState(false), [title, setTitle] = useState('My merged song'), [error, setError] = useState('');
  const [busy, setBusy] = useState<'import' | 'merge' | null>(null), [progress, setProgress] = useState('');
  const [merged, setMerged] = useState<Job | null>(null), [download, setDownload] = useState(false), [editing, setEditing] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null), abort = useRef<AbortController | null>(null), activePlayer = useRef<(() => void) | null>(null);
  const mergedAudio = useRef<HTMLAudioElement>(null);
  const [dragging, setDragging] = useState(false);
  const [adding, setAdding] = useState(true);
  const [mode, setMode] = useState<ProjectMode>('sequence');
  const importBusy = useRef(busy); importBusy.current = busy;
  useEffect(() => {
    if (!editing || !adding) return;
    const dialog = document.querySelector<HTMLElement>('.project-import-dialog');
    const previous = document.activeElement as HTMLElement | null;
    dialog?.querySelector<HTMLElement>('textarea, input, button')?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !importBusy.current) { event.preventDefault(); setAdding(false); }
      if (event.key !== 'Tab') return;
      const items = Array.from(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled),textarea:not(:disabled),input:not(:disabled):not([type=file]),select:not(:disabled),[tabindex="0"]') || []).filter(item => item.getClientRects().length);
      if (!items.length) { event.preventDefault(); dialog?.focus(); return; }
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0].focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); previous?.focus(); };
  }, [editing, adding]);
  const trackSection = useRef<HTMLElement>(null), resultSection = useRef<HTMLElement>(null);
  useEffect(() => { if (!tracks.length && !editing) setAdding(true); }, [tracks.length, editing]);
  useEffect(() => { if (merged) resultSection.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [merged?.id]);
  useEffect(() => () => { abort.current?.abort(); activePlayer.current?.(); }, []);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (editing && (tracks.some(track => JSON.stringify(track.edits.operations) !== track.edits.saved))) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [editing, tracks]);

  const readyTracks = tracks.filter(track => track.status === 'ready');
  const durations = readyTracks.map(track => editedDuration(track.source!.duration || 0, track.edits.operations));
  const total = mode === 'together' ? Math.max(0, ...durations) : durations.reduce((sum, duration) => sum + duration, 0);
  function patch(key: string, values: Partial<Track>) { setTracks(all => all.map(track => track.key === key ? { ...track, ...values } : track)); }
  function chooseFiles(chosen: File[]) {
    if (chosen.some(file => file.size > config.maxBytes || !config.accepted.split(',').some(extension => file.name.toLowerCase().endsWith(extension)))) {
      setError('Choose audio or video files under 200 MB each, such as MP3, WAV, M4A or MP4.'); return;
    }
    if (tracks.length + files.length + chosen.length > 10) { setError('Add up to 10 tracks to one song.'); return; }
    setFiles(all => [...all, ...chosen]); setError('');
  }
  async function importBatch(batch: Track[]) {
    setBusy('import'); setError(''); setMerged(null); activePlayer.current?.();
    const controller = new AbortController(); abort.current = controller;
    const keys = new Set(batch.map(track => track.key));
    let imported = false;
    requestAnimationFrame(() => trackSection.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    for (const track of batch) {
      if (controller.signal.aborted) break;
      patch(track.key, { status: 'importing', stage: 'Sending to audio worker...', error: undefined });
      try {
        let job: Job;
        if (track.input?.file) {
          const data = new FormData(); data.append('file', track.input.file); data.append('rights', 'true');
          job = await request('/upload', { method: 'POST', body: data, signal: controller.signal });
        } else {
          job = await request('/convert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: track.input?.url, rights: true }), signal: controller.signal });
        }
        const source = await watch(job.id, update => patch(track.key, { stage: `${update.stage}${update.progress > 5 ? ` · ${Math.round(update.progress)}%` : ''}` }), controller.signal);
        patch(track.key, { status: 'ready', source, title: source.title || track.title, input: undefined, stage: undefined });
        imported = true;
      } catch (reason) {
        patch(track.key, { status: 'error', error: controller.signal.aborted ? 'Import cancelled. Retry when ready.' : (reason as Error).message });
      }
    }
    if (controller.signal.aborted) setTracks(all => all.map(track => keys.has(track.key) && (track.status === 'waiting' || track.status === 'importing') ? { ...track, status: 'error', error: 'Import cancelled. Retry when ready.' } : track));
    setLinks(''); setFiles([]); setRights(false); if (fileInput.current) fileInput.current.value = '';
    if (imported) setAdding(false);
    setBusy(null);
  }
  function addTracks() {
    const urls = links.split(/\r?\n/).map(url => url.trim()).filter(Boolean);
    if (!urls.length && !files.length) { setError('Paste a link or choose files to add your first tracks.'); return; }
    if (!rights) { setError('Please confirm that you have the right to use these tracks.'); return; }
    if (tracks.length + urls.length + files.length > 10) { setError('Add up to 10 tracks to one song.'); return; }
    const inputs: TrackInput[] = [...urls.map(url => ({ url })), ...files.map(file => ({ file }))];
    const added: Track[] = inputs.map(input => ({ key: crypto.randomUUID(), title: input.file?.name || input.url || 'New track', status: 'waiting', input, edits: emptyEdits() }));
    setTracks(all => [...all, ...added]); void importBatch(added);
  }
  function move(key: string, direction: number) {
    activePlayer.current?.(); setMerged(null);
    setTracks(all => { const list = [...all], index = list.findIndex(track => track.key === key), next = index + direction; if (next >= 0 && next < list.length) [list[index], list[next]] = [list[next], list[index]]; return list; });
  }
  function edit(track: Track) { activePlayer.current?.(); setAdding(false); setEditing(track.key); }
  function removeTrack(key: string) { activePlayer.current?.(); setTracks(all => all.filter(track => track.key !== key)); setMerged(null); }
  function leaveEditor() {
    setTracks(all => all.map(track => ({ ...track, edits: { ...track.edits, saved: JSON.stringify(track.edits.operations) } })));
    setMerged(null); setEditing(null);
  }
  async function merge() {
    if (tracks.length < 2 || tracks.some(track => track.status !== 'ready') || total > 900) return;
    activePlayer.current?.(); setBusy('merge'); setError(''); setProgress('Preparing your tracks...');
    const controller = new AbortController(); abort.current = controller;
    try {
      const job = await request<Job>('/merge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal, body: JSON.stringify({ title: title.trim() || 'My merged song', mode, tracks: tracks.map(track => ({ source: track.source!.id, operations: track.edits.operations, muted: !isAudible(track, tracks) })) }) });
      const result = await watch(job.id, update => setProgress(`${update.stage} · ${Math.round(update.progress)}%`), controller.signal);
      setMerged(result);
    } catch (reason) { if (!controller.signal.aborted) setError((reason as Error).message); }
    finally { setBusy(null); setProgress(''); }
  }

  const importControls = (<section id="merge-import-controls" className="merge-import" aria-label="Add tracks">
        <div className="merge-link-input"><label htmlFor="merge-links"><Link2 size={17} />Paste links</label><textarea id="merge-links" autoComplete="off" value={links} onChange={event => setLinks(event.target.value)} disabled={!!busy} rows={3} placeholder={'One public video or audio link per line\nYouTube, TikTok, Instagram, Facebook and more'} /><small>Each link becomes a separate track.</small></div>
        <div className={`merge-file-input ${dragging ? 'dragging' : ''}`} onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); if (!busy) chooseFiles(Array.from(event.dataTransfer.files)); }}><Upload size={25} /><strong>Or add files from your device</strong><p>Drop multiple audio or video files here.</p><button className="secondary" disabled={!!busy} onClick={() => fileInput.current?.click()}>Choose files</button><small>MP3, WAV, M4A, MP4 and more</small><input ref={fileInput} className="sr-only" type="file" multiple accept={config.accepted} aria-label="Choose merger files" onChange={event => { chooseFiles(Array.from(event.target.files || [])); event.target.value = ''; }} /></div>
        {files.length > 0 && <div className="merge-file-list" aria-label="Selected files">{files.map((file, index) => <span key={`${file.name}-${index}`}><FileAudio size={14} /><span>{file.name}</span><button disabled={!!busy} aria-label={`Remove ${file.name}`} onClick={() => setFiles(all => all.filter((_, position) => position !== index))}><X size={14} /></button></span>)}</div>}
        <div className="merge-import-bottom"><label className="rights"><input type="checkbox" checked={rights} onChange={event => setRights(event.target.checked)} disabled={!!busy} />I have the right to use these tracks.</label><button className="primary" disabled={!!busy} onClick={addTracks}>{busy === 'import' ? <LoaderCircle className="spin" size={17} /> : <Plus size={17} />}{busy === 'import' ? 'Adding tracks...' : 'Add tracks'}</button></div>
      </section>);
  if (editing) return <ProjectEditor tracks={tracks} initialTrack={editing} title={title} mode={mode} onMode={value => { setMode(value); setMerged(null); }} onChange={patch} onRemove={removeTrack} onMove={move} onDone={leaveEditor} onAdd={() => setAdding(true)} onRetry={key => { const track = tracks.find(item => item.key === key); if (track) void importBatch([track]); }} importing={!!busy}
    imports={adding ? <div className="project-import-overlay"><section className="project-import-dialog" role="dialog" tabIndex={-1} aria-modal="true" aria-label="Add tracks to project"><div className="project-import-heading"><h2>Add tracks</h2><button className="icon-button" aria-label="Close add tracks" disabled={!!busy} onClick={() => setAdding(false)}><X size={18} /></button></div>{importControls}{error && <p className="error-box" role="alert">{error}</p>}{busy === 'import' && <button className="text-button" onClick={() => abort.current?.abort()}>Cancel import</button>}{busy === 'import' && <div role="status">{tracks.filter(track => track.status !== 'ready').map(track => <p key={track.key}>{track.title}: {track.error || track.stage || 'Waiting'}</p>)}</div>}</section></div> : null} />;
  return <div className="site-shell merger-shell">
    <SiteHeader current="merger" />
    <main id="main" className="merger-main">
      <div className="merger-intro"><span className="section-kicker"><Combine size={16} /> MP3 MERGER</span><h1>Your tracks. <span>One song.</span></h1><p>Add links or files, edit each track, and arrange them in the order you want.</p></div>
      {!!tracks.length && <button className="secondary merge-add-toggle" aria-expanded={adding} aria-controls="merge-import-controls" disabled={!!busy} onClick={() => setAdding(value => !value)}><Plus size={16} />{adding ? 'Hide inputs' : 'Add more tracks'}</button>}
      {adding && importControls}
      <section ref={trackSection} className="merge-tracks" aria-labelledby="track-heading"><div className="merge-track-heading"><h2 id="track-heading">Your tracks <span>{tracks.length}/10</span></h2><button className="secondary" disabled={!!busy || !readyTracks.length || readyTracks.length !== tracks.length} onClick={() => edit(readyTracks[0])}><Scissors size={16} />Edit tracks</button></div>
        {!tracks.length && <div className="merge-empty"><AudioLines size={34} /><strong>Your song starts here</strong><p>Add two or more tracks above. Edit them individually, then join them into one file.</p></div>}
        <ol className="merge-track-list">{tracks.map((track, index) => <li className={`merge-track ${track.status}`} key={track.key} aria-label={`Track ${index + 1}: ${track.title}`}><div className="merge-track-top"><span className="track-number">{String(index + 1).padStart(2, '0')}</span><div className="merge-track-title"><span>TRACK {index + 1}</span><h3>{track.title}</h3><small>{track.source ? `${time(editedDuration(track.source.duration || 0, track.edits.operations))} · ${track.edits.operations.length ? `${track.edits.operations.length} ${track.edits.operations.length === 1 ? 'edit' : 'edits'} saved` : 'Original audio'}` : track.status === 'waiting' ? 'Waiting to import' : track.stage}</small></div><div className="merge-track-buttons"><button className="icon-button" aria-label={`Move track ${index + 1} up`} disabled={!!busy || index === 0} onClick={() => move(track.key, -1)}><ArrowUp size={17} /></button><button className="icon-button" aria-label={`Move track ${index + 1} down`} disabled={!!busy || index === tracks.length - 1} onClick={() => move(track.key, 1)}><ArrowDown size={17} /></button><button className="icon-button" aria-label={`Remove track ${index + 1}`} disabled={!!busy} onClick={() => removeTrack(track.key)}><X size={17} /></button></div></div>
          {track.status === 'ready' && track.source && <div className="merge-track-audio"><TrackWaveform audio={track.preview || track.source} preview={track.localPreview} onPlay={pause => { mergedAudio.current?.pause(); if (activePlayer.current !== pause) activePlayer.current?.(); activePlayer.current = pause; }} /></div>}
          {(track.status === 'importing' || track.status === 'waiting') && <div className="track-import-progress"><LoaderCircle className="spin" size={16} />{track.status === 'waiting' ? 'This track is next in the queue.' : track.stage}</div>}
          {track.status === 'error' && <div className="track-import-error"><p role="alert">{track.error}</p><button className="text-button" disabled={!!busy} onClick={() => void importBatch([track])}><RotateCcw size={14} />Retry track</button></div>}
        </li>)}</ol>
        {busy === 'import' && <button className="text-button" onClick={() => abort.current?.abort()}>Cancel import</button>}
      </section>
      {error && <p className="error-box" role="alert">{error}</p>}
      {merged && <section ref={resultSection} className="merge-result" aria-label="Merged song"><div><Check size={22} /><span><strong>{merged.title}</strong><small>Your complete song · {time(merged.duration || 0)}</small></span></div><audio ref={mergedAudio} controls src={apiUrl(merged.url!)} aria-label="Merged song preview" onPlay={() => activePlayer.current?.()} /><button className="primary" onClick={() => setDownload(true)}><Download size={17} />Download song</button></section>}
      <div className="merge-bottom"><label htmlFor="merge-title">Song name<input id="merge-title" value={title} maxLength={120} disabled={!!busy} onChange={event => { setTitle(event.target.value); setMerged(null); }} /></label><div className="merge-total"><strong>{readyTracks.length} {readyTracks.length === 1 ? 'track' : 'tracks'} · {time(total)}</strong><span className={total > 900 ? 'over-limit' : ''}>{total > 900 ? 'Trim tracks to 15 minutes total' : 'Up to 10 tracks · 15 minutes total'}</span></div><button className="primary" disabled={!!busy || tracks.length < 2 || readyTracks.length !== tracks.length || total > 900} onClick={() => void merge()}>{busy === 'merge' ? <LoaderCircle className="spin" size={18} /> : <Combine size={18} />}{busy === 'merge' ? 'Merging...' : 'Merge tracks'}</button>{progress && <p role="status">{progress}</p>}</div>
      <p className="merge-footnote">{mode === 'sequence' ? 'Tracks join end to end.' : 'Tracks play together in a balanced mix.'} Mute and Solo apply to the download. Files expire one hour after import; the merged song shares the earliest track expiry.</p>
    </main>
    <SiteFooter />
    {merged && <DownloadSheet open={download} onClose={() => setDownload(false)} source={merged} />}
  </div>;
}
