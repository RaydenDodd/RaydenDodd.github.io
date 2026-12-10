import {feature, mesh, geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath} from "./vendor/geo.js";
import {modes,otherGames} from "./journal.js";
import {AtlasMarkers, placeImage, venueImage} from "./markers.js";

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
    this.overlay.append(this.pinLayer, this.trafficLayer);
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
    this.markers.setRecords(seen);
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
    if (!entry.route) { const place=this.places[entry.place], [lon,lat] = entry.point || place.point; this.cameraTo({lon,lat,zoom:10},animate); return; }
    const route = entry.route, middle = route.at(.5);
    const radius = Math.max(.014,...route.points.map(pt => geoDistance(pt,middle)));
    const zoom = clamp(.68 / Math.max(.01,Math.sin(Math.min(radius,Math.PI/2))), 1.05, 95);
    this.cameraTo({lon:middle[0],lat:middle[1],zoom},animate);
  }
  fit(entries) {
    const routes=[...new Set(entries.map(e=>e.route).filter(Boolean))];
    const pts=routes.length ? routes.flatMap(r=>[r.at(0),r.at(.25),r.at(.5),r.at(.75),r.at(1)]) :
      entries.filter(e=>e.place).map(e=>e.point || this.places[e.place].point);
    this.fitPoints(pts);
  }
  fitPoints(pts) {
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
    this.markers.draw(zoom); this.drawTraffic(this.progress, this.clock || 0);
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
        const art=illustration("city",x,y-13,size);
        art.setAttribute("href",selected.venue?venueImage(selected):placeImage(place));group.append(art);
        if (progress<.75) group.append(svg("circle",{cx:x,cy:y,r:5+26*progress,fill:"none",stroke:"#efd19b","stroke-width":1.4,opacity:.8-progress}));
      }
      return;
    }
    const event=selected.kind==="football" || selected.kind==="concert" || otherGames.includes(selected.kind);
    const arrival=this.recentUnlock, arrived=selected.route && arrival && progress>=arrival.at && progress<arrival.at+.2;
    if (!event && !arrived) return;
    const id=event?selected.place:arrival.id, pos=this.screen(event && selected.point || this.places[id].point);
    if (!pos) return;
    const [x,y]=pos, t=event?progress:(progress-arrival.at)/.2, color=modes[selected.kind].color;
    const wave=svg("g",{opacity:clamp(1-t*.65,0,1)});
    wave.append(svg("circle",{cx:x,cy:y,r:9+21*t,stroke:color,fill:"none","stroke-width":1.8,opacity:1-t*.8}));
    if (event) {
      const art=illustration("city",x,y-14,42);art.setAttribute("href",venueImage(selected));wave.append(art);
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
