import {feature, mesh, geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath} from "./vendor/geo.js";
import {greatLakes} from "./vendor/great-lakes.js";
import {formatNumber, modes, totals} from "./journal.js";
import {AtlasMarkers} from "./markers.js";
import {drawScene,eventEffect,featuredEvent} from "./event-effects.js";
import {trackKey} from "./replay.js";
import {advanceOverviewVehicle,overviewNetwork} from "./overview-traffic.js";

const NS = "http://www.w3.org/2000/svg";
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const home = {lon:-34, lat:17, zoom:1};
const routeZoom=100, cityZoom=68, maxZoom=4600;
const overviewVehicles = [
  {mode:"air", minimum:8500, milesPerSecond:200, pixelsPerSecond:52},
  {mode:"sea", minimum:18000, milesPerSecond:33, pixelsPerSecond:28},
  {mode:"rail", minimum:10000, milesPerSecond:43, pixelsPerSecond:36},
  {mode:"road", minimum:13000, milesPerSecond:25, pixelsPerSecond:25}
];
const coachPace = {minimum:13000, milesPerSecond:25, pixelsPerSecond:25};
const overviewStorageKey = "travel-atlas-overview-routes";
const vehicleKind=entry=>entry.kind || entry.mode;
const graticule = geoGraticule10();
const sphere = {type:"Sphere"};
const coasts = ["#739f91","#83a99a","#789e92","#8bab99","#719a8e","#85aa99"];
const starPoints = Array.from({length:115}, (_, i) => {
  const noise = n => { const v = Math.sin(n * 78.233 + 12.9898) * 43758.5453; return v - Math.floor(v); };
  return [noise(i + 1), noise(i + 400), noise(i + 900)];
});
function svg(tag, attrs = {}, content) {
  const el = document.createElementNS(NS, tag);
  for (const [key,value] of Object.entries(attrs)) el.setAttribute(key, value);
  if (content !== undefined) el.textContent = content;
  return el;
}
function illustration(kind, x, y, size) {
  return svg("use", {href:"icons.svg#art-" + kind, x:x-size/2, y:y-size/2, width:size, height:size});
}

function stadiumFireworks(layer,r,t) {
  for (const [i,[side,height,delay]] of [[-1,21,-.04],[1.13,28,.19],[-.12,40,.44]].entries()) {
    let burstGroup=layer.children[i];
    if (!burstGroup) {
      burstGroup=svg("g",{fill:"none","stroke-linecap":"round"});
      burstGroup.append(svg("path",{stroke:"#435053","stroke-width":3}),
        svg("path",{stroke:["#ffd18a","#94e2dc","#ffb69d"][i],"stroke-width":1.8}),
        svg("path",{stroke:"#fff1c6","stroke-width":1.6}),svg("circle",{fill:"#fff4c8"}));
      layer.append(burstGroup);
    }
    const age=(t-delay)/.56;
    const visible=age>=0 && age<1;
    burstGroup.setAttribute("visibility",visible?"visible":"hidden");
    if (!visible) continue;
    const [outline,bright,light,core]=burstGroup.children;
    const x=side*(r+6),y=-r-height;
    if (age<.24) {
      const rise=age/.24,tip=-r*.5+(y+r*.5)*rise;
      light.setAttribute("d",`M${x*rise} ${tip+4}l0 -4`);
      outline.removeAttribute("d");bright.removeAttribute("d");core.setAttribute("r",0);
      burstGroup.setAttribute("opacity",1);
      continue;
    }
    const burst=(age-.24)/.76,reach=2+17*Math.sin(burst*Math.PI/2),fall=5*burst*burst;
    const rays=["",""];
    for (let j=0;j<8;j++) {
      const angle=(j/4+i*.12)*Math.PI,dx=Math.cos(angle),dy=Math.sin(angle);
      const tail=reach-(2.2+3*(1-burst));
      rays[j%2]+=`M${x+dx*tail} ${y+dy*tail+fall}l${dx*(reach-tail)} ${dy*(reach-tail)}`;
    }
    burstGroup.setAttribute("opacity",(1-burst*burst).toFixed(3));
    outline.setAttribute("d",rays.join(""));bright.setAttribute("d",rays[0]);light.setAttribute("d",rays[1]);
    core.setAttribute("cx",x);core.setAttribute("cy",y);core.setAttribute("r",burst<.55?2.2*(1-burst):0);
  }
}
function concertNotes(layer,r,t) {
  for (const [i,delay] of [-.07,.12,.31,.46].entries()) {
    let note=layer.children[i];
    if (!note) {
      note=svg("use",{href:i%2?"icons.svg#badge-music":"icons.svg#rising-note",
        x:-8,y:-9,width:16,height:18,color:i===2?"#ffe2ae":"#f5b5d1"});
      layer.append(note);
    }
    const age=(t-delay)/.54;
    note.setAttribute("opacity",clamp(Math.min(age*9,(1-age)*4),0,1).toFixed(3));
    if (age<0 || age>=1) continue;
    const side=i%2?1:-1,sway=Math.sin(age*Math.PI)*5;
    const x=side*(r*.43+(15+i)*age+sway),y=-r-2-(44+3*i)*age;
    note.setAttribute("transform",`translate(${x} ${y}) rotate(${side*(5+14*age)})`);
  }
}

export class Globe {
  constructor(places, world, states, onPick, onHover, entries) {
    this.places = places;
    this.countries = feature(world, world.objects.countries).features;
    this.borders = mesh(world, world.objects.countries, (a,b) => a !== b);
    this.states = mesh(states, states.objects.states, (a,b) => a !== b);
    this.stateShapes = feature(states,states.objects.states).features;
    this.earth = document.getElementById("earth");
    this.overlay = document.getElementById("overlay");
    this.layer = document.getElementById("map-interaction");
    this.ctx = this.earth.getContext("2d");
    this.pinLayer = svg("g");
    this.trafficLayer = svg("g");
    this.vehicles = new Map();
    this.overviewSelections = new Map();
    this.pageRouteKeys = {};
    try {
      this.previousRouteKeys = JSON.parse(localStorage.getItem(overviewStorageKey)) || {};
    } catch {
      this.previousRouteKeys = {};
    }
    this.trafficTargets = [];
    this.vehicleTip = document.createElement("div");
    this.vehicleTip.id = "vehicle-tip";
    this.vehicleTip.setAttribute("role","tooltip");
    this.vehicleTip.hidden = true;
    this.layer.after(this.vehicleTip);
    this.vehicleLabels = new Map([...overviewVehicles.map(v=>v.mode),"coach"].map(mode=>{
      const count=totals(entries.filter(entry=>entry.kind===mode)).count;
      const noun=mode==="rail"?"train ride":mode==="coach"?"bus ride":modes[mode].single.toLowerCase();
      return [mode,formatNumber(count)+" "+noun+(count===1?"":"s")+" all time"];
    }));
    this.effectsLayer = svg("g",{"data-layer":"celebrations"});
    this.overlay.append(this.pinLayer,this.effectsLayer,this.trafficLayer);
    this.project = geoOrthographic().precision(.4);
    this.probe=geoOrthographic().translate([0,0]);
    this.path = geoPath(this.project, this.ctx);
    this.camera = {...home};
    this.seen = [];
    this.routeList = [];
    this.active = null;
    this.overview = true;
    this.progress = 0;
    this.markers = new AtlasMarkers(this.pinLayer,places,point=>this.screen(point,Infinity),entries,point=>this.localRoom(point));
    this.pointers = new Map();
    this.onPick = onPick;
    this.onHover = onHover;
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.controls();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.layer);
    this.resize();
  }
  resize() {
    const box = this.layer.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const resized=box.width!==this.w || box.height!==this.h;
    if (resized) {
      this.w = box.width; this.h = box.height;
      this.baseRadius=Math.min(this.w*.385,this.h*.443);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      this.earth.width = Math.round(this.w * ratio); this.earth.height = Math.round(this.h * ratio);
      this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      this.overlay.setAttribute("viewBox", "0 0 " + this.w + " " + this.h);
    }
    if (resized && this.active && this.autoFocus && !this.quiet) {
      this.focus(this.active,false,false,this.brief,this.group);
      return;
    }
    this.draw();
  }
  setView(seen, active, overview, progress=0, hold=null) {
    this.seen = seen; this.active = active; this.overview = overview; this.progress=progress;this.hold=hold;
    // The traveler leads the replay. In the overview, city miniatures cover passing traffic.
    if (overview && this.trafficLayer.nextSibling!==this.pinLayer) this.pinLayer.before(this.trafficLayer);
    if (!overview && this.effectsLayer.nextSibling!==this.trafficLayer) this.effectsLayer.after(this.trafficLayer);
    this.areas = new Set(seen.flatMap(e=>e.visits).map(id=>this.places[id].area).filter(Boolean));
    this.visitedStates = new Set(seen.flatMap(e=>e.visits).map(id=>this.places[id].state).filter(Boolean));
    this.markers.setRecords(seen,active,featuredEvent(active));
    this.draw();
  }
  cameraTo(target, animate = true, duration=390) {
    this.stopZoom();
    cancelAnimationFrame(this.cameraFrame);
    this.target=target;
    if (!animate || this.reduced.matches) { this.camera = {...target};this.draw();return; }
    const start = {...this.camera}, time = performance.now();
    const center = geoInterpolate([start.lon,start.lat],[target.lon,target.lat]);
    const step = now => {
      const t = clamp((now-time)/duration, 0, 1), ease = t*t*(3-2*t);
      const [lon,lat] = center(ease);
      const view=t===1?{...target}:{lon,lat,zoom:Math.exp(Math.log(start.zoom)*(1-ease)+Math.log(target.zoom)*ease)};
      this.camera=this.keepTravelerVisible(view);
      this.draw();
      if (t < 1) this.cameraFrame = requestAnimationFrame(step);
    };
    this.cameraFrame = requestAnimationFrame(step);
  }
  keepTravelerVisible(camera) {
    if (!this.tracking || !this.active || this.quiet) return camera;
    const e=this.active, point=e.route?e.at(this.progress):e.point || this.places[e.place].point;
    const center=[camera.lon,camera.lat],projection=this.probe.scale(this.baseRadius*camera.zoom);
    const fits=([lon,lat])=>{
      if (geoDistance([lon,lat],point)>1.5) return false;
      const [x,y]=projection.rotate([-lon,-lat])(point);
      return Math.abs(x)<this.w*.40 && Math.abs(y)<this.h*.31;
    };
    if (fits(center)) return camera;
    // During a long departure, a pan toward the whole-route view can get
    // ahead of the zoom-out. Keep the traveler in the viewport throughout.
    const line=geoInterpolate(point,center);
    let low=0,high=1;
    for (let i=0;i<14;i++) {
      const mid=(low+high)/2;
      if (fits(line(mid))) low=mid;else high=mid;
    }
    const [lon,lat]=line(low);
    return {lon,lat,zoom:camera.zoom};
  }
  stayFramed(points,minZoom,maxZoom) {
    if (this.camera.zoom<minZoom || this.camera.zoom>maxZoom) return false;
    const fits=points.every(point=>{
      const p=this.screen(point);
      return p && Math.abs(p[0]-this.w*.5)<this.w*.38 && Math.abs(p[1]-this.h*.51)<this.h*.29;
    });
    if (!fits) return false;
    this.stopZoom();
    cancelAnimationFrame(this.cameraFrame);
    this.target={...this.camera};
    return true;
  }
  focus(entry, animate = true, continuing=false, brief=false, group=null) {
    this.autoFocus=!!entry;
    this.portView=null;
    if (!entry) { this.routeScale=null;this.markers.focusOn(null);this.cameraTo(home, animate); return; }
    if (featuredEvent(entry)) {
      const point=entry.point || this.places[entry.place].point;
      const key=this.markers.catalog.siteKeys.get(entry.id) || "city/"+entry.place;
      const base=continuing?clamp(this.routeScale || this.camera.zoom,42,cityZoom):cityZoom;
      const arrivalZoom=continuing?Math.min(this.routeScale || 0,this.camera.zoom)*1.10:0;
      const zoom=Math.min(routeZoom*1.10,Math.max(continuing?this.camera.zoom:0,base*1.16,arrivalZoom));
      const projected=this.screen(point);
      const nearCenter=continuing && projected && Math.abs(projected[0]-this.w*.5)<this.w*.22 &&
        Math.abs(projected[1]-this.h*.51)<this.h*.17;
      const center=nearCenter?geoInterpolate([this.camera.lon,this.camera.lat],point)(.6):point;
      this.markers.focusOn(key);
      this.cameraTo({lon:center[0],lat:center[1],zoom},animate,620);
      return;
    }
    if (group) {
      const limit=continuing?clamp(this.routeScale || this.camera.zoom,32,cityZoom):cityZoom;
      this.fitPoints(group.points,animate,null,limit,continuing);
      return;
    }
    if (!entry.route) {
      const point=entry.point || this.places[entry.place].point;
      const key=this.markers.catalog.siteKeys.get(entry.id) || "city/"+entry.place;
      if (continuing && this.stayFramed([point],brief?0:12,routeZoom)) {this.markers.focusOn(key);return;}
      const zoom=continuing?clamp(this.routeScale || this.camera.zoom,18,cityZoom):cityZoom;
      this.focusPlace(point,animate,key,zoom);
      return;
    }
    const route=entry.route;
    if (route.id==="sea-legend" && !this.reduced.matches) {
      this.markers.focusOn(null);
      this.portView=this.bahamasView(entry);
      this.routeScale=this.portView(0).zoom;
      this.cameraTo(this.portView(this.progress),animate);
      return;
    }
    this.fitPoints([...route.points,route.at(.25),route.at(.5),route.at(.75)],animate,route.at(.5),routeZoom,continuing);
    this.routeScale=this.target.zoom;
  }
  bahamasView(entry) {
    // Hold one island view from Nassau through Freeport, including the port pauses.
    const ports=entry.visits.filter(id=>id!==entry.from).map(id=>this.places[id].point);
    const calls=ports.map(point=>entry.route.fractionNear(point));
    const first=Math.min(...calls),last=Math.max(...calls);
    const wide=this.framePoints(entry.route.points,entry.at(.5));
    // Include the westward turn out of Freeport so the ship stays in frame on phones.
    const islands=this.framePoints([...ports,entry.at(last+.02)]);
    const pan=geoInterpolate([wide.lon,wide.lat],[islands.lon,islands.lat]);
    return progress=>{
      const t=clamp(1-Math.max(first-progress,progress-last,0)/.12,0,1);
      if (!t) return wide;
      if (t===1) return islands;
      const ease=t*t*(3-2*t);
      const [lon,lat]=pan(ease);
      return {lon,lat,zoom:wide.zoom*(islands.zoom/wide.zoom)**ease};
    };
  }
  focusPlace(point,animate=true,key=null,zoom=cityZoom) {
    this.markers.focusOn(key);
    this.cameraTo({lon:point[0],lat:point[1],zoom},animate);
  }
  fit() {
    const pts=this.routeList.flatMap(r=>[...r.points,r.at(.25),r.at(.5),r.at(.75)]);
    for (const e of this.seen) if (e.place) pts.push(e.point || this.places[e.place].point);
    this.fitPoints(pts);
  }
  fitPoints(pts,animate=true,center,limit=routeZoom,continuing=false) {
    this.markers.focusOn(null);
    if (!pts.length) {this.cameraTo(home,animate);return;}
    const view=this.framePoints(pts,center,limit);
    if (continuing && view.zoom>1 && this.stayFramed(pts,view.zoom*.65,limit)) return;
    this.cameraTo(view,animate);
  }
  framePoints(pts,center,limit=routeZoom) {
    if (!center) {
      let x=0,y=0,z=0;const rad=Math.PI/180;
      for (const [lon,lat] of pts) {const cl=Math.cos(lat*rad);x+=cl*Math.cos(lon*rad);y+=cl*Math.sin(lon*rad);z+=Math.sin(lat*rad);}
      center=[Math.atan2(y,x)/rad,Math.atan2(z,Math.hypot(x,y))/rad];
    }
    if (pts.some(p=>geoDistance(center,p)>=Math.PI/2)) {
      return {lon:center[0],lat:center[1],zoom:1};
    }
    const projection=geoOrthographic().scale(1).translate([0,0]).rotate([-center[0],-center[1]]);
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for (const pt of pts) {
      const [x,y]=projection(pt);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
    if (Math.max(right-left,bottom-top)<.00001) limit=Math.min(limit,cityZoom);
    center=projection.invert([(left+right)/2,(top+bottom)/2]);
    projection.rotate([-center[0],-center[1]]);
    let dx=0,dy=0;
    for (const pt of pts) {const [x,y]=projection(pt);dx=Math.max(dx,Math.abs(x));dy=Math.max(dy,Math.abs(y));}
    // Fit the actual road or rail shape to this viewport, leaving space for the caption and controls.
    const halfWidth=this.w*.35,halfHeight=this.h*.255;
    const zoom=clamp(Math.min(halfWidth/(this.baseRadius*dx),halfHeight/(this.baseRadius*dy)),1,limit);
    return {lon:center[0],lat:center[1],zoom};
  }
  stopZoom() {
    cancelAnimationFrame(this.zoomFrame);
    this.zoomFrame=0;this.zoomTarget=null;
  }
  zoomStep(factor,anchor) {
    this.autoFocus=false;this.tracking=false;this.target=null;
    cancelAnimationFrame(this.cameraFrame);
    const target=clamp((this.zoomTarget ?? this.camera.zoom)*factor,.75,maxZoom);
    if (this.reduced.matches) {
      this.stopZoom();this.zoomBy(target/this.camera.zoom,anchor);return;
    }
    this.zoomTarget=target;this.zoomAnchor=anchor;this.zoomEnd=performance.now()+180;
    if (this.zoomFrame) return;
    let last=performance.now();
    const step=now=>{
      const change=Math.log(this.zoomTarget/this.camera.zoom);
      const done=Math.abs(change)<.002 || now>=this.zoomEnd;
      const fraction=done?1:1-Math.exp(-Math.max(1,now-last)/40);
      this.zoomBy(Math.exp(change*fraction),this.zoomAnchor);
      last=now;
      if (done) this.stopZoom();else this.zoomFrame=requestAnimationFrame(step);
    };
    this.zoomFrame=requestAnimationFrame(step);
  }
  zoomBy(factor,from,to=from) {
    this.autoFocus=false;this.tracking=false;
    cancelAnimationFrame(this.cameraFrame);
    const center=this.project.translate(), inside=from && Math.hypot(from[0]-center[0],from[1]-center[1])<this.r;
    const anchor=inside?this.project.invert(from):null;
    this.camera.zoom = clamp(this.camera.zoom*factor,.75,maxZoom);
    if (anchor) {
      this.project.scale(this.baseRadius*this.camera.zoom);
      for (let i=0;i<3;i++) {
        const point=this.project.invert(to);
        if (!point?.every(Number.isFinite)) break;
        this.camera.lon=(this.camera.lon+anchor[0]-point[0]+540)%360-180;
        this.camera.lat=clamp(this.camera.lat+anchor[1]-point[1],-89,89);
        this.project.rotate([-this.camera.lon,-this.camera.lat]);
      }
    }
    this.target=null;this.draw();
  }
  rotate(dx,dy) {
    this.stopZoom();
    this.autoFocus=false;this.tracking=false;
    this.target=null;
    cancelAnimationFrame(this.cameraFrame);
    const scale = 54 / this.r;
    this.camera.lon = (this.camera.lon - dx*scale + 540)%360-180;
    this.camera.lat = clamp(this.camera.lat + dy*scale,-85,85);
    this.draw();
  }
  hoverAt(point) {
    this.hoverPoint=point;
    let target, nearest=14;
    if (this.overview && point && !this.pointers.size) {
      for (const spot of this.trafficTargets) {
        const gap=Math.hypot(point[0]-spot.x,point[1]-spot.y);
        if (gap<nearest) {nearest=gap;target=spot;}
      }
    }
    this.vehicleTip.hidden=!target;
    if (target) {
      const tip=this.vehicleTip;
      const label=this.vehicleLabels.get(target.mode);
      if (tip.textContent!==label) tip.textContent=label;
      const inset=tip.offsetWidth/2+6;
      tip.style.left=clamp(target.x,inset,this.w-inset)+"px";
      tip.style.top=(target.y>50?target.y-17:target.y+tip.offsetHeight+16)+"px";
    }
    const pins=point && !target?this.markers.near(...point):[];
    const changed=this.markers.highlight(pins[0]);
    if (changed) this.layer.classList.toggle("over-landmark",pins.length>0);
    if (changed || pins.length) this.onHover(pins);
  }
  controls() {
    const el = this.layer;
    const point = event => [event.clientX,event.clientY];
    const endPointer = id => {
      this.pointers.delete(id);
      if (this.pointers.size < 2) this.pinch = 0;
      if (!this.pointers.size) el.classList.remove("is-dragging");
    };
    const gap = () => { const [a,b] = [...this.pointers.values()]; return Math.hypot(a[0]-b[0],a[1]-b[1]); };
    const local=(x,y)=>{const r=el.getBoundingClientRect();return [x-r.left,y-r.top];};
    const midpoint=()=>{const [a,b]=this.pointers.values();return local((a[0]+b[0])/2,(a[1]+b[1])/2);};
    let hoverClient=null;
    const trackHover=e=>{
      hoverClient=e && e.pointerType!=="touch"?point(e):null;
      this.hoverAt(hoverClient?local(...hoverClient):null);
    };
    const followLayout=()=>{
      if (!hoverClient) return;
      if (document.elementFromPoint(...hoverClient)===el) this.hoverAt(local(...hoverClient));
      else trackHover(null);
    };
    const hover=e=>{
      if (!e.buttons && !this.pointers.size) trackHover(e);
    };
    window.addEventListener("scroll",followLayout,{passive:true,capture:true});
    window.addEventListener("resize",followLayout);
    el.addEventListener("pointerenter",hover);
    el.addEventListener("pointerleave",()=>trackHover(null));
    el.addEventListener("dragstart", e => e.preventDefault());
    el.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      this.stopZoom();
      // Keep the browser's text/image drag from taking over the globe gesture.
      e.preventDefault();
      el.focus({preventScroll:true});
      this.tracking=false;
      cancelAnimationFrame(this.cameraFrame);
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId,point(e));
      if (this.pointers.size === 1) {
        this.down=point(e);this.dragged=false;
        trackHover(e);
      } else {
        this.dragged=true;
        trackHover(null);
        if (this.pointers.size===2) this.pinch=gap();
      }
    });
    el.addEventListener("pointermove", e => {
      const previous = this.pointers.get(e.pointerId);
      if (!previous) {
        hover(e);
        return;
      }
      const before=this.pointers.size===2?midpoint():null;
      this.pointers.set(e.pointerId,point(e));
      if (this.pointers.size === 2) {
        const next = gap(); if (this.pinch && next) this.zoomBy((next/this.pinch)**2.4,before,midpoint()); this.pinch = next; return;
      }
      if (!this.dragged && Math.hypot(e.clientX-this.down[0],e.clientY-this.down[1])>3) {
        this.dragged=true;
        if (e.pointerType!=="touch") el.classList.add("is-dragging");
        trackHover(null);
      }
      if (this.dragged) this.rotate(e.clientX-previous[0],e.clientY-previous[1]);
      else trackHover(e);
    });
    el.addEventListener("pointerup", e => {
      if (!this.pointers.has(e.pointerId)) return;
      endPointer(e.pointerId);
      if (this.pointers.size) return;
      const onMap=document.elementFromPoint(e.clientX,e.clientY)===el;
      trackHover(onMap?e:null);
      if (!this.dragged) this.onPick(onMap?this.markers.near(...local(e.clientX,e.clientY),e.pointerType==="touch"):[]);
    });
    for (const event of ["pointercancel", "lostpointercapture"]) {
      el.addEventListener(event, e => {
        if (!this.pointers.has(e.pointerId)) return;
        endPointer(e.pointerId);
        trackHover(null);
      });
    }
    el.addEventListener("wheel", e => {
      if (!e.ctrlKey && document.activeElement !== el) return;
      e.preventDefault();
      const pixels=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?this.h:1);
      this.zoomStep(Math.exp(-clamp(pixels*(e.ctrlKey ? .026 : .008),-1.2,1.2)),local(e.clientX,e.clientY));
    }, {passive:false});
    el.addEventListener("keydown", e => {
      const keys = {ArrowLeft:[28,0],ArrowRight:[-28,0],ArrowUp:[0,28],ArrowDown:[0,-28]};
      if (keys[e.key]) { e.preventDefault(); this.rotate(...keys[e.key]); }
      else if (["+", "=", "-"].includes(e.key)) { e.preventDefault(); this.zoomStep(e.key === "-" ? 1/2.25 : 2.25); }
      else if (e.key === "Home") { e.preventDefault(); this.focus(this.active); }
    });
    document.getElementById("zoom-in").onclick = () => this.zoomStep(2.25);
    document.getElementById("zoom-out").onclick = () => this.zoomStep(1/2.25);
    document.getElementById("recenter").onclick = () => this.focus(this.active);
  }
  draw() {
    if (!this.w) return;
    const {zoom,lon,lat} = this.camera, c = this.ctx;
    const cx = this.w*.5, cy = this.h*.51;
    this.r = this.baseRadius * zoom;
    this.project.translate([cx,cy]).scale(this.r).rotate([-lon,-lat,0]).clipExtent([[-4,-4],[this.w+4,this.h+4]]);
    c.clearRect(0,0,this.w,this.h);
    for (const [x,y,size] of starPoints) {
      const sx=x*this.w, sy=y*this.h;
      c.fillStyle = size>.95 ? "#afc1b591" : "#b5cec450";
      if (size>.956) { c.fillRect(sx-2.5,sy-.5,5,1); c.fillRect(sx-.5,sy-2.5,1,5); }
      else { c.beginPath(); c.arc(sx,sy,size*.75+.3,0,2*Math.PI); c.fill(); }
    }
    if (zoom < 1.15) {
      c.beginPath(); c.ellipse(cx,cy,this.r*1.18,this.r*1.03,-.37,0,2*Math.PI);
      c.strokeStyle="#89a49e29"; c.lineWidth=.8; c.setLineDash([2,6]); c.stroke(); c.setLineDash([]);
      const halo=c.createRadialGradient(cx,cy,this.r*.96,cx,cy,this.r*1.12);
      halo.addColorStop(0,"#86bfac38"); halo.addColorStop(1,"#83c2ac00");
      c.fillStyle=halo;c.fillRect(0,0,this.w,this.h);
    }
    const ocean=c.createRadialGradient(cx-this.r*.36,cy-this.r*.42,0,cx,cy,this.r);
    ocean.addColorStop(0,"#507d80");ocean.addColorStop(.72,"#37636e");ocean.addColorStop(1,"#294b59");
    this.paint(sphere,ocean);
    this.paint(graticule,null,"#b4d6c938",.65);
    for (const country of this.countries) {
      const stamped=this.areas?.has(String(country.id));
      this.paint(country,stamped?"#b9bf89":coasts[(Number(country.id)||0)%coasts.length],stamped?"#d8c893":null,1.2);
    }
    this.paint(this.borders,null,"#446f68",.7);
    if (zoom > 2) {
      for (const state of this.stateShapes) if (this.visitedStates?.has(state.properties.name)) this.paint(state,"#a5be944d");
      this.paint(this.states,null,"#547c72",.8);
    }
    // Political boundaries cross open water. Cover them before drawing routes.
    this.paint(greatLakes,ocean,"#355e63",Math.min(.85,zoom*.12));
    this.paint(graticule,null,"#d3dbc019",.55);
    if (zoom < 3) {
      const shade=c.createRadialGradient(cx-this.r*.28,cy-this.r*.36,this.r*.25,cx,cy,this.r);
      shade.addColorStop(0,"#e2deb207");shade.addColorStop(.63,"#1e434906");shade.addColorStop(1,"#09263064");
      this.paint(sphere,shade,"#97b9a882",1);
    }
    const routeOpacity=this.overview ? .66+.26*clamp((zoom-3)/12,0,1) : .92;
    for (const route of this.routeList || []) {
      const selected = this.active?.route === route;
      c.globalAlpha = this.active && !selected ? .4 : routeOpacity;
      if (route.mode==="connection") c.setLineDash([1.5,4.5]);
      this.paint(route.line,null,"#163a43",route.mode==="connection" ? 2.8 : selected ? 4.6 : 3.5);
      if (route.mode==="air" || route.mode==="sea") c.setLineDash(route.mode==="air" ? [5,3] : [2,3]);
      this.paint(route.line,null,modes[route.mode].color,selected ? 2.65 : 1.9);
      c.setLineDash([]); c.globalAlpha=1;
    }
    this.markers.draw(zoom,this.w,this.h,this.r);
    this.drawTraffic(this.progress,this.clock || 0,true);
  }
  paint(shape,fill,stroke,width) {
    const c=this.ctx; c.beginPath(); this.path(shape);
    if (fill) { c.fillStyle=fill; c.fill(); }
    if (stroke) { c.strokeStyle=stroke; c.lineWidth=width; c.lineJoin="round"; c.stroke(); }
  }
  screen(pt,margin=15) {
    if (geoDistance([this.camera.lon,this.camera.lat],pt)>1.565) return null;
    const p=this.project(pt);
    return p[0]>-margin && p[0]<this.w+margin && p[1]>-margin && p[1]<this.h+margin ? p : null;
  }
  localRoom(point) {
    // Shortest projected radius of an 18-mile circle, including foreshortening at the limb.
    const angle=geoDistance([this.camera.lon,this.camera.lat],point),limit=.0045;
    return angle+limit>=Math.PI/2?0:this.r*(Math.sin(angle+limit)-Math.sin(angle));
  }
  screenTravelTime(route,duration,pixelsPerSecond) {
    // Orthographic projection can shorten an arc, but cannot make it longer
    // than its angular length times the current globe radius in CSS pixels.
    const maxScreenLength=route.length*(this.r || 0);
    return Math.max(duration,1000*maxScreenLength/pixelsPerSecond);
  }
  visibleRouteSection(route) {
    const samples=clamp(Math.ceil(3*route.length*this.r/Math.min(this.w,this.h)),24,128);
    let start=-1, bestStart=0, bestEnd=0;
    for (let i=0;i<=samples;i++) {
      if (this.screen(route.at(i/samples),-4)) {
        if (start<0) start=i;
        if (i-start>bestEnd-bestStart) {bestStart=start;bestEnd=i;}
      } else start=-1;
    }
    return bestEnd>bestStart?[bestStart/samples,bestEnd/samples]:null;
  }
  selectOverviewVehicles(spec) {
    const routes=this.routeList.filter(route=>route.mode===spec.mode && route.length>0);
    if (!routes.length) return [];
    const coaches=spec.mode==="rail"?this.overviewCoaches || []:[];
    const pool=JSON.stringify([routes.map(trackKey),coaches.map(({coach,station})=>[trackKey(coach),station])]);
    if (this.overviewSelections.has(pool)) return this.overviewSelections.get(pool);
    const previousPicks=Array.isArray(this.previousRouteKeys[spec.mode])?this.previousRouteKeys[spec.mode]:[];
    const previous=new Set(previousPicks);
    const available=overviewNetwork(routes,coaches).map(leg=>({key:leg.key,leg,section:this.visibleRouteSection(leg.route)}));
    const chosen=[];
    const traffic=[.28,.68].map((initial,slot)=>{
      let candidates=available.filter(item=>!chosen.includes(item));
      if (!candidates.length) candidates=available;
      const different=candidates.filter(item=>item.key!==previousPicks[slot]);
      if (different.length) candidates=different;
      const visible=candidates.filter(item=>item.section);
      const fresh=candidates.filter(item=>!previous.has(item.key));
      const options=[visible.filter(item=>!previous.has(item.key)),slot===0?visible:fresh,visible,fresh,candidates];
      const choices=options.find(items=>items.length);
      const pick=choices[Math.floor(Math.random()*choices.length)];
      chosen.push(pick);
      const [from,to]=pick.section || [0,1];
      return {...spec,id:"overview/"+spec.mode+"/"+slot,leg:pick.leg,
        fraction:from+(to-from)*initial,direction:slot?-1:1};
    });
    this.overviewSelections.set(pool,traffic);
    if (!Object.hasOwn(this.pageRouteKeys,spec.mode)) {
      this.pageRouteKeys[spec.mode]=chosen.map(item=>item.key);
      try {localStorage.setItem(overviewStorageKey,JSON.stringify({...this.previousRouteKeys,...this.pageRouteKeys}));} catch {}
    }
    return traffic;
  }
  drawOverviewTraffic(time,visible) {
    if (this.overviewRoutes!==this.routeList) {
      this.overviewRoutes=this.routeList;
      this.overviewTraffic=overviewVehicles.flatMap(spec=>this.selectOverviewVehicles(spec));
      for (const vehicle of this.overviewTraffic) vehicle.updatedAt=time;
    }
    for (const traffic of this.overviewTraffic) {
      advanceOverviewVehicle(traffic,Math.max(0,time-traffic.updatedAt),({route,sourceLength},fraction,direction,remaining)=>{
        const pace=route.mode==="coach"?coachPace:traffic;
        const duration=Math.max(pace.minimum,sourceLength*3959*1000/pace.milesPerSecond)*route.length/sourceLength;
        const capped=this.screenTravelTime(route,duration,pace.pixelsPerSecond);
        if (capped===duration) return duration;
        // Cover the projected sweep of this update, so a vehicle cannot skip
        // through the edge of the viewport at uncapped speed.
        const ahead=clamp(fraction+direction*remaining/duration,0,1);
        const margin=32+this.r*route.length*Math.abs(ahead-fraction)/2;
        return this.screen(route.at((fraction+ahead)/2),margin)?capped:duration;
      });
      traffic.updatedAt=time;
      const {leg:{route},fraction,direction}=traffic;
      const sprite=this.vehicle(route,fraction,26,visible,direction<0,traffic.id);
      if (sprite) this.trafficTargets.push({mode:route.mode,x:sprite.x,y:sprite.y});
    }
  }
  drawTraffic(progress,time,fromCamera=false) {
    if (!this.w) return;
    this.progress=progress; this.clock=time;
    if (!fromCamera && this.tracking) {
      let view=this.camera;
      if (this.portView && this.active?.route?.id==="sea-legend" && this.autoFocus) {
        const next=this.portView(progress);
        if (next!==this.target) {this.target=next;view=next;}
      }
      const camera=this.keepTravelerVisible(view);
      if (camera!==this.camera) {this.camera=camera;this.draw();return;}
    }
    const visible=new Set();
    const selected=this.active;
    let stop=null;
    if (selected?.route && !this.quiet) this.vehicle(selected,progress,35,visible);
    else if (!this.quiet && (this.hold || selected?.place || selected?.route)) {
      stop=this.screen(this.hold || (selected.route?selected.at(progress):selected.point || this.places[selected.place].point));
    }
    if (stop) {
      if (!this.stopDot) this.stopDot=svg("circle",{r:3.2,fill:"#ffdea0",stroke:"#3e5044","stroke-width":1.4,"data-traveler":"stopped"});
      this.stopDot.setAttribute("cx",stop[0]);this.stopDot.setAttribute("cy",stop[1]);
      if (!this.stopDot.parentNode) this.trafficLayer.append(this.stopDot);
    } else this.stopDot?.remove();
    this.trafficTargets.length=0;
    if (this.overview) this.drawOverviewTraffic(time,visible);
    for (const [key,actor] of this.vehicles) if (!visible.has(key)) {actor.remove();this.vehicles.delete(key);}
    if (this.hoverPoint && (fromCamera || this.overview)) this.hoverAt(this.hoverPoint);
    this.drawCelebration(selected,progress);
  }
  drawCelebration(entry,progress) {
    const layer=this.effectsLayer;
    if (entry && !this.overview && !this.quiet && !this.reduced.matches) {
      const name=eventEffect(entry);
      if (name) {
        const badge=this.markers.positionFor(entry);
        const point=entry.point || this.places[entry.place].point;
        const pos=name==="music-notes"?this.screen(point):badge?[badge.x,badge.y]:this.screen(point);
        if (pos) {
          let art=layer.firstElementChild;
          if (art?.dataset.effect!==name) {
            art=svg("g",{"data-effect":name,"pointer-events":"none"});
            layer.replaceChildren(art);
          }
          const scale=Math.min(1,this.localRoom(point)/80);
          art.setAttribute("transform",`translate(${pos[0]} ${pos[1]}) scale(${scale})`);
          const r=badge?.r || 10;
          if (name==="fireworks") stadiumFireworks(art,r,progress);
          else if (name==="music-notes") concertNotes(art,r,progress);
          else drawScene(art,name,r,progress);
          return;
        }
      }
      const arrival=this.recentArrival;
      if (entry.route && arrival && progress>=arrival.at && progress<arrival.at+.2) {
        const badge=this.markers.pins.get("city/"+arrival.id)?.layout;
        const pos=badge?[badge.x,badge.y]:this.screen(this.places[arrival.id].point);
        if (pos) {
          const t=(progress-arrival.at)/.2;
          let ring=layer.firstElementChild;
          if (ring?.localName!=="circle") {
            ring=svg("circle",{fill:"none","stroke-width":1.8});
            layer.replaceChildren(ring);
          }
          ring.setAttribute("cx",pos[0]);ring.setAttribute("cy",pos[1]);
          ring.setAttribute("stroke",modes[entry.kind].color);
          ring.setAttribute("r",(badge?.r || 7)+3+19*t);ring.setAttribute("opacity",(1-t*.65)*(1-t*.8));
          return;
        }
      }
    }
    if (layer.firstChild) layer.replaceChildren();
  }
  vehicle(entry,f,size,visible,reverse=false,slot) {
    const pos=this.screen(entry.at(f));
    if (!pos) return;
    const [x,y]=pos,kind=vehicleKind(entry);
    const key=slot || kind+"/"+size;
    let actor=this.vehicles.get(key);
    if (!actor) {
      actor=svg("g",{"data-vehicle":kind});actor.append(illustration(kind,0,0,size));
      this.vehicles.set(key,actor);this.trafficLayer.append(actor);
    } else if (actor.dataset.vehicle!==kind) {
      actor.dataset.vehicle=kind;
      actor.firstElementChild.setAttribute("href","icons.svg#art-"+kind);
    }
    visible.add(key);actor.setAttribute("transform",`translate(${x} ${y})`);
    if (kind==="air") {
      const ahead=this.project(entry.at(clamp(f+.012,0,1))), behind=this.project(entry.at(clamp(f-.012,0,1)));
      actor.firstElementChild.setAttribute("transform","rotate("+(Math.atan2(ahead[1]-behind[1],ahead[0]-behind[0])*180/Math.PI+18+(reverse?180:0))+")");
    }
    return {actor,x,y};
  }
}
