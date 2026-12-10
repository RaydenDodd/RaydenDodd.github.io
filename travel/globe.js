import {feature, mesh, geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath} from "./vendor/geo.js";
import {modes} from "./journal.js";

const NS = "http://www.w3.org/2000/svg";
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const home = {lon:-34, lat:17, zoom:1};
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
  constructor(places, world, states, onPick) {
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
    this.overlay.append(this.pinLayer, this.trafficLayer);
    this.project = geoOrthographic().precision(.4);
    this.path = geoPath(this.project, this.ctx);
    this.camera = {...home};
    this.seen = [];
    this.active = null;
    this.overview = true;
    this.progress = 0;
    this.hitList = [];
    this.pointers = new Map();
    this.onPick = onPick;
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.controls();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.layer);
    this.resize();
  }
  resize() {
    const box = this.layer.getBoundingClientRect();
    if (!box.width || !box.height) return;
    this.w = box.width; this.h = box.height;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.earth.width = Math.round(this.w * ratio); this.earth.height = Math.round(this.h * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.overlay.setAttribute("viewBox", "0 0 " + this.w + " " + this.h);
    this.draw();
  }
  setView(seen, active, overview) {
    this.seen = seen; this.active = active; this.overview = overview;
    this.routeList = [...new Set(seen.map(e => e.route).filter(Boolean))];
    this.areas = new Set(seen.flatMap(e=>e.visits).map(id=>this.places[id].area).filter(Boolean));
    this.visitedStates = new Set(seen.flatMap(e=>e.visits).map(id=>this.places[id].state).filter(Boolean));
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
    if (!entry) { this.cameraTo(home, animate); return; }
    if (!entry.route) { const place=this.places[entry.place], [lon,lat] = entry.point || place.point; this.cameraTo({lon,lat,zoom:place.area?4:10},animate); return; }
    const route = entry.route, middle = route.at(.5);
    const radius = Math.max(.014,...route.points.map(pt => geoDistance(pt,middle)));
    const zoom = clamp(.68 / Math.max(.01,Math.sin(Math.min(radius,Math.PI/2))), 1.05, 95);
    this.cameraTo({lon:middle[0],lat:middle[1],zoom},animate);
  }
  fit(entries) {
    const routes=[...new Set(entries.map(e=>e.route).filter(Boolean))];
    const pts=routes.length ? routes.flatMap(r=>[r.at(0),r.at(.25),r.at(.5),r.at(.75),r.at(1)]) :
      entries.filter(e=>e.place).map(e=>e.point || this.places[e.place].point);
    if (!pts.length) {this.cameraTo(home);return;}
    let x=0,y=0,z=0;
    const rad=Math.PI/180;
    for (const [lon,lat] of pts) {const cl=Math.cos(lat*rad);x+=cl*Math.cos(lon*rad);y+=cl*Math.sin(lon*rad);z+=Math.sin(lat*rad);}
    const lon=Math.atan2(y,x)/rad, lat=Math.atan2(z,Math.hypot(x,y))/rad;
    const radius=Math.max(.015,...pts.map(p=>geoDistance([lon,lat],p)));
    this.cameraTo({lon,lat,zoom:clamp(.78/Math.sin(Math.min(radius,Math.PI/2)),1,70)});
  }
  zoomBy(factor) {
    cancelAnimationFrame(this.cameraFrame);
    this.camera.zoom = clamp(this.camera.zoom*factor,.75,130); this.draw();
  }
  rotate(dx,dy) {
    cancelAnimationFrame(this.cameraFrame);
    const scale = 54 / this.r;
    this.camera.lon = (this.camera.lon - dx*scale + 540)%360-180;
    this.camera.lat = clamp(this.camera.lat + dy*scale,-85,85);
    this.draw();
  }
  controls() {
    const el = this.layer;
    const point = event => [event.clientX,event.clientY];
    const gap = () => { const [a,b] = [...this.pointers.values()]; return Math.hypot(a[0]-b[0],a[1]-b[1]); };
    el.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      cancelAnimationFrame(this.cameraFrame);
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId,point(e)); this.down = point(e);
      this.dragged = this.pointers.size > 1;
      if (this.pointers.size === 2) this.pinch = gap();
    });
    el.addEventListener("pointermove", e => {
      const previous = this.pointers.get(e.pointerId);
      if (!previous) return;
      this.pointers.set(e.pointerId,point(e));
      if (this.pointers.size === 2) {
        const next = gap(); if (this.pinch && next) this.zoomBy(next/this.pinch); this.pinch = next; return;
      }
      if (Math.hypot(e.clientX-this.down[0],e.clientY-this.down[1]) > 3) this.dragged = true;
      if (this.dragged) this.rotate(e.clientX-previous[0],e.clientY-previous[1]);
    });
    el.addEventListener("pointerup", e => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      if (this.dragged || this.pointers.size) return;
      const rect = el.getBoundingClientRect(), x = e.clientX-rect.left, y=e.clientY-rect.top;
      const hit = [...this.hitList].reverse().find(p => x >= p.x && x <= p.x+p.w && y >= p.y && y <= p.y+p.h);
      if (hit) this.onPick(hit.id);
    });
    el.addEventListener("pointercancel", e => this.pointers.delete(e.pointerId));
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
    this.r = Math.min(this.w*.385,this.h*.443) * zoom;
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
    this.drawPins(); this.drawTraffic(this.progress, this.clock || 0);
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
  drawPins() {
    const g=this.pinLayer; g.replaceChildren(); this.hitList=[];
    const stops=new Map();
    const add=(id,entry) => {
      if (!id) return;
      const s=stops.get(id) || {id,count:0,visited:false,recorded:false,events:[]};
      s.count++; if (entry.visits.includes(id)) s.visited=true;
      if (entry.place===id) s.recorded=true;
      if (entry.place===id && (entry.kind==="football" || entry.kind==="concert")) s.events.push(entry.kind);
      stops.set(id,s);
    };
    for (const e of this.seen) { for (const id of new Set([e.from,e.to,e.place,...e.visits])) add(id,e); }
    const pins=[];
    for (const stop of stops.values()) {
      const place=this.places[stop.id];
      let pt=place.point;
      if (this.active?.from===stop.id) pt=this.active.at(0);
      else if (this.active?.to===stop.id) pt=this.active.at(1);
      else if (this.active?.place===stop.id && this.active.point) pt=this.active.point;
      const p=this.screen(pt); if (!p) continue;
      const [x,y]=p, active=[this.active?.from,this.active?.to,this.active?.place].includes(stop.id);
      const selectedPlace=this.active?.place===stop.id;
      const kind=(selectedPlace && this.active.kind!=="visit" ? this.active.kind : null) || (place.art || stop.events[0] || "city");
      const color=stop.visited ? "#ffe2a4" : "#b6d4cf";
      g.append(svg("circle",{cx:x,cy:y,r:active?5:3.3,fill:stop.visited?"#f2c68c":"#325558",stroke:"#234345","stroke-width":1.7}));
      if (active && this.camera.zoom>2.3 && this.active?.route) g.append(illustration(kind,x,y-15,37));
      this.hitList.push({id:stop.id,x:x-7,y:y-7,w:14,h:14});
      pins.push({...stop,x,y,kind,color,active,priority:active?10000:stop.count+(place.priority || 0)});
    }
    const used=[], displayed=[];
    const global=this.camera.zoom<2.3;
    const limit=global ? (this.w<440?4:6) : (this.w<440?5:8);
    for (const p of pins.sort((a,b)=>b.priority-a.priority || a.id.localeCompare(b.id))) {
      if (displayed.length>=limit || (!p.visited && !p.recorded && !p.active)) continue;
      if (!p.active && displayed.some(q => Math.hypot(q.x-p.x,q.y-p.y)<(global?17:23))) continue;
      const name=this.places[p.id].name;
      this.ctx.font="600 12px 'DM Sans', sans-serif";
      const width=Math.ceil(this.ctx.measureText(name).width)+36, height=27;
      const pos = this.labelPosition(p,width,height,used,global);
      if (!pos) continue;
      const {x,y}=pos, right=x>p.x;
      const edge=right?x:x+width;
      g.append(svg("path",{d:"M"+p.x+","+p.y+" L"+(right?edge-6:edge+6)+","+(y+height/2)+" H"+edge,
        fill:"none",stroke:"#dcc8a3","stroke-width":1.1,opacity:.85}));
      g.append(svg("rect",{x,y,width,height,rx:5,fill:"#173039","fill-opacity":.95,stroke:"#718d83","stroke-width":.8}));
      g.append(illustration(p.kind,x+15,y+13,25));
      g.append(svg("text",{x:x+30,y:y+17.3,fill:"#f5ecda","font-family":"DM Sans, sans-serif","font-weight":600,"font-size":12},name));
      used.push({x:x-4,y:y-4,w:width+8,h:height+8}); displayed.push(p);
      this.hitList.push({id:p.id,x,y,w:width,h:height});
    }
  }
  labelPosition(p,w,h,used,global) {
    const outward=p.x < this.w/2 ? -1 : 1;
    const offsets=global?[58,35,12]:[20,40,65];
    for (const side of [outward,-outward]) for (const dx of offsets) for (const dy of [-29,12,-58,40,-85,67]) {
      const x=side===1?p.x+dx:p.x-dx-w, y=p.y+dy;
      if (x<5 || x+w>this.w-6 || y<9 || y+h>this.h-23) continue;
      if ((x<110 && y<46) || (x+w>this.w-60 && y<125) || (this.active && x<this.w*.62 && y+h>this.h-72)) continue;
      if (used.some(a=>x<a.x+a.w && x+w>a.x && y<a.y+a.h && y+h>a.y)) continue;
      return {x,y};
    }
    return null;
  }
  drawTraffic(progress, time) {
    this.progress=progress; this.clock=time;
    const group=this.trafficLayer; group.replaceChildren();
    const selected=this.active;
    if (selected?.route) this.vehicle(group,selected,progress,34);
    if (this.overview) {
      // Choose the longest visible route in each mode so vehicles remain legible at globe scale.
      for (const [i,mode] of ["air","sea","rail","road"].entries()) {
        const choices=(this.routeList || []).filter(r=>r.mode===mode).sort((a,b)=>(b.miles||0)-(a.miles||0));
        for (const r of choices) {
          const f=(time/19500+i*.217+.39)%1;
          if (!this.screen(r.at(f))) continue;
          this.vehicle(group,r,f,25); break;
        }
      }
    }
    if (!selected || this.overview) return;
    if (selected.kind==="visit") {
      const place=this.places[selected.place],pos=this.screen(selected.point || place.point);
      if (pos) {
        const [x,y]=pos, size=29+6*Math.sin(Math.PI*progress);
        group.append(illustration(place.art || "city",x,y-13,size));
        if (progress<.75) group.append(svg("circle",{cx:x,cy:y,r:5+26*progress,fill:"none",stroke:"#efd19b","stroke-width":1.4,opacity:.8-progress}));
      }
      return;
    }
    const event=selected.kind==="football" || selected.kind==="concert";
    const arrival=this.recentUnlock, arrived=selected.route && arrival && progress>=arrival.at && progress<arrival.at+.2;
    if (!event && !arrived) return;
    const id=event?selected.place:arrival.id, pos=this.screen(event && selected.point || this.places[id].point);
    if (!pos) return;
    const [x,y]=pos, t=event?progress:(progress-arrival.at)/.2, color=modes[selected.kind].color;
    const wave=svg("g",{opacity:clamp(1-t*.65,0,1)});
    wave.append(svg("circle",{cx:x,cy:y,r:9+21*t,stroke:color,fill:"none","stroke-width":1.8,opacity:1-t*.8}));
    if (event) {
      wave.append(illustration(selected.kind,x,y-14,42));
      for (let i=0;i<6;i++) {
        const angle=(195+i*30)*Math.PI/180, radius=18+24*t;
        const sx=x+Math.cos(angle)*radius, sy=y-12+Math.sin(angle)*radius;
        if (selected.kind==="concert" && i%2===0) wave.append(svg("text",{x:sx,y:sy,fill:color,"font-size":13},"♪"));
        else wave.append(svg("path",{d:"M"+sx+","+sy+"l"+Math.cos(angle)*5+","+Math.sin(angle)*5,stroke:i%2?color:"#ffd296","stroke-width":2.3}));
      }
    }
    group.append(wave);
  }
  vehicle(group,entry,f,size) {
    const position=this.screen(entry.at(f)); if (!position) return;
    const kind=entry.kind || entry.mode;
    const g=svg("g",{transform:"translate("+position[0]+" "+position[1]+")"});
    g.append(svg("circle",{r:size*.43,fill:"#102a32","fill-opacity":.9,stroke:modes[kind].color,"stroke-width":1}));
    const icon=illustration(kind,0,-1,size);
    if (kind==="air") {
      const ahead=this.project(entry.at(clamp(f+.012,0,1))), behind=this.project(entry.at(clamp(f-.012,0,1)));
      icon.setAttribute("transform","rotate("+(Math.atan2(ahead[1]-behind[1],ahead[0]-behind[0])*180/Math.PI+18)+")");
    }
    g.append(icon);group.append(g);
  }
}
