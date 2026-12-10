const ns="http://www.w3.org/2000/svg";
function node(tag,attrs={}) {
  const el=document.createElementNS(ns,tag);
  for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
  return el;
}
const use=(href,size)=>node("use",{href,x:-size/2,y:-size/2,width:size,height:size});
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi));
const translate=(x,y)=>`translate(${x.toFixed(2)} ${y.toFixed(2)})`;

export function placeImage(place) {
  return place.landmark ? "landmarks.svg#"+place.landmark : "icons.svg#art-"+(place.art || "city");
}
export function venueImage(entry) {
  if (entry.kind==="concert") return "icons.svg#art-concert";
  if (entry.kind==="football") {
    return entry.venue==="Jordan-Hare Stadium" ? "landmarks.svg#jordan-hare" : "icons.svg#art-football";
  }
  if (entry.venueType==="stadium" && /rugby/i.test(entry.title)) return "landmarks.svg#rugby";
  const symbol={stadium:"stadium",arena:"arena",baseball:"baseball",music:"arts",festival:"festival",
    motorsport:"race",aquarium:"aquarium",theater:"theater",museum:"museum",fair:"wheel",market:"market",
    tallship:"sail250",castle:"hanover-md",campus:"campus-cupola","boat-tour":"canal-boat",
    safari:"eudora-safari","travel-stop":"florida-travel-stop"}[entry.venueType];
  return symbol ? "landmarks.svg#"+symbol : "icons.svg#art-city";
}

export function venueKey(entry) {
  if (!entry?.venue || !entry.place || entry.basis==="Ticketed") return null;
  const type=["concert","football"].includes(entry.kind)?entry.kind:entry.venueType || "venue";
  return "venue/"+entry.place+"/"+entry.venue+"/"+type;
}

// Relax circles in screen space. Geography stays on the original anchor while
// each illustrated badge moves only far enough to make room for its neighbors.
function outsideBox(x,y,r,box) {
  return x+r<=box.left || x-r>=box.right || y+r<=box.top || y-r>=box.bottom;
}
function nearestOpen(x,y,r,occupied,width,height,boxes,heading) {
  const pad=r+2;
  const free=(cx,cy)=>cx>=pad && cy>=pad && cx<=width-pad && cy<=height-pad &&
    boxes.every(box=>outsideBox(cx,cy,pad,box)) && occupied.every(b=>{
      const dx=cx-b.x,dy=cy-b.y,gap=pad+b.r;
      return dx*dx+dy*dy>=gap*gap;
    });
  x=clamp(x,pad,width-pad);y=clamp(y,pad,height-pad);
  if (free(x,y)) return [x,y];
  const step=Math.max(3,r*.55), limit=Math.hypot(width,height);
  for (let radius=step;radius<=limit;radius+=step) {
    const samples=Math.ceil(2*Math.PI*radius/step);
    for (let i=0;i<samples;i++) {
      const turn=Math.ceil(i/2)*(i%2?1:-1), angle=heading+turn*2*Math.PI/samples;
      const cx=x+radius*Math.cos(angle),cy=y+radius*Math.sin(angle);
      if (free(cx,cy)) return [cx,cy];
    }
  }
  return null;
}
function separate(bubbles,width,height,boxes) {
  for (let pass=0;pass<55;pass++) {
    let overlap=0;
    for (let i=0;i<bubbles.length;i++) {
      const a=bubbles[i];
      for (let j=i+1;j<bubbles.length;j++) {
        const b=bubbles[j], gap=a.r+b.r+2.8, dx=b.x-a.x, dy=b.y-a.y;
        if (a.fixed && b.fixed) continue;
        if (Math.abs(dx)>=gap || Math.abs(dy)>=gap) continue;
        const distance=Math.hypot(dx,dy);
        if (distance>=gap) continue;
        const shift=gap-distance;
        // Stable directions for venues that have exactly the same coordinate.
        const nx=distance>.0001?dx/distance:b.axis[0], ny=distance>.0001?dy/distance:b.axis[1];
        const moveA=a.fixed?0:b.fixed?shift:shift*.5, moveB=shift-moveA;
        a.x-=nx*moveA; a.y-=ny*moveA; b.x+=nx*moveB; b.y+=ny*moveB;
        overlap=Math.max(overlap,shift);
      }
    }
    for (const b of bubbles) {
      if (b.reserved) continue;
      const pad=b.r+2;
      let x=clamp(b.x,pad,width-pad), y=clamp(b.y,pad,height-pad);
      for (const box of boxes) {
        if (outsideBox(x,y,pad,box)) continue;
        const edges=[[box.left-pad,y],[box.right+pad,y],[x,box.top-pad],[x,box.bottom+pad]];
        let nearest=Infinity,best;
        for (const [cx,cy] of edges) {
          if (cx<pad || cy<pad || cx>width-pad || cy>height-pad) continue;
          const delta=Math.abs(x-cx)+Math.abs(y-cy);
          if (delta<nearest) {nearest=delta;best=[cx,cy];}
        }
        if (best) [x,y]=best;
      }
      overlap=Math.max(overlap,Math.abs(x-b.x),Math.abs(y-b.y));
      b.x=x;b.y=y;
    }
    if (overlap<.12) break;
  }
}

export class AtlasMarkers {
  constructor(parent,places,screen) {
    this.places=places;this.screen=screen;this.pins=new Map();this.hits=[];
    this.leaders=node("g",{"data-layer":"anchors","aria-hidden":"true"});
    this.cities=node("g",{"data-layer":"cities"});this.venues=node("g",{"data-layer":"venues"});
    this.label=node("g",{"data-layer":"arrival","pointer-events":"none",visibility:"hidden"});
    this.labelBox=node("rect",{height:23,y:-23,rx:5,fill:"#142b32",stroke:"#d8b993","stroke-width":1});
    this.labelText=node("text",{y:-7,"text-anchor":"middle",fill:"#fff1d6","font-size":12,"font-family":"DM Sans, sans-serif","font-weight":650});
    this.label.append(this.labelBox,this.labelText);parent.append(this.leaders,this.cities,this.venues,this.label);
  }
  setRecords(records,active) {
    const specs=new Map(), unlocked=new Set(records.flatMap(e=>e.visits));
    for (const entry of records) {
      for (const id of new Set([entry.from,entry.to,entry.place,...entry.visits].filter(Boolean))) {
        const key="city/"+id;
        if (specs.has(key)) continue;
        const place=this.places[id], visited=unlocked.has(id);
        specs.set(key,{key,id,point:place.point,visited,href:visited?placeImage(place):null,size:visited?28:6});
      }
      const key=venueKey(entry);
      if (key && !specs.has(key)) specs.set(key,{key,id:entry.place,venue:entry.venue,
        point:entry.point || this.places[entry.place].point,href:venueImage(entry),size:20,visited:true});
    }
    for (const [key,pin] of this.pins) if (!specs.has(key)) {pin.el.remove();pin.leader.remove();this.pins.delete(key);}
    const selected=venueKey(active) || (active?.place && "city/"+active.place);
    for (const [key,spec] of specs) {
      let pin=this.pins.get(key);
      if (!pin) {
        const el=node("g",{"data-pin":key,class:"map-pin"}), badge=node("circle",{class:"pin-bubble"});
        const leader=node("g",{class:"pin-leader",visibility:"hidden"}), line=node("line");
        leader.append(line,node("circle",{r:1.5}));this.leaders.append(leader);
        el.append(badge);(spec.venue?this.venues:this.cities).append(el);
        let hash=0;for (const c of key) hash=(Math.imul(hash,31)+c.charCodeAt(0))|0;
        const angle=(hash>>>0)*2.39996323;
        pin={el,badge,leader,line,axis:[Math.cos(angle),Math.sin(angle)],art:null};this.pins.set(key,pin);
      }
      if (pin.href!==spec.href) {
        pin.art?.remove();pin.art=spec.href?use(spec.href,spec.size):null;
        if (pin.art) pin.el.append(pin.art);
        pin.layout=null;
      }
      pin.el.classList.toggle("connection-dot",!spec.href);
      pin.el.classList.toggle("active-pin",key===selected);
      Object.assign(pin,spec);
    }
    this.ordered=[...this.pins.values()].sort((a,b)=>a.key.localeCompare(b.key));
  }
  draw(zoom,width,height,boxes,vehicles,makeRoom) {
    const level=Math.log2(Math.max(1,zoom));
    const cityScale=Math.min(1.22,.49+.15*level), venueScale=Math.min(1.2,.52+.14*level);
    const bubbles=[];
    let changed=makeRoom || width!==this.width || height!==this.height || this.layoutKey!==this.focusKey || boxes!==this.boxes;
    this.width=width;this.height=height;this.layoutKey=this.focusKey;this.boxes=boxes;
    for (const pin of this.ordered || []) {
      const p=this.screen(pin.point);
      if (!p) {
        pin.el.setAttribute("visibility","hidden");pin.leader.setAttribute("visibility","hidden");pin.layout=null;
        continue;
      }
      const scale=pin.venue?venueScale:cityScale, r=pin.art?pin.size*scale*.55+1.5:2.6, last=pin.layout;
      if (!last || last.ax!==p[0] || last.ay!==p[1]) changed=true;
      // Carry displacement through camera motion. Free badges return to their coordinates.
      const fixed=pin.key===this.focusKey, retain=last && !fixed ? .73 : 0;
      const x=p[0]+(last?(last.x-last.ax)*retain:0), y=p[1]+(last?(last.y-last.ay)*retain:0);
      bubbles.push({pin,ax:p[0],ay:p[1],x,y,r,scale,fixed,axis:pin.axis});
    }
    const usable=width*height-boxes.reduce((sum,b)=>sum+(b.right-b.left)*(b.bottom-b.top),0);
    const footprint=bubbles.reduce((sum,b)=>sum+Math.PI*(b.r+1.5)**2,0);
    // Keep each landmark visible when a whole region shares a phone-sized view.
    const density=Math.min(1,Math.sqrt(Math.max(1,usable)*.39/(footprint || 1)));
    for (const b of bubbles) {
      b.r*=density;b.scale*=density;
      if (b.pin.layout?.r!==b.r) changed=true;
    }
    if (changed || bubbles.length!==this.hits.length) {
      // Leave the moving vehicle on its route. A little clearance lets it travel
      // between badges before its neighbors need to move again.
      const reserved=vehicles.map(v=>({x:v.x,y:v.y,r:v.r+3,fixed:true,reserved:true,axis:[0,-1]}));
      separate([...bubbles,...reserved],width,height,boxes);
      // A dense cluster at a screen edge can jam during relaxation. Give every
      // remaining badge a checked, nonintersecting spot, closest to its layout.
      const priority=bubbles.filter(b=>b.fixed).concat(bubbles.filter(b=>!b.fixed));
      for (let attempt=0;attempt<5;attempt++) {
        const occupied=[...reserved];
        let packed=true;
        for (const b of priority) {
          const spot=nearestOpen(b.x,b.y,b.r,occupied,width,height,boxes,Math.atan2(b.ay-b.y,b.ax-b.x));
          if (!spot) {packed=false;break;}
          [b.x,b.y]=spot;occupied.push(b);
        }
        if (packed || attempt===4) break;
        for (const b of priority) {b.r*=.84;b.scale*=.84;}
      }
      for (const b of bubbles) {
        const {pin,x,y,r}=b, dx=x-b.ax, dy=y-b.ay, distance=Math.hypot(dx,dy);
        pin.layout=b;pin.el.removeAttribute("visibility");
        pin.el.setAttribute("transform",translate(x,y));pin.badge.setAttribute("r",r);
        if (pin.art) pin.art.setAttribute("transform","scale("+b.scale+")");
        if (distance>r+3) {
          const edge=(distance-r-1)/distance;
          pin.leader.setAttribute("transform",translate(b.ax,b.ay));pin.leader.removeAttribute("visibility");
          pin.line.setAttribute("x2",dx*edge);pin.line.setAttribute("y2",dy*edge);
        } else pin.leader.setAttribute("visibility","hidden");
      }
      this.hits=bubbles;
    }
    this.positionLabel();
  }
  near(x,y) {
    const hits=this.hits.map(hit=>({...hit,d:Math.hypot(x-hit.x,y-hit.y)})).filter(h=>h.d<=Math.max(8,h.r+2))
      .sort((a,b)=>a.d-b.d || a.pin.key.localeCompare(b.pin.key));
    const direct=hits.find(h=>h.d<=h.r);
    return direct?[direct.pin]:hits.map(h=>h.pin);
  }
  positionFor(entry) {
    return this.pins.get(venueKey(entry))?.layout || this.pins.get("city/"+entry.place)?.layout;
  }
  vehiclePosition(anchor,r,otherVehicles,last,width,height,boxes) {
    const [ax,ay]=anchor,heading=last?Math.atan2(last.y-ay,last.x-ax):-Math.PI/2;
    const [x,y]=nearestOpen(ax,ay,r,otherVehicles,width,height,boxes,heading) || anchor;
    return {x,y,r};
  }
  announce(id,point) {
    if (!id || !this.places[id]) return;
    this.clearLabel();
    const name=this.places[id].name;
    this.labelText.textContent=name;this.anchorId=id;this.anchor=point || this.places[id].point;
    const width=Math.ceil(this.labelText.getComputedTextLength())+18;
    this.labelWidth=width;
    this.labelBox.setAttribute("width",width);this.labelBox.setAttribute("x",-width/2);
    this.positionLabel();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {this.labelTimer=setTimeout(()=>this.clearLabel(),1350);return;}
    this.fade=this.label.animate([{opacity:1,offset:0},{opacity:1,offset:.65},{opacity:0}],{duration:1350,fill:"forwards"});
    this.fade.onfinish=()=>this.clearLabel();
  }
  positionLabel() {
    const badge=this.anchor && this.pins.get("city/"+this.anchorId)?.layout;
    const p=badge?[badge.x,badge.y]:this.anchor && this.screen(this.anchor);
    this.label.setAttribute("visibility",p?"visible":"hidden");
    if (!p) return;
    const gap=(badge?.r || 3)+4, half=this.labelWidth/2+2;
    const y=p[1]-gap>=24?p[1]-gap:p[1]+gap+23;
    this.label.setAttribute("transform",translate(clamp(p[0],half,this.width-half),y));
  }
  clearLabel() {
    clearTimeout(this.labelTimer);
    if(this.fade){this.fade.onfinish=null;this.fade.cancel();this.fade=null;}
    this.anchor=null;this.label.setAttribute("visibility","hidden");
  }
}
