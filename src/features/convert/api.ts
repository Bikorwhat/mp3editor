import type { Job, Operation } from '@/config';
export const apiUrl = (path: string) => `${process.env.NEXT_PUBLIC_API_URL || '/api'}${path}`;
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), init);
  if (!res.ok) { const data = await res.json().catch(() => null); throw new Error(data?.detail || 'The service could not be reached. Please retry.'); }
  return res.json();
}
export function render(source: string, operations: Operation[], quality = 'wav', preview = false, previewWindow?: [number, number]) {
  return request<Job>('/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source, operations, quality, preview, preview_window: previewWindow }) });
}
export async function watch(id: string, onProgress: (job: Job) => void, signal?: AbortSignal) {
  const deadline = Date.now() + 30 * 60 * 1000;
  while (!signal?.aborted && Date.now() < deadline) {
    const job = await request<Job>(`/jobs/${id}`, { signal }); onProgress(job);
    if (job.status === 'failed') throw new Error(job.error || 'Conversion failed. Try uploading your file.');
    if (job.status === 'ready') return job;
    await new Promise(r => setTimeout(r, 700));
  }
  throw new Error(signal?.aborted ? 'Cancelled.' : 'This job is taking too long. Please retry.');
}
