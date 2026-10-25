/** Resolve a wall-clock minute without silently selecting a DST fold occurrence. */
export function scheduleChoices(local:string,zone:string):string[] {
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local))return [];
  const base=Date.parse(local+'Z');if(!Number.isFinite(base))return [];
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const wall=(n:number)=>{const p=Object.fromEntries(fmt.formatToParts(n).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;};
  const matches:string[]=[];
  for(let offset=-14*60;offset<=14*60;offset++) {const candidate=base+offset*60_000;if(wall(candidate)===local)matches.push(new Date(candidate).toISOString());}
  return matches;
}
export interface Submission {digest:string;key:string;approvalId?:string;jobId?:string;approval?:Record<string,unknown>}
/** Session recovery is scoped to actor, organization and digest; contains no credential or caption. */
export function submissionKey(actor:string,org:string) {return `webc-photo-submission-v1:${actor}:${org}`;}
