/** Single byte range only; representation is fully verified before any slice is returned. */
export function boundedMediaRange(request:Request,size:number,etag:string):{status:200|206|416;start:number;end:number}{
 const whole={status:200 as const,start:0,end:size-1};
 const range=request.headers.get('range');
 if(request.method!=='GET'||!range)return whole;
 if(!range.startsWith('bytes='))return whole; // RFC 9110: ignore an unrecognized range unit.
 const matchIf=request.headers.get('if-range');if(matchIf&&matchIf!==etag)return whole;
 const match=/^bytes=(\d{0,10})-(\d{0,10})$/.exec(range);
 const invalid={status:416 as const,start:0,end:0};
 if(!match||!match[1]&&!match[2])return invalid;
 if(!match[1]){const n=Number(match[2]);return n>0?{status:206,start:Math.max(0,size-n),end:size-1}:invalid;}
 const start=Number(match[1]),end=match[2]?Math.min(Number(match[2]),size-1):size-1;
 return start<size&&end>=start?{status:206,start,end}:invalid;
}
