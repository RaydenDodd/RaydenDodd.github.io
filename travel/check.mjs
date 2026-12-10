import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const {entries, places, routes} = JSON.parse(await readFile(new URL("./data/journal.json", import.meta.url), "utf8"));
const transport = new Set(["road","rail","air","sea","coach"]);
const events = new Set(["football","concert"]);
const months = /^\d{4}-(0[1-9]|1[0-2])$/;
const publicFields = new Set(["id","date","month","throughMonth","route","back","kind","place","point","title","venue","venueType","source","basis","note","visits","miles","minutes"]);
function coordinate(point) {
  assert.ok(Array.isArray(point) && point.length === 2 && point.every(Number.isFinite));
  assert.ok(Math.abs(point[0])<=180 && Math.abs(point[1])<=90);
}
for (const p of Object.values(places)) coordinate(p.point);
for (const r of Object.values(routes)) {
  assert.ok(transport.has(r.mode) && places[r.from] && places[r.to]);
  if (r.path) {assert.ok(r.path.length>=2);r.path.forEach(coordinate);}
}
const ids=new Set();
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
  if (e.route) {
    const route=routes[e.route];
    assert.ok(route && !e.kind && !e.place);
    const minutes=e.minutes ?? route.minutes, miles=e.miles ?? route.miles;
    if (minutes!=null) assert.ok(Number.isFinite(minutes) && minutes>=60,"Sub-hour journey in "+e.id);
    if (miles!=null) assert.ok(Number.isFinite(miles) && miles>0);
  } else assert.ok(places[e.place] && (event || e.kind==="visit" || e.kind==="air"));
  if (e.point) coordinate(e.point);
  if (e.throughMonth) assert.ok(months.test(e.throughMonth) && e.throughMonth>=e.month);
}
for (const p of Object.values(places)) for (const stay of p.stays || []) {
  assert.ok(months.test(stay.month) && (!stay.throughMonth || months.test(stay.throughMonth)));
  assert.ok(stay.entries.length && stay.entries.every(id=>ids.has(id)));
}
console.log("Checked "+entries.length+" public entries, "+Object.keys(routes).length+" routes, and "+Object.keys(places).length+" places.");
