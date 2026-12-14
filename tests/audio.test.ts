import { describe, expect, it } from 'vitest';
import { processSamples, toWav } from '../src/features/studio/audio';
import { useEditor } from '../src/features/studio/store';
describe('region audio edits', () => {
  it('changes only 0:02–0:05 for volume and leaves the original untouched', () => {
    const original = new Float32Array(80).fill(.5);
    const result = processSamples([original], 10, [{ type: 'volume', start: 2, end: 5, value: -6 }])[0];
    expect([...result.slice(0, 20)]).toEqual([...original.slice(0, 20)]);
    expect([...result.slice(50)]).toEqual([...original.slice(50)]);
    expect(result[30]).toBeCloseTo(.250594, 5); expect(original[30]).toBe(.5);
  });
  it('trims, cuts, and limits boosted audio', () => {
    const input = new Float32Array([.1,.2,.3,.4,.5,.6]);
    expect(processSamples([input], 1, [{ type:'trim',start:2,end:5,value:0 }])[0]).toHaveLength(3);
    expect([...processSamples([input], 1, [{ type:'cut',start:2,end:4,value:0 }])[0]]).toEqual([input[0],input[1],input[4],input[5]]);
    expect(processSamples([input], 1, [{ type:'volume',start:0,end:6,value:12 }])[0][5]).toBe(1);
  });
  it('fades only the marked part and writes a valid stereo WAV', async () => {
    const input = new Float32Array(100).fill(.5);
    const out = processSamples([input, input], 10, [{type:'fade',start:2,end:5,value:1,fadeOut:1}]);
    expect(out[0][20]).toBe(0); expect(out[0][49]).toBe(0); expect(out[0][50]).toBe(.5);
    const data = new DataView(await toWav(out, 10).arrayBuffer());
    expect(data.getUint16(22, true)).toBe(2); expect(data.getUint32(40, true)).toBe(400);
  });
  it('supports undo, redo, reset and save state', () => {
    useEditor.getState().clear(); const op = {type:'volume' as const,start:2,end:5,value:-6};
    useEditor.getState().apply([op]); useEditor.getState().undo(); expect(useEditor.getState().operations).toEqual([]);
    useEditor.getState().redo(); expect(useEditor.getState().operations).toEqual([op]);
    useEditor.getState().markSaved(); expect(useEditor.getState().saved).toBe(JSON.stringify([op]));
    useEditor.getState().reset(); useEditor.getState().undo(); expect(useEditor.getState().operations).toEqual([op]);
  });
});
