import {geoDistance, geoInterpolate} from "./vendor/geo.js";

export const modes = {
  air: {name: "Flying", single: "Flight", color: "#ffab80"},
  rail: {name: "Rail", single: "Train", color: "#83d7bf"},
  road: {name: "Driving", single: "Drive", color: "#f6ce74"},
  sea: {name: "Cruising", single: "Cruise", color: "#bdb5ff"},
  coach: {name: "Coach", single: "Coach", color: "#93c4e4"},
  football: {name: "Football", single: "Football", color: "#bfd799"},
  baseball: {name: "Baseball", single: "Baseball", color: "#f6c799"},
  rugby: {name: "Rugby", single: "Rugby", color: "#bfd799"},
  hockey: {name: "Hockey", single: "Hockey", color: "#a4d7e5"},
  basketball: {name: "Basketball", single: "Basketball", color: "#f4b088"},
  concert: {name: "Concerts", single: "Concert", color: "#ebb0ce"},
  visit: {name: "Places", single: "Visit", color: "#e5d2a6"}
};
export const transport = ["road", "rail", "air", "sea", "coach"];
export const otherGames = ["baseball","rugby","hockey","basketball"];
export const formatNumber = value => Math.round(value).toLocaleString("en-US");
export const formatTime = value => {
  const minutes = Math.round(value);
  return minutes < 60 ? minutes + "m" : Math.floor(minutes / 60) + "h" + (minutes % 60 ? " " + minutes % 60 + "m" : "");
};
const monthFormat = new Intl.DateTimeFormat("en-US", {month:"short", year:"numeric", timeZone:"UTC"});
const dayFormat = new Intl.DateTimeFormat("en-US", {month:"short", day:"numeric", year:"numeric", timeZone:"UTC"});
export function showDate(value) {
  if (!value) return "All time";
  const day = value.length === 10;
  return (day ? dayFormat : monthFormat).format(new Date((day ? value : value + "-01") + "T12:00:00Z"));
}
export function entryDate(entry) {
  if (entry.dateWindow) return showDate(entry.dateWindow[0])+" – "+showDate(entry.dateWindow[1]);
  if (entry.endDay && entry.when.length===10) return showDate(entry.when)+" – "+showDate(entry.endDay);
  if (entry.throughMonth) return showDate(entry.month)+" – "+showDate(entry.throughMonth);
  return (entry.approximateDay ? "Around " : "")+showDate(entry.when);
}
export function replayDay(entry,progress) {
  if (!entry?.endDay || entry.when.length!==10) return null;
  const stages=entry.portDays || [{fraction:0,day:entry.when},{fraction:1,day:entry.endDay}];
  const right=stages.findIndex(s=>s.fraction>=progress);
  if (right<1) return right===0?stages[0].day:stages.at(-1).day;
  const a=stages[right-1],b=stages[right];
  const local=(progress-a.fraction)/(b.fraction-a.fraction);
  const start=Date.parse(a.day+"T12:00:00Z"),end=Date.parse(b.day+"T12:00:00Z");
  return new Date(start+Math.round((end-start)*local/86400000)*86400000).toISOString().slice(0,10);
}
export function prepare(data) {
  const routes = {};
  for (const [id, route] of Object.entries(data.routes)) {
    const points = route.path || [data.places[route.from].point, data.places[route.to].point];
    const spans = [], cumulative = [0];
    for (let i = 1; i < points.length; i++) {
      spans.push(geoInterpolate(points[i - 1], points[i]));
      cumulative.push(cumulative[i - 1] + geoDistance(points[i - 1], points[i]));
    }
    const total = cumulative.at(-1);
    routes[id] = {...route, id, points, line:{type:"LineString", coordinates:points}, fractionNear(point) {
      let closest=Infinity, index=0;
      for (let i=0; i<points.length; i++) {
        const distance=geoDistance(point,points[i]);
        if (distance<closest) {closest=distance;index=i;}
      }
      return cumulative[index]/(total || 1);
    }, at(fraction) {
      const distance = Math.max(0, Math.min(1, fraction)) * total;
      let i = 1;
      while (i < cumulative.length - 1 && cumulative[i] < distance) i++;
      return spans[i - 1]((distance - cumulative[i - 1]) / (cumulative[i] - cumulative[i - 1] || 1));
    }};
  }
  const entries = data.entries.map((item, order) => {
    const route = routes[item.route];
    const from = route && (item.back ? route.to : route.from);
    const to = route && (item.back ? route.from : route.to);
    const title = item.title || [from, to].map(id => data.places[id].name).join(" → ");
    return {...item, order, route, from, to, title, kind:route?.mode || item.kind,
      when:item.date || item.month, month:item.month || item.date.slice(0, 7),
      miles:item.miles ?? route?.miles ?? null, minutes:item.minutes ?? route?.minutes ?? null,
      visits:item.visits || [], at:f => route.at(item.back ? 1 - f : f)};
  });
  return {places:data.places, routes, entries, sources:data.sources || []};
}
export function sortedEntries(entries) {
  // Keep unknown days in their curated slots. Sort known dates within each month's remaining slots.
  const months=new Map();
  for (const e of [...entries].sort((a,b)=>a.month.localeCompare(b.month) || a.order-b.order)) {
    if (!months.has(e.month)) months.set(e.month,[]);
    months.get(e.month).push(e);
  }
  return [...months.values()].flatMap(group=>{
    const dated=group.filter(e=>e.when.length===10).sort((a,b)=>a.when.localeCompare(b.when)||a.order-b.order);
    let i=0;
    return group.map(e=>e.when.length===10 ? dated[i++] : e);
  });
}
export function makeFrames(entries) {
  if (!entries.length) return [];
  const sorted = sortedEntries(entries);
  const byMonth = new Map();
  for (const entry of sorted) {
    if (!byMonth.has(entry.month)) byMonth.set(entry.month, []);
    byMonth.get(entry.month).push(entry);
  }
  const frames = [];
  let [year, month] = sorted[0].month.split("-").map(Number);
  const last = sorted.at(-1).month;
  while (true) {
    const key = year + "-" + String(month).padStart(2, "0");
    const items = byMonth.get(key);
    if (items) items.forEach(entry => frames.push({date:entry.when, entry}));
    else frames.push({date:key, entry:null});
    if (key === last) break;
    if (++month === 13) { year++; month = 1; }
  }
  return frames;
}
export function routeGroups(entries) {
  const groups = new Map();
  for (const entry of entries) {
    if (!entry.route) continue;
    const key = [entry.kind, ...[entry.route.from, entry.route.to].sort()].join("/");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  return [...groups.values()].sort((a,b) => b.length - a.length || a[0].title.localeCompare(b[0].title));
}
export function totals(entries) {
  const result = {count:0, miles:0, minutes:0, distanceCount:0, timeCount:0};
  for (const entry of entries) {
    if (!entry.route && entry.kind!=="air") continue;
    result.count++;
    if (Number.isFinite(entry.miles)) { result.miles += entry.miles; result.distanceCount++; }
    if (Number.isFinite(entry.minutes)) { result.minutes += entry.minutes; result.timeCount++; }
  }
  return result;
}
export function passport(entries, places) {
  const ids = new Set(entries.flatMap(entry => entry.visits));
  const visited = [...ids].map(id => places[id]);
  const unique = items => [...new Set(items.filter(Boolean))].sort();
  const attended=entries.filter(e=>e.basis!=="Ticketed");
  const appearances=kind=>attended.filter(e=>e.kind===kind).map(e=>e.title+" ("+e.when.slice(0,4)+", "+e.venue+")");
  return [
    {name:"Cities & towns", icon:"city", items:unique(visited.filter(p => p.city !== false).map(p => p.name))},
    {name:"U.S. states", icon:"states", items:unique(visited.map(p => p.state))},
    {name:"Countries", icon:"globe", items:unique(visited.map(p => p.country))},
    {name:"Stadiums & arenas", icon:"city", items:unique(attended.filter(e=>e.venueType==="stadium" || e.kind==="football" || otherGames.includes(e.kind)).map(e=>e.venue))},
    {name:"Football games", icon:"football", items:appearances("football")},
    {name:"Concerts", icon:"concert", items:appearances("concert")}
  ];
}
