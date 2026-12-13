import {makeTrack} from "./journal.js";
import {trackKey} from "./replay.js";

const pointKey=point=>point.join(",");

export function overviewNetwork(routes, connections) {
  const mode=routes[0].mode;
  const nodes=new Map(), legs=new Map();
  const nodeFor=point=>{
    const key=pointKey(point);
    if (!nodes.has(key)) nodes.set(key,{legs:[],neighbors:new Set(),isStop:false});
    return nodes.get(key);
  };
  function addLeg(points, source, start=nodeFor(points[0]), end=nodeFor(points.at(-1))) {
    if (points.length<2) return;
    const route=points.length===source.points.length?source:{...makeTrack(points),mode:source.mode};
    const key=trackKey(route);
    const existing=legs.get(key);
    if (existing) {
      existing.sourceLength=Math.max(existing.sourceLength,source.length);
      return;
    }
    const leg={key,route,sourceLength:source.length,start,end};
    legs.set(key,leg);
    start.legs.push({leg,direction:1});
    end.legs.push({leg,direction:-1});
  }

  // Crossings are connections only at shared waypoints. Air and sea tracks
  // can change at a modeled stop, even when the drawn paths cross elsewhere.
  for (const {points} of routes) {
    nodeFor(points[0]).isStop=true;
    nodeFor(points.at(-1)).isStop=true;
    if (mode!=="road" && mode!=="rail") continue;
    for (let i=1;i<points.length;i++) {
      const before=pointKey(points[i-1]), after=pointKey(points[i]);
      nodeFor(points[i-1]).neighbors.add(after);
      nodeFor(points[i]).neighbors.add(before);
    }
  }
  for (const {station} of connections) nodeFor(station).isStop=true;
  for (const source of routes) {
    const {points}=source;
    let start=0;
    for (let i=1;i<points.length;i++) {
      const node=nodes.get(pointKey(points[i]));
      if (!node || (!node.isStop && node.neighbors.size===2)) continue;
      addLeg(points.slice(start,i+1),source);
      start=i;
    }
  }

  // A connecting bus makes an out-and-back run from its rail station.
  // Nearby roads, including ones at its other stop, stay separate.
  for (const {coach,station} of connections) {
    const transfer=nodeFor(station), terminal={legs:[]};
    const railFirst=pointKey(station)===pointKey(coach.points[0]);
    addLeg(coach.points,coach,railFirst?transfer:terminal,railFirst?terminal:transfer);
  }
  return [...legs.values()].filter(leg=>leg.route.mode===mode);
}

export function advanceOverviewVehicle(vehicle, remaining, travelTime, random=Math.random) {
  while (remaining>0) {
    const {leg,direction,fraction}=vehicle;
    const duration=travelTime(leg,fraction,direction,remaining);
    const timeToStop=(direction>0?1-fraction:fraction)*duration;
    if (remaining<timeToStop) {
      vehicle.fraction=fraction+direction*remaining/duration;
      return;
    }
    remaining-=timeToStop;
    const stop=direction>0?leg.end:leg.start;
    const onward=stop.legs.filter(next=>next.leg!==leg &&
      (leg.route.mode!=="coach" || next.leg.route.mode==="rail"));
    const next=onward[Math.floor(random()*onward.length)];
    vehicle.leg=next?.leg || leg;
    vehicle.direction=next?.direction ?? -direction;
    vehicle.fraction=vehicle.direction>0?0:1;
  }
}
