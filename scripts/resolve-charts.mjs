/**
 * Resolve public chart rows using the App Service's existing IGDB integration.
 * Never print tokens. Output only public metadata; unresolved rows remain null.
 * Run in an authorized environment with TWITCH_CLIENT_ID/SECRET configured.
 */
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
const [, , candidate, output] = process.argv;
assert(candidate && output, "Usage: node resolve-charts.mjs candidate.json resolved.json");
const data = JSON.parse(await readFile(candidate, "utf8"));
const client = process.env.TWITCH_CLIENT_ID, secret = process.env.TWITCH_CLIENT_SECRET;
assert(client && secret, "IGDB integration is not configured");
const tokenResponse = await fetch("https://id.twitch.tv/oauth2/token", {
 method: "POST", body: new URLSearchParams({ client_id: client, client_secret: secret, grant_type: "client_credentials" })
});
assert(tokenResponse.ok, "IGDB token request failed: " + tokenResponse.status);
const {access_token: token} = await tokenResponse.json();
assert(token, "IGDB did not issue a token");
let next = 0;
async function api(endpoint, query) {
  await wait(Math.max(0,next-Date.now())); next=Date.now()+300;
  const r = await fetch("https://api.igdb.com/v4/" + endpoint, {
    method:"POST",headers:{"Client-ID":client,Authorization:"Bearer "+token,"Content-Type":"text/plain"},body:query,
    signal:AbortSignal.timeout(25000)
  });
  assert(r.ok,"IGDB " + endpoint + " HTTP " + r.status);
  return r.json();
}
const fields="fields id,name,first_release_date,version_parent,parent_game,game_type.type,remakes,remasters,ports,expanded_games;";
const norm=s=>s.normalize("NFKC").toLowerCase().replace(/[™®]/g,"").normalize("NFKD").replace(/\p{M}/gu,"").replace(/[^a-z0-9]/g,"");
const year=g=>g.first_release_date===undefined?null:new Date(g.first_release_date*1000).getUTCFullYear();
const quote=s=>JSON.stringify(s);
const selected = new Map(), cache=new Map();
async function lookup(ids) {
  const unknown=[...new Set(ids)].filter(id=>!cache.has(id));
  for(let i=0;i<unknown.length;i+=100) {
    for(const g of await api("games",fields+" where id = ("+unknown.slice(i,i+100).join(",")+"); limit 500;")) cache.set(g.id,g);
  }
  return ids.map(id=>cache.get(id)).filter(Boolean);
}
async function exact(label, sourceYear) {
  const key=label+"/"+sourceYear;
  if(selected.has(key))return selected.get(key);
  const exactHits=await api("games",fields+" where name = "+quote(label)+"; limit 100;");
  const hits=exactHits.length?exactHits:await api("games","search "+quote(label)+"; "+fields+" limit 100;");
  for(const g of hits)cache.set(g.id,g);
  const matching=hits.filter(g=>norm(g.name)===norm(label));
  const dated=matching.filter(g=>year(g)===sourceYear);
  const g=dated.length===1?dated[0]:matching.length===1?matching[0]:null;
  selected.set(key,g);return g;
}
async function canonical(g) {
  if(!g)return null;
  if(g.version_parent) return (await lookup([g.version_parent]))[0]??null;
  const type=g.game_type?.type?.toLowerCase()??"";
  for(const [name,relation] of [["remaster","remasters"],["port","ports"],["expanded game","expanded_games"]]) {
    if(type!==name)continue;
    const originals=await api("games",fields+" where "+relation+" = ("+g.id+"); limit 20;");
    if(originals.length===1)return originals[0];
    return null;
  }
  return g;
}
// Source-specific reviewed edition relationships; remakes are not merged.
// The requested original is independently looked up in IGDB by title/year.
const editions = new Map(Object.entries({
  "Baldur's Gate 3":["Baldur's Gate III",2023],
  "Journey":["Journey",2012],
  "Dead Cells: The Queen & the Sea":["Dead Cells: The Queen and the Sea",2022],
  "Grand Theft Auto V":["Grand Theft Auto V",2013],
  "Asgard's Wrath 2":["Asgard’s Wrath II",2023],
  "Tents and Trees":["Tents and Trees",2018],
  "The Legend of Zelda: Tears of the Kingdom Nintendo Switch 2 Edition":["The Legend of Zelda: Tears of the Kingdom",2023],
  "The Last of Us Remastered":["The Last of Us",2013],
  "Persona 5 Royal":["Persona 5",2016],
  "Metroid Prime Remastered":["Metroid Prime",2002],
  "Divinity: Original Sin 2 - Definitive Edition":["Divinity: Original Sin II",2017],
  "Divinity: Original Sin 2":["Divinity: Original Sin II",2017],
  "NieR: Automata Become as Gods Edition":["NieR: Automata",2017],
  "NieR: Automata Game of the YoRHa Edition":["NieR: Automata",2017],
  "Mario Kart 8 Deluxe":["Mario Kart 8",2014],
  "The Witcher 3: Wild Hunt - Remastered":["The Witcher 3: Wild Hunt",2015],
  "The Witcher 3: Wild Hunt — Remastered":["The Witcher 3: Wild Hunt",2015],
  "Dragon Quest XI S: Echoes of an Elusive Age - Definitive Edition":["Dragon Quest XI: Echoes of an Elusive Age",2017],
  "The Stanley Parable: Ultra Deluxe":["The Stanley Parable",2013],
  "Mark of the Ninja: Remastered":["Mark of the Ninja",2012],
  "Marvel’s Spider-Man Remastered":["Marvel's Spider-Man",2018],
  "Sekiro™: Shadows Die Twice - GOTY Edition":["Sekiro: Shadows Die Twice",2019],
  "Plants vs. Zombies GOTY Edition":["Plants vs. Zombies",2009],
  "Tomb Raider Game of the Year":["Tomb Raider",2013],
  "Demon's Souls (2020)":["Demon's Souls",2020],
  "Resident Evil 4 (2023)":["Resident Evil 4",2023]
}));
const steam=data.charts.steam250?.entries??[];
const map=new Map();
for(let i=0;i<steam.length;i+=100){
  const uids=steam.slice(i,i+100).map(row=>quote(row.link.split("/").pop()));
  const external=await api("external_games","fields game,uid,name; where external_game_source = 1 & uid = ("+uids.join(",")+"); limit 500;");
  await lookup(external.map(e=>e.game));
  for(const e of external) {
    if(!map.has(e.uid))map.set(e.uid,new Set());
    map.get(e.uid).add(e.game);
  }
}
for(const [source,chart] of Object.entries(data.charts)){
  const seen=new Set();
  for(const row of chart.entries){
    if(seen.size===100)break;
    if(row.id && data.catalog[row.id]) { seen.add(row.id); continue; }
    let game=null;
    const alias=editions.get(row.label);
    if(alias)game=await exact(...alias);
    else if(source==="steam250"){
      const ids=[...(map.get(row.link.split("/").pop())??[])];
      if(ids.length===1)game=await canonical(cache.get(ids[0]));
    }else if(source==="opencritic"&&row.sourceYear)game=await canonical(await exact(row.label,row.sourceYear));
    if(game&&year(game)&&!game.version_parent){
      row.id=game.id;
      data.catalog[game.id]={title:game.name,year:year(game)};
      seen.add(game.id);
    }else{
      row.id=null;console.log("UNRESOLVED",source,row.position,row.label);
    }
  }
  console.log(source,seen.size,"distinct public IGDB identities");
}
await writeFile(output,JSON.stringify(data,null,2)+"\n");
