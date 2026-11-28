export const METRIQUES = ['enrolledStudents','presentStudents','acceptedPassages','lateEntries','outsideExits','openAnomalies'] as const;
export type Metrique = typeof METRIQUES[number];
export type FaitsSynthese = Readonly<Record<Metrique,number>>;
export type Choix = {readonly fact:Metrique;readonly formulation:'DIRECT'|'FORMAL'};
function objet(v:unknown):v is Record<string,unknown>{return typeof v==='object'&&v!==null&&!Array.isArray(v);}
export function lireFaits(v:unknown):FaitsSynthese|null{
  if(!objet(v)||Object.keys(v).length!==METRIQUES.length)return null;
  const r={} as Record<Metrique,number>;
  for(const k of METRIQUES){const n=v[k];if(typeof n!=='number'||!Number.isSafeInteger(n)||n<0)return null;r[k]=n;}
  if(r.presentStudents>r.enrolledStudents||r.acceptedPassages<r.presentStudents||r.lateEntries>r.acceptedPassages||r.outsideExits>r.acceptedPassages)return null;
  return r;
}
export function lireChoix(v:unknown):Choix[]|null{
  if(!objet(v)||Object.keys(v).length!==1||!Array.isArray(v.phrases)||v.phrases.length!==6)return null;
  const seen=new Set<Metrique>(),out:Choix[]=[];
  for(const x of v.phrases){
    if(!objet(x)||Object.keys(x).length!==2||!METRIQUES.includes(x.fact as Metrique)||(x.formulation!=='DIRECT'&&x.formulation!=='FORMAL'))return null;
    const fact=x.fact as Metrique;if(seen.has(fact))return null;seen.add(fact);out.push({fact,formulation:x.formulation});
  }
  return out;
}
export async function empreinteSynthese(value:unknown):Promise<string>{
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
export function lireDemande(v:unknown):{schoolId?:string;classId:string;day:string}|null{
  const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
  if(!objet(v)||!uuid(v.classId)||(v.schoolId!==undefined&&!uuid(v.schoolId))||typeof v.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v.day))return null;
  const t=Date.parse(v.day+'T00:00:00Z');
  if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==v.day||v.day<'2000-01-01'||v.day>'2100-12-31')return null;
  return {classId:v.classId,day:v.day,...(v.schoolId?{schoolId:v.schoolId as string}:{})};
}
