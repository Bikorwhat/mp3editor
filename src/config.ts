export const config = {
  maxSeconds: 900, maxBytes: 200 * 1024 * 1024,
  accepted: '.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus,.mp4,.mov,.webm,.aiff',
  qualities: [
    { id: 'mp3-128', title: 'MP3', detail: '128 kbps', label: 'Small file', kbps: 128, extension: 'mp3' },
    { id: 'mp3-192', title: 'MP3', detail: '192 kbps', label: 'Recommended', kbps: 192, extension: 'mp3' },
    { id: 'mp3-320', title: 'MP3', detail: '320 kbps', label: 'Largest MP3', kbps: 320, extension: 'mp3' },
    { id: 'm4a-256', title: 'M4A', detail: 'AAC · 256 kbps', label: 'Good for Apple devices', kbps: 256, extension: 'm4a' },
    { id: 'wav', title: 'WAV', detail: '44.1 kHz · 16-bit', label: 'Uncompressed, for further editing', kbps: 1411.2, extension: 'wav' },
  ],
};
export const time = (s: number) => `${Math.floor(s / 60).toString().padStart(2, '0')}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
export type Operation = { type: 'trim' | 'cut' | 'volume' | 'fade' | 'noise' | 'voice'; start: number; end: number; value: number; fadeOut?: number };
export type Job = { id: string; status: 'queued' | 'working' | 'ready' | 'failed'; progress: number; stage: string; error?: string; title?: string; duration?: number; url?: string; thumbnail?: string; expires_at: number; kind: string };
