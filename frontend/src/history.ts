export type Point = {lat:number;lon:number;label:string};
export type Observation = {provider:string;tariff:string;price:number;at:number;from:Point;to:Point};
export const KEY = "taxicompare.observations.v1";
export const LIMIT = 200;
const providers = new Set(["yandex","uklon","mytaxi"]);
const tariffs:Record<string,readonly string[]> = {yandex:["start","comfort","business"],uklon:["lite","standard","comfort","business"],mytaxi:["economy","comfort","business"]};
function point(p:unknown):p is Point {
  if(!p || typeof p!=="object") return false;
  const x=p as Point;
  return Number.isFinite(x.lat)&&Math.abs(x.lat)<=90&&Number.isFinite(x.lon)&&Math.abs(x.lon)<=180&&typeof x.label==="string"&&x.label.length<=250;
}
export function valid(x:unknown):x is Observation {
  if(!x || typeof x!=="object") return false;
  const r=x as Observation;
  return providers.has(r.provider)&&tariffs[r.provider].includes(r.tariff)&&Number.isSafeInteger(r.price)&&r.price>0&&r.price<=99999999&&Number.isSafeInteger(r.at)&&r.at>0&&r.at<=Date.now()+60000&&point(r.from)&&point(r.to);
}
export function decode(raw:string|null):Observation[] {
  try { const value=JSON.parse(raw||"[]"); return Array.isArray(value)?value.filter(valid).sort((a,b)=>b.at-a.at).slice(0,LIMIT):[]; } catch { return []; }
}
export function routeKey(a:Point,b:Point):string {
  return [a.lat,a.lon,b.lat,b.lon].map(v=>v.toFixed(3)).join(":");
}
export function hourGroup(at:number):number {
  const h=new Date(at+5*3600000).getUTCHours();
  return Math.floor(h/4);
}
export function typical(rows:Observation[],from:Point,to:Point,provider:string,tariff:string,now=Date.now()){
  const key=routeKey(from,to);
  const matches=rows.filter(r=>r.provider===provider&&r.tariff===tariff&&routeKey(r.from,r.to)===key&&r.at<=now&&now-r.at<=30*86400000&&hourGroup(r.at)===hourGroup(now));
  // Count at most one observation per local calendar day to avoid repeated checks biasing the result.
  const days=new Map<string,Observation>();
  for(const r of matches.sort((a,b)=>b.at-a.at)){
    const day=new Date(r.at+5*3600000).toISOString().slice(0,10);
    if(!days.has(day))days.set(day,r);
  }
  const prices=Array.from(days.values(),r=>r.price).sort((a,b)=>a-b);
  if(prices.length<3)return null;
  const mid=Math.floor(prices.length/2);
  return {median:prices.length%2?prices[mid]:Math.round((prices[mid-1]+prices[mid])/2),min:prices[0],max:prices[prices.length-1],count:prices.length};
}
