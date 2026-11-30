import {test} from "node:test";
import assert from "node:assert/strict";
import {decode,routeKey,typical,hourGroup} from "../src/history.ts";
const a={lat:41.31,lon:69.28,label:"A"},b={lat:41.28,lon:69.27,label:"B"};
const now=Date.UTC(2026,0,20,5);
const row=(days,price,provider="yandex",tariff="start")=>({provider,tariff,price,at:now-days*86400000,from:a,to:b});
test("invalid data and reverse route",()=>{
 assert.deepEqual(decode("{"),[]);
 assert.equal(decode(JSON.stringify([row(1,15000),row(1,-2),row(1,100,"other")])).length,1);
 assert.notEqual(routeKey(a,b),routeKey(b,a));
});
test("median only after three distinct comparable days",()=>{
 const rows=[row(1,12000),row(2,18000),row(3,15000),row(31,1),row(2,1,"uklon","lite"),row(2,1,"yandex","comfort")];
 assert.deepEqual(typical(rows,a,b,"yandex","start",now),{median:15000,min:12000,max:18000,count:3});
 assert.equal(typical(rows.slice(0,2),a,b,"yandex","start",now),null);
 assert.equal(typical(rows,b,a,"yandex","start",now),null);
 assert.equal(typical([row(1,100),row(1,200),row(1,300)],a,b,"yandex","start",now),null);
 assert.equal(hourGroup(Date.UTC(2026,0,20,22)),0);
});
