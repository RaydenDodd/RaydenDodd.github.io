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

function separateVenue(entry,places) {
  const key=venueKey(entry);
  if (!key) return null;
  const place=places[entry.place],point=entry.point || place.point;
  const sameLandmark=placeImage(place)===venueImage(entry) || place.name===entry.venue;
  return sameLandmark && Math.hypot(point[0]-place.point[0],point[1]-place.point[1])<.0005?null:key;
}

// Every position is chosen from the full journal once. Unlocking a stop or
// driving past one never changes an illustration's offset from its map point.
function mapLayout(entries,places) {
  const venues=new Map(),counts=new Map();
  for (const e of entries) {
    for (const id of e.visits) counts.set(id,(counts.get(id) || 0)+1);
    const key=separateVenue(e,places);
    if (key && !venues.has(key)) venues.set(key,e);
  }
  const offsets=new Map(),byCity=new Map();
  for (const [key,e] of [...venues].sort(([a],[b])=>a.localeCompare(b))) {
    const center=places[e.place].point, point=e.point || center;
    const east=(point[0]-center[0])*Math.cos(center[1]*Math.PI/180),south=center[1]-point[1];
    const siblings=byCity.get(e.place) || [{east:0,south:0,dx:0,dy:0}];
    const bearing=Math.atan2(south,east);
    let best, minimum=Infinity;
    for (const radius of [0,29,50,72]) {
      for (let i=0;i<(radius?12:1);i++) {
        const angle=bearing+i*Math.PI/6,dx=radius*Math.cos(angle),dy=radius*Math.sin(angle);
        let crowding=0;
        for (const p of siblings) {
          const x=east-p.east,y=south-p.south,u=dx-p.dx,v=dy-p.dy;
          // Closest spacing over all local zoom levels, in pixels per degree.
          const scale=clamp(-(x*u+y*v)/(x*x+y*y || 1),45,18000);
          crowding+=Math.max(0,28-Math.hypot(x*scale+u,y*scale+v))**2;
        }
        const cost=crowding*8+radius*.3+1-Math.cos(angle-bearing);
        if (cost<minimum) {minimum=cost;best={east,south,dx,dy};}
      }
    }
    siblings.push(best);byCity.set(e.place,siblings);offsets.set(key,best);
  }
  const rank=id=>(places[id].priority || 0)*10+(counts.get(id) || 0)+(places[id].landmark?3:0);
  const ranked=Object.keys(places).sort((a,b)=>rank(b)-rank(a) || a.localeCompare(b));
  const levels=new Map(),higher=[];
  for (const id of ranked) {
    const [lon,lat]=places[id].point;
    let nearest=Infinity;
    for (const [x,y] of higher) {
      const east=((lon-x+540)%360-180)*Math.cos((lat+y)*Math.PI/360);
      nearest=Math.min(nearest,Math.hypot(east,lat-y));
    }
    levels.set(id,18/Math.max(nearest,.0001));
    higher.push([lon,lat]);
  }
  return {offsets,levels};
}

export class AtlasMarkers {
  constructor(parent,places,screen,entries) {
    this.places=places;this.screen=screen;this.pins=new Map();this.hits=[];
    this.layout=mapLayout(entries,places);
    this.hoverSlot=document.createComment("Landmark paint order");
    this.stems=node("g",{"data-layer":"anchors","aria-hidden":"true"});
    this.cities=node("g",{"data-layer":"cities"});this.venues=node("g",{"data-layer":"venues"});
    this.label=node("g",{"data-layer":"arrival","pointer-events":"none",visibility:"hidden"});
    this.labelBox=node("rect",{height:23,y:-23,rx:5,fill:"#142b32",stroke:"#d8b993","stroke-width":1});
    this.labelText=node("text",{y:-7,"text-anchor":"middle",fill:"#fff1d6","font-size":12,"font-family":"DM Sans, sans-serif","font-weight":650});
    this.label.append(this.labelBox,this.labelText);parent.append(this.stems,this.cities,this.venues,this.label);
  }
  setRecords(records,active) {
    const specs=new Map(),unlocked=new Set(records.flatMap(e=>e.visits));
    for (const entry of records) {
      for (const id of [entry.from,entry.to,entry.place,...entry.visits].filter(Boolean)) {
        const key="city/"+id;
        if (specs.has(key)) continue;
        const place=this.places[id],visited=unlocked.has(id);
        specs.set(key,{key,id,point:place.point,visited,href:visited?placeImage(place):null});
      }
      const key=separateVenue(entry,this.places);
      if (key && !specs.has(key)) specs.set(key,{key,id:entry.place,venue:entry.venue,
        point:entry.point || this.places[entry.place].point,href:venueImage(entry),visited:true});
    }
    for (const [key,pin] of this.pins) if (!specs.has(key)) {
      pin.el.remove();pin.stem?.remove();this.pins.delete(key);
    }
    this.selected=separateVenue(active,this.places) || (active?.place && "city/"+active.place);
    this.activeCity=active?.place;
    for (const [key,spec] of specs) {
      let pin=this.pins.get(key);
      if (!pin) {
        const el=node("g",{"data-pin":key,class:"map-pin"});
        const artwork=node("g",{class:"pin-artwork"});
        const dot=node("circle",{r:2,class:"map-anchor"});
        artwork.append(dot);el.append(artwork);
        const stem=spec.venue?node("path",{class:"venue-stem"}):null;
        if (stem) this.stems.append(stem);
        (spec.venue?this.venues:this.cities).append(el);
        pin={el,artwork,dot,stem};this.pins.set(key,pin);
      }
      if (spec.href!==pin.href) {
        pin.art?.remove();pin.art=spec.href?use(spec.href,spec.venue?25:32):null;
        if (pin.art) pin.artwork.append(pin.art);
      }
      pin.el.classList.toggle("active-pin",key===this.selected);
      Object.assign(pin,spec);
    }
  }
  draw(zoom,width,height,radius) {
    this.width=width;this.hits=[];
    const resolution=radius*Math.PI/180,cityScale=clamp(.55+.12*Math.log2(Math.max(1,zoom)),.55,1.1);
    for (const pin of this.pins.values()) {
      const anchor=this.screen(pin.point),featured=pin.key===this.selected || pin.key===this.focusKey;
      if (!anchor || (pin.venue && resolution<60 && pin.id!==this.activeCity && !featured)) {
        pin.el.setAttribute("visibility","hidden");pin.stem?.setAttribute("visibility","hidden");pin.layout=null;continue;
      }
      const offset=this.layout.offsets.get(pin.key);
      const x=anchor[0]+(offset?.dx || 0),y=anchor[1]+(offset?.dy || 0);
      const showArt=pin.art && (pin.venue || featured || resolution>=this.layout.levels.get(pin.id));
      pin.el.removeAttribute("visibility");pin.el.setAttribute("transform",translate(x,y));
      pin.dot.setAttribute("visibility",showArt?"hidden":"visible");
      if (pin.art) {
        pin.art.setAttribute("visibility",showArt?"visible":"hidden");
        pin.art.setAttribute("transform","scale("+(pin.venue?1:cityScale)+")");
      }
      if (pin.stem) {
        const city=this.screen(this.places[pin.id].point);
        const origin=city && Math.hypot(city[0]-x,city[1]-y)<105?city:anchor;
        pin.stem.setAttribute("d",`M${origin[0]} ${origin[1]} L${anchor[0]} ${anchor[1]} L${x} ${y}`);
        pin.stem.removeAttribute("visibility");
      }
      const r=showArt?(pin.venue?12.5:16*cityScale):2.5;
      pin.layout={x,y,r};this.hits.push({x,y,r,pin});
    }
    this.positionLabel();
  }
  near(x,y) {
    const hits=this.hits.map(h=>({...h,d:Math.hypot(x-h.x,y-h.y)}))
      .filter(h=>h.d<=Math.max(7,h.r+2)).sort((a,b)=>a.d-b.d);
    return hits.map(h=>h.pin);
  }
  highlight(pin) {
    if (pin===this.hovered) return false;
    if (this.hovered) {
      const el=this.hovered.el;
      el.classList.remove("is-hovered");
      if (el.parentNode) this.hoverSlot.replaceWith(el);
      else this.hoverSlot.remove();
    }
    if (pin) {
      // Paint the target above neighboring pins, keeping its original slot for mouseout.
      pin.el.replaceWith(this.hoverSlot);
      this.label.before(pin.el);
      pin.el.classList.add("is-hovered");
    }
    this.hovered=pin;
    return true;
  }
  positionFor(entry) {
    return this.pins.get(venueKey(entry))?.layout || this.pins.get("city/"+entry.place)?.layout;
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
