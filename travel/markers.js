const ns="http://www.w3.org/2000/svg";
function node(tag,attrs={}) {
  const el=document.createElementNS(ns,tag);
  for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
  return el;
}
const use=(href,size)=>node("use",{href,x:-size/2,y:-size,width:size,height:size});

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

// A pin's key and geographic anchor stay fixed for its lifetime. Camera updates only reproject it.
export class AtlasMarkers {
  constructor(parent,places,screen) {
    this.places=places;this.screen=screen;this.pins=new Map();this.hits=[];
    this.cities=node("g",{"data-layer":"cities"});this.venues=node("g",{"data-layer":"venues"});
    this.label=node("g",{"data-layer":"arrival","pointer-events":"none",visibility:"hidden"});
    this.labelBox=node("rect",{height:23,y:-32,rx:5,fill:"#142b32",stroke:"#d8b993","stroke-width":1});
    this.labelText=node("text",{y:-16,"text-anchor":"middle",fill:"#fff1d6","font-size":12,"font-family":"DM Sans, sans-serif","font-weight":650});
    this.label.append(this.labelBox,this.labelText);parent.append(this.cities,this.venues,this.label);
  }
  setRecords(records) {
    const specs=new Map(), unlocked=new Set(records.flatMap(e=>e.visits));
    for (const entry of records) {
      for (const id of new Set([entry.from,entry.to,entry.place,...entry.visits].filter(Boolean))) {
        const key="city/"+id;
        if (specs.has(key)) continue;
        const place=this.places[id], visited=unlocked.has(id);
        specs.set(key,{key,id,point:place.point,visited,href:visited?placeImage(place):null,size:visited?28:6});
      }
      if (!entry.venue || !entry.place || entry.basis==="Ticketed") continue;
      const key="venue/"+entry.place+"/"+entry.venue;
      // A multipurpose venue keeps each type of performance as a distinct pin.
      const type=entry.kind==="concert"?"concert":entry.kind==="football"?"football":entry.venueType || "venue";
      const venueKey=key+"/"+type;
      if (!specs.has(venueKey)) specs.set(venueKey,{key:venueKey,id:entry.place,venue:entry.venue,
        point:entry.point || this.places[entry.place].point,href:venueImage(entry),size:19,visited:true,offset:type==="concert"?-8:8});
    }
    for (const [key,pin] of this.pins) if (!specs.has(key)) {pin.el.remove();this.pins.delete(key);}
    for (const [key,spec] of specs) {
      let pin=this.pins.get(key);
      if (!pin) {
        const el=node("g",{"data-pin":key});
        const dot=node("circle",{stroke:"#254249","stroke-width":1});
        el.append(dot);(spec.venue?this.venues:this.cities).append(el);
        pin={el,dot,art:null};this.pins.set(key,pin);
      }
      if (pin.href!==spec.href) {
        pin.art?.remove();pin.art=spec.href?use(spec.href,spec.size):null;
        if (pin.art) pin.el.append(pin.art);
        pin.dot.setAttribute("r",spec.href?2.6:2.3);
        pin.dot.setAttribute("fill",spec.visited?"#ffd397":"#bfd1c9");
      }
      Object.assign(pin,spec);
    }
  }
  draw(zoom) {
    this.hits=[];
    const cityScale=Math.max(.48,Math.min(1.4,.49+.21*Math.log2(1+zoom)));
    const venueScale=Math.max(.43,Math.min(1.25,.42+.2*Math.log2(1+zoom)));
    for (const pin of this.pins.values()) {
      const p=this.screen(pin.point);
      if (!p) {pin.el.setAttribute("visibility","hidden");continue;}
      pin.el.removeAttribute("visibility");
      pin.el.setAttribute("transform","translate("+p[0].toFixed(2)+" "+p[1].toFixed(2)+")");
      const scale=pin.venue?venueScale:cityScale;
      // City drawings stand on the coordinate. Venue pennants sit east of it, always at the same offset.
      if (pin.art) pin.art.setAttribute("transform",pin.venue?"translate("+pin.offset+" 1) scale("+scale+")":"scale("+scale+")");
      const size=pin.size*scale;
      this.hits.push({pin,x:p[0]+(pin.offset || 0),y:p[1]-(pin.art?size*.48:0),r:Math.max(7,size*.57)});
    }
    this.positionLabel();
  }
  near(x,y) {
    return this.hits.map(hit=>({...hit,d:Math.hypot(x-hit.x,y-hit.y)})).filter(h=>h.d<=h.r+3)
      .sort((a,b)=>a.d-b.d || a.pin.key.localeCompare(b.pin.key)).map(h=>h.pin);
  }
  announce(id,point) {
    if (!id || !this.places[id]) return;
    this.clearLabel();
    const name=this.places[id].name;
    this.labelText.textContent=name;this.anchor=point || this.places[id].point;
    const width=Math.ceil(this.labelText.getComputedTextLength())+18;
    this.labelBox.setAttribute("width",width);this.labelBox.setAttribute("x",-width/2);
    this.positionLabel();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {this.labelTimer=setTimeout(()=>this.clearLabel(),1350);return;}
    this.fade=this.label.animate([{opacity:1,offset:0},{opacity:1,offset:.65},{opacity:0}],{duration:1350,fill:"forwards"});
    this.fade.onfinish=()=>this.clearLabel();
  }
  positionLabel() {
    const p=this.anchor && this.screen(this.anchor);
    this.label.setAttribute("visibility",p?"visible":"hidden");
    if (p) this.label.setAttribute("transform","translate("+p[0].toFixed(2)+" "+(p[1]-15).toFixed(2)+")");
  }
  clearLabel() {
    clearTimeout(this.labelTimer);
    if(this.fade){this.fade.onfinish=null;this.fade.cancel();this.fade=null;}
    this.anchor=null;this.label.setAttribute("visibility","hidden");
  }
}
