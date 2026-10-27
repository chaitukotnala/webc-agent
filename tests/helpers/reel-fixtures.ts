/** Original project fixture builder. Structural test data, never trusted decoder evidence. */
export const join=(...values:Uint8Array[])=>{const out=new Uint8Array(values.reduce((n,v)=>n+v.length,0));let at=0;for(const v of values){out.set(v,at);at+=v.length;}return out;};
export const word=(n:number)=>new Uint8Array([n>>>24,n>>>16&255,n>>>8&255,n&255]);
export const text=(s:string)=>new TextEncoder().encode(s);
export const box=(type:string,...parts:Uint8Array[])=>{const b=join(...parts);return join(word(b.length+8),text(type),b);};
export function structuralMp4(seed=0):Uint8Array {
  const tkhd=new Uint8Array(84),t=new DataView(tkhd.buffer);
  [65536,0,0,0,65536,0,0,0,1073741824].forEach((v,i)=>t.setUint32(40+4*i,v));t.setUint32(76,360*65536);t.setUint32(80,640*65536);
  const mdhd=new Uint8Array(24),m=new DataView(mdhd.buffer);m.setUint32(12,30);m.setUint32(16,90);
  const avc=new Uint8Array(78),v=new DataView(avc.buffer);v.setUint16(24,360);v.setUint16(26,640);
  const stbl=box('stbl',box('stsd',word(0),word(1),box('avc1',avc,box('avcC',new Uint8Array([1,66,0,30,255,225,0])))),
    box('stts',word(0),word(1),word(90),word(1)),box('stsz',word(0),word(1),word(90)));
  return join(box('ftyp',text('isom'),word(0),text('isom')),box('moov',box('trak',box('tkhd',tkhd),box('mdia',box('mdhd',mdhd),box('hdlr',word(0),word(0),text('vide')),box('minf',stbl)))),box('mdat',new Uint8Array(90).fill(seed)));
}
