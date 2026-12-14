import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {makeTrack,prepare,sortedEntries,totals} from "./journal.js";
import {buildJourney,replayFrames,slideIndex,journalRows,indexVisitAccess,overviewRoutes,overviewCoachConnections,routeHistory,playbackTiming} from "./replay.js";
import {advanceOverviewVehicle,overviewNetwork} from "./overview-traffic.js";
import {AtlasMarkers,categoryInfo,eventCategory,venueImage,venueKey} from "./markers.js";
import {eventEffect} from "./event-effects.js";
import {scrapbookLayout} from "./photos.js";
import {placeHistory} from "./places.js";
import {Globe} from "./globe.js";
import {feature,geoOrthographic,geoPath} from "./vendor/geo.js";
import {greatLakes} from "./vendor/great-lakes.js";

// Sample the projected water layer at close zoom, including an island and the far side of the globe.
const lakeProbe=geoOrthographic().translate([0,0]).scale(6000).clipExtent([[-1,-1],[1,1]]);
const lakePath=geoPath(lakeProbe);
for (const [name,lon,lat,water] of [
  ["Superior",-87,47.5,true],["Michigan",-87,44,true],["Huron",-82,44.5,true],
  ["Erie",-81.5,42.1,true],["Ontario",-77.8,43.7,true],["St. Clair",-82.75,42.5,true],
  ["Lower Peninsula",-85,44,false],["Manitoulin Island",-82.2,45.8,false],["Antipode",95,-45,false]
]) {
  lakeProbe.rotate([-lon,-lat]);
  assert.equal(lakePath.area(greatLakes),water?4:0,"Great Lakes projection at "+name);
}

const {entries, places, routes} = JSON.parse(await readFile(new URL("./data/journal.json", import.meta.url), "utf8"));
const privateSite=(await readFile(new URL("./index.html",import.meta.url),"utf8")).includes("data-private-scrapbook");
const photos=privateSite ? JSON.parse(await readFile(new URL("./data/photos.json",import.meta.url),"utf8"))
  : {albums:[],entries:{},collections:[]};
if (!privateSite) {
  assert.ok(!(await readdir(new URL("./data/",import.meta.url))).includes("photos.json"),"Keep photo catalogs out of the public atlas");
  assert.ok(!(await readdir(new URL("./",import.meta.url))).includes("photos"),"Keep photos out of the public atlas");
}
const photoFiles=new Set(), linkedAlbums=new Set();
for (const album of photos.albums) {
  assert.deepEqual(Object.keys(album).sort(),["photos","title"]);
  assert.ok(album.title && album.photos.length>0);
  for (const photo of album.photos) {
    assert.deepEqual(Object.keys(photo).sort(),["alt","file","height","width"]);
    assert.ok([photo.width,photo.height].every(n=>Number.isSafeInteger(n) && n>0));
    assert.match(photo.file,/^[0-9a-f]{20}\.webp$/);
    assert.ok(photo.alt && !photoFiles.has(photo.file));
    photoFiles.add(photo.file);
  }
}
if (privateSite) assert.deepEqual(new Set(await readdir(new URL("./photos/",import.meta.url))),photoFiles);
for (const [id,link] of Object.entries(photos.entries)) {
  const entry=entries.find(e=>e.id===id), album=photos.albums[link.album];
  assert.ok(entry && album);
  linkedAlbums.add(link.album);
  const route=routes[entry.route], stops=[entry.place,...(entry.visits || []),route?.from,route?.to];
  if (link.showAt) assert.ok(route && entry.visits.includes(link.showAt) && link.stops[link.showAt]?.length);
  if (link.prints) {
    assert.ok(link.prints.length && new Set(link.prints).size===link.prints.length);
    for (const index of link.prints) assert.ok(Number.isInteger(index) && album.photos[index]);
  }
  for (const [stop,indices] of Object.entries(link.stops)) {
    assert.ok(places[stop] && stops.includes(stop) && indices.length);
    assert.equal(new Set(indices).size,indices.length);
    for (const index of indices) {
      assert.ok(Number.isInteger(index) && album.photos[index]);
    }
  }
}
// An entry opens the entire album, including photos taken between named stops.
photos.albums.forEach((album,i)=>assert.ok(linkedAlbums.has(i),"Unreachable album: "+album.title));
const collectedAlbums=new Set();
for (const collection of photos.collections) {
  assert.ok(collection.title && collection.albums.length>=2);
  for (const index of collection.albums) {
    assert.ok(photos.albums[index] && !collectedAlbums.has(index));
    collectedAlbums.add(index);
  }
}
const tall={width:3,height:4},wide={width:4,height:3};
for (const [set,layout] of [[[tall],"single-portrait"],[[wide],"single-landscape"],[[wide,tall],"mixed-pair"],
  [[tall,tall],"portraits"],[[wide,wide,wide],"landscapes"],[[wide,tall,wide],"portrait-lead"],
  [[tall,wide,tall],"landscape-lead"],[[wide,tall,wide,tall],"mosaic"],[[wide,tall,wide,tall,tall,wide],"mosaic"]]) {
  assert.equal(scrapbookLayout(set),layout);
}
const sprite=await readFile(new URL("./landmarks.svg",import.meta.url),"utf8");
const symbols=new Set([...sprite.matchAll(/<symbol id="([^"]+)"/g)].map(m=>m[1]));
const icons=await readFile(new URL("./icons.svg",import.meta.url),"utf8");
const iconIds=new Set([...icons.matchAll(/<symbol id="([^"]+)"/g)].map(m=>m[1]));
const transport = new Set(["road","rail","air","sea","coach"]);
const events = new Set(["football","concert","baseball","rugby","hockey","basketball"]);
const months = /^\d{4}-(0[1-9]|1[0-2])$/;
const publicFields = new Set(["id","date","month","throughMonth","route","back","kind","place","point","title","venue","venueType","source","basis","note","story","visits","miles","minutes","connections"]);
function coordinate(point) {
  assert.ok(Array.isArray(point) && point.length === 2 && point.every(Number.isFinite));
  assert.ok(Math.abs(point[0])<=180 && Math.abs(point[1])<=90);
}
const placeFields=new Set(["name","country","point","state","area","art","city","priority","landmark","stays","mapCity","undatedVisits"]);
for (const [id,p] of Object.entries(places)) {
  coordinate(p.point);
  assert.ok(Object.keys(p).every(k=>placeFields.has(k)),"Unexpected public place field in "+id);
  if (p.landmark) assert.ok(symbols.has(p.landmark),"Missing landmark for "+id);
  if ("undatedVisits" in p) assert.ok(Number.isSafeInteger(p.undatedVisits) && p.undatedVisits>0);
  if (p.mapCity) assert.ok(places[p.mapCity] && !places[p.mapCity].mapCity,"Unknown or nested map city for "+id);
}
for (const r of Object.values(routes)) {
  assert.ok(transport.has(r.mode) && places[r.from] && places[r.to]);
  if (r.path) {assert.ok(r.path.length>=2);r.path.forEach(coordinate);}
}
const ids=new Set();
const transportIds=new Set(entries.filter(e=>e.route).map(e=>e.id));
for (const e of entries) {
  assert.ok(e.id && !ids.has(e.id), "Duplicate or missing ID");
  ids.add(e.id);
  assert.ok(Object.keys(e).every(k=>publicFields.has(k)), "Unexpected public field in "+e.id);
  const event=events.has(e.kind);
  if (event) {
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(e.date) && !e.month && e.venue && e.source);
    assert.equal(new Date(e.date+"T12:00:00Z").toISOString().slice(0,10),e.date);
  } else {
    assert.ok(months.test(e.month) && !("date" in e), "Public travel uses months in "+e.id);
    assert.ok(!/\b\d{4}-\d{2}-\d{2}\b/.test(JSON.stringify(e)), "Travel day in "+e.id);
  }
  assert.ok(e.visits.every(id=>places[id]));
  if (e.connections) {
    assert.ok(!e.route && Array.isArray(e.connections.in) && Array.isArray(e.connections.out));
    assert.deepEqual(Object.keys(e.connections).sort(),["in","out"]);
    const legs=[...e.connections.in,...e.connections.out];
    assert.ok(legs.length && legs.every(id=>transportIds.has(id)) && new Set(legs).size===legs.length,"Invalid transport connections in "+e.id);
  }
  if (e.route) {
    const route=routes[e.route];
    assert.ok(route && !e.kind && !e.place);
    const minutes=e.minutes ?? route.minutes, miles=e.miles ?? route.miles;
    if (minutes!=null) assert.ok(Number.isFinite(minutes) && minutes>=60,"Sub-hour journey in "+e.id);
    if (miles!=null) assert.ok(Number.isFinite(miles) && miles>0);
  } else assert.ok(places[e.place] && (event || e.kind==="visit" || e.kind==="air"));
  if (e.point) coordinate(e.point);
  if (venueKey(e)) {
    const [file,id]=categoryInfo(eventCategory(e),[e]).href.split("#");
    assert.ok((file==="landmarks.svg"?symbols:iconIds).has(id),"Missing city category artwork for "+e.id);
  }
  if (e.throughMonth) assert.ok(months.test(e.throughMonth) && e.throughMonth>=e.month);
}
// A shared building represents one geographic venue across multiple event categories.
const arena=entries.filter(e=>e.place==="washington" && e.venue==="Capital One Arena" && venueKey(e));
assert.equal(new Set(arena.map(venueKey)).size,1);
assert.ok(new Set(arena.map(eventCategory)).size>1);
assert.equal(eventCategory(entries.find(e=>e.venue==="Busch Gardens Tampa Bay")),"park");
const footballVenues=new Map();
for (const e of entries.filter(e=>e.kind==="football" && venueKey(e))) {
  const href=venueImage(e);
  assert.ok(href.startsWith("landmarks.svg#") && symbols.has(href.split("#")[1]) && href!=="landmarks.svg#stadium",
    "Missing stadium portrait for "+e.venue);
  assert.equal(categoryInfo("football",[e]).href,href);
  footballVenues.set(e.venue,href);
}
assert.equal(new Set(footballVenues.values()).size,footballVenues.size,"Each football stadium needs a distinct illustration");
const commanders=entries.filter(e=>e.kind==="football" && e.place==="landover");
assert.deepEqual(commanders.map(e=>e.id),["football-cowboys","football-patriots","football-bears","commanders-bengals"]);
assert.ok(commanders.every(e=>e.venue==="Northwest Stadium"));
assert.equal(new Set(commanders.map(venueKey)).size,1);
assert.equal(places.landover.mapCity,"washington");
assert.ok(commanders.every(e=>e.place==="landover" && !e.visits.includes("washington")));
const dcFootball=placeHistory("washington",places.washington,commanders,places);
assert.deepEqual(dcFootball.events,commanders);
assert.deepEqual(dcFootball.periods,[]);
assert.equal(placeHistory("landover",places.landover,commanders,places).periods.length,commanders.length);
for (const [id,portrait,cue] of [
  ["caps-kings","capital-one-arena","goal-light"],["wizards-suns","capital-one-arena-court","swish"],
  ["nationals-cardinals","nationals-park","home-run"],["venue-baltimore","mt-bank-stadium","conversion"],
  ["raceway-richmond","richmond-raceway","checkered-lap"]
]) {
  const e=entries.find(e=>e.id===id);
  assert.ok(symbols.has(portrait));
  assert.equal(venueImage(e),"landmarks.svg#"+portrait);
  assert.equal(categoryInfo(eventCategory(e),[e]).href,venueImage(e));
  assert.equal(eventEffect(e),cue);
}
for (const e of entries) {
  if (e.venueType==="museum" || e.basis==="Ticketed" || e.route) assert.equal(eventEffect(e),null,e.id);
  else if (e.venue || e.kind==="visit") assert.ok(eventEffect(e),"Missing replay animation for "+e.id);
}
assert.equal(eventEffect(entries.find(e=>e.id==="dc-fourth")),"fireworks");
assert.equal(eventEffect(entries.find(e=>e.id==="roanoke-halloween")),"halloween");
for (const [id,p] of Object.entries(places)) {
  const stamped=entries.filter(e=>e.visits.includes(id)).map(e=>e.id).sort();
  const grouped=(p.stays || []).flatMap(stay=>{
    assert.ok(Object.keys(stay).every(k=>["month","throughMonth","entries"].includes(k)));
    assert.ok(months.test(stay.month) && (!stay.throughMonth || months.test(stay.throughMonth) && stay.throughMonth>=stay.month));
    assert.ok(stay.entries.length && stay.entries.every(key=>ids.has(key)));
    return stay.entries;
  }).sort();
  assert.deepEqual(grouped,stamped,"Each entry that stamps "+id+" belongs to exactly one visit");
}
const links=JSON.parse(await readFile(new URL("./data/replay-links.json",import.meta.url),"utf8"));
assert.deepEqual(Object.keys(links).sort(),["access","briefStops","links","localGroups"]);
for (const id of [...links.briefStops,...links.localGroups.flat()]) assert.ok(ids.has(id),"Unknown stop "+id);
const segments=[...Object.values(links.links)];
for (const [id,sides] of Object.entries(links.access)) {
  assert.ok(ids.has(id));
  for (const [side,parts] of Object.entries(sides)) {
    assert.ok(["in","out"].includes(side));segments.push(...parts);
  }
}
for (const key of Object.keys(links.links)) assert.ok(key.split(">").every(id=>ids.has(id)));
for (const leg of segments) {
  assert.deepEqual(Object.keys(leg).filter(key=>!["service","minutes","showInReplay"].includes(key)).sort(),["basis","from","mode","path","to"]);
  if ("service" in leg) assert.ok(typeof leg.service==="string" && leg.service.length);
  if ("minutes" in leg) assert.ok(Number.isFinite(leg.minutes) && leg.minutes>0);
  if ("showInReplay" in leg) assert.equal(leg.showInReplay,true);
  assert.ok(transport.has(leg.mode) || leg.mode==="connection");
  assert.ok(leg.path.length>=2 && !/\b\d{4}-\d{2}-\d{2}\b/.test(JSON.stringify(leg)));
  leg.path.forEach(coordinate);
}
const journal=prepare({entries,places,routes}),journey=buildJourney(journal.entries,places,links);
// Exercise the actual projection, collision layout and pointer targets without a browser.
{
  const element=()=>({setAttribute(){},getAttribute(){},removeAttribute(){},append(){},classList:{toggle(){}}});
  globalThis.document={createElementNS:element,createComment:element};
  const globe=Object.assign(Object.create(Globe.prototype),{project:geoOrthographic()});
  const pins=new AtlasMarkers(element(),places,p=>globe.screen(p,Infinity),journal.entries,p=>globe.localRoom(p));
  pins.setRecords(journal.entries,null);
  delete globalThis.document;
  for (const [w,h] of [[1100,607],[390,470]]) {
    for (const id of ["blacksburg","salem","richmond","washington","baltimore"]) {
      const [lon,lat]=places[id].point;
      const group=pins.groups.find(g=>g.id===id);
      let first;
      for (const scale of [550,1200,4000,550]) {
        const r=scale*180/Math.PI;
        Object.assign(globe,{w,h,r,camera:{lon,lat}});
        globe.project.translate([w/2,h/2]).rotate([-lon,-lat]).scale(r);
        pins.draw(r/Math.min(w*.385,h*.443),w,h,r);
        assert.equal(group.city.layout.x,w/2);
        assert.equal(group.city.layout.y,h/2);
        for (const site of group.sites) {
          const [px,py]=globe.project(site.point);
          if (px<0 || py<0 || px>w || py>h) continue;
          assert.ok(site.layout,"Missing venue "+site.key);
          const {x,y,r:radius}=site.layout;
          assert.equal(pins.near(x,y,true)[0]?.key,site.key);
          for (const hit of pins.hits) if (hit.pin!==site && hit.pin.art) {
            assert.ok(Math.hypot(x-hit.x,y-hit.y)>=radius+hit.r,site.key+" covers "+hit.pin.key);
          }
        }
        if (scale===550) {
          const layout=group.sites.map(s=>s.layout);
          if (first) assert.deepEqual(layout,first,"Zooming back must restore the layout");
          first=layout;
        }
      }
    }
  }
}
const access=indexVisitAccess(journey);
function checkReplay(selection) {
  const frames=replayFrames(journey,selection);
  for (const [i,frame] of frames.entries()) {
    const item=frame.entry || frame.transfer;
    if (i) assert.deepEqual(frame.start,frames[i-1].end,"Discontinuous arrival at "+(item?.id || frame.date));
    if (item?.route) {
      assert.deepEqual(item.at(0),frame.start);assert.deepEqual(item.at(1),frame.end);
      for (const f of [.01,.5,.99]) coordinate(item.at(f));
    } else assert.deepEqual(frame.start,frame.end);
    if (frame.transfer) assert.ok(frame.transfer.playbackOnly && !frame.transfer.visits.length);
  }
  return frames;
}
const all=checkReplay(journal.entries),logged=all.flatMap(f=>f.entry?[f.entry]:[]);
const mappedRoutes=overviewRoutes(journey,logged,access);
const railAndCoach=overviewCoachConnections(journey,mappedRoutes);
const railLegs=overviewNetwork(mappedRoutes.filter(route=>route.mode==="rail"),railAndCoach);
for (const id of ["rail-alx-rnk","rail-alx-wilson","rail-alx-ftl","rail-alx-npn"]) {
  const station=mappedRoutes.find(route=>route.id===id).at(1);
  const {coach}=railAndCoach.find(link=>String(link.station)===String(station));
  const leg=railLegs.find(leg=>String(leg.route.at(1))===String(station));
  const bus=leg.end.legs.find(option=>option.leg.route===coach);
  const randomBus=()=>.999;
  const car={leg,fraction:.75,direction:1};
  advanceOverviewVehicle(car,250,()=>1000,randomBus);
  assert.equal(car.leg,bus.leg);
  assert.deepEqual(car.leg.route.at(car.fraction),station);
  advanceOverviewVehicle(car,1500,()=>1000,randomBus);
  assert.equal(car.leg,bus.leg);
  assert.equal(car.direction,-bus.direction);
  advanceOverviewVehicle(car,500,()=>1000,randomBus);
  assert.equal(car.leg.route.mode,"rail");
  assert.deepEqual(car.leg.route.at(car.fraction),station);
}
assert.equal(overviewCoachConnections(journey,overviewRoutes(journey,logged,access,"rail")).length,0);

const track=(mode,points)=>({...makeTrack(points),mode});
const west=[-3,0], junction=[0,0], east=[3,0], north=[0,3];
const roadLegs=overviewNetwork([track("road",[west,junction,east]),track("road",[junction,north])],[]);
const [incoming,straight,turn]=roadLegs;
const driver={leg:incoming,fraction:.75,direction:1};
advanceOverviewVehicle(driver,500,()=>1000,()=>.99);
assert.equal(driver.leg,turn);
assert.equal(driver.direction,1);
assert.equal(driver.fraction,.25);
advanceOverviewVehicle(driver,750,()=>1000);
assert.equal(driver.leg,turn);
assert.equal(driver.direction,-1);
assert.deepEqual(driver.leg.route.at(driver.fraction),north);
advanceOverviewVehicle(driver,1000,()=>1000,()=>.99);
assert.equal(driver.leg,straight);
assert.deepEqual(driver.leg.route.at(driver.fraction),junction);

const airLegs=overviewNetwork(mappedRoutes.filter(route=>route.mode==="air"),[]);
const arrival=airLegs.find(leg=>leg.route.id==="flight-seattle-washington-dulles");
const pilot={leg:arrival,fraction:1,direction:1};
advanceOverviewVehicle(pilot,100,()=>1000,()=>0);
assert.notEqual(pilot.leg,arrival);
assert.deepEqual(pilot.leg.route.at(pilot.direction>0?0:1),arrival.route.at(1));
for (const mode of ["air","sea"]) {
  const nearby=overviewNetwork([track(mode,[west,east]),track(mode,[[0,-3],north])],[]);
  const passing={leg:nearby[0],fraction:1,direction:1};
  advanceOverviewVehicle(passing,100,()=>1000);
  assert.equal(passing.leg,nearby[0]);
  assert.equal(passing.direction,-1);
}
assert.deepEqual(logged,sortedEntries(journal.entries));
assert.deepEqual(totals(logged),totals(journal.entries));
assert.deepEqual(totals(all.map(f=>f.entry || f.transfer).filter(Boolean)),totals(logged));
for (const year of new Set(logged.map(e=>e.month.slice(0,4)))) checkReplay(logged.filter(e=>e.month.startsWith(year)));
for (const kind of new Set(logged.map(e=>e.kind))) checkReplay(logged.filter(e=>e.kind===kind));
for (const entry of logged) checkReplay([entry]);
const outing=id=>checkReplay(logged.filter(e=>e.id===id));
for (const id of ["joji-dc","blacksburg-late-september","fredericksburg-tubing"]) {
  const trip=outing(id).filter(f=>f.entry).map(f=>f.entry);
  assert.deepEqual(trip.map(e=>e.kind),["road",id==="joji-dc"?"concert":"visit","road"]);
  assert.equal(trip[0].to,trip[1].place);
  assert.equal(trip[2].from,trip[1].place);
  assert.equal(trip[0].from,trip[2].to);
}
assert.ok(all.every(f=>f.quiet || f.transfer?.kind!=="connection"),"Visible gaps in the full replay");
const mountainLake=outing("mountain-lake-2023");
const lakeRows=journalRows(mountainLake);
assert.deepEqual(lakeRows.map(e=>e.title),[
  "Blacksburg → Mountain Lake","Off-roading near Mountain Lake Lodge","Mountain Lake → Blacksburg"
]);
assert.deepEqual(lakeRows.map(e=>e.kind),["road","visit","road"]);
assert.deepEqual(mountainLake.filter(f=>!f.quiet).map(f=>f.entry || f.transfer),lakeRows);
assert.deepEqual(lakeRows[0].at(0),places.blacksburg.point);
assert.deepEqual(lakeRows[0].at(1),places["mountain-lake"].point);
assert.deepEqual(lakeRows[2].at(1),places.blacksburg.point);
assert.deepEqual(totals(journalRows(all)),totals(logged));
const birthday=checkReplay(logged.filter(e=>["massanutten-birthday-2024","grand-caverns-march-24"].includes(e.id)));
assert.deepEqual(birthday.map(f=>f.entry?.id || f.transfer?.id),[
  "massanutten-birthday-drive-out","massanutten-birthday-2024","massanutten-birthday-2024>grand-caverns-march-24",
  "grand-caverns-march-24","massanutten-birthday-drive-home"
]);
assert.deepEqual(birthday[0].start,birthday.at(-1).end);
assert.deepEqual(birthday[3].start,places["grand-caverns"].point);
const springAndSummer=["bb-march-16-2024","massanutten-birthday-2024","grand-caverns-march-24",
  "oxford-spring","bb-april-8-2024","grand-strand-north","bb-spring-visit","cville-may-24",
  "may-cville-home","alaska-sailing","bb-july-fourth-2024","cville-summer-24"];
assert.deepEqual(logged.filter(e=>springAndSummer.includes(e.id)).map(e=>e.id),springAndSummer);
assert.deepEqual(places.massanutten.stays.map(s=>s.month),["2024-03","2026-02"]);
assert.deepEqual(places["virginia-safari-park"].stays.map(s=>s.month),["2023-08","2024-07","2025-04"]);
assert.ok(places.harrisonburg.stays.length>=10);
for (const [entry,stops] of [["road-18",["luray","virginia-safari-park"]],
  ["road-47",["luray"]],["massanutten-home",["harrisonburg"]]]) {
  const ride=logged.find(e=>e.id===entry);
  assert.ok(stops.every(id=>ride.visits.includes(id) &&
    ride.route.points.some(p=>p.every((v,i)=>v===places[id].point[i]))));
}
// The drive north now precedes the Baltimore sailing and Military Bowl.
// The January game starts locally, without repeating the drive from campus.
const winter=all.slice(all.findIndex(f=>f.entry?.id==="scott-2023-to-blacksburg"),
  all.findIndex(f=>f.entry?.id==="football-cowboys")+1);
assert.deepEqual(winter.flatMap(f=>f.entry?[f.entry.id]:[]),[
  "scott-2023-to-blacksburg","winter-2023-to-dc","legend-port-out","legend-2023",
  "legend-port-home","military-bowl-2023","football-cowboys"
]);
assert.deepEqual(winter[1].start,places.blacksburg.point);
assert.ok(winter[1].entry.to==="washington" && winter[1].entry.kind==="road");
assert.ok(outing("football-cowboys").every(f=>f.entry?.id==="football-cowboys" || f.quiet));
assert.equal(venueImage(outing("military-bowl-2023").find(f=>f.entry).entry),"landmarks.svg#navy-marine-corps-stadium");
const legend=logged.find(e=>e.id==="legend-2023");
assert.deepEqual(legend.at(0),legend.at(1));
assert.deepEqual(legend.visits,["baltimore","nassau","princess-cays","freeport"]);
const ports=legend.visits.slice(1).map(id=>legend.route.fractionNear(places[id].point));
assert.ok(ports[0]>0 && ports[0]<ports[1] && ports[1]<ports[2] && ports[2]<1);
// The Bahamas share a steady close-up, with room for the ship on both approaches.
const sailing=all.find(f=>f.entry===legend);
const world=JSON.parse(await readFile(new URL("./vendor/world.json",import.meta.url),"utf8"));
const bahamas=feature(world,world.objects.countries.geometries.find(c=>c.id==="044"));
const shore=geoOrthographic().translate([0,0]).scale(3000).clipExtent([[-2,-2],[2,2]]);
for (const id of legend.visits.slice(1)) {
  const [lon,lat]=places[id].point;
  assert.ok(geoPath(shore.rotate([-lon,-lat])).area(bahamas)>0,"Missing shoreline near "+id);
}
for (const [w,h] of [[1100,607],[390,470],[320,525],[844,320]]) {
  const globe=Object.assign(Object.create(Globe.prototype),{
    places,w,h,baseRadius:Math.min(w*.385,h*.443),active:legend,tracking:true,
    probe:geoOrthographic().translate([0,0]),progress:0,reduced:{matches:false},
    markers:{focusOn(){}},cameraTo(target){this.target=target;}
  });
  globe.focus(legend,false,true,sailing.brief,sailing.group);
  const view=globe.portView;
  assert.equal(view(1),globe.target);
  assert.ok(view(ports[0]).zoom>4*globe.target.zoom);
  for (const at of ports) assert.equal(view(at),view(.5));
  for (let i=0;i<=200;i++) {
    globe.progress=i/200;
    const camera=view(globe.progress);
    assert.equal(globe.keepTravelerVisible(camera),camera,"Ship out of frame at "+globe.progress);
  }
}
assert.ok(all.every(f=>f.transfer?.month.slice(0,4)!=="2023" || f.transfer.kind!=="connection" || f.quiet));
for (const {id} of commanders) {
  const frames=outing(id);
  assert.match(frames.find(f=>f.entry?.id===id).entry.story,/Metro/);
  assert.ok(frames.filter(f=>f.transfer && f.transfer.route.length*3959<18).every(f=>f.quiet));
  assert.ok(frames.every(f=>!f.transfer?.service?.startsWith("Metro")));
}
assert.ok(journey.filter(f=>f.transfer?.service==="Metro").every(f=>f.quiet));
assert.equal(places["busch-gardens-williamsburg"].undatedVisits,1);
const theater=all.findIndex(f=>f.entry?.id==="almost-friday-arlington");
assert.equal(all[theater-2].entry?.id,"road-17");
assert.equal(all[theater-1].transfer?.title,"Alexandria → Arlington Drafthouse");
assert.equal(all[theater+1].entry?.id,"almost-friday-drive-home");
assert.deepEqual(all[theater+1].end,places.blacksburg.point);
const [toBeach,beach,toJamestown,jamestown,fromJamestown]=outing("outer-banks-august");
const outbound=toBeach.transfer.route,returnRoutes=[toJamestown.entry.route,fromJamestown.entry.route];
assert.equal(jamestown.entry.id,"jamestown-obx-return");
assert.deepEqual(jamestown.start,places.jamestown.point);
assert.ok([outbound,...returnRoutes].every(r=>r.mode==="road"));
assert.deepEqual(access.get(beach.owner).in,[toBeach.transfer]);
assert.deepEqual(access.get(beach.owner).out,[toJamestown.entry,fromJamestown.entry]);
assert.deepEqual(routeHistory([toBeach,beach]),[outbound]);
assert.deepEqual(routeHistory([toBeach,beach],returnRoutes[0]),[outbound,returnRoutes[0]]);
const afterBeach=all.findIndex(f=>f.entry?.id==="marshall-game-out");
assert.ok([outbound,...returnRoutes].every(r=>routeHistory(all.slice(0,afterBeach+1)).includes(r)));
assert.deepEqual(overviewRoutes(journey,[beach.entry],access,"road"),[outbound,...returnRoutes]);
assert.deepEqual(overviewRoutes(journey,[beach.entry],access,"air"),[]);
const corolla=logged.find(e=>e.id==="corolla-spring");
const corollaRoad=logged.find(e=>e.id==="outer-banks-corolla-out").route;
assert.deepEqual(overviewRoutes(journey,[beach.entry,corolla],access),[outbound,...returnRoutes,corollaRoad]);
const gtDrive=logged.find(e=>e.id==="gt-2024-drive");
assert.deepEqual([gtDrive.from,...gtDrive.visits],["washington","harrisonburg","blacksburg"]);
assert.equal(gtDrive.to,"blacksburg");
assert.ok(gtDrive.route.points.some(p=>p.every((v,i)=>v===places.harrisonburg.point[i])));
assert.deepEqual(places.harrisonburg.stays.filter(s=>s.month==="2024-10").flatMap(s=>s.entries),[gtDrive.id]);
assert.ok(!all.some(f=>f.owner==="harrisonburg-october-24"));
for (const id of ["harrisonburg-august-24","harrisonburg-april-25","harrisonburg-may-25"]) {
  const [north,stop,south]=outing(id).filter(f=>f.entry || f.transfer?.id.startsWith(id+"/"));
  assert.equal(stop.entry.id,id);
  assert.deepEqual([north.transfer.title,south.transfer.title],["Washington, DC → Harrisonburg","Harrisonburg → Washington, DC"]);
  assert.ok([north,south].every(f=>!f.quiet && f.transfer.kind==="road" && f.transfer.route.points.length>6));
}
const halloween=outing("roanoke-halloween").filter(f=>f.entry).map(f=>f.entry);
assert.deepEqual(halloween.map(e=>[e.id,e.kind,e.to]),[
  ["halloween-dc-fredericksburg","road","fredericksburg"],["halloween-richmond-roanoke","road","roanoke"],
  ["roanoke-halloween","visit",undefined],["halloween-roanoke-home","road","washington"]
]);
assert.equal(halloween[0].from,"washington");
assert.ok(!ids.has("rail-19"));
assert.ok(all.every(f=>f.transfer?.kind!=="connection" || f.transfer.route.length*3959<=15 ||
  !/Frederick|Harrisonburg|Roanoke|Jamestown/.test(f.transfer.title)));
assert.deepEqual(new Set(overviewRoutes(journey,logged,access)),new Set(routeHistory(all)));
const bowl=outing("event-03"),bowlIDs=bowl.flatMap(f=>f.entry?[f.entry.id]:[]);
assert.deepEqual(bowlIDs,["road-07","road-08","sneads-new-year","road-09","event-03","road-10"]);
const afterArrival=bowl.slice(bowl.findIndex(f=>f.entry?.id==="road-09")+1,-1);
assert.ok(afterArrival.every(f=>!f.transfer || f.transfer.route.length*3959<10),"Bowl replay left Charlotte before the game");
const mall=outing("mall-bloomington").flatMap(f=>f.entry?[f.entry.id]:[]);
assert.ok(mall.indexOf("air-01")<mall.indexOf("mall-bloomington") && mall.at(-1)==="air-02");
// These consecutive weekends share stations. Keep each leg with its own outing.
const weekendRange=all.slice(all.findIndex(f=>f.owner==="air-01"),all.findIndex(f=>f.entry?.id==="rail-16")+1);
assert.deepEqual(weekendRange.flatMap(f=>f.entry?[f.entry.id]:f.transfer?.kind==="rail" || f.transfer?.showInReplay?[f.transfer.title]:[]),[
  "Washington Union Station → BWI Rail Station","air-01","stop-falcon-heights","festival-shakopee","mall-bloomington","air-02",
  "marc-was-camden","baltimore-aquarium","venue-baltimore","Baltimore Penn Station → Washington Union Station",
  "Washington Union Station → West Baltimore MARC station","baltimore-sep","Baltimore → Guinness Open Gate Brewery","guinness-oktoberfest",
  "Halethorpe MARC station → Washington Union Station","event-19","dc-natgeo","dc-smithsonian","rail-15","event-11","rail-16"
]);
const breweryDrive=weekendRange.find(s=>s.transfer?.showInReplay);
assert.equal(breweryDrive.quiet,false);
assert.equal(breweryDrive.transfer.kind,"road");
assert.ok(access.get("air-01").modes.has("rail") && access.get("baltimore-sep").modes.has("rail"));
assert.equal(journal.entries.find(e=>e.id==="air-02").to,"washington-dulles");
assert.ok(outing("mall-bloomington").some(s=>s.transfer?.title==="Washington Union Station → BWI Rail Station"));
assert.equal(totals(weekendRange.flatMap(f=>f.transfer?[f.transfer]:[])).count,0);
const regional=outing("baltimore-feb").flatMap(f=>f.transfer?[f.transfer.kind]:[]);
assert.deepEqual(regional,["connection","rail","connection","connection","rail","connection"]);
const augustBaltimore="aug-baltimore-by-amtrak";
const augustLegs=outing(augustBaltimore).filter(f=>f.transfer?.kind==="rail");
assert.deepEqual(augustLegs.map(f=>[f.side,f.transfer.service,f.transfer.title]),[
  ["in","Amtrak","Washington Union Station → Baltimore Penn Station"],
  ["out","Amtrak","Baltimore Penn Station → Washington Union Station"]
]);
assert.deepEqual(augustLegs[0].transfer.route.points,augustLegs[1].transfer.route.points.toReversed());
const augustSlice=all.slice(all.findIndex(f=>f.entry?.id==="rail-14")+1,all.findIndex(f=>f.entry?.id==="road-45"));
assert.deepEqual(augustSlice.filter(f=>f.transfer?.kind==="rail"),augustLegs);
assert.ok(augustLegs.every(f=>!f.quiet));
assert.ok(augustSlice.filter(f=>f.transfer?.kind==="connection").every(f=>f.quiet));
assert.equal(access.get(augustBaltimore).in[0],augustLegs[0].transfer);
assert.equal(access.get(augustBaltimore).out[0],augustLegs[1].transfer);
assert.equal(overviewRoutes(journey,logged.filter(e=>e.id===augustBaltimore),access,"rail").length,1);

const rugby=outing("venue-baltimore");
const rugbyTravel=rugby.filter(f=>(f.entry || f.transfer)?.kind==="rail");
const [camdenOut,pennReturn]=rugbyTravel;
assert.equal(rugbyTravel.length,2);
assert.equal(camdenOut.entry.id,"marc-was-camden");
assert.match(camdenOut.entry.title,/MARC Camden Line/);
assert.equal(pennReturn.transfer.service,"MARC Penn Line");
assert.equal(pennReturn.transfer.title,"Baltimore Penn Station → Washington Union Station");
assert.ok(rugbyTravel.every(f=>!f.quiet));
assert.ok(camdenOut.entry.route.points.some(p=>p[0]===-76.898 && p[1]===39.05));
assert.ok(pennReturn.transfer.route.points.some(p=>p[0]===-76.6943 && p[1]===39.1923));
assert.equal(overviewRoutes(journey,logged.filter(e=>e.id==="venue-baltimore"),access,"rail").length,2);

const festival="guinness-oktoberfest",marylandGame="event-19";
const festivalIndex=all.findIndex(f=>f.entry?.id===festival),gameIndex=all.findIndex(f=>f.entry?.id===marylandGame);
const gameApproach=all.slice(festivalIndex+1,gameIndex).map(f=>f.transfer);
assert.deepEqual(gameApproach.map(e=>e.kind),["connection","rail","connection"]);
const marc=gameApproach[1];
assert.equal(marc.title,"Halethorpe MARC station → Washington Union Station");
assert.equal(marc.basis,"Confirmed MARC Penn Line");
assert.ok(marc.route.points.length>8 && !marc.visits.length);
assert.match(gameApproach[2].title,/Washington Union Station → SECU Stadium/);
for (const id of [festival,marylandGame]) assert.equal(outing(id).filter(f=>f.transfer===marc).length,1);
assert.equal(access.get(festival).out.includes(marc),true);
assert.equal(access.get(marylandGame).in.includes(marc),true);
assert.equal(totals(gameApproach).count,0);
assert.equal(marc.when,all[festivalIndex].entry.month);
const sampleRailDay=marc.when+"-17";
const imported=buildJourney(journal.entries,places,links,{[marylandGame]:{in:[{from:"Halethorpe MARC station",to:"Washington Union Station",day:sampleRailDay}]}});
assert.equal(imported.find(f=>f.transfer?.id===marc.id).date,sampleRailDay);
const popUp=logged.find(e=>e.id==="nav-popup"),rideHome=links.access[popUp.id].out.find(s=>s.mode==="rail");
const returnFrame=frames=>frames.find(f=>f.owner===popUp.id && f.side==="out" && f.transfer?.kind==="rail");
const returnDate=(from,to,day)=>returnFrame(buildJourney(journal.entries,places,links,{
  [popUp.id]:{out:[{from,to,day}]}
})).date;
const sampleDay=popUp.month+"-17";
assert.equal(returnFrame(journey).date,popUp.month);
assert.equal(returnDate(rideHome.from,rideHome.to,sampleDay),sampleDay);
assert.equal(returnDate(rideHome.to,rideHome.from,sampleDay),popUp.month);
assert.equal(returnDate(rideHome.from,rideHome.to,popUp.month+"-32"),popUp.month);
assert.equal(returnDate(rideHome.from,rideHome.to,"2001-01-02"),popUp.month);
const bengals=outing("commanders-bengals").filter(f=>f.transfer && f.owner==="commanders-bengals");
assert.ok(bengals.some(f=>f.side==="in" && f.transfer.kind==="rail" && f.transfer.basis.includes("Carolinian 80")));
const bengalsReturn=bengals.find(f=>f.side==="out");
assert.equal(bengalsReturn.transfer.kind,"rail");
assert.equal(bengalsReturn.transfer.title,"Washington Union Station → Fredericksburg station");
assert.deepEqual(bengalsReturn.transfer.route.points,[...bengals.find(f=>f.side==="in").transfer.route.points].reverse());
assert.ok(!bengalsReturn.quiet && journalRows(bengals).includes(bengalsReturn.transfer));
assert.deepEqual(all.slice(all.findIndex(f=>f.entry?.id==="commanders-bengals")+1,
  all.findIndex(f=>f.entry?.id==="road-51")).filter(f=>!f.quiet).map(f=>f.transfer?.kind),["rail"]);
const graduation=outing("jax-may-graduation").flatMap(f=>f.entry?[f.entry.id]:[]);
assert.deepEqual(graduation,["jax-may-out","jax-may-graduation","jax-may-home"]);
function layover(arrival,departure) {
  const start=all.findIndex(f=>f.entry?.id===arrival),end=all.findIndex(f=>f.entry?.id===departure);
  assert.ok(start>=0 && end>start);
  const steps=all.slice(start+1,end);
  assert.deepEqual(steps[0].start,all[start].end);
  assert.deepEqual(steps.at(-1).end,all[end].start);
  assert.ok(steps.every(f=>months.test(f.date) && f.transfer?.basis!=="Route unrecorded"));
  return steps.filter(f=>!f.quiet);
}
const swiss=layover("africa-out","africa-south"),german=layover("africa-return-europe","africa-home");
assert.deepEqual(swiss.map(f=>f.entry?.id || f.transfer.title),[
  "Zürich Airport station → Zürich HB","zurich-layover","Zürich HB → Uetliberg station","uetliberg-overlook",
  "Uetliberg station → Zürich HB","Zürich HB → Zürich Airport station"]);
assert.deepEqual(german.map(f=>f.entry?.id || f.transfer.title),[
  "Frankfurt Airport regional station → Frankfurt Hauptbahnhof","frankfurt-layover","Frankfurt Hauptbahnhof → Frankfurt Airport regional station"]);
for (const [trip,tracks] of [[swiss,2],[german,1]]) {
  const visits=trip.filter(f=>f.entry).map(f=>f.entry),rides=trip.filter(f=>f.transfer);
  assert.ok(rides.every(f=>f.transfer.kind==="rail" && f.transfer.route.points.length>=5));
  assert.equal(overviewRoutes(journey,visits,access,"rail").length,tracks);
  assert.deepEqual(routeHistory([rides[0]],rides.at(-1).transfer.route),[rides.at(-1).transfer.route]);
  for (let i=0;i<tracks;i++) assert.deepEqual(rides[i].transfer.route.points,[...rides.at(-1-i).transfer.route.points].reverse());
  assert.equal(totals(trip.map(f=>f.entry || f.transfer)).count,0);
}
assert.ok(swiss.slice(-2).every(f=>f.transfer.basis.includes("Inferred")));
assert.ok(german.filter(f=>f.transfer).every(f=>f.transfer.basis.includes("Confirmed")));
for (const pid of ["zurich","uetliberg","frankfurt"]) assert.equal(places[pid].stays.length,1);
assert.equal(places.uetliberg.city,false);
for (const [airport,inbound,outbound] of [["zurich-airport","africa-out","africa-south"],
  ["frankfurt-airport","africa-return-europe","africa-home"]]) {
  assert.equal(logged.find(e=>e.id===inbound).to,airport);
  assert.equal(logged.find(e=>e.id===outbound).from,airport);
  assert.ok(!places[airport].stays);
}
const slides=slideIndex(all),visible=slides.starts.map(i=>all[i]);
const museums=visible.filter(f=>f.entry?.place==="savannah" && f.entry.venueType==="museum");
assert.deepEqual(museums.map(f=>f.entry.id),["savannah-museum","savannah-pirates-museum"]);
assert.deepEqual(museums[0].start,museums[1].start);
assert.equal(all.indexOf(museums[1]),all.indexOf(museums[0])+1);
assert.ok(museums[0].group && museums[0].group===museums[1].group);
assert.ok(places.savannah.stays.some(s=>s.month==="2026-03" && museums.every(f=>s.entries.includes(f.entry.id))));
assert.equal(places.eudora.stays.length,1);
assert.deepEqual(places.eudora.stays[0].entries,["spring-eudora"]);
assert.ok(visible.find(f=>f.entry?.id==="spring-eudora").brief);
assert.ok(!visible.some(f=>f.transfer?.id.includes("spring-eudora")));
const tampa=visible.filter(f=>f.group?.places.has("tampa"));
assert.deepEqual(tampa.map(f=>f.entry?.id),["stop-tampa","clearwater-spring","treasure-island-spring"]);
assert.ok(tampa.every(f=>f.group===tampa[0].group));
for (const id of ["pembroke-may","floyd-june","floyd-weekend","galax-summer","cville-may-24"]) {
  const trip=outing(id),drives=trip.filter(f=>(f.entry || f.transfer)?.kind==="road");
  assert.equal(drives.length,2,id+" has an approach and return by road");
  assert.deepEqual(drives[0].start,drives[1].end);
  assert.ok(drives.every(f=>Boolean(f.quiet)===(id!=="cville-may-24")),id+" regional presentation");
}
const valleyGroup=all.find(f=>f.entry?.id==="pembroke-may").group;
const valley=visible.filter(f=>f.group===valleyGroup);
assert.deepEqual(valley.map(f=>f.entry?.id),["bb-may-24","pembroke-may","floyd-june","galax-summer"]);
const early=outing("bb-winter-visit").find(f=>f.entry?.kind==="road");
assert.equal(early.entry.from,"washington");assert.equal(early.entry.to,"blacksburg");
assert.ok(!early.quiet && early.entry.basis==="Inferred drive" && early.entry.route.points.length>5);
for (const key of ["alaska-flight-east>natural-bridge-july","bb-july-fourth-2024>chester-tubing-july-24",
  "chester-tubing-july-24>topsail-july","topsail-july>july-cville-out","harrisonburg-fall>bb-thanksgiving-24"]) {
  const leg=all.find(f=>f.transfer?.id===key);
  assert.ok(leg && !leg.quiet && leg.transfer.kind==="road" && leg.transfer.route.points.length>2,key);
}
const chesterReturn=outing("chester-tubing-july-24").find(f=>f.side==="out");
const topsailApproach=all.find(f=>f.transfer?.id==="chester-tubing-july-24>topsail-july");
assert.equal(chesterReturn.transfer.title,"Chester, Maryland → Washington, DC");
assert.equal(topsailApproach.transfer.title,"Washington, DC → North Topsail Beach");
assert.deepEqual(chesterReturn.end,topsailApproach.start);
assert.deepEqual(outing("culpeper-october").filter(f=>f.side==="out").map(f=>[f.transfer.kind,f.transfer.title]),[
  ["road","Culpeper → Fredericksburg"],["road","Fredericksburg → Washington, DC"]
]);
const decemberTrip=all.slice(all.findIndex(f=>f.entry?.id==="army-navy-amtrak"),
  all.findIndex(f=>f.entry?.id==="harrisonburg-dec-coach")+1);
assert.deepEqual(decemberTrip.filter(f=>!f.quiet).map(f=>[(f.entry || f.transfer).id,(f.entry || f.transfer).kind]),[
  ["army-navy-amtrak","rail"],["army-navy-2026/in/0","rail"],["army-navy-2026/in/1","rail"],
  ["army-navy-2026","football"],["army-navy-flight","air"],["army-navy-harrisonburg-drive","road"],
  ["harrisonburg-birthday-dec","visit"],["harrisonburg-dec-coach","coach"]
]);
const armyNavy=decemberTrip.find(f=>f.entry?.id==="army-navy-2026").entry;
assert.equal(venueImage(armyNavy),"landmarks.svg#metlife-stadium");
assert.equal(eventEffect(armyNavy),"fireworks");
assert.ok(outing(armyNavy.id).some(f=>f.transfer?.service==="NJ Transit Meadowlands Rail Line"));
assert.equal(decemberTrip[0].entry.minutes,420);
assert.equal(decemberTrip.find(f=>f.entry?.id==="army-navy-flight").entry.minutes,75);
assert.deepEqual(decemberTrip.at(-1).end,[-77.007,38.898]);
for (const key of ["pittsburgh-winter-out","pittsburgh-december","pittsburgh-winter-home"]) assert.ok(!ids.has(key));
assert.equal(logged.find(e=>e.id==="rail-04").to,"pittsburgh");
assert.equal(playbackTiming(early,places).duration,3850);
assert.deepEqual(places.cococay.stays.map(s=>[s.month,...s.entries]),[["2025-03","sea-01"],["2026-03","sea-02"]]);
for (const [id,ports] of [["sea-01",["nassau","cococay"]],["sea-02",["cococay","nassau"]]]) {
  const trip=logged.find(e=>e.id===id);
  assert.deepEqual(trip.visits,["miami",...ports]);
  assert.ok(trip.route.fractionNear(places[ports[0]].point)<trip.route.fractionNear(places[ports[1]].point));
}
for (const frame of all.filter(f=>f.entry?.kind==="sea")) {
  const e=frame.entry,timing=playbackTiming(frame,places);
  assert.ok(timing.duration>6500);
  if (["alaska-sailing","sea-01","sea-02"].includes(e.id)) assert.ok(timing.duration>12000);
  const samples=Array.from({length:Math.ceil(timing.duration/100)+1},(_,i)=>timing.progressAt(i*100));
  assert.equal(samples[0],0);assert.equal(samples.at(-1),1);
  assert.ok(samples.every((p,i)=>!i || p>=samples[i-1]));
  for (const id of e.visits.filter(id=>id!==e.from && id!==e.to)) {
    const near=e.route.fractionNear(places[id].point),stop=e.back?1-near:near;
    if (stop>0 && stop<1) assert.ok(samples.filter(p=>p===stop).length>=9,"Ship should linger at "+id);
  }
}
// An empty month holds the traveler's last location. A new unmodeled gap
// still gets exact endpoints, including when the second route is reversed.
const sample=prepare({places,routes,entries:[{...entries.find(e=>e.id==="road-09"),month:"2025-01"},
  {...entries.find(e=>e.id==="air-02"),month:"2025-03"}]});
const sparse=replayFrames(buildJourney(sample.entries,places,{access:{},links:{}}),sample.entries);
assert.equal(sparse.find(f=>f.hold).date,"2025-02");
assert.deepEqual(sparse[1].hold,sparse[0].end);
assert.equal(sparse[2].transfer.basis,"Route unrecorded");
assert.deepEqual(sparse[2].end,sparse[3].start);
assert.deepEqual(routeHistory(sparse),[sparse[0].entry.route,sparse[3].entry.route]);
console.log("Checked "+entries.length+" public entries, "+Object.keys(routes).length+" routes, "+Object.keys(places).length+" places, and "+all.length+" connected replay frames.");
