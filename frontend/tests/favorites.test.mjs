import {test} from "node:test";
import assert from "node:assert/strict";
import {decodeFavorites,emptyFavorites,validPoint,validRoute,addRoute,MAX_ROUTES} from "../src/favorites.ts";
const a={lat:41.31,lon:69.28,label:"A"},b={lat:41.28,lon:69.27,label:"B"};
test("invalid local storage and out-of-city points",()=>{
 assert.deepEqual(decodeFavorites("{"),emptyFavorites());
 assert.equal(validPoint({...a,lat:50}),false);
 assert.equal(validRoute({name:"Same",from:a,to:a}),false);
 assert.deepEqual(decodeFavorites(JSON.stringify({home:a,work:{...b,lon:0},routes:[{name:"Valid",from:a,to:b},null]})),{home:a,work:null,routes:[{name:"Valid",from:a,to:b}]});
});
test("replace named route and limit saved routes",()=>{
 let state=emptyFavorites();
 state=addRoute(state,{name:" Home ",from:a,to:b});
 state=addRoute(state,{name:"home",from:b,to:a});
 assert.equal(state.routes.length,1);
 assert.deepEqual(state.routes[0].from,b);
 for(let i=0;i<20;i++)state=addRoute(state,{name:"Trip "+i,from:a,to:b});
 assert.equal(state.routes.length,MAX_ROUTES);
 assert.equal(state.routes[0].name,"Trip 19");
});
