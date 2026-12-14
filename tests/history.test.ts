import { beforeEach, expect, test } from 'vitest';
import { useEditor } from '../src/features/studio/store';
import type { Operation } from '../src/config';

const volume: Operation = { type: 'volume', start: 0, end: 1, value: -6 };
beforeEach(() => useEditor.getState().clear());
test('grouped undo and redo name the action and restore it together', () => {
  useEditor.getState().apply([volume, { ...volume, start: 2, end: 3 }]);
  useEditor.getState().undo();
  expect(useEditor.getState().operations).toEqual([]);
  expect(useEditor.getState().lastAction).toBe('Undid: Volume -6 dB · 2 regions');
  useEditor.getState().redo();
  expect(useEditor.getState().operations).toHaveLength(2);
  expect(useEditor.getState().lastAction).toBe('Redid: Volume -6 dB · 2 regions');
});
test('undoing reset identifies reset and restores edits', () => {
  useEditor.getState().apply([volume]);
  useEditor.getState().reset();
  useEditor.getState().undo();
  expect(useEditor.getState().lastAction).toBe('Undid: Reset edits');
  expect(useEditor.getState().operations).toEqual([volume]);
});
