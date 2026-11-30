import React from "react";
import { createRoot } from "react-dom/client";
import { MapContainer, Marker, TileLayer, Polyline, useMapEvents, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./style.css";
import {KEY,LIMIT,decode,valid,typical} from "./history";
import type {Observation} from "./history";
import {FAVORITES_KEY,decodeFavorites,emptyFavorites,validPoint,validRoute,addRoute} from "./favorites";
import type {Favorites} from "./favorites";

type Point = {lat:number;lon:number;label:string};
type Quote = {id:string;name:string;price:number|null;eta:number|null;type:string;url:string;routePrefilled:boolean;tariff?:string;source?:string;checkedDate?:string;effectiveDate?:string;minimum?:number;perKm?:number;perMinute?:number;validBefore?:string};
type Route = {distance_km:number|null;duration_min:number|null;geometry:[number,number][];quotes:Quote[];offline?:boolean};
const places:Point[] = [
 {lat:41.3111,lon:69.2797,label:"Сквер Амира Темура"},
 {lat:41.2826,lon:69.2703,label:"Аэропорт Ташкента"},
 {lat:41.3261,lon:69.2280,label:"Чорсу"},
 {lat:41.3388,lon:69.2852,label:"Юнусабад"}
];
const base=(import.meta.env.VITE_API_BASE || "").replace(/\/+$/, "");
async function request<T>(path:string,init?:RequestInit):Promise<T>{
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),25000);
 let response:Response;
 try{response=await fetch(base+path,{...init,signal:controller.signal});}
 catch{throw new Error("Не удалось связаться с сервером. Проверьте интернет.");}
 finally{clearTimeout(timer);}
 if(!response.ok){const detail=await response.json().catch(()=>({detail:"Ошибка сервера"}));throw new Error(detail.detail||"Ошибка сети");}
 return response.json();
}
function fallbackRoute(a:Point,b:Point):Route{
 const makeLink=()=>{const url=new URL("https://3.redirect.appmetrica.yandex.com/route");url.searchParams.set("start-lat",String(a.lat));url.searchParams.set("start-lon",String(a.lon));url.searchParams.set("end-lat",String(b.lat));url.searchParams.set("end-lon",String(b.lon));url.searchParams.set("tariffClass","econom");url.searchParams.set("lang","ru");return url.toString();};
 return {distance_km:null,duration_min:null,geometry:[],offline:true,quotes:[
 {id:"yandex",name:"Yandex Go",price:null,eta:null,type:"unavailable",url:makeLink(),routePrefilled:true},
 {id:"uklon",name:"Uklon",price:null,eta:null,type:"unavailable",url:"https://uz.uklon.eu/",routePrefilled:false},
 {id:"mytaxi",name:"MyTaxi",price:null,eta:null,type:"unavailable",url:"https://mytaxi.uz/",routePrefilled:false}]};
}
function ClickMap({pick}:{pick:(lat:number,lon:number)=>void}){useMapEvents({click:e=>pick(e.latlng.lat,e.latlng.lng)});return null;}
function View({a,b}:{a:Point|null;b:Point|null}){const map=useMap();React.useEffect(()=>{
 if(a&&b)map.fitBounds([[a.lat,a.lon],[b.lat,b.lon]],{padding:[50,50],maxZoom:13});
 else if(a)map.flyTo([a.lat,a.lon],13);
},[map,a,b]);return null;}
function Pin({p,color}:{p:Point;color:string}){return <Marker position={[p.lat,p.lon]} icon={L.divIcon({className:"custom-pin",html:'<div style="background:'+color+'"></div>',iconSize:[20,20]})}/>;}
function App(){
 const [a,setA]=React.useState<Point|null>(null);
 const [b,setB]=React.useState<Point|null>(null);
 const [target,setTarget]=React.useState<"a"|"b">("b");
 const [route,setRoute]=React.useState<Route|null>(null);
 const [search,setSearch]=React.useState("");
 const [results,setResults]=React.useState<Point[]>([]);
 const [editing,setEditing]=React.useState(false);
 const [busy,setBusy]=React.useState(false);
 const [error,setError]=React.useState("");
 const [lang,setLang]=React.useState<"ru"|"uz">("ru");
 const [uklonTariff,setUklonTariff]=React.useState<"lite"|"standard"|"comfort"|"business">("lite");
 const [observed,setObserved]=React.useState<Record<string,string>>({});
 const [observedClass,setObservedClass]=React.useState<Record<string,string>>({yandex:"start",uklon:"lite",mytaxi:"economy"});
 const [history,setHistory]=React.useState<Observation[]>(()=>{try{return decode(localStorage.getItem(KEY));}catch{return [];}});
 const [historyNotice,setHistoryNotice]=React.useState("");
 const [historyOpen,setHistoryOpen]=React.useState(false);
 const [favorites,setFavorites]=React.useState<Favorites>(()=>{try{return decodeFavorites(localStorage.getItem(FAVORITES_KEY));}catch{return emptyFavorites();}});
 const [favoriteOpen,setFavoriteOpen]=React.useState(false);
 const [favoriteName,setFavoriteName]=React.useState("");
 const [favoriteNotice,setFavoriteNotice]=React.useState("");
 function storeFavorites(next:Favorites){
   try{localStorage.setItem(FAVORITES_KEY,JSON.stringify(next));setFavorites(next);setFavoriteNotice(lang==="ru"?"Сохранено на устройстве":"Qurilmada saqlandi");}
   catch{setFavoriteNotice(lang==="ru"?"Не удалось сохранить":"Saqlab bo‘lmadi");}
 }
 function savePlace(slot:"home"|"work"){
   const point=target==="a"?a:b;
   if(!validPoint(point))return;
   storeFavorites({...favorites,[slot]:point});
 }
 function saveRoute(){
   if(!a||!b)return;
   const route={name:favoriteName.trim(),from:a,to:b};
   if(!validRoute(route))return;
   storeFavorites(addRoute(favorites,route));setFavoriteName("");
 }
 function useRoute(from:Point,to:Point){
   setA(from);setB(to);setEditing(false);setResults([]);setSearch("");setError("");setRoute(null);
 }
 function showMap(){
   document.getElementById("route-map")?.scrollIntoView({block:"start",behavior:"smooth"});
 }
 const classes:Record<string,string[]>={yandex:["start","comfort","business"],uklon:["lite","standard","comfort","business"],mytaxi:["economy","comfort","business"]};
 function storeHistory(next:Observation[]){
   try{localStorage.setItem(KEY,JSON.stringify(next));setHistory(next);setHistoryNotice(lang==="ru"?"Сохранено на устройстве":"Qurilmada saqlandi");}
   catch{setHistoryNotice(lang==="ru"?"Не удалось сохранить историю на устройстве":"Tarixni saqlab bo‘lmadi");}
 }
 function saveObservations(){
   if(!a||!b||!route)return;
   const at=Date.now();
   const rows=Object.entries(observed).filter(([,v])=>/^\d{1,8}$/.test(v)).map(([provider,value])=>({provider,tariff:observedClass[provider],price:Number(value),at,from:a,to:b})).filter(valid);
   if(!rows.length)return;
   storeHistory([...rows,...history].slice(0,LIMIT));
 }
 function clearHistory(){
   if(!window.confirm(lang==="ru"?"Удалить всю локальную историю цен?":"Mahalliy narxlar tarixini o‘chirasizmi?"))return;
   storeHistory([]);
 }
 const routeVersion=React.useRef(0);
 React.useLayoutEffect(()=>{routeVersion.current++;setRoute(null);setObserved({});setObservedClass({yandex:"start",uklon:uklonTariff,mytaxi:"economy"});setHistoryNotice("");},[a,b,uklonTariff]);
 const observedPrices=Object.entries(observed).filter(([,v])=>/^\d{1,8}$/.test(v)&&Number(v)>0).map(([id,v])=>({id,price:Number(v)}));
 const baseClasses:Record<string,string>={yandex:"start",uklon:"lite",mytaxi:"economy"};
 const comparable=observedPrices.filter(p=>observedClass[p.id]===baseClasses[p.id]);
 const lowest=comparable.length>1?Math.min(...comparable.map(p=>p.price)):null;
 const labels=lang==="ru"?{
 title:"Один маршрут. Лучший выбор.",subtitle:"Сравните варианты такси для поездки по Ташкенту.",from:"Откуда",to:"Куда",locate:"Моё местоположение",compare:"Сравнить такси",refresh:"Обновить",search:"Найти адрес",map:"Нажмите на карту для выбора точки",noPrice:"Цена пока недоступна",open:"Открыть сервис",openRoute:"Проверить цену и заказать",notice:"Ориентировочные расчёты не являются ценой заказа. Проверяйте стоимость в приложении.",manual:"Маршрут потребуется ввести самостоятельно."
 }:{
 title:"Bitta yo‘nalish. Eng yaxshi tanlov.",subtitle:"Toshkent bo‘ylab taksi xizmatlarini bir joyda ko‘ring.",from:"Qayerdan",to:"Qayerga",locate:"Mening joylashuvim",compare:"Taksilarni solishtirish",refresh:"Yangilash",search:"Manzilni izlash",map:"Nuqtani belgilash uchun xaritaga bosing",noPrice:"Narx hozircha mavjud emas",open:"Xizmatni ochish",openRoute:"Narxni tekshirish va buyurtma berish",notice:"Taxminiy hisob buyurtma narxi emas. Buyurtmadan oldin ilovada narxni tekshiring.",manual:"Yo‘nalishni xizmatda qaytadan kiritish kerak."
 };
 function select(p:Point){target==="a"?setA(p):setB(p);setRoute(null);setEditing(false);setResults([]);setSearch("");setError("");}
 async function find(){if(search.trim().length<3)return;setBusy(true);setError("");try{const data=await request<{results:Point[]}>(`/api/places?q=${encodeURIComponent(search.trim())}`);setResults(data.results);if(!data.results.length)setError("Адрес не найден");}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function compare(){if(!a||!b)return;if(Math.hypot(a.lat-b.lat,a.lon-b.lon)<0.00015){setRoute(null);setError(lang==="ru"?"Точки А и Б совпадают. Выберите разные адреса.":"A va B nuqtalari bir xil. Boshqa manzilni tanlang.");return;}const version=routeVersion.current;setObserved({});setBusy(true);setError("");try{const result=await request<Route>("/api/compare",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({from:a,to:b,uklon_tariff:uklonTariff})});if(version===routeVersion.current)setRoute(result);}catch{if(version!==routeVersion.current)return;setRoute(fallbackRoute(a,b));setError(lang==="ru"?"Сервис маршрутов временно недоступен. Можно открыть такси, но расстояние и время не рассчитаны.":"Yo‘nalish xizmati vaqtincha ishlamayapti. Taksi ilovasini ochishingiz mumkin, ammo masofa va vaqt hisoblanmadi.");}finally{setBusy(false);}}
 function locate(){navigator.geolocation?.getCurrentPosition(p=>{setA({lat:p.coords.latitude,lon:p.coords.longitude,label:lang==="ru"?"Моё местоположение":"Mening joylashuvim"});setRoute(null);},()=>setError("Нет доступа к геолокации"),{enableHighAccuracy:true,timeout:10000});}
 return <div className="app">
 <header><div className="logo"><span>🚕</span> TaxiCompare <b>UZ</b></div><div className="header-right"><span>📍 Tashkent</span><button onClick={()=>setLang(lang==="ru"?"uz":"ru")}>{lang==="ru"?"UZ":"RU"}</button></div></header>
 <main><section className="sidebar"><p className="eyebrow">TAXICOMPARE PERSONAL</p><h1>{labels.title}</h1><p className="subtitle">{labels.subtitle}</p>
 <div className="route-form">
 <button className={target==="a"?"selected":""} onClick={()=>{setTarget("a");setEditing(true);setResults([]);setSearch("");}}><span className="point a"/> <span><small>{labels.from}</small><strong>{a?.label||(lang==="ru"?"Выберите точку":"Nuqtani tanlang")}</strong></span></button>
 <button className={target==="b"?"selected":""} onClick={()=>{setTarget("b");setEditing(true);setResults([]);setSearch("");}}><span className="point b"/> <span><small>{labels.to}</small><strong>{b?.label||(lang==="ru"?"Выберите точку":"Nuqtani tanlang")}</strong></span></button>
 <button className="swap" onClick={()=>{setA(b);setB(a);setRoute(null);}}>⇅</button>
 </div>
 {editing&&<div className="search"><div className="search-input"><input value={search} placeholder={labels.search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>e.key==="Enter"&&find()}/><button onClick={find}>⌕</button><button onClick={()=>setEditing(false)}>✕</button></div><div className="suggestions">{results.concat(places).map((p,i)=><button key={i} onClick={()=>select(p)}>📍 {p.label}</button>)}</div></div>}
 <div className="tools"><button onClick={locate}>⌖ {labels.locate}</button><button onClick={()=>setTarget(target==="a"?"b":"a")}>📍 {target==="a"?"A":"B"}</button></div>
 <div className="quick-actions">
 {(["home","work"] as const).map(slot=><button key={slot} disabled={!favorites[slot]} onClick={()=>{const p=favorites[slot];if(p)select(p);}}>{slot==="home"?(lang==="ru"?"⌂ Дом":"⌂ Uy"):(lang==="ru"?"▣ Работа":"▣ Ish")}</button>)}
 <button onClick={()=>setFavoriteOpen(!favoriteOpen)} aria-expanded={favoriteOpen}>{lang==="ru"?"☆ Избранное":"☆ Sevimlilar"}</button><button className="map-jump" onClick={showMap}>{lang==="ru"?"Карта ↓":"Xarita ↓"}</button>
 </div>
 {favoriteOpen&&<section className="favorite-panel">
 <small>{lang==="ru"?"Сохранить выбранную точку "+target.toUpperCase()+" как:":"Tanlangan "+target.toUpperCase()+" nuqtani saqlash:"}</small>
 {(["home","work"] as const).map(slot=><div className="favorite-line" key={slot}><div><strong>{slot==="home"?(lang==="ru"?"Дом":"Uy"):(lang==="ru"?"Работа":"Ish")}</strong><small>{favorites[slot]?.label||(lang==="ru"?"Не задано":"Belgilanmagan")}</small></div><button disabled={!validPoint(target==="a"?a:b)} onClick={()=>savePlace(slot)}>{lang==="ru"?"Сохранить":"Saqlash"}</button>{favorites[slot]&&<button aria-label={lang==="ru"?"Удалить адрес":"Manzilni o‘chirish"} onClick={()=>storeFavorites({...favorites,[slot]:null})}>×</button>}</div>)}
 {favorites.home&&favorites.work&&<div className="quick-actions"><button onClick={()=>useRoute(favorites.home!,favorites.work!)}>{lang==="ru"?"Дом → Работа":"Uy → Ish"}</button><button onClick={()=>useRoute(favorites.work!,favorites.home!)}>{lang==="ru"?"Работа → Дом":"Ish → Uy"}</button></div>}
 <label htmlFor="favorite-name">{lang==="ru"?"Сохранить текущий маршрут":"Joriy yo‘nalishni saqlash"}</label><div className="favorite-input"><input id="favorite-name" maxLength={60} value={favoriteName} onChange={e=>setFavoriteName(e.target.value)} placeholder={lang==="ru"?"Название":"Nomi"}/><button disabled={!validRoute({name:favoriteName,from:a,to:b})} onClick={saveRoute}>+</button></div>
 {favorites.routes.map((r,i)=><div className="favorite-line" key={r.name}><button className="favorite-route" onClick={()=>useRoute(r.from,r.to)}><strong>{r.name}</strong><small>{r.from.label} → {r.to.label}</small></button><button aria-label={lang==="ru"?"Удалить маршрут":"Yo‘nalishni o‘chirish"} onClick={()=>storeFavorites({...favorites,routes:favorites.routes.filter((_,index)=>index!==i)})}>×</button></div>)}
 <small>{lang==="ru"?"Адреса хранятся только в этом браузере, без шифрования. При построении маршрута координаты передаются сервису маршрутизации.":"Manzillar faqat shu brauzerda, shifrlanmagan holda saqlanadi. Yo‘nalish hisoblanganda koordinatalar marshrut xizmatiga yuboriladi."}</small>
 {favoriteNotice&&<p role="status">{favoriteNotice}</p>}</section>}
 <label htmlFor="uklon-tariff">{lang==="ru"?"Тариф Uklon":"Uklon tarifi"}</label><select id="uklon-tariff" disabled={busy} value={uklonTariff} onChange={e=>setUklonTariff(e.target.value as typeof uklonTariff)}>{(["lite","standard","comfort","business"] as const).map(c=><option key={c} value={c}>{c[0].toUpperCase()+c.slice(1)}</option>)}</select><button className="main-button" disabled={!a||!b||busy} onClick={compare}>{busy?"Загрузка…":route?labels.refresh:labels.compare} →</button>
 {error&&<p className="error" role="alert">{error}</p>}
 {route&&<div className="comparison"><div className="summary"><small>МАРШРУТ</small><h2>{route.offline || route.distance_km==null || route.duration_min==null ? (lang==="ru"?"Расстояние пока недоступно":"Masofa hozircha mavjud emas") : `${route.distance_km.toFixed(1)} км · ~${Math.round(route.duration_min)} мин`}</h2></div>
 {route.quotes.map(q=><article key={q.id}><div className="operator"><span className="operator-icon">{q.name[0]}</span><div><strong>{q.name}</strong><small>{q.price==null?labels.noPrice:"≈ "+new Intl.NumberFormat(lang==="ru"?"ru-RU":"uz-UZ").format(q.price)+(lang==="ru"?" сум":" so‘m")}</small>{q.price!=null&&<><small>{q.tariff} · {q.type==="operator_quote"?(lang==="ru"?"Прогноз оператора":"Operator prognozi"):(lang==="ru"?"Условный городской расчёт":"Shartli shahar hisobi")}</small>{q.eta!=null&&<small>{lang==="ru"?"Подача":"Yetib kelish"}: ~{q.eta} {lang==="ru"?"мин":"daq"}</small>}{q.type==="estimate"&&<small>{lang==="ru"?"Расчёт по базовым ставкам без спроса, ожидания и скидок. Не цена заказа.":"Asosiy tarif bo‘yicha hisob; talab, kutish va chegirmalarsiz. Buyurtma narxi emas."} {q.checkedDate}</small>}{q.type==="operator_quote"&&<small>{lang==="ru"?"Цена может отличаться в зависимости от спроса и наличия машин.":"Narx talab va bo‘sh mashinalarga qarab farq qilishi mumkin."}</small>}{q.type==="estimate"&&q.validBefore&&<small>{lang==="ru"?"Действует до":"Amal qilish muddati"}: {q.validBefore}</small>}</>}{q.type==="tariff_only"&&<><small>{lang==="ru"?"Опубликованные ставки, не цена заказа":"Eʼlon qilingan tariflar, buyurtma narxi emas"}</small><small>{lang==="ru"?"Минимум до":"Minimum"}: {q.minimum} · {q.perKm}/km · {q.perMinute}/min UZS</small><small>{lang==="ru"?"Действует до":"Amal qilish muddati"}: {q.validBefore}</small></>}{q.source&&<small><a href={q.source} target="_blank" rel="noopener noreferrer">{lang==="ru"?"Источник":"Manba"}</a></small>}</div></div><a href={q.url} target="_blank" rel="noopener noreferrer">{q.routePrefilled?labels.openRoute:labels.open} ↗</a>{!q.routePrefilled&&<small>{labels.manual}</small>}<div className="personal-price"><label htmlFor={"class-"+q.id}>{lang==="ru"?"Класс наблюдаемой цены":"Kuzatilgan narx klassi"}</label><select id={"class-"+q.id} value={observedClass[q.id]||""} onChange={e=>{setObservedClass(prev=>({...prev,[q.id]:e.target.value}));setObserved(prev=>({...prev,[q.id]:""}));}}>{(classes[q.id]||[]).map(c=><option key={c} value={c}>{c}</option>)}</select><label htmlFor={"observed-"+q.id}>{lang==="ru"?"Цена из приложения (сум)":"Ilovadagi narx (so‘m)"}</label><input id={"observed-"+q.id} inputMode="numeric" autoComplete="off" maxLength={8} value={observed[q.id]||""} onChange={e=>setObserved(prev=>({...prev,[q.id]:e.target.value.replace(/[^0-9]/g,"")}))} placeholder={lang==="ru"?"Ввести цену":"Narxni kiriting"}/>{lowest!==null&&comparable.some(p=>p.id===q.id&&p.price===lowest)&&<small className="personal-best">{lang==="ru"?"Самая низкая введённая цена базового класса":"Asosiy klassdagi eng past narx"}</small>}{a&&b&&(()=>{const stats=typical(history,a,b,q.id,observedClass[q.id]);return stats?<small>{lang==="ru"?"Историческая медиана":"Tarixiy mediana"}: {stats.median.toLocaleString(lang==="ru"?"ru-RU":"uz-UZ")} {lang==="ru"?"сум":"so‘m"} ({stats.count} {lang==="ru"?"дней":"kun"}). {lang==="ru"?"Не текущая цена.":"Joriy narx emas."}</small>:null;})()}</div></article>)}
 <button className="history-button" disabled={!observedPrices.length} onClick={saveObservations}>{lang==="ru"?"Сохранить наблюдения на устройстве":"Kuzatuvlarni qurilmada saqlash"}</button><div className="notice">ⓘ {labels.notice}<p>{lang==="ru"?"Сравнивай цены одного класса, проверенные одновременно. Введённые цены не отправляются на сервер и сбрасываются при изменении маршрута или обновлении расчёта.":"Bir xil klassdagi, bir vaqtda tekshirilgan narxlarni solishtiring. Kiritilgan narxlar serverga yuborilmaydi va yo‘nalish yoki hisob yangilanganda o‘chiriladi."}</p></div></div>}
 <section className="history-panel"><button className="history-button" aria-expanded={historyOpen} onClick={()=>setHistoryOpen(!historyOpen)}>{lang==="ru"?"Моя история":"Mening tarixim"} ({history.length})</button>{historyNotice&&<p role="status">{historyNotice}</p>}{historyOpen&&<><p>{lang==="ru"?"Локальные наблюдения, не совершённые поездки. Доступны в этом браузере, без синхронизации.":"Mahalliy kuzatuvlar, amalga oshirilgan safarlar emas. Faqat shu brauzerda."}</p>{history.slice(0,20).map((r,i)=><div className="history-row" key={r.at+"-"+r.provider+"-"+i}><strong>{r.provider} · {r.tariff} · {r.price.toLocaleString()} {lang==="ru"?"сум":"so‘m"}</strong><small>{r.from.label} → {r.to.label}</small><small>{new Date(r.at).toLocaleString(lang==="ru"?"ru-RU":"uz-UZ",{timeZone:"Asia/Tashkent"})}</small></div>)}<button className="history-button" disabled={!history.length} onClick={clearHistory}>{lang==="ru"?"Удалить историю":"Tarixni o‘chirish"}</button></>}</section>
 <p className="privacy">{lang==="ru"?"Без автоматических заказов":"Avtomatik buyurtmalarsiz"}</p>
 </section>
 <section className="map-area" id="route-map"><MapContainer center={[41.3111,69.2797]} zoom={12} zoomControl={true} style={{height:"100%",width:"100%"}}>
 <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/>
 {a&&<Pin p={a} color="#16a777"/>}{b&&<Pin p={b} color="#ff786d"/>}
 {route&&<Polyline positions={route.geometry} pathOptions={{color:"#197aee",weight:5}}/>}
 <ClickMap pick={(lat,lon)=>select({lat,lon,label:`📍 ${lat.toFixed(4)}, ${lon.toFixed(4)}`})}/><View a={a} b={b}/>
 </MapContainer><div className="map-hint">{labels.map} {target.toUpperCase()}</div></section></main>
 <footer>TaxiCompare Personal · 0.7 · © OpenStreetMap contributors</footer></div>;
}
createRoot(document.getElementById("root")!).render(<App/>);
