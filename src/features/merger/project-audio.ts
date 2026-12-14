'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Job } from '@/config';
import { apiUrl } from '@/features/convert/api';
import type { TrackPreview } from './track-waveform';

export type ProjectMode = 'sequence' | 'together';
export type PlaybackTrack = { key: string; source?: Job; localPreview?: TrackPreview; muted?: boolean; solo?: boolean; duration: number; revision: string };
export function projectLayout(tracks: { key: string; duration: number }[], mode: ProjectMode) {
  let end = 0;
  const lanes = tracks.map(track => { const start = mode === 'sequence' ? end : 0; end = mode === 'sequence' ? end + track.duration : Math.max(end, track.duration); return { key: track.key, start, duration: track.duration }; });
  return { lanes, duration: end };
}
export function isAudible(track: { muted?: boolean; solo?: boolean }, tracks: { solo?: boolean }[]) { return !track.muted && (!tracks.some(item => item.solo) || !!track.solo); }

export function useProjectAudio(tracks: PlaybackTrack[], mode: ProjectMode, pauseSelected: () => void) {
  const [playing, setPlaying] = useState(false), [preparing, setPreparing] = useState(false), [position, setPosition] = useState(0), [error, setError] = useState('');
  const context = useRef<AudioContext | null>(null), nodes = useRef<AudioBufferSourceNode[]>([]), frame = useRef(0), ticket = useRef(0), offset = useRef(0), started = useRef(0);
  const original = useRef(new Map<string, Promise<AudioBuffer>>()), previews = useRef(new WeakMap<Blob, Promise<AudioBuffer>>());
  const pauseCallback = useRef(pauseSelected); pauseCallback.current = pauseSelected;
  const layout = useMemo(() => projectLayout(tracks, mode), [tracks, mode]);
  const duration = layout.duration;
  const signature = useMemo(() => JSON.stringify([mode, tracks.map(track => [track.key, track.revision, track.muted, track.solo])]), [tracks, mode]);
  function pause() {
    ticket.current++; cancelAnimationFrame(frame.current);
    if (nodes.current.length && context.current) offset.current = Math.max(0, Math.min(duration, offset.current + context.current.currentTime - started.current));
    nodes.current.forEach(node => { try { node.stop(); } catch {} node.disconnect(); }); nodes.current = [];
    setPosition(offset.current); setPlaying(false); setPreparing(false);
  }
  function stop() { pause(); offset.current = 0; setPosition(0); }
  async function play(from = offset.current) {
    pause(); pauseCallback.current(); setError('');
    if (!tracks.length || !tracks.some(track => isAudible(track, tracks))) { setError('Unmute a track or turn off Solo to hear the project.'); return; }
    if (duration > 900) { setError('Trim the project to 15 minutes before playing it.'); return; }
    offset.current = from >= duration ? 0 : from;
    const generation = ++ticket.current;
    setPreparing(true);
    try {
      const audio = context.current ||= new AudioContext({ sampleRate: 44100 });
      await audio.resume();
      const audible = tracks.filter(track => track.source && isAudible(track, tracks));
      const buffers = await Promise.all(audible.map(async track => {
        let buffer: Promise<AudioBuffer> | undefined;
        if (track.localPreview) {
          buffer = previews.current.get(track.localPreview.blob);
          if (!buffer) { buffer = track.localPreview.blob.arrayBuffer().then(data => audio.decodeAudioData(data)); previews.current.set(track.localPreview.blob, buffer); buffer.catch(() => previews.current.delete(track.localPreview!.blob)); }
        } else {
          buffer = original.current.get(track.key);
          if (!buffer) { buffer = fetch(apiUrl(track.source!.url!)).then(response => { if (!response.ok) throw Error('A track expired. Import it again to play the project.'); return response.arrayBuffer(); }).then(data => audio.decodeAudioData(data)); original.current.set(track.key, buffer); buffer.catch(() => original.current.delete(track.key)); }
        }
        return { track, buffer: await buffer };
      }));
      if (generation !== ticket.current) return;
      const startTime = audio.currentTime + .04;
      for (const { track, buffer } of buffers) {
        const lane = layout.lanes.find(item => item.key === track.key)!;
        if (offset.current >= lane.start + buffer.duration) continue;
        const node = audio.createBufferSource(), gain = audio.createGain();
        node.buffer = buffer; gain.gain.value = mode === 'together' ? 1 / audible.length : 1;
        node.connect(gain); gain.connect(audio.destination);
        node.onended = () => gain.disconnect();
        node.start(startTime + Math.max(0, lane.start - offset.current), Math.max(0, offset.current - lane.start)); nodes.current.push(node);
      }
      started.current = startTime; setPlaying(true); setPreparing(false);
      const tick = () => {
        const current = Math.max(0, offset.current + audio.currentTime - started.current);
        if (current >= duration) { stop(); return; }
        setPosition(current); frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
    } catch (reason) { if (generation === ticket.current) { setError((reason as Error).message); setPreparing(false); } }
  }
  function seek(value: number) { const resume = nodes.current.length > 0; pause(); offset.current = Math.min(duration, Math.max(0, value)); setPosition(offset.current); if (resume) void play(offset.current); }
  useEffect(() => { stop(); }, [signature]);
  useEffect(() => { const keys = new Set(tracks.map(track => track.key)); for (const key of original.current.keys()) if (!keys.has(key)) original.current.delete(key); }, [tracks]);
  useEffect(() => () => { ticket.current++; cancelAnimationFrame(frame.current); nodes.current.forEach(node => { try { node.stop(); } catch {} }); void context.current?.close(); }, []);
  return { playing, preparing, position, duration, error, play, pause, stop, seek, layout };
}
