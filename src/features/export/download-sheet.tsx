'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, Download, LoaderCircle, X } from 'lucide-react';
import { config, type Job, type Operation } from '@/config';
import { apiUrl, render, watch } from '@/features/convert/api';
export function DownloadSheet({ open, onClose, source, operations = [] }: { open: boolean; onClose: () => void; source: Job; operations?: Operation[] }) {
  const [quality, setQuality] = useState('mp3-192'), [busy, setBusy] = useState(false), [status, setStatus] = useState(''), [error, setError] = useState(''), [done, setDone] = useState(false);
  const defaultName = `${source.title || 'audio'}${operations.length ? '_edit' : ''}`;
  const [filename, setFilename] = useState(defaultName);
  useEffect(() => { setFilename(defaultName); }, [source.id, defaultName]);
  const extension = config.qualities.find(q => q.id === quality)!.extension;
  const safeName = (filename.trim() || defaultName).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || 'audio';
  const dialog = useRef<HTMLDialogElement>(null), abort = useRef<AbortController | null>(null);
  useEffect(() => { if (open && !dialog.current?.open) { dialog.current?.showModal(); setDone(false); setError(''); } else if (!open) dialog.current?.close(); }, [open]);
  useEffect(() => () => abort.current?.abort(), []);
  let duration = source.duration || 0;
  for (const op of operations) { if (op.type === 'trim') duration = op.end - op.start; if (op.type === 'cut') duration -= op.end - op.start; }
  async function download() {
    setBusy(true); setError(''); setDone(false); abort.current = new AbortController();
    try {
      setStatus('Preparing your download…');
      const job = await render(source.id, operations, quality);
      const ready = await watch(job.id, p => setStatus(`${p.stage} · ${Math.round(p.progress)}%`), abort.current.signal);
      const response = await fetch(apiUrl(`${ready.url}?download=true`), { signal: abort.current.signal });
      if (!response.ok) throw new Error('The download could not be prepared. Please retry.');
      const blob = await response.blob(), url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = `${safeName.replace(/\.(mp3|wav|m4a)$/i, '')}.${extension}`; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000); setDone(true); setStatus('Downloaded');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="download-sheet" onCancel={onClose} onClose={onClose} onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}><div className="sheet-inner"><div className="download-header"><div className="sheet-top"><div className="step-icon aqua"><Download size={24} /></div><button className="icon-button" aria-label="Close download options" onClick={onClose}><X size={20} /></button></div><h2>Good sound, to go.</h2><p>Choose the right fit for your next idea.</p><label className="download-filename">File name<div><input aria-label="File name" value={filename} onChange={e => { setFilename(e.target.value); setDone(false); }} disabled={busy} maxLength={200} /><span>.{extension}</span></div></label><button className="primary download-main" onClick={() => void download()} disabled={busy}>{busy ? <LoaderCircle size={18} className="spin" /> : done ? <Check size={18} /> : <Download size={18} />}{busy ? 'Preparing audio…' : done ? 'Download again' : 'Download audio'}</button><p className="download-status" role="status">{status}</p></div><fieldset disabled={busy}><legend className="sr-only">Audio quality</legend>{config.qualities.map(q => <label key={q.id} className={`quality-option ${quality === q.id ? 'selected' : ''}`}><input name="quality" type="radio" value={q.id} checked={quality === q.id} onChange={() => { setQuality(q.id); setDone(false); }} /><span><strong>{q.title}<small>{q.detail}</small></strong><span>{q.label}</span></span><b>~{(Math.max(0, duration) * q.kbps / 8 / 1000).toFixed(1)} MB</b></label>)}</fieldset><p className="quality-note">A higher setting cannot add detail that the original audio does not have.</p>{error && <p className="error-box" role="alert">{error}</p>}</div></dialog>;
}
