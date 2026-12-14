'use client';
import { useEffect, useRef, useState } from 'react';
import WaveSurfer from 'wavesurfer.js';
import { LoaderCircle, Pause, Play } from 'lucide-react';
import type { Job } from '@/config';
import { apiUrl, request } from '@/features/convert/api';

export type TrackPreview = { blob: Blob; peaks: number[][]; duration: number };
export function TrackWaveform({ audio, onPlay, preview, showPlayButton = true }: { audio: Job; preview?: TrackPreview; showPlayButton?: boolean; onPlay: (pause: () => void) => void }) {
  const container = useRef<HTMLDivElement>(null), surfer = useRef<WaveSurfer | null>(null);
  const playCallback = useRef(onPlay); playCallback.current = onPlay;
  const [ready, setReady] = useState(false), [playing, setPlaying] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    setReady(false); setPlaying(false); setError('');
    const wave = WaveSurfer.create({ container: container.current!, height: 64, waveColor: '#6fd6d9', progressColor: '#389ba5', cursorColor: '#fff', cursorWidth: 2, barWidth: 2, barGap: 2, barRadius: 2, normalize: false, hideScrollbar: true, autoScroll: false });
    surfer.current = wave;
    const pause = () => wave.pause();
    wave.on('play', () => { playCallback.current(pause); setPlaying(true); });
    wave.on('pause', () => setPlaying(false));
    wave.on('finish', () => setPlaying(false));
    wave.on('error', () => { if (!abort.signal.aborted) setError('Preview unavailable. Try opening the track editor.'); });
    const localUrl = preview ? URL.createObjectURL(preview.blob) : null;
    (preview ? wave.load(localUrl!, preview.peaks, preview.duration) : request<{ peaks: number[][]; duration: number }>(`/waveforms/${audio.id}`, { signal: abort.signal })
      .then(data => { if (!abort.signal.aborted) return wave.load(apiUrl(audio.url!), data.peaks, data.duration); }))
      .then(() => { if (!abort.signal.aborted) setReady(true); })
      .catch(() => { if (!abort.signal.aborted) setError('Preview unavailable. Try opening the track editor.'); });
    return () => { abort.abort(); wave.destroy(); if (localUrl) URL.revokeObjectURL(localUrl); surfer.current = null; };
  }, [audio.id, audio.url, preview]);
  return <div className="track-wave-player">{showPlayButton && <button type="button" className="track-play" disabled={!ready || !!error} aria-label={playing ? 'Pause track' : 'Play track'} onClick={() => void surfer.current?.playPause()}>{!ready && !error ? <LoaderCircle size={18} className="spin" /> : playing ? <Pause size={18} /> : <Play size={18} />}</button>}<div className="track-wave-area"><div ref={container} />{error && <span className="track-wave-error">{error}</span>}</div></div>;
}
