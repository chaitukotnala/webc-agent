/** Original test-only MP4 muxer; browser WebCodecs creates synthetic frames. No production decoder. */
export async function reelTestVideo(page){
 const encoded=await page.evaluate(async()=>{
  const chunks=[];let config=null,error=null;
  const encoder=new VideoEncoder({output:(c,m)=>{const b=new Uint8Array(c.byteLength);c.copyTo(b);chunks.push(Array.from(b));if(m.decoderConfig?.description)config=Array.from(new Uint8Array(m.decoderConfig.description));},error:e=>{error=e.message;}});
  encoder.configure({codec:'avc1.42001e',width:360,height:640,bitrate:100000,framerate:30,avc:{format:'avc'}});
  const canvas=document.createElement('canvas');canvas.width=360;canvas.height=640;const ctx=canvas.getContext('2d');
  for(let n=0;n<90;n++){ctx.fillStyle='#19384a';ctx.fillRect(0,0,360,640);ctx.fillStyle='#fdcf67';ctx.fillRect(40+n*2,230,40,120);
   const frame=new VideoFrame(canvas,{timestamp:Math.round(n*1000000/30),duration:33333});encoder.encode(frame,{keyFrame:n===0});frame.close();}
  await encoder.flush();encoder.close();if(error||!config)throw Error(error??'H.264 browser encoder unavailable');return {chunks,config};
 });
 const join=(...values)=>Buffer.concat(values.map(v=>Buffer.from(v))),u=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;},str=s=>Buffer.from(s),box=(t,...parts)=>{const p=join(...parts);return join(u(p.length+8),str(t),p);};
 const full=(t,...p)=>box(t,u(0),...p),matrix=[65536,0,0,0,65536,0,0,0,1073741824].map(u);
 const mvhd=full('mvhd',u(0),u(0),u(30),u(90),u(65536),Buffer.from([1,0,0,0]),Buffer.alloc(8),...matrix,Buffer.alloc(24),u(2));
 const tk=Buffer.alloc(84);tk.writeUInt32BE(7,0);tk.writeUInt32BE(1,12);tk.writeUInt32BE(90,20);matrix.forEach((v,i)=>v.copy(tk,40+i*4));tk.writeUInt32BE(360*65536,76);tk.writeUInt32BE(640*65536,80);
 const sample=Buffer.alloc(78);sample.writeUInt16BE(1,6);sample.writeUInt16BE(360,24);sample.writeUInt16BE(640,26);sample.writeUInt32BE(72*65536,28);sample.writeUInt32BE(72*65536,32);sample.writeUInt16BE(1,40);sample.writeUInt16BE(24,74);sample.writeUInt16BE(65535,76);
 const ftyp=box('ftyp',str('isom'),u(512),str('isomiso2avc1mp41'));
 const moov=offset=>box('moov',mvhd,box('trak',box('tkhd',tk),box('mdia',full('mdhd',u(0),u(0),u(30),u(90),u(0)),full('hdlr',u(0),str('vide'),Buffer.alloc(12),str('Synthetic\0')),
  box('minf',box('vmhd',u(1),Buffer.alloc(8)),box('dinf',full('dref',u(1),box('url ',u(1)))),box('stbl',full('stsd',u(1),box('avc1',sample,box('avcC',encoded.config))),
   full('stts',u(1),u(90),u(1)),full('stss',u(1),u(1)),full('stsc',u(1),u(1),u(90),u(1)),full('stsz',u(0),u(90),...encoded.chunks.map(c=>u(c.length))),full('stco',u(1),u(offset)))))));
 const header=moov(0);return join(ftyp,moov(ftyp.length+header.length+8),box('mdat',...encoded.chunks));
}
