import {Globe} from "./globe.js";
import {prepare, modes, transport, totals, routeGroups, passport, makeFrames, sortedEntries, showDate, entryDate, formatNumber, formatTime} from "./journal.js";

const byId = id => document.getElementById(id);
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function icon(id) {
  const ns="http://www.w3.org/2000/svg", image=document.createElementNS(ns,"svg"), use=document.createElementNS(ns,"use");
  image.setAttribute("aria-hidden","true"); use.setAttribute("href","icons.svg#"+id); image.append(use); return image;
}
function printedMetrics(entry) {
  const parts=[];
  if (Number.isFinite(entry.miles)) parts.push(formatNumber(entry.miles)+" mi");
  if (Number.isFinite(entry.minutes)) parts.push(formatTime(entry.minutes));
  return parts;
}
async function getJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not load "+url);
  return response.json();
}

async function start() {
  const [source,world,states] = await Promise.all(["data/journal.json","vendor/world.json","vendor/states.json"].map(getJSON));
  const {places,entries,sources} = prepare(source);
  let filtered=[], frames=[], frameIndex=-1, progress=0, speed=1, playing=false, tab="log", openStamp=-1, groupFilter=null, matchedPlace=null;
  let raf=0, lastFrameTime=0, lastAmbientDraw=0, ambientTime=0, mapOnscreen=true;
  let priorEntries=[], unlocks=[], appliedUnlocks=-1;
  const globe = new Globe(places,world,states,selectPlace);
  let ambientMotion=!globe.reduced.matches;
  const years=[...new Set(entries.map(e=>e.month.slice(0,4)))].sort().reverse();
  for (const year of years) byId("year").add(new Option(year,year));
  const links=byId("source-links");
  for (const ref of sources) {
    const a=element("a",null,ref.label); a.href=ref.url;
    if (links.childNodes.length) links.append(" · ");
    links.append(a);
  }
  function selectPlace(id) {
    if (places[id].stays) {
      byId("search").value=places[id].name;tab="log";showFilters();return;
    }
    const matches=filtered.filter(e=>e.place===id || e.visits.includes(id) || e.from===id || e.to===id);
    const entry=[...matches].reverse().find(e=>e.place===id) || matches.at(-1);
    if (entry) selectEntry(entry);
  }
  function selectEntry(entry) {
    playing=false; go(frames.findIndex(f=>f.entry===entry),.58,true); syncPlayer();
  }
  function showFilters() {
    const year=byId("year").value, kind=byId("kind").value;
    const terms=byId("search").value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    matchedPlace=terms.length?Object.values(places).find(p=>p.stays && terms.every(t=>p.name.toLocaleLowerCase().includes(t))):null;
    filtered=sortedEntries(entries.filter(e=>{
      if ((year && !e.month.startsWith(year)) || (kind && e.kind!==kind)) return false;
      if (!terms.length) return true;
      const stops=[e.from,e.to,e.place,...e.visits].filter(Boolean).map(id=>[places[id].name,places[id].state,places[id].country].filter(Boolean).join(" "));
      const haystack=[e.title,e.venue,modes[e.kind].name,e.note,...stops].filter(Boolean).join(" ").toLocaleLowerCase();
      return terms.every(term=>haystack.includes(term));
    }));
    frames=makeFrames(filtered); frameIndex=-1; playing=false; progress=0; openStamp=-1; groupFilter=null;
    byId("timeline").max=String(Math.max(0,frames.length-1));
    byId("first-date").textContent=frames.length?showDate(frames[0].date.slice(0,7)):"";
    byId("last-date").textContent=frames.length?showDate(frames.at(-1).date.slice(0,7)):"";
    globe.setView(filtered,null,true);
    if (terms.length && filtered.length) globe.fit(filtered); else globe.focus(null,false);
    renderList(); drawTotals(); drawPassport(filtered); drawCaption(); syncPlayer(); schedule();
  }
  function drawCaption() {
    const frame=frames[frameIndex], entry=frame?.entry, caption=byId("map-caption"), date=byId("map-date");
    date.textContent=entry?entryDate(entry):frame?showDate(frame.date):(byId("year").value || "All time");
    byId("all-time").setAttribute("aria-pressed",String(!frame));
    byId("motion").hidden=!!frame;
    byId("map-hint").hidden=!!entry;
    caption.hidden=!entry; caption.replaceChildren();
    const details=byId("entry-details");
    details.replaceChildren();details.hidden=!entry?.note && !entry?.source;
    if (!entry) return;
    if (entry.note) details.append(entry.note);
    if (entry.source) { const link=element("a",null,entry.route?"Route source":"Event listing");link.href=entry.source;details.append(" ",link); }
    caption.append(element("strong",null,entry.title));
    const metric=[entry.venue || modes[entry.kind].single,...printedMetrics(entry),entry.basis].filter(Boolean);
    caption.append(element("small",null,metric.join(" · ")));
  }
  function go(index,fraction=0,focus=true) {
    frameIndex=Math.min(frames.length-1,Math.max(-1,index)); progress=fraction;
    const frame=frames[frameIndex];
    const seen=frame ? frames.slice(0,frameIndex+1).map(f=>f.entry).filter(Boolean) : filtered;
    priorEntries=frame?.entry?seen.slice(0,-1):seen;
    const known=new Set(priorEntries.flatMap(e=>e.visits));
    const entry=frame?.entry;
    unlocks=(entry?.visits || []).filter(id=>!known.has(id)).map(id=>{
      let at=0;
      if (entry.route && id!==entry.from) {
        const near=entry.route.fractionNear(places[id].point);
        at=id===entry.to ? .85 : Math.max(.04,Math.min(.85,entry.back ? 1-near : near));
      }
      return {id,at};
    }).sort((a,b)=>a.at-b.at);
    appliedUnlocks=-1;
    globe.recentUnlock=null;
    drawCaption();
    updateStamps(entry,fraction);
    if (focus && (!frame || frame.entry)) globe.focus(frame?.entry || null);
    globe.drawTraffic(fraction,ambientTime);
    const list=byId("journal-list");
    for (const btn of list.querySelectorAll("[data-entry]")) {
      const chosen=btn.dataset.entry===frame?.entry?.id;
      btn.setAttribute("aria-pressed",String(chosen));
      if (chosen) {
        const row=btn.getBoundingClientRect(),box=list.getBoundingClientRect();
        if (row.top<box.top || row.bottom>box.bottom) list.scrollTop+=row.top-box.top-(box.height-row.height)/2;
      }
    }
    if (!frame) list.scrollTop=0;
    byId("timeline").value=String(Math.max(0,frameIndex));
    byId("timeline").setAttribute("aria-valuetext", entry ? entryDate(entry)+", "+entry.title : frame?showDate(frame.date):"Overview");
    if (entry) byId("status").textContent=entryDate(entry)+". "+entry.title+". "+(entry.basis || "");
  }
  function updateStamps(entry,fraction) {
    const available=unlocks.filter(u=>u.at<=fraction);
    if (available.length===appliedUnlocks) return;
    const advancing=appliedUnlocks>=0;
    appliedUnlocks=available.length;
    const later=new Set(unlocks.slice(available.length).map(u=>u.id));
    const seen=entry ? [...priorEntries,{...entry,visits:entry.visits.filter(id=>!later.has(id))}] : priorEntries;
    globe.recentUnlock=available.at(-1);
    globe.setView(seen,entry || null,frameIndex<0); drawPassport(seen);
    if (advancing && globe.recentUnlock) {
      const caption=byId("map-caption");
      caption.querySelector(".new-stamp")?.remove();
      caption.append(element("small","new-stamp","New stamp · "+places[globe.recentUnlock.id].name));
    }
  }
  function syncPlayer() {
    const button=byId("play"), finished=frameIndex===frames.length-1 && progress>=1 && frameIndex>=0;
    button.replaceChildren(icon(playing?"pause":"play"), element("span",null,playing?"Pause":finished?"Replay":frameIndex<0?"Play timeline":"Resume"));
    button.disabled=!frames.length; byId("timeline").disabled=!frames.length;
    byId("speed").disabled=!frames.length;
    if (!playing) lastFrameTime=0;
  }
  function schedule() {
    if (!raf && !document.hidden && mapOnscreen && (playing || (frameIndex<0 && ambientMotion))) raf=requestAnimationFrame(tick);
  }
  function tick(now) {
    raf=0;
    const delta=lastFrameTime?Math.min(160,now-lastFrameTime):0;
    lastFrameTime=now;
    if (playing) {
      const frame=frames[frameIndex];
      const duration=frame?.entry ? (frame.entry.route?3850:2750) : 325;
      progress=Math.min(1,progress+delta*speed/duration);
      updateStamps(frame?.entry,progress);
      if (frame?.entry?.endDay && frame.entry.when.length===10) {
        const from=Date.parse(frame.entry.when+"T12:00:00Z"), to=Date.parse(frame.entry.endDay+"T12:00:00Z");
        const day=new Date(from+Math.round((to-from)*progress/86400000)*86400000).toISOString().slice(0,10);
        byId("map-date").textContent=showDate(day);
      }
      if (progress>=1) {
        if (frameIndex<frames.length-1) go(frameIndex+1,0);
        else { globe.drawTraffic(1,ambientTime); playing=false; syncPlayer(); }
      } else if (!globe.reduced.matches || now-lastAmbientDraw>420) {
        globe.drawTraffic(globe.reduced.matches ? (progress>.83?1:.52) : progress,ambientTime); lastAmbientDraw=now;
      }
    } else if (frameIndex<0) {
      ambientTime+=delta;
      if (now-lastAmbientDraw>90) { globe.drawTraffic(0,ambientTime); lastAmbientDraw=now; }
    }
    schedule();
  }
  function listRow(entry,title,meta,onClick,count) {
    const row=element("button","journal-row mode-"+entry.kind);
    row.type="button";
    const art=element("span","row-art"); art.append(icon("art-"+(entry.kind==="visit"?"city":entry.kind)));
    const content=element("span","row-text");content.append(element("strong",null,title),element("small",null,meta));
    row.append(art,content); if (count) row.append(element("span","route-count",count));
    row.onclick=onClick;return row;
  }
  function renderList() {
    const list=byId("journal-list");list.replaceChildren();
    byId("log-tab").setAttribute("aria-pressed",String(tab==="log"));
    byId("routes-tab").setAttribute("aria-pressed",String(tab==="routes"));
    if (tab==="log" || groupFilter) {
      if (groupFilter) {
        const back=element("button","group-back","‹  All repeated routes"); back.type="button";
        back.onclick=()=>{groupFilter=null;renderList();};list.append(back);
      }
      const shown=groupFilter || filtered;
      let visitCount=null;
      if (matchedPlace && !groupFilter) {
        const inView=new Set(shown.map(e=>e.id));
        const stays=matchedPlace.stays.filter(s=>s.entries.some(id=>inView.has(id)));
        if (stays.length) {
          visitCount=stays.length;
          const card=element("div","stay-summary");
          card.append(element("strong",null,matchedPlace.name+" · "+stays.length+(stays.length===1?" visit":" visits")),
            element("small",null,stays.map(s=>showDate(s.month)+(s.throughMonth?" – "+showDate(s.throughMonth):"")).join(" · ")));
          list.append(card);
        }
      }
      for (const e of [...shown].reverse()) {
        const meta=[entryDate(e), e.venue || modes[e.kind].single, e.basis].filter(Boolean);
        const row=listRow(e,e.title,meta.join(" · "),()=>selectEntry(e));
        row.dataset.entry=e.id;
        row.setAttribute("aria-pressed",String(e===frames[frameIndex]?.entry));
        if (e.note) row.title=e.note;
        list.append(row);
      }
      byId("list-count").textContent=shown.length+" "+(shown.length===1?"entry":"entries")+(visitCount?" across "+visitCount+(visitCount===1?" visit":" visits"):groupFilter?" on this route":" in this view");
    } else {
      const repeats=routeGroups(filtered).filter(group=>group.length>1);
      for (const group of repeats) {
        const e=group[0], title = e.route.from===e.route.to ? e.title : places[e.route.from].name+" ↔ "+places[e.route.to].name;
        const outward=group.filter(v=>v.from===e.route.from).length;
        const directions=e.route.from===e.route.to ? "Round trip" : outward+" outbound · "+(group.length-outward)+" reverse";
        list.append(listRow(e,title,modes[e.kind].single+" · "+directions,()=>{groupFilter=group;renderList();},group.length+"×"));
      }
      byId("list-count").textContent=repeats.length+" repeated "+(repeats.length===1?"route":"routes")+" in this view";
    }
    if (!list.children.length) list.append(element("p","empty",tab==="routes"?"No route repeats in this view.":"No entries match these filters."));
    list.scrollTop=0;
  }
  function metric(value,known,count,formatter) {
    if (!count) return "—";
    if (!known) return "Unknown";
    return formatter(value)+(known<count?"*":"");
  }
  function totalRow(name,rows,mode) {
    const t=totals(rows), tr=element("tr",mode?"mode-"+mode:null), th=element("th");th.scope="row";
    if (mode) th.append(icon(mode)); th.append(name);
    tr.append(th,element("td",null,formatNumber(t.count)),element("td",null,metric(t.miles,t.distanceCount,t.count,formatNumber)),element("td",null,metric(t.minutes,t.timeCount,t.count,formatTime)));
    return tr;
  }
  function drawTotals() {
    const body=byId("mode-totals"); body.replaceChildren();
    for (const kind of transport) body.append(totalRow(modes[kind].name,filtered.filter(e=>e.kind===kind),kind));
    byId("grand-total").replaceChildren(totalRow("Total",filtered,null));
    const all=totals(filtered);
    byId("total-note").textContent="Miles and travel time are approximate."+(all.distanceCount<all.count || all.timeCount<all.count?" * Partial total, using journeys with a known value.":"");
  }
  function drawPassport(records) {
    const groups=passport(records,places), stamps=byId("stamps"), list=byId("stamp-list");
    stamps.replaceChildren();
    for (const [i,group] of groups.entries()) {
      const button=element("button","stamp");button.type="button";button.setAttribute("aria-expanded",String(openStamp===i));button.setAttribute("aria-controls","stamp-list");
      button.append(element("span","stamp-count",String(group.items.length)),icon(group.icon),element("span","stamp-name",group.name));
      button.onclick=()=>{openStamp=openStamp===i?-1:i;drawPassport(records);stamps.children[i].focus();};
      stamps.append(button);
    }
    list.hidden=openStamp<0;list.textContent=openStamp<0?"":(groups[openStamp].items.join(" · ") || "No stamps in this view yet.");
  }
  byId("kind").onchange=showFilters; byId("year").onchange=showFilters;byId("search").oninput=showFilters;
  byId("log-tab").onclick=()=>{tab="log";groupFilter=null;renderList();};
  byId("routes-tab").onclick=()=>{tab="routes";groupFilter=null;renderList();};
  byId("all-time").onclick=()=>{playing=false;go(-1);syncPlayer();schedule();};
  byId("fit").onclick=()=>{playing=false;go(-1,0,false);globe.fit(filtered);syncPlayer();schedule();};
  function syncMotion() {
    const button=byId("motion"), label=ambientMotion?"Pause map motion":"Animate map";
    button.replaceChildren(icon(ambientMotion?"pause":"play"));
    button.setAttribute("aria-label",label);button.title=label;
  }
  byId("motion").onclick=()=>{ambientMotion=!ambientMotion;syncMotion();schedule();};
  byId("play").onclick=()=>{
    if (!frames.length) return;
    if (!playing && (frameIndex<0 || (frameIndex===frames.length-1 && progress>=1))) go(0);
    playing=!playing; lastFrameTime=0;syncPlayer();schedule();
  };
  byId("timeline").oninput=e=>{playing=false;go(Number(e.target.value),.55,false);syncPlayer();};
  byId("timeline").onchange=()=>globe.focus(frames[frameIndex]?.entry || null);
  byId("speed").onclick=e=>{
    speed=speed===4?1:speed*2; const button=e.currentTarget;
    button.textContent=speed+"×";button.setAttribute("aria-label","Playback speed "+speed+" times");
  };
  byId("private-dates").onchange=async event=>{
    const input=event.target, file=input.files[0]; if (!file) return;
    try {
      if (file.size>1024*1024) throw new Error();
      const parsed=JSON.parse(await file.text());
      if (parsed.format!=="away-days-private-dates-v1" || !parsed.dates || typeof parsed.dates!=="object") throw new Error();
      const updates=[];
      for (const e of entries) {
        const day=parsed.dates[e.id];
        if (day===undefined || e.date) continue;
        if (typeof day!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !day.startsWith(e.month+"-") || !validDay(day)) throw new Error();
        updates.push([e,day]);
      }
      if (!updates.length) throw new Error();
      for (const e of entries) {e.when=e.date || e.month;delete e.endDay;delete e.approximateDay;delete e.dateWindow;}
      for (const [entry,day] of updates) {
        entry.when=day;
        entry.approximateDay=Array.isArray(parsed.approximate) && parsed.approximate.includes(entry.id);
        const window=parsed.windows?.[entry.id];
        if (Array.isArray(window) && window.length===2 && window[0]===day && typeof window[1]==="string" && /^\d{4}-\d{2}-\d{2}$/.test(window[1]) && validDay(window[1]) && window[1]>=day) entry.dateWindow=window;
        const end=parsed.ends?.[entry.id];
        if (typeof end==="string" && /^\d{4}-\d{2}-\d{2}$/.test(end) && validDay(end) && end>=day && Date.parse(end)-Date.parse(day)<=31*86400000) entry.endDay=end;
      }
      byId("private-status").textContent=updates.length+" private dates loaded for this tab.";showFilters();
    } catch {
      byId("private-status").textContent="This file doesn’t match the journal. Choose an Away Days dates file.";
    } finally { input.value=""; }
  };
  function validDay(day) {
    const date=new Date(day+"T12:00:00Z");
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
  }
  document.addEventListener("visibilitychange",()=>{lastFrameTime=0;schedule();});
  new IntersectionObserver(([state])=>{mapOnscreen=state.isIntersecting;lastFrameTime=0;schedule();}).observe(byId("map"));
  globe.reduced.addEventListener("change",()=>{ambientMotion=!globe.reduced.matches;syncMotion();schedule();});
  syncMotion();showFilters();
}
start().catch(error=>{
  byId("map-date").textContent="Atlas unavailable";
  const msg=element("p","empty","The map data couldn’t load. Reload the page to try again.");
  byId("journal-list").replaceChildren(msg); byId("status").textContent=msg.textContent;
  byId("play").disabled=true;byId("timeline").disabled=true;console.error(error);
});
