import {PlaceCard, placeHistory, miniature} from "./places.js";
import {placeImage, venueImage} from "./markers.js";
import {Globe} from "./globe.js";
import {featuredEvent} from "./event-effects.js";
import {setupFullscreen} from "./map-view.js";
import {TripPhotos} from "./photos.js";
import {prepare, modes, transport, otherGames, totals, routeGroups, passport, sortedEntries, showDate, entryDate, replayDay, formatNumber, formatTime} from "./journal.js";
import {buildJourney,replayFrames,slideIndex,journalRows,indexVisitAccess,overviewRoutes,overviewCoachConnections,routeHistory,playbackTiming} from "./replay.js";

const byId = id => document.getElementById(id);
const replayPixelsPerSecond={road:140,rail:150,air:190,sea:88,coach:140,connection:110};
const searchText=value=>value.normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase();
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
async function getJSON(url, cache="default") {
  try {
    return await loadJSON(url,cache);
  } catch {
    return loadJSON(url,"reload");
  }
}

async function loadJSON(url,cache) {
  const response = await fetch(url,{cache,signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error("Could not load "+url);
  return response.json();
}

export async function start() {
  const [source,world,states,access] = await Promise.all(
    ["data/journal.json","vendor/world.json","vendor/states.json","data/replay-links.json"].map(url=>getJSON(url))
  );
  const {places,entries,sources} = prepare(source);
  const undatedVisits=Object.entries(places).filter(([,place])=>place.undatedVisits).map(([id,place])=>({
    id:"undated/"+id,place:id,kind:"visit",title:place.name,visits:[id],undated:true
  }));
  let journey=buildJourney(entries,places,access);
  let visitAccess=indexVisitAccess(journey);
  let filtered=[], frames=[], frameIndex=-1, progress=0, speed=1, playing=false, tab="log", openStamp=-1, groupFilter=null, matchedPlace=null;
  let slides={starts:[],byFrame:[]};
  let timing=null,elapsed=0,inspectLocalRoad=false;
  let filteredRoutes=[],overviewEntries=[];
  let raf=0, lastFrameTime=0, lastAmbientDraw=0, ambientTime=0, atlasOnscreen=true;
  let priorEntries=[], arrivals=[], appliedArrivals=-1;
  const card=new PlaceCard(byId("place-card"),places,()=>globe.seen,showMapPhotos);
  let browsing=false, selection=null;
  const journal=byId("journal"), browser=byId("journal-browser"), story=byId("journal-story"), journalToggle=byId("journal-toggle");
  const hasScrapbook=document.documentElement.hasAttribute("data-private-scrapbook");
  let photoStatus=hasScrapbook?"Loading photos…":"";
  const photos=new TripPhotos({albums:[],entries:{}},places,()=>{playing=false;globe.tracking=false;syncPlayer();});
  const globe = new Globe(places,world,states,pins=>{
    card.open(pins,true,globe.layer);
    if (!pins.length && selection) {selection=null;drawCaption();}
  },pins=>card.open(pins),entries);
  setupFullscreen(byId("map"),()=>card.close());
  byId("map-play").onclick=()=>byId("play").click();
  let announcements=[], announced=0;
  const regions={
    east:["new-york","pittsburgh","corolla","blacksburg"],
    dc:["washington","arlington","alexandria","landover","college-park","bristow"],
    south:["durban","mphaki","maseru","johannesburg"],
    alaska:["seattle","skagway","ketchikan","victoria"],
    caribbean:["orlando","miami","cococay","nassau"],
    europe:["zurich","uetliberg","frankfurt"]
  };
  byId("region").onchange=event=>{
    const ids=regions[event.target.value];
    playing=false;go(-1,0,false);syncPlayer();
    if (ids) globe.fitPoints(ids.filter(id=>places[id]).map(id=>places[id].point));
    else globe.focus(null);
    schedule();
  };
  let ambientMotion=!globe.reduced.matches;
  const years=[...new Set(entries.map(e=>e.month.slice(0,4)))].sort().reverse();
  for (const year of years) byId("year").add(new Option(year,year));
  const links=byId("source-links");
  for (const ref of sources) {
    const a=element("a",null,ref.label); a.href=ref.url;
    if (links.childNodes.length) links.append(" · ");
    links.append(a);
  }
  function selectEntry(entry) {
    playing=false; browsing=false; go(frames.findIndex(f=>(f.entry || f.transfer)===entry),0,true,true); syncPlayer();
  }
  function showFilters() {
    browsing=false;selection=null;
    card.close();globe.markers.clearLabel();
    byId("region").value="";
    const year=byId("year").value, kind=byId("kind").value;
    const routeMode=transport.includes(kind)?kind:null;
    const terms=searchText(byId("search").value.trim()).split(/\s+/).filter(Boolean);
    matchedPlace=terms.length?Object.keys(places).find(id=>{
      const place=places[id];
      return (place.stays || place.undatedVisits) && terms.every(t=>searchText(place.name).includes(t));
    }):null;
    const matches=e=>{
      const stopWithAccess=e.kind==="visit" || kind==="rail";
      const matchesKind=!kind || (kind==="sports" ? otherGames.includes(e.kind) : e.kind===kind) ||
        (stopWithAccess && visitAccess.get(e.id)?.modes.has(kind));
      if ((year && !e.month?.startsWith(year)) || !matchesKind) return false;
      if (!terms.length) return true;
      const stops=[e.from,e.to,e.place,...e.visits].filter(Boolean).map(id=>{
        const p=places[id];
        return [p.name,p.state,p.country,places[p.mapCity]?.name].filter(Boolean).join(" ");
      });
      const access=visitAccess.get(e.id);
      const connectingRides=access?[...access.in,...access.out].flatMap(leg=>[modes[leg.kind].name,leg.title,leg.service]):[];
      const haystack=searchText([e.title,e.venue,modes[e.kind].name,e.story,...connectingRides,...stops].filter(Boolean).join(" "));
      return terms.every(term=>haystack.includes(term));
    };
    filtered=sortedEntries(entries.filter(matches));
    overviewEntries=[...undatedVisits.filter(matches),...filtered];
    frames=replayFrames(journey,filtered); slides=slideIndex(frames); frameIndex=-1; playing=false; progress=0; inspectLocalRoad=false; openStamp=-1; groupFilter=null;
    filteredRoutes=overviewRoutes(journey,filtered,visitAccess,routeMode);
    globe.overviewCoaches=overviewCoachConnections(journey,filteredRoutes);
    globe.routeList=filteredRoutes;
    globe.quiet=false;globe.brief=false;globe.group=null;
    byId("timeline").max=String(Math.max(0,slides.starts.length-1));
    byId("first-date").textContent=frames.length?showDate(frames[0].date.slice(0,7)):"";
    byId("last-date").textContent=frames.length?showDate(frames.at(-1).date.slice(0,7)):"";
    globe.setView(overviewEntries,null,true);
    if (terms.length && overviewEntries.length) globe.fit(); else globe.focus(null,false);
    renderList(); drawTotals(); drawPassport(overviewEntries); drawCaption(); syncPlayer(); schedule();
  }
  function displayedFrame() {
    return inspectLocalRoad?frames[frameIndex]:frames[slides.starts[slides.byFrame[frameIndex]]];
  }
  function syncJournal() {
    const frame=displayedFrame(), item=selection || frame?.entry || frame?.transfer;
    if (!item) browsing=false;
    const reading=!!item && !browsing, showPhotos=reading && !!photos.active;
    const browserHadFocus=browser.contains(document.activeElement);
    story.hidden=!reading;
    browser.hidden=showPhotos;
    journal.classList.toggle("reading",reading);
    journal.classList.toggle("with-photos",showPhotos);
    journalToggle.hidden=!item || (!selection && !photos.active && !browsing);
    journalToggle.textContent=browsing?"Back to trip":"Browse journal";
    if (showPhotos && browserHadFocus) journalToggle.focus({preventScroll:true});
  }
  journalToggle.onclick=()=>{
    if (selection) {
      selection=null;card.close();browsing=!!displayedFrame();drawCaption();
      (browser.querySelector('[aria-pressed="true"]') || byId("log-tab")).focus({preventScroll:true});
      return;
    }
    browsing=!browsing;
    syncJournal();
    if (browsing) {
      const row=browser.querySelector('[data-entry][aria-pressed="true"]');
      if (row) centerListRow(row);
    }
  };
  function centerListRow(button) {
    const list=byId("journal-list"), row=button.getBoundingClientRect(), box=list.getBoundingClientRect();
    if (row.top<box.top || row.bottom>box.bottom) list.scrollTop+=row.top-box.top-(box.height-row.height)/2;
  }
  function showMapPhotos(pin,title,href) {
    const place=places[pin.id], city=!pin.type || pin.type==="city";
    const event=pin.type==="event" && pin.events[0];
    selection={pin,title,href,event,location:city?[place.state,place.country].filter(Boolean).join(" · "):place.name};
    browsing=false;playing=false;globe.tracking=false;syncPlayer();
    if (event?.venue==="Northwest Stadium") {
      globe.focusPlace(event.point || place.point,true,globe.markers.catalog.siteKeys.get(event.id),Math.max(110,globe.camera.zoom));
    }
    loadSelectionAlbums();
    drawCaption();
    byId("status").textContent=[title,photos.active?.title,byId("photo-empty").hidden?"":byId("photo-empty").textContent].filter(Boolean).join(". ");
  }
  function loadSelectionAlbums() {
    const {pin}=selection,city=!pin.type || pin.type==="city";
    const albums=photos.albumsFor(city?globe.seen:pin.events,city?pin.id:null);
    selection.albums=albums;
    const picker=byId("photo-album");
    picker.replaceChildren(...albums.map(({trip,month},i)=>new Option(showDate(month)+" · "+trip.title,String(i))));
  }
  byId("photo-album").onchange=()=>{if (selection) drawCaption();};
  function drawCaption() {
    const frame=displayedFrame(), entry=frame?.entry || frame?.transfer, date=byId("map-date");
    const day=replayDay(entry,progress);
    date.textContent=day?showDate(day):entry?entryDate(entry):frame?showDate(frame.date):(byId("year").value || "All time");
    byId("all-time").setAttribute("aria-pressed",String(!frame));
    byId("motion").hidden=!!frame;
    byId("map-hint").hidden=!!entry;
    byId("story-stamp").hidden=true;
    const details=byId("entry-details");
    byId("photo-album-label").hidden=!(selection?.albums.length>1);
    byId("photo-empty").hidden=!hasScrapbook || !selection || !!selection.albums.length;
    byId("photo-empty").textContent=photoStatus;
    if (selection) {
      const choice=selection.albums[byId("photo-album").selectedIndex];
      photos.show(choice?.trip);
      byId("story-date").textContent=selection.event?entryDate(selection.event):choice?showDate(choice.month):selection.location;
      byId("caption-title").textContent=selection.title;
      byId("caption-metric").textContent=selection.event?.venue || (choice?selection.location:"");
      story.querySelector(".caption-art use").setAttribute("href",selection.href);
      details.replaceChildren();details.hidden=true;
      syncJournal();
      return;
    }
    // A journal selection opens the whole drive immediately. In replay a
    // roadside photo can wait for the same arrival that unlocks its pin.
    const showAt=photos.entries[entry?.id]?.showAt;
    if (playing && showAt && arrivals.some(a=>a.id===showAt && a.at>progress)) photos.show();
    else photos.setFrame(frame);
    syncJournal();
    const local=entry && visitAccess.get(entry.id);
    details.replaceChildren();details.hidden=!entry?.story && !entry?.source && !local;
    if (!entry) return;
    if (entry.story) details.append(entry.story);
    if (entry.source) { const link=element("a",null,entry.route?"Route source":entry.kind==="visit"?"Visit source":"Event listing");link.href=entry.source;details.append(" ",link); }
    if (local) {
      for (const [side,label] of [["in","Getting there"],["out","Leaving"]]) {
        const legs=frames.filter(f=>local[side].includes(f.entry || f.transfer));
        if (!legs.length) continue;
        const row=element("div","connection-list");
        row.append(element("strong",null,label));
        for (const f of legs) {
          const leg=f.entry || f.transfer;
          const name=f.transfer?leg.title:places[leg.from].name+" → "+places[leg.to].name;
          const button=element("button",null,modes[leg.kind].single+" · "+name);
          button.type="button";button.onclick=()=>{playing=false;browsing=false;go(frames.indexOf(f),0,true);syncPlayer();};row.append(button);
        }
        details.append(row);
      }
    }
    byId("story-date").textContent=date.textContent;
    byId("caption-title").textContent=entry.title;
    story.querySelector(".caption-art use").setAttribute("href",entry.route?"icons.svg#art-"+entry.kind:
      entry.venue?venueImage(entry):placeImage(places[entry.place]));
    const metric=[entry.venue || entry.service || modes[entry.kind].single,...printedMetrics(entry)].filter(Boolean);
    byId("caption-metric").textContent=metric.join(" · ");
  }
  function go(index,fraction=0,focus=true,inspect=false) {
    selection=null;card.close();if (!playing || index<0) globe.markers.clearLabel();
    const previous=frames[frameIndex],previousGroup=globe.group,continuing=playing && frameIndex>=0 && index===frameIndex+1;
    globe.tracking=continuing;
    if (focus || index>=0) byId("region").value="";
    frameIndex=Math.min(frames.length-1,Math.max(-1,index)); progress=fraction;
    const frame=frames[frameIndex];
    inspectLocalRoad=!!(inspect && frame?.quiet && frame.entry?.route);
    timing=frame && playbackTiming(inspectLocalRoad?{entry:frame.entry}:frame,places);
    elapsed=timing?fraction*timing.duration:0;
    globe.quiet=!!frame?.quiet && !inspectLocalRoad;globe.brief=!!frame?.brief;globe.group=inspectLocalRoad?null:frame?.group;
    const activeRoute=frame?.entry?.route || (!globe.quiet && frame?.transfer?.route);
    globe.routeList=frame?routeHistory(frames.slice(0,frameIndex),activeRoute):filteredRoutes;
    const seen=frame ? frames.slice(0,frameIndex+1).map(f=>f.entry).filter(Boolean) : filtered;
    priorEntries=frame?.entry?seen.slice(0,-1):seen;
    const known=new Set(priorEntries.flatMap(e=>e.visits));
    const entry=frame?.entry || frame?.transfer;
    arrivals=(entry?.visits || []).map(id=>{
      let at=0;
      if (entry.route && id!==entry.from) {
        if (id===entry.to) at=.94;
        else {
          const near=entry.route.fractionNear(places[id].point);
          at=Math.min(.99,Math.max(.01,entry.back?1-near:near));
        }
      }
      return {id,at,firstVisit:!known.has(id)};
    }).sort((a,b)=>a.at-b.at);
    announcements=arrivals.filter(a=>!entry.route || a.at>0);
    if (entry?.route && !entry.playbackOnly && !announcements.some(a=>a.id===entry.to)) {
      announcements.push({id:entry.to,at:entry.to===entry.from ? .99 : .94});
      announcements.sort((a,b)=>a.at-b.at);
    }
    const next=frames[slides.starts[slides.byFrame[frameIndex]+1]];
    if (entry?.route && next?.brief && next.entry.place===entry.to) {
      announcements=announcements.filter(a=>a.id!==entry.to);
    }
    announced=0;
    appliedArrivals=-1;
    globe.recentArrival=null;
    if (!globe.quiet || !continuing) drawCaption();
    updateStamps(entry,fraction);
    if (focus) {
      if (!frame) globe.focus(null);
      else if (globe.group) {
        if (!continuing || previousGroup!==globe.group || featuredEvent(entry)) {
          globe.focus(entry,true,continuing,frame.brief,globe.group);
        }
      } else if (!globe.quiet && entry) globe.focus(entry,true,continuing,frame.brief);
      else if (globe.quiet && !previous) globe.focusPlace(frame.start,false);
    }
    globe.drawTraffic(fraction,ambientTime);
    const list=byId("journal-list");
    const shown=displayedFrame(),item=shown?.entry || shown?.transfer;
    for (const btn of list.querySelectorAll("[data-entry]")) {
      const chosen=btn.dataset.entry===item?.id;
      btn.setAttribute("aria-pressed",String(chosen));
      if (chosen && !browser.hidden) centerListRow(btn);
    }
    if (!frame) list.scrollTop=0;
    byId("timeline").value=String(slides.byFrame[frameIndex] || 0);
    byId("timeline").setAttribute("aria-valuetext", item ? entryDate(item)+", "+item.title : frame?showDate(frame.date):"Overview");
    if (item && !globe.quiet) byId("status").textContent=entryDate(item)+". "+item.title;
  }
  function updateStamps(entry,fraction) {
    while (announced<announcements.length && announcements[announced].at<=fraction) {
      const arrival=announcements[announced++];
      globe.markers.announce(arrival.id);
    }
    const available=arrivals.filter(a=>a.at<=fraction);
    if (available.length===appliedArrivals) return;
    const advancing=appliedArrivals>=0;
    const showAt=photos.entries[entry?.id]?.showAt;
    if (advancing && showAt && !selection && available.slice(appliedArrivals).some(a=>a.id===showAt)) {
      photos.setFrame(displayedFrame());
      syncJournal();
    }
    appliedArrivals=available.length;
    const seen=frameIndex<0?overviewEntries:entry && !entry.playbackOnly ?
      [...priorEntries,{...entry,visits:available.map(a=>a.id)}]:priorEntries;
    globe.recentArrival=available.at(-1);
    globe.setView(seen,entry || null,frameIndex<0,fraction,frames[frameIndex]?.hold); drawPassport(seen);
    if (advancing && globe.recentArrival) {
      const stamp=byId("story-stamp");
      stamp.hidden=!globe.recentArrival.firstVisit;
      if (!stamp.hidden) stamp.textContent="New stamp · "+places[globe.recentArrival.id].name;
    }
  }
  function syncPlayer() {
    const button=byId("play"), finished=frameIndex===frames.length-1 && progress>=1 && frameIndex>=0;
    button.replaceChildren(icon(playing?"pause":"play"), element("span",null,playing?"Pause":finished?"Replay":frameIndex<0?"Play timeline":"Resume"));
    button.disabled=!frames.length; byId("timeline").disabled=!frames.length;
    const mapPlay=byId("map-play"),label=button.textContent;
    mapPlay.disabled=button.disabled;mapPlay.title=label;mapPlay.setAttribute("aria-label",label);
    mapPlay.querySelector("use").setAttribute("href","icons.svg#"+(playing?"pause":"play"));
    byId("speed").disabled=!frames.length;
    if (!playing) lastFrameTime=0;
  }
  function schedule() {
    if (!raf && !document.hidden && atlasOnscreen && (playing || (frameIndex<0 && ambientMotion))) raf=requestAnimationFrame(tick);
  }
  function tick(now) {
    raf=0;
    const delta=lastFrameTime?Math.min(160,now-lastFrameTime):0;
    lastFrameTime=now;
    if (playing) {
      if (progress>=1) {
        if (frameIndex<frames.length-1) go(frameIndex+1,0);
        else { playing=false; syncPlayer(); }
      } else {
        const frame=frames[frameIndex],entry=frame.entry || frame.transfer;
        const travelTime=timing.travelTime ?? timing.duration;
        const moving=entry?.route && !globe.quiet && timing.progressAt(elapsed+delta*speed)>progress;
        const pace=moving?travelTime/globe.screenTravelTime(entry.route,travelTime,replayPixelsPerSecond[entry.kind]):1;
        elapsed=Math.min(timing.duration,elapsed+delta*speed*pace);
        progress=elapsed>=timing.duration?1:timing.progressAt(elapsed);
        updateStamps(entry,progress);
        const day=replayDay(entry,progress);
        if (day) byId("map-date").textContent=byId("story-date").textContent=showDate(day);
        globe.drawTraffic(progress,ambientTime);
      }
    } else if (frameIndex<0 && ambientMotion) {
      ambientTime+=delta;
      if (now-lastAmbientDraw>90) { globe.drawTraffic(0,ambientTime); lastAmbientDraw=now; }
    }
    schedule();
  }
  function listRow(entry,title,meta,onClick,count) {
    const row=element("button","journal-row mode-"+entry.kind);
    row.type="button";
    const art=element("span","row-art");
    art.append(entry.venue?miniature(venueImage(entry)):entry.kind==="visit"&&entry.place?miniature(placeImage(places[entry.place])):icon("art-"+entry.kind));
    const content=element("span","row-text");content.append(element("strong",null,title),element("small",null,meta));
    row.append(art,content); if (count) row.append(element("span","route-count",count));
    row.onclick=onClick;return row;
  }
  function selectPlace(id,trigger) {
    if (frameIndex>=0) {playing=false;go(-1,0,false);syncPlayer();}
    globe.focusPlace(places[id].point,true,"city/"+id);
    card.open([{id}],true,trigger);
    byId("place-card").querySelector("button").focus({preventScroll:true});
  }
  function renderList() {
    const list=byId("journal-list");list.replaceChildren();
    byId("log-tab").setAttribute("aria-pressed",String(tab==="log"));
    byId("routes-tab").setAttribute("aria-pressed",String(tab==="routes"));
    byId("places-tab").setAttribute("aria-pressed",String(tab==="places"));
    if (tab==="places") {
      const ids=[...new Set(overviewEntries.flatMap(e=>[...e.visits,e.from,e.to,e.place].filter(Boolean)))]
        .sort((a,b)=>places[a].name.localeCompare(places[b].name));
      for (const id of ids) {
        const place=places[id], history=placeHistory(id,place,overviewEntries);
        const row=element("button","journal-row mode-visit");row.type="button";
        const art=element("span","row-art");art.append(miniature(placeImage(place)));
        const label=element("span","row-text"), count=history.periods.length;
        label.append(element("strong",null,place.name),element("small",null,[place.state || place.country,count?count+(count===1?" visit":" visits"):"Route connection"].join(" · ")));
        row.append(art,label);row.onclick=()=>selectPlace(id,row);
        list.append(row);
      }
      if (!ids.length) list.append(element("p","empty","No places match these filters."));
      byId("list-count").textContent=ids.length+" places in this view";
    } else if (tab==="log" || groupFilter) {
      if (groupFilter) {
        const back=element("button","group-back","‹  All repeated routes"); back.type="button";
        back.onclick=()=>{groupFilter=null;renderList();};list.append(back);
      }
      const shown=groupFilter || [...overviewEntries.filter(e=>e.undated),...journalRows(frames)];
      const current=displayedFrame();
      let visitCount=null;
      if (matchedPlace && !groupFilter) {
        const place=places[matchedPlace];
        const {periods}=placeHistory(matchedPlace,place,shown);
        if (periods.length) {
          visitCount=periods.length;
          const card=element("div","stay-summary");
          card.append(element("strong",null,place.name+" · "+visitCount+(visitCount===1?" visit":" visits")),
            element("small",null,periods.join(" · ")));
          list.append(card);
        }
      }
      for (const e of [...shown].reverse()) {
        const meta=[e.undated?"Date unknown":entryDate(e), e.venue || modes[e.kind].single].filter(Boolean);
        const row=listRow(e,e.title,meta.join(" · "),()=>e.undated?selectPlace(e.place,row):selectEntry(e));
        row.dataset.entry=e.id;
        row.setAttribute("aria-pressed",String(e===(current?.entry || current?.transfer)));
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
    const mode=byId("kind").value;
    const trips=transport.includes(mode)?filtered.filter(e=>e.kind===mode):filtered;
    for (const kind of transport) body.append(totalRow(modes[kind].name,trips.filter(e=>e.kind===kind),kind));
    byId("grand-total").replaceChildren(totalRow("Total",trips,null));
    const all=totals(trips);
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
  byId("places-tab").onclick=()=>{tab="places";groupFilter=null;renderList();};
  byId("routes-tab").onclick=()=>{tab="routes";groupFilter=null;renderList();};
  byId("all-time").onclick=()=>{playing=false;go(-1);syncPlayer();schedule();};
  byId("fit").onclick=()=>{playing=false;go(-1,0,false);globe.fit();syncPlayer();schedule();};
  function syncMotion() {
    const button=byId("motion"), label=ambientMotion?"Pause map motion":"Animate map";
    button.replaceChildren(icon(ambientMotion?"pause":"play"));
    button.setAttribute("aria-label",label);button.title=label;
  }
  byId("motion").onclick=()=>{ambientMotion=!ambientMotion;lastFrameTime=0;syncMotion();schedule();};
  byId("play").onclick=()=>{
    if (!frames.length) return;
    if (selection) {selection=null;card.close();drawCaption();}
    if (!playing && browsing) {browsing=false;syncJournal();}
    if (!playing && (frameIndex<0 || (frameIndex===frames.length-1 && progress>=1))) go(0);
    playing=!playing;globe.tracking=playing && globe.autoFocus;lastFrameTime=0;syncPlayer();schedule();
  };
  byId("timeline").oninput=e=>{playing=false;browsing=false;go(slides.starts[Number(e.target.value)],0,false);syncPlayer();};
  byId("timeline").onchange=()=>{
    const frame=frames[frameIndex];
    if (!frame?.hold) globe.focus(frame?.entry || frame?.transfer,true,false,frame?.brief,frame?.group);
  };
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
      for (const e of entries) {e.when=e.date || e.month;delete e.endDay;delete e.approximateDay;delete e.dateWindow;delete e.portDays;delete e.atPlaces;}
      for (const [entry,day] of updates) {
        entry.when=day;
        entry.approximateDay=Array.isArray(parsed.approximate) && parsed.approximate.includes(entry.id);
        const window=parsed.windows?.[entry.id];
        if (Array.isArray(window) && window.length===2 && window[0]===day && typeof window[1]==="string" && /^\d{4}-\d{2}-\d{2}$/.test(window[1]) && validDay(window[1]) && window[1]>=day) entry.dateWindow=window;
        const end=parsed.ends?.[entry.id];
        if (typeof end==="string" && /^\d{4}-\d{2}-\d{2}$/.test(end) && validDay(end) && end>=day && Date.parse(end)-Date.parse(day)<=31*86400000) entry.endDay=end;
        const stages=parsed.portDays?.[entry.id];
        if (entry.endDay && Array.isArray(stages) && stages.length>1 && stages.length<=50 &&
          stages[0]?.fraction===0 && stages.at(-1)?.fraction===1 && stages[0].day===day && stages.at(-1).day===end &&
          stages.every((s,i)=>s && typeof s.day==="string" && /^\d{4}-\d{2}-\d{2}$/.test(s.day) && validDay(s.day) &&
            Number.isFinite(s.fraction) && (!i || s.day>=stages[i-1].day && s.fraction>stages[i-1].fraction))) entry.portDays=stages;
      }
      for (const e of entries) {
        const stops=parsed.atPlaces?.[e.id];
        if (!stops || typeof stops!=="object") continue;
        const valid={};
        for (const id of e.visits) {
          const span=stops[id];
          if (Array.isArray(span) && span.length===2 && span.every(s=>typeof s==="string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && validDay(s)) &&
              span[0]<=span[1] && span[0].slice(0,7)>=e.month && span[1].slice(0,7)<=(e.throughMonth || e.month)) valid[id]=span;
        }
        e.atPlaces=valid;
      }
      journey=buildJourney(entries,places,access,parsed.accessDays);
      visitAccess=indexVisitAccess(journey);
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
  const visiblePanels=new Set();
  const visibility=new IntersectionObserver(changes=>{
    for (const state of changes) {
      if (state.isIntersecting) visiblePanels.add(state.target);
      else visiblePanels.delete(state.target);
    }
    atlasOnscreen=visiblePanels.size>0;lastFrameTime=0;schedule();
  });
  visibility.observe(byId("map"));visibility.observe(journal);
  globe.reduced.addEventListener("change",()=>{
    ambientMotion=!globe.reduced.matches;syncMotion();globe.drawTraffic(progress,ambientTime);schedule();
  });
  syncMotion();showFilters();
  if (!hasScrapbook) return;
  getJSON("data/photos.json","no-cache").then(catalog=>{
    photos.setCatalog(catalog);
    photoStatus="No photos for this selection.";
    if (selection) loadSelectionAlbums();
    drawCaption();
  }).catch(()=>{
    photoStatus="Photos couldn’t load.";
    byId("photo-empty").textContent=photoStatus;
  });
}
