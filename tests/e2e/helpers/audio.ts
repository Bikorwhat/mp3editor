export function fixture() {
  const rate=44100, seconds=8, out=Buffer.alloc(44+rate*seconds*4);
  out.write('RIFF');out.writeUInt32LE(out.length-8,4);out.write('WAVEfmt ',8);out.writeUInt32LE(16,16);out.writeUInt16LE(1,20);out.writeUInt16LE(2,22);out.writeUInt32LE(rate,24);out.writeUInt32LE(rate*4,28);out.writeUInt16LE(4,32);out.writeUInt16LE(16,34);out.write('data',36);out.writeUInt32LE(out.length-44,40);
  for(let i=0;i<rate*seconds;i++){const n=Math.round(Math.sin(i*2*Math.PI*440/rate)*10000);out.writeInt16LE(n,44+i*4);out.writeInt16LE(n,46+i*4);}return out;
}
