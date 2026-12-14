import { create } from 'zustand';
import type { Operation } from '@/config';
export function describeEdit(from: Operation[], to: Operation[]) {
  if (from.length && !to.length) return 'Reset edits';
  let shared = 0;
  while (shared < from.length && shared < to.length && JSON.stringify(from[shared]) === JSON.stringify(to[shared])) shared++;
  const changed = to.slice(shared), op = changed[0];
  if (!op) return 'Edit';
  const labels = { trim: 'Trim', cut: 'Cut', volume: 'Volume', fade: 'Fade', noise: 'Noise reduction', voice: 'Voice level' };
  const detail = op.type === 'volume' || op.type === 'voice' ? ` ${op.value > 0 ? '+' : ''}${op.value} dB` : op.type === 'noise' ? ` (${['Off', 'Light', 'Medium', 'Strong'][op.value]})` : '';
  return `${labels[op.type]}${detail}${changed.length > 1 ? ` · ${changed.length} regions` : ''}`;
}
export type EditorState = { operations: Operation[]; future: Operation[][]; history: Operation[][]; saved: string; lastAction: string; apply: (ops: Operation[]) => void; undo: () => void; redo: () => void; reset: () => void; clear: () => void; markSaved: () => void };
export const createEditorStore = () => create<EditorState>((set, get) => ({
  operations: [], history: [], future: [], saved: '[]', lastAction: '',
  apply: ops => set(s => ({ operations: [...s.operations, ...ops], history: [...s.history, s.operations], future: [], lastAction: '' })),
  undo: () => set(s => s.history.length ? ({ operations: s.history.at(-1)!, history: s.history.slice(0, -1), future: [s.operations, ...s.future], lastAction: `Undid: ${describeEdit(s.history.at(-1)!, s.operations)}` }) : s),
  redo: () => set(s => s.future.length ? ({ operations: s.future[0], future: s.future.slice(1), history: [...s.history, s.operations], lastAction: `Redid: ${describeEdit(s.operations, s.future[0])}` }) : s),
  reset: () => { if (get().operations.length) set(s => ({ operations: [], history: [...s.history, s.operations], future: [] })); },
  clear: () => set({ operations: [], history: [], future: [], saved: '[]', lastAction: '' }),
  markSaved: () => set(s => ({ saved: JSON.stringify(s.operations) })),
}));

export const useEditor = createEditorStore();
