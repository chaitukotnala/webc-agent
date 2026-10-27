import {HttpError} from '@aiwebc/identity';

/** Container-declared evidence only. This is NOT an entropy decoder or a live eligibility verifier. */
export interface VideoMetadata {
  format:'MP4';videoCodec:'H264';audioCodec:'AAC'|'none';width:number;height:number;
  durationMs:number;frameRate:number;verification:'unverified';parser:'mp4-structure-v1';
}
const invalid=()=>new HttpError(400,'Video requires a fast-start MP4, H.264, optional AAC, 3–60 seconds, 23–60 fps, portrait 9:16 and at most 2,000,000 bytes. Container evidence is unverified.');
export function inspectPrivateMp4(bytes:Uint8Array):VideoMetadata {
  if(bytes.length<64||bytes.length>2_000_000)throw invalid();
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let budget=4096;
  type Box={type:string;start:number;end:number;data:number};
  const boxes=(start:number,end:number):Box[]=>{
    const out:Box[]=[];
    while(start<end){if(--budget<0||start+8>end)throw invalid();
      const size=view.getUint32(start),type=String.fromCharCode(...bytes.subarray(start+4,start+8));
      if(size<8||size>end-start)throw invalid(); // no unbounded/extended/fragmented containers in this profile
      out.push({type,start,end:start+size,data:start+8});start+=size;}
    return out;
  };
  const only=(list:Box[],type:string)=>{const a=list.filter(b=>b.type===type);if(a.length!==1)throw invalid();return a[0]!;};
  const u32=(b:Box,offset:number)=>{if(b.data+offset+4>b.end)throw invalid();return view.getUint32(b.data+offset);};
  const top=boxes(0,bytes.length),ftyp=only(top,'ftyp'),moov=only(top,'moov'),mdat=only(top,'mdat');
  if(ftyp.start!==0||moov.end>mdat.start||mdat.end-mdat.data<8||top.some(b=>!['ftyp','moov','mdat','free'].includes(b.type)))throw invalid();
  const brand=String.fromCharCode(...bytes.subarray(ftyp.data,ftyp.data+4));
  if(!['isom','iso2','mp41','mp42','avc1'].includes(brand))throw invalid();
  const tracks=boxes(moov.data,moov.end).filter(b=>b.type==='trak');
  if(tracks.length<1||tracks.length>2)throw invalid();
  let video:Omit<VideoMetadata,'audioCodec'>|undefined,audio=false;
  for(const track of tracks){
    const children=boxes(track.data,track.end);if(children.some(b=>b.type==='edts'))throw invalid();
    const mdia=only(children,'mdia'),md=boxes(mdia.data,mdia.end),header=only(md,'mdhd');
    if(bytes[header.data]!==0)throw invalid();
    const scale=u32(header,12),duration=u32(header,16);if(!scale||!duration)throw invalid();
    const hdlr=only(md,'hdlr');u32(hdlr,8);const handler=String.fromCharCode(...bytes.subarray(hdlr.data+8,hdlr.data+12));
    const minf=only(md,'minf'),stbl=only(boxes(minf.data,minf.end),'stbl'),table=boxes(stbl.data,stbl.end),stsd=only(table,'stsd');
    if(u32(stsd,4)!==1)throw invalid();
    const entry=boxes(stsd.data+8,stsd.end);if(entry.length!==1)throw invalid();const sample=entry[0]!;
    if(handler==='vide'){
      if(video||sample.type!=='avc1'||sample.end-sample.data<78)throw invalid();
      const width=view.getUint16(sample.data+24),height=view.getUint16(sample.data+26),ratio=width/height;
      if(width<320||width>1080||height>1920||ratio<0.55||ratio>0.58)throw invalid();
      const config=only(boxes(sample.data+78,sample.end),'avcC');
      if(config.end-config.data<7||bytes[config.data]!==1)throw invalid();
      const tkhd=only(children,'tkhd');if(bytes[tkhd.data]!==0||u32(tkhd,76)!==width*65536||u32(tkhd,80)!==height*65536)throw invalid();
      // Reject rotation/transformation rather than silently binding the wrong displayed dimensions.
      const matrix=[65536,0,0,0,65536,0,0,0,1073741824];
      if(matrix.some((value,i)=>u32(tkhd,40+i*4)!==value))throw invalid();
      const stts=only(table,'stts'),count=u32(stts,4);if(count<1||count>3600||stts.end-stts.data!==8+count*8)throw invalid();
      let frames=0,ticks=0;
      for(let n=0;n<count;n++){const size=u32(stts,8+n*8),delta=u32(stts,12+n*8);if(!size||!delta)throw invalid();frames+=size;ticks+=size*delta;}
      const fps=frames*scale/duration,ms=Math.round(duration*1000/scale),sz=only(table,'stsz');
      if(frames>3600||ticks!==duration||u32(sz,8)!==frames||ms<3000||ms>60000||fps<23||fps>60||bytes.length*8/(ms/1000)>25_000_000)throw invalid();
      video={format:'MP4',videoCodec:'H264',width,height,durationMs:ms,frameRate:Math.round(fps*1000)/1000,verification:'unverified',parser:'mp4-structure-v1'};
    }else if(handler==='soun'){
      if(audio||sample.type!=='mp4a'||sample.end-sample.data<28)throw invalid();
      const channels=view.getUint16(sample.data+16),rate=view.getUint32(sample.data+24)/65536;
      if(channels<1||channels>2||rate<=0||rate>48000)throw invalid();
      only(boxes(sample.data+28,sample.end),'esds');audio=true;
    }else throw invalid();
  }
  if(!video)throw invalid();
  // Stable key order is part of the versioned approval contract.
  return {...video,audioCodec:audio?'AAC':'none'};
}
