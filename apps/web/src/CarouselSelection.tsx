import {AuthenticatedImage} from './AuthenticatedImage.tsx';
import type {MediaAsset,PublishingModalProps} from './PublishingModal.tsx';

export function CarouselSelection({assets,ids,onChange,disabled,org,api}:{assets:readonly MediaAsset[];ids:string[];
  onChange:(ids:string[])=>void;disabled:boolean;org:string;api:PublishingModalProps['api']}) {
  const move=(index:number,offset:number)=>{const next=[...ids];[next[index],next[index+offset]]=[next[index+offset]!,next[index]!];onChange(next);};
  const first=assets.find(a=>a.id===ids[0]);
  return <div className="carousel-editor">
    <p>Select 2-10 JPEG images. Order is part of your approval. Use matching dimensions to avoid automatic cropping; original approved bytes stay unchanged.</p>
    <fieldset disabled={disabled}><legend>Choose carousel images ({ids.length}/10)</legend>
      {assets.map(asset=>{
        const invalid=asset.mime_type!=='image/jpeg'||asset.byte_size>2_000_000||asset.aspect_ratio<0.8||asset.aspect_ratio>1.91;
        return <label className="carousel-choice" key={asset.id}><input type="checkbox" checked={ids.includes(asset.id)}
          disabled={invalid||(!ids.includes(asset.id)&&ids.length>=10)} onChange={e=>onChange(e.target.checked?[...ids,asset.id]:ids.filter(id=>id!==asset.id))}/>
          <span>{asset.filename}{invalid?' - image is ineligible':''}</span></label>;
      })}
    </fieldset>
    <ol className="carousel-sequence" aria-label="Carousel image order">{ids.map((id,index)=>{
      const asset=assets.find(a=>a.id===id);if(!asset)return null;
      return <li key={id}>
        <AuthenticatedImage api={api} path={`/api/organizations/${encodeURIComponent(org)}/media/${encodeURIComponent(id)}/file`} alt={`Image ${index+1}: ${asset.filename}`}/>
        <div><strong>{index+1}. {asset.filename}</strong><p>{asset.width} × {asset.height}</p>
          {first&&(asset.width!==first.width||asset.height!==first.height)&&<p role="alert">Dimensions must match the first image before approval.</p>}
          <div className="carousel-actions"><button type="button" disabled={disabled||index===0} aria-label={`Move image ${index+1} earlier`} onClick={()=>move(index,-1)}>Earlier</button>
            <button type="button" disabled={disabled||index===ids.length-1} aria-label={`Move image ${index+1} later`} onClick={()=>move(index,1)}>Later</button>
            <button type="button" disabled={disabled} aria-label={`Remove image ${index+1}`} onClick={()=>onChange(ids.filter(x=>x!==id))}>Remove</button></div>
        </div>
      </li>;
    })}</ol>
    {ids.length<2&&<p role="status">Choose at least two images for a carousel.</p>}
  </div>;
}
