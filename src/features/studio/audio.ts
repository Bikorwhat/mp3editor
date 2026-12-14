import type { Operation } from '@/config';
// The worker uses these same sample boundaries, envelopes and hard limiter.
export function processSamples(input: Float32Array[], rate: number, operations: Operation[]): Float32Array[] {
  let channels = input.map(c => new Float32Array(c));
  for (const op of operations) {
    const length = channels[0].length;
    const start = Math.max(0, Math.min(length, Math.floor(op.start * rate)));
    const end = Math.max(start, Math.min(length, Math.floor(op.end * rate)));
    if (end <= start) continue;
    if (op.type === 'trim') channels = channels.map(c => c.slice(start, end));
    else if (op.type === 'cut') {
      channels = channels.map(c => {
        const result = new Float32Array(length - (end - start));
        result.set(c.subarray(0, start)); result.set(c.subarray(end), start);
        const n = Math.min(Math.floor(rate * .005), start, length - end);
        for (let i = 0; i < n; i++) { result[start - n + i] *= 1 - i / n; result[start + i] *= i / n; }
        return result;
      });
    } else if (op.type === 'volume' || op.type === 'fade') {
      const gain = 10 ** (op.value / 20);
      const fadeIn = Math.min(end - start, Math.floor(op.value * rate));
      const fadeOut = Math.min(end - start, Math.floor((op.fadeOut ?? 0) * rate));
      for (const c of channels) for (let i = start; i < end; i++) {
        let value = c[i];
        if (op.type === 'volume') value *= gain;
        else { if (fadeIn > 0) value *= Math.min(1, (i - start) / fadeIn); if (fadeOut > 0) value *= Math.min(1, (end - 1 - i) / fadeOut); }
        c[i] = Math.max(-1, Math.min(1, value));
      }
    } else throw new Error('This tool needs a server preview.');
  }
  return channels;
}
export function toWav(channels: Float32Array[], rate: number): Blob {
  const length = channels[0].length, count = channels.length;
  const data = new ArrayBuffer(44 + length * count * 2), view = new DataView(data);
  const str = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  str(0, 'RIFF'); view.setUint32(4, data.byteLength - 8, true); str(8, 'WAVE'); str(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, count, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate * count * 2, true); view.setUint16(32, count * 2, true); view.setUint16(34, 16, true);
  str(36, 'data'); view.setUint32(40, length * count * 2, true);
  for (let i = 0; i < length; i++) for (let c = 0; c < count; c++) view.setInt16(44 + (i * count + c) * 2, Math.round(Math.max(-1, Math.min(1, channels[c][i])) * 32767), true);
  return new Blob([data], { type: 'audio/wav' });
}
