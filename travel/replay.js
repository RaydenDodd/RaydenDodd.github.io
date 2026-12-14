import {makeTrack, sortedEntries} from "./journal.js";
import {geoDistance} from "./vendor/geo.js";

const samePoint=(a,b)=>a[0]===b[0] && a[1]===b[1];
const keyOf=p=>p.join(",");
const roadOrGround=mode=>mode==="road" || mode==="connection";
const localHopMiles=18;

function privateLegDay(accessDays,entry,side,piece) {
  const rows=accessDays?.[entry.id]?.[side];
  const day=Array.isArray(rows) && rows.find(row=>row?.from===piece.from && row.to===piece.to)?.day;
  if (typeof day!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const month=day.slice(0,7), time=Date.parse(day+"T12:00:00Z");
  return month>=entry.month && month<=(entry.throughMonth || entry.month) &&
    Number.isFinite(time) && new Date(time).toISOString().slice(0,10)===day ? day : null;
}

function transfer(piece, date, id) {
  const route={...makeTrack(piece.path),mode:piece.mode};
  return {id,kind:piece.mode,route,at:route.at,title:piece.from+" → "+piece.to,
    basis:piece.basis,service:piece.service,minutes:piece.minutes,showInReplay:piece.showInReplay,
    when:date,month:date.slice(0,7),visits:[],playbackOnly:true};
}

// Work on the complete journal before applying a view. A filtered replay can
// then follow the original legs between its stops, including reversed routes.
export function buildJourney(entries, places, links, accessDays={}) {
  const steps=[];
  const brief=new Set(links.briefStops),byId=new Map(entries.map(e=>[e.id,e]));
  const groups=new Map(),ordered=sortedEntries(entries),localGroups=[...(links.localGroups || [])];
  const assigned=new Set(localGroups.flat());
  const stopPoint=e=>e.point || places[e.place].point;
  for (let i=0;i<ordered.length;) {
    const first=ordered[i],ids=[first.id];
    i++;
    if (!first.place || assigned.has(first.id)) continue;
    const access=links.access[first.id];
    if (access) {
      const legs=Object.values(access).flat();
      if (legs.length && legs.every(leg=>roadOrGround(leg.mode) && makeTrack(leg.path).length*3959<localHopMiles)) localGroups.push(ids);
      continue;
    }
    while (i<ordered.length) {
      const next=ordered[i];
      if (!next.place || next.month!==first.month || assigned.has(next.id) || links.access[next.id]) break;
      if (!ids.every(id=>geoDistance(stopPoint(byId.get(id)),stopPoint(next))*3959<=30)) break;
      ids.push(next.id);i++;
    }
    if (ids.length>1) localGroups.push(ids);
  }
  for (const ids of localGroups) {
    const stops=ids.map(id=>byId.get(id));
    const placesInGroup=new Set(stops.flatMap(e=>e.route?[e.from,e.to]:[e.place]));
    const points=stops.flatMap(e=>e.route?e.route.points:[stopPoint(e)]);
    for (const id of ids) {
      for (const parts of Object.values(links.access[id] || {})) {
        for (const part of parts) points.push(...part.path);
      }
    }
    const group={places:placesInGroup,points};
    for (const id of ids) groups.set(id,group);
  }
  let previous=null;
  for (const entry of ordered) {
    const access=links.access[entry.id] || {};
    const stop=entry.place && (entry.point || places[entry.place].point);
    const name=id=>places[id].name;
    const add=(item,record=false,from,to,side)=>{
      const start=item.route?item.at(0):stop, end=item.route?item.at(1):stop;
      if (previous && !samePoint(previous.end,start)) {
        const id=previous.owner+">"+entry.id, model=links.links[id];
        // Private-date import can change the neighbors. Reuse geometry only
        // when it actually starts and ends at these two public coordinates.
        const valid=model && samePoint(previous.end,model.path[0]) && samePoint(start,model.path.at(-1));
        const piece=valid?model:{from:previous.to,to:from,mode:"connection",
          basis:"Route unrecorded",path:[previous.end,start]};
        const bridgeDay=valid && (privateLegDay(accessDays,entry,"in",piece) ||
          privateLegDay(accessDays,byId.get(previous.owner),"out",piece));
        const bridge=transfer(piece,bridgeDay || entry.month,id);
        const lastMonth=previous.date.slice(0,7);
        if (lastMonth<entry.month) {bridge.month=lastMonth;bridge.throughMonth=entry.month;}
        const previousGroup=groups.get(previous.owner),nextGroup=groups.get(entry.id);
        const localGroup=previousGroup===nextGroup?previousGroup:
          nextGroup?.places.has(byId.get(previous.owner).to)?nextGroup:
          previousGroup?.places.has(entry.from)?previousGroup:null;
        steps.push({transfer:bridge,between:[byId.get(previous.owner),entry],date:bridge.when,start:previous.end,end:start,group:localGroup});
      }
      const step={owner:entry.id,date:item.when,start,end,to,brief:record && brief.has(entry.id),
        group:groups.get(entry.id),...(record?{entry:item}:{transfer:item,side})};
      steps.push(step);previous=step;
    };
    // A verified one-day visit can date its access rides after private import.
    const span=entry.atPlaces?.[entry.place];
    const datedVisit=span && span[0]===entry.when && span[1]===entry.when && !entry.date &&
      !entry.approximateDay && !entry.dateWindow && !entry.endDay;
    const addAccess=side=>(access[side] || []).forEach((piece,i)=>{
      const when=privateLegDay(accessDays,entry,side,piece) || (datedVisit?entry.when:entry.month);
      add(transfer(piece,when,entry.id+"/"+side+"/"+i),false,piece.from,piece.to,side);
    });
    addAccess("in");
    add(entry,true,entry.route?name(entry.from):entry.venue || name(entry.place),
      entry.route?name(entry.to):entry.venue || name(entry.place));
    addAccess("out");
  }
  // Nearby activity is one city scene. Keep its continuous geographic path
  // underneath the stop cards without presenting each gate or turn as a drive.
  for (const step of steps) {
    const item=step.transfer || step.entry;
    const miles=item.route?.length*3959;
    if (miles>85) step.group=null;
    const shortTransfer=!!step.transfer && miles<localHopMiles;
    const localMetro=shortTransfer && item.kind==="rail" && /^Metro\b/.test(item.service || "");
    step.quiet=!!item.route && !item.showInReplay &&
      ((roadOrGround(item.kind) && (!!step.group || shortTransfer)) || localMetro);
  }
  return steps;
}

// Excursions between two filtered records can be omitted if they come back
// to precisely the same coordinate. Keep all legs that actually get us from
// the last visible stop to the next, in their original direction and order.
function connectingSteps(steps, origin) {
  const path=[], positions=new Map([[keyOf(origin),0]]);
  for (const step of steps) {
    if (samePoint(step.start,step.end)) continue;
    const key=keyOf(step.end), previous=positions.get(key);
    if (previous!==undefined) {
      while (path.length>previous) positions.delete(keyOf(path.pop().end));
      continue;
    }
    path.push(step);positions.set(key,path.length);
  }
  return path.map(step=>{
    if (step.transfer) return step;
    const {entry,...frame}=step;
    return {...frame,transfer:{...entry,visits:[],playbackOnly:true}};
  });
}

export function replayFrames(journey, selected) {
  const wanted=new Set(selected.map(e=>e.id));
  const records=journey.filter(s=>s.entry).map(s=>s.entry.id);
  const indices=new Map(records.map((id,i)=>[id,i]));
  for (const e of selected) {
    if (!e.connections) continue;
    const group=[e.id,...e.connections.in,...e.connections.out].map(id=>indices.get(id));
    for (let i=Math.min(...group);i<=Math.max(...group);i++) wanted.add(records[i]);
  }
  // A standalone venue can be bracketed by modeled local travel even when
  // neither adjacent record is itself part of the search.
  const first=journey.findIndex(step=>wanted.has(step.owner));
  if (first<0) return [];
  const lastWanted=journey.findLastIndex(step=>wanted.has(step.owner));
  const edge=(i,direction)=>{
    const stop=journey[i].entry,neighbor=journey[i+direction];
    // A shared train can sit just outside a stop's own short station transfer.
    return neighbor?.transfer && !neighbor.owner &&
      ((stop && !stop.route) || (journey[i].side && neighbor.transfer.kind==="rail"));
  };
  const result=[];
  let last=-1;
  for (let i=0;i<journey.length;i++) {
    const step=journey[i];
    if (!wanted.has(step.owner) && !(i===first-1 && edge(first,-1)) && !(i===lastWanted+1 && edge(lastWanted,1))) continue;
    if (last>=0 && i>last+1) result.push(...connectingSteps(journey.slice(last+1,i),journey[last].end));
    result.push(step);
    last=i;
  }
  const frames=[];
  let month="";
  for (const step of result) {
    const current=step.date.slice(0,7);
    if (month && current>month) {
      const cursor=new Date(month+"-01T12:00:00Z");
      cursor.setUTCMonth(cursor.getUTCMonth()+1);
      while (cursor.toISOString().slice(0,7)<current) {
        frames.push({date:cursor.toISOString().slice(0,7),hold:step.start,start:step.start,end:step.start});
        cursor.setUTCMonth(cursor.getUTCMonth()+1);
      }
    }
    frames.push(step);month=current;
  }
  // A road-only search can consist entirely of local legs. Keep it playable.
  return frames.length && frames.every(f=>f.quiet)?frames.map(f=>({...f,group:null,quiet:false})):frames;
}

export function playbackTiming(frame,places) {
  const entry=frame.entry || frame.transfer;
  if (entry?.kind==="sea" && entry.route) {
    const calls=[...new Set(entry.visits.filter(id=>id!==entry.from && id!==entry.to)
      .map(id=>entry.route.fractionNear(places[id].point))
      .map(f=>entry.back?1-f:f).filter(f=>f>0 && f<1))].sort((a,b)=>a-b);
    const sailing=Math.min(26000,6500+240*Math.sqrt(entry.route.length*3959)+1000*calls.length);
    const dwell=1000,duration=sailing+calls.length*dwell;
    return {duration,travelTime:sailing,progressAt(elapsed) {
      for (const stop of calls) {
        const arrive=stop*sailing;
        if (elapsed<arrive) break;
        if (elapsed<arrive+dwell) return stop;
        elapsed-=dwell;
      }
      return Math.min(1,elapsed/sailing);
    }};
  }
  const duration=frame.quiet?Math.min(420,110+entry.route.length*43000):
    frame.brief?850:frame.group?1400:frame.transfer?Math.min(3000,950+entry.route.length*48000):
    entry?(entry.route?3850:entry.kind==="visit"?1650:2500):325;
  return {duration,progressAt:elapsed=>Math.min(1,elapsed/duration)};
}

export function slideIndex(frames) {
  const starts=[],byFrame=[];
  for (const [i,frame] of frames.entries()) {
    if (!frame.quiet) starts.push(i);
    byFrame.push(Math.max(0,starts.length-1));
  }
  return {starts,byFrame};
}

// Include a visit's featured access legs in the journal without counting
// them as long-distance journeys or listing bridges across filtered results.
export function journalRows(frames) {
  return frames.flatMap(({entry,owner,transfer})=>{
    if (entry) return [entry];
    return owner && transfer?.showInReplay ? [transfer] : [];
  });
}

function visibleTransfer(step) {
  return !step.quiet && step.transfer?.kind!=="connection" ? step.transfer : null;
}

// A visit can have logged travel, its own access rides, or a modeled road
// shared with the preceding or following journal entry.
export function indexVisitAccess(journey) {
  const records=new Map(journey.filter(s=>s.entry).map(s=>[s.owner,s.entry]));
  const access=new Map();
  function add(id,side,leg) {
    if (!access.has(id)) access.set(id,{in:[],out:[],modes:new Set()});
    const visit=access.get(id);
    visit[side].push(leg);
    visit.modes.add(leg.kind);
  }
  for (const step of journey) {
    if (step.entry?.connections) {
      for (const side of ["in","out"]) {
        for (const id of step.entry.connections[side]) add(step.owner,side,records.get(id));
      }
    }
    const leg=visibleTransfer(step);
    if (!leg) continue;
    if (step.owner) add(step.owner,step.side,leg);
    else {
      const [from,to]=step.between;
      if (from.place) add(from.id,"out",leg);
      if (to.place) add(to.id,"in",leg);
    }
  }
  return access;
}

const trackKeys=new WeakMap();
export function trackKey(route) {
  if (!trackKeys.has(route)) {
    const forward=route.points.join(";"),reverse=[...route.points].reverse().join(";");
    trackKeys.set(route,route.mode+":"+(forward<reverse?forward:reverse));
  }
  return trackKeys.get(route);
}

// Keep the geometry actually traveled up to this point. A return on the
// same road shares one line, with the current traversal painted on top.
export function routeHistory(steps,activeRoute) {
  const routes=new Map();
  for (const step of steps) {
    const route=(step.entry || visibleTransfer(step))?.route;
    if (route) routes.set(trackKey(route),route);
  }
  if (activeRoute) {
    const key=trackKey(activeRoute);
    routes.delete(key);
    routes.set(key,activeRoute);
  }
  return [...routes.values()];
}

export function overviewRoutes(journey,entries,access,mode) {
  const selected=new Set(entries.map(e=>e.id));
  for (const entry of entries) {
    const legs=access.get(entry.id);
    if (legs) for (const leg of [...legs.in,...legs.out]) selected.add(leg.id);
  }
  const steps=journey.filter(step=>{
    const item=step.entry || step.transfer;
    if (mode && item.kind!==mode) return false;
    return selected.has(item.id) || step.between?.every(e=>selected.has(e.id));
  });
  return routeHistory(steps);
}

export function overviewCoachConnections(journey,routes) {
  const shown=new Map(routes.map(route=>[trackKey(route),route]));
  const connections=new Map();
  for (let i=1;i<journey.length;i++) {
    const train=journey[i-1], bus=journey[i];
    const rail=train.entry || train.transfer, coach=bus.entry || bus.transfer;
    if (rail.kind!=="rail" || coach.kind!=="coach" || !samePoint(train.end,bus.start)) continue;
    const coachKey=trackKey(coach.route), shownCoach=shown.get(coachKey);
    if (!shown.has(trackKey(rail.route)) || !shownCoach) continue;
    connections.set(coachKey,{coach:shownCoach,station:bus.start});
  }
  return [...connections.values()];
}
