import type {Point} from "./history";
export type SavedRoute = {name:string;from:Point;to:Point};
export type Favorites = {home:Point|null;work:Point|null;routes:SavedRoute[]};
export const FAVORITES_KEY = "taxicompare.favorites.v1";
export const MAX_ROUTES = 12;
export const emptyFavorites = ():Favorites => ({home:null,work:null,routes:[]});
export function validPoint(value:unknown):value is Point {
  if(!value||typeof value!=="object")return false;
  const p=value as Point;
  return Number.isFinite(p.lat)&&p.lat>=40.9&&p.lat<=41.6&&Number.isFinite(p.lon)&&p.lon>=68.8&&p.lon<=69.8&&typeof p.label==="string"&&p.label.trim().length>0&&p.label.length<=250;
}
export function validRoute(value:unknown):value is SavedRoute {
  if(!value||typeof value!=="object")return false;
  const r=value as SavedRoute;
  return typeof r.name==="string"&&r.name.trim().length>0&&r.name.length<=60&&validPoint(r.from)&&validPoint(r.to)&&Math.hypot(r.from.lat-r.to.lat,r.from.lon-r.to.lon)>=0.00015;
}
export function decodeFavorites(raw:string|null):Favorites {
  try{
    const data=JSON.parse(raw||"null");
    if(!data||typeof data!=="object")return emptyFavorites();
    return {home:validPoint(data.home)?data.home:null,work:validPoint(data.work)?data.work:null,routes:Array.isArray(data.routes)?data.routes.filter(validRoute).slice(0,MAX_ROUTES):[]};
  }catch{return emptyFavorites();}
}
export function addRoute(current:Favorites,route:SavedRoute):Favorites {
  if(!validRoute(route))return current;
  const name=route.name.trim();
  return {...current,routes:[{...route,name},...current.routes.filter(r=>r.name.toLowerCase()!==name.toLowerCase())].slice(0,MAX_ROUTES)};
}
