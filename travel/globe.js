import {feature, mesh, geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath} from "./vendor/geo.js";
import {modes,otherGames} from "./journal.js";
import {AtlasMarkers,venueKey} from "./markers.js";

const NS = "http://www.w3.org/2000/svg";
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const home = {lon:-34, lat:17, zoom:1};
const cityZoom=190, maxZoom=520;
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

export class Globe {
  constructor(places, world, states, onPick, onHover) {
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
    this.effectsLayer = svg("g",{"data-layer":"celebrations"});
    this.overlay.append(this.effectsLayer,this.pinLayer,this.trafficLayer);
    this.project = geoOrthographic().precision(.4);
    this.path = geoPath(this.project, this.ctx);
    this.camera = {...home};
    this.seen = [];
    this.active = null;
    this.overview = true;
    this.progress = 0;
    this.markers = new AtlasMarkers(this.pinLayer,places,point=>this.screen(point));
    this.pointers = new Map();
    this.onPick = onPick;
    this.onHover = onHover;
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.furniture=[...this.layer.parentElement.querySelectorAll(".map-buttons,.date-card,.map-caption,.map-hint,.compass")];
    this.vehiclePositions=new Map();
    this.controls();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.layer);
    for (const el of this.furniture) this.resizeObserver.observe(el);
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
    this.boxes=this.furniture.filter(el=>el.offsetWidth && el.offsetHeight).map(el=>({
      left:el.offsetLeft,top:el.offsetTop,right:el.offsetLeft+el.offsetWidth,bottom:el.offsetTop+el.offsetHeight
    }));
    if (resized && this.active && this.autoFocus) {this.focus(this.active,false);return;}
    this.draw();
  }
  setView(seen, active, overview) {
    this.seen = seen; this.active = active; this.overview = overview;
    this.routeList = [...new Set(seen.map(e => e.route).filter(Boolean))];
    this.areas = new Set(seen.flatMap(e=>e.visits).map(id=>this.places[id].area).filter(Boolean));
    this.visitedStates = new Set(seen.flatMap(e=>e.visits).map(id=>this.places[id].state).filter(Boolean));
    this.markers.setRecords(seen,active);
    this.draw();
  }
  cameraTo(target, animate = true) {
    cancelAnimationFrame(this.cameraFrame);
    if (!animate || this.reduced.matches) { this.camera = {...target}; this.draw(); return; }
    const start = {...this.camera}, time = performance.now();
    const center = geoInterpolate([start.lon,start.lat],[target.lon,target.lat]);
    const step = now => {
      const t = clamp((now-time)/640, 0, 1), ease = t*t*(3-2*t);
      const [lon,lat] = center(ease);
      this.camera = {lon,lat,zoom:Math.exp(Math.log(start.zoom)*(1-ease)+Math.log(target.zoom)*ease)};
      this.draw();
      if (t < 1) this.cameraFrame = requestAnimationFrame(step);
    };
    this.cameraFrame = requestAnimationFrame(step);
  }
  focus(entry, animate = true) {
    this.autoFocus=!!entry;
    if (!entry) { this.markers.focusKey=null;this.cameraTo(home, animate); return; }
    if (!entry.route) { this.focusPlace(entry.point || this.places[entry.place].point,animate,venueKey(entry) || "city/"+entry.place); return; }
    const route=entry.route;
    this.fitPoints([...route.points,route.at(.25),route.at(.5),route.at(.75)],animate,route.at(.5));
  }
  focusPlace(point,animate=true,key=null) {
    this.markers.focusKey=key;
    const current=this.camera, distance=geoDistance([current.lon,current.lat],point);
    // Arriving at an event on a short trip keeps the close-up already on screen.
    const nearby=distance<=Math.max(.014,1.8/current.zoom);
    this.cameraTo({lon:point[0],lat:point[1],zoom:nearby?Math.max(cityZoom,current.zoom):cityZoom},animate);
  }
  fit(entries) {
    const routes=[...new Set(entries.map(e=>e.route).filter(Boolean))];
    const pts=routes.flatMap(r=>[...r.points,r.at(.25),r.at(.5),r.at(.75)]);
    for (const e of entries) if (e.place) pts.push(e.point || this.places[e.place].point);
    this.fitPoints(pts);
  }
  fitPoints(pts,animate=true,center) {
    this.markers.focusKey=null;
    if (!pts.length) {this.cameraTo(home,animate);return;}
    if (!center) {
      let x=0,y=0,z=0;const rad=Math.PI/180;
      for (const [lon,lat] of pts) {const cl=Math.cos(lat*rad);x+=cl*Math.cos(lon*rad);y+=cl*Math.sin(lon*rad);z+=Math.sin(lat*rad);}
      center=[Math.atan2(y,x)/rad,Math.atan2(z,Math.hypot(x,y))/rad];
    }
    if (pts.some(p=>geoDistance(center,p)>=Math.PI/2)) {
      this.cameraTo({lon:center[0],lat:center[1],zoom:1},animate);return;
    }
    const projection=geoOrthographic().scale(1).translate([0,0]).rotate([-center[0],-center[1]]);
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for (const pt of pts) {
      const [x,y]=projection(pt);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
    if (Math.max(right-left,bottom-top)<.00001) {this.focusPlace(center,animate);return;}
    center=projection.invert([(left+right)/2,(top+bottom)/2]);
    projection.rotate([-center[0],-center[1]]);
    let dx=0,dy=0;
    for (const pt of pts) {const [x,y]=projection(pt);dx=Math.max(dx,Math.abs(x));dy=Math.max(dy,Math.abs(y));}
    // Fit the actual road or rail shape to this viewport, leaving space for the caption and controls.
    const halfWidth=this.w*.5-Math.min(56,this.w*.12), halfHeight=this.h*.49-Math.min(80,this.h*.21);
    const zoom=clamp(Math.min(halfWidth/(this.baseRadius*dx),halfHeight/(this.baseRadius*dy)),1,maxZoom);
    this.cameraTo({lon:center[0],lat:center[1],zoom},animate);
  }
  zoomBy(factor) {
    this.autoFocus=false;
    cancelAnimationFrame(this.cameraFrame);
    this.camera.zoom = clamp(this.camera.zoom*factor,.75,maxZoom); this.draw();
  }
  rotate(dx,dy) {
    this.autoFocus=false;
    cancelAnimationFrame(this.cameraFrame);
    const scale = 54 / this.r;
    this.camera.lon = (this.camera.lon - dx*scale + 540)%360-180;
    this.camera.lat = clamp(this.camera.lat + dy*scale,-85,85);
    this.draw();
  }
  controls() {
    const el = this.layer;
    const point = event => [event.clientX,event.clientY];
    const endPointer = id => {
      this.pointers.delete(id);
      if (this.pointers.size < 2) this.pinch = 0;
      if (!this.pointers.size) el.classList.remove("is-dragging");
    };
    const hits = event => {
      const box=el.getBoundingClientRect();
      return this.markers.near(event.clientX-box.left,event.clientY-box.top);
    };
    el.addEventListener("pointerleave", () => this.onHover([]));
    el.addEventListener("dragstart", e => e.preventDefault());
    const gap = () => { const [a,b] = [...this.pointers.values()]; return Math.hypot(a[0]-b[0],a[1]-b[1]); };
    el.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      // Keep the browser's text/image drag from taking over the globe gesture.
      e.preventDefault();
      el.focus({preventScroll:true});
      cancelAnimationFrame(this.cameraFrame);
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId,point(e)); this.down = point(e);
      this.dragged = this.pointers.size > 1;
      el.classList.add("is-dragging");
      if (this.pointers.size === 2) this.pinch = gap();
    });
    el.addEventListener("pointermove", e => {
      const previous = this.pointers.get(e.pointerId);
      if (!previous) {
        if (e.pointerType==="mouse") this.onHover(hits(e));
        return;
      }
      this.pointers.set(e.pointerId,point(e));
      if (this.pointers.size === 2) {
        const next = gap(); if (this.pinch && next) this.zoomBy(next/this.pinch); this.pinch = next; return;
      }
      if (Math.hypot(e.clientX-this.down[0],e.clientY-this.down[1]) > 3) this.dragged = true;
      if (this.dragged) this.rotate(e.clientX-previous[0],e.clientY-previous[1]);
    });
    el.addEventListener("pointerup", e => {
      if (!this.pointers.has(e.pointerId)) return;
      endPointer(e.pointerId);
      if (this.dragged || this.pointers.size) return;
      this.onPick(hits(e));
    });
    for (const event of ["pointercancel", "lostpointercapture"]) {
      el.addEventListener(event, e => endPointer(e.pointerId));
    }
    el.addEventListener("wheel", e => {
      if (!e.ctrlKey && document.activeElement !== el) return;
      e.preventDefault(); this.zoomBy(Math.exp(-clamp(e.deltaY,-120,120)*.002));
    }, {passive:false});
    el.addEventListener("keydown", e => {
      const keys = {ArrowLeft:[28,0],ArrowRight:[-28,0],ArrowUp:[0,28],ArrowDown:[0,-28]};
      if (keys[e.key]) { e.preventDefault(); this.rotate(...keys[e.key]); }
      else if (["+", "=", "-"].includes(e.key)) { e.preventDefault(); this.zoomBy(e.key === "-" ? 1/1.5 : 1.5); }
      else if (e.key === "Home") { e.preventDefault(); this.focus(this.active); }
    });
    document.getElementById("zoom-in").onclick = () => this.zoomBy(1.6);
    document.getElementById("zoom-out").onclick = () => this.zoomBy(1/1.6);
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
    this.paint(graticule,null,"#d3dbc019",.55);
    if (zoom < 3) {
      const shade=c.createRadialGradient(cx-this.r*.28,cy-this.r*.36,this.r*.25,cx,cy,this.r);
      shade.addColorStop(0,"#e2deb207");shade.addColorStop(.63,"#1e434906");shade.addColorStop(1,"#09263064");
      this.paint(sphere,shade,"#97b9a882",1);
    }
    for (const route of this.routeList || []) {
      const selected = this.active?.route === route;
      c.globalAlpha = this.active && !selected ? .4 : .92;
      this.paint(route.line,null,"#163a43",selected ? 4.6 : 3.5);
      if (route.mode==="air" || route.mode==="sea") c.setLineDash(route.mode==="air" ? [5,3] : [2,3]);
      this.paint(route.line,null,modes[route.mode].color,selected ? 2.65 : 1.9);
      c.setLineDash([]); c.globalAlpha=1;
    }
    this.drawTraffic(this.progress,this.clock || 0,true);
  }
  paint(shape,fill,stroke,width) {
    const c=this.ctx; c.beginPath(); this.path(shape);
    if (fill) { c.fillStyle=fill; c.fill(); }
    if (stroke) { c.strokeStyle=stroke; c.lineWidth=width; c.lineJoin="round"; c.stroke(); }
  }
  screen(pt) {
    if (geoDistance([this.camera.lon,this.camera.lat],pt)>1.565) return null;
    const p=this.project(pt);
    return p[0]>-15 && p[0]<this.w+15 && p[1]>-15 && p[1]<this.h+15 ? p : null;
  }
  drawTraffic(progress,time,cameraDraw=false) {
    if (!this.w) return;
    this.progress=progress; this.clock=time;
    const group=this.trafficLayer; group.replaceChildren();
    const effects=this.effectsLayer;effects.replaceChildren();
    const selected=this.active;
    const vehicles=[];
    const addVehicle=(entry,f,size)=>{
      const anchor=this.screen(entry.at(f));
      if (!anchor) return false;
      const kind=entry.kind || entry.mode;
      const badge=this.markers.vehiclePosition(anchor,size*.5,vehicles,this.vehiclePositions.get(kind),this.w,this.h,this.boxes);
      vehicles.push({...badge,anchor,entry,f,size,kind});this.vehiclePositions.set(kind,badge);
      return true;
    };
    if (selected?.route) addVehicle(selected,progress,34);
    if (this.overview) {
      // Choose the longest visible route in each mode so vehicles remain legible at globe scale.
      for (const [i,mode] of ["air","sea","rail","road"].entries()) {
        const choices=(this.routeList || []).filter(r=>r.mode===mode).sort((a,b)=>(b.miles||0)-(a.miles||0));
        for (const r of choices) {
          const f=(time/19500+i*.217+.39)%1;
          if (addVehicle(r,f,25)) break;
        }
      }
    }
    const makeRoom=vehicles.some(v=>this.markers.hits.some(b=>Math.hypot(v.x-b.x,v.y-b.y)<v.r+b.r+1.2));
    if (cameraDraw || makeRoom) this.markers.draw(this.camera.zoom,this.w,this.h,this.boxes,vehicles,makeRoom);
    for (const v of vehicles) this.vehicle(group,v);
    if (!selected || this.overview) return;
    if (selected.kind==="visit") {
      const badge=this.markers.positionFor(selected);
      if (badge && progress<.75) effects.append(svg("circle",{cx:badge.x,cy:badge.y,r:badge.r+3+21*progress,fill:"none",stroke:"#efd19b","stroke-width":1.5,opacity:.9-progress}));
      return;
    }
    const event=selected.kind==="football" || selected.kind==="concert" || otherGames.includes(selected.kind);
    const arrival=this.recentUnlock, arrived=selected.route && arrival && progress>=arrival.at && progress<arrival.at+.2;
    if (!event && !arrived) return;
    const id=event?selected.place:arrival.id;
    const badge=event?this.markers.positionFor(selected):this.markers.pins.get("city/"+id)?.layout;
    const pos=badge?[badge.x,badge.y]:this.screen(event && selected.point || this.places[id].point);
    if (!pos) return;
    const [x,y]=pos, t=event?progress:(progress-arrival.at)/.2, color=modes[selected.kind].color;
    const wave=svg("g",{opacity:clamp(1-t*.65,0,1)});
    const rim=(badge?.r || 7)+3;
    wave.append(svg("circle",{cx:x,cy:y,r:rim+19*t,stroke:color,fill:"none","stroke-width":1.8,opacity:1-t*.8}));
    if (event) {
      for (let i=0;i<6;i++) {
        const angle=(195+i*30)*Math.PI/180, radius=rim+6+16*t;
        const sx=x+Math.cos(angle)*radius, sy=y+Math.sin(angle)*radius;
        if (selected.kind==="concert" && i%2===0) wave.append(svg("text",{x:sx,y:sy,fill:color,"font-size":13},"♪"));
        else wave.append(svg("path",{d:"M"+sx+","+sy+"l"+Math.cos(angle)*5+","+Math.sin(angle)*5,stroke:i%2?color:"#ffd296","stroke-width":2.3}));
      }
    }
    effects.append(wave);
  }
  vehicle(group,{entry,anchor,f,size,kind,r,x,y}) {
    const [ax,ay]=anchor,dx=x-ax,dy=y-ay,dist=Math.hypot(dx,dy);
    if (dist>r) {
      group.append(svg("line",{x1:ax,y1:ay,x2:x-r*dx/dist,y2:y-r*dy/dist,stroke:"#27454a","stroke-width":1.2}),
        svg("circle",{cx:ax,cy:ay,r:2,fill:modes[kind].color,stroke:"#27454a","stroke-width":1}));
    }
    const g=svg("g",{transform:`translate(${x} ${y})`,"data-vehicle":kind});
    g.append(svg("circle",{r,fill:"#102a32","fill-opacity":.95,stroke:modes[kind].color,"stroke-width":1}));
    const icon=illustration(kind,0,-1,size);
    if (kind==="air") {
      const ahead=this.project(entry.at(clamp(f+.012,0,1))), behind=this.project(entry.at(clamp(f-.012,0,1)));
      icon.setAttribute("transform","rotate("+(Math.atan2(ahead[1]-behind[1],ahead[0]-behind[0])*180/Math.PI+18)+")");
    }
    g.append(icon);group.append(g);
  }
}
