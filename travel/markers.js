import {geoDistance} from "./vendor/geo.js";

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
const stadiums=new Map([
  ["Navy–Marine Corps Memorial Stadium","navy-marine-corps-stadium"],
  ["Northwest Stadium","northwest-stadium"],["Lane Stadium","lane-stadium"],["Scott Stadium","scott-stadium"],
  ["Bank of America Stadium","bank-of-america-stadium"],["SECU Stadium","secu-stadium"],
  ["Beaver Stadium","beaver-stadium"],["Jordan-Hare Stadium","jordan-hare"],
  ["Lincoln Financial Field","lincoln-financial-field"],["Nationals Park","nationals-park"],
  ["M&T Bank Stadium","mt-bank-stadium"],["Capital One Arena","capital-one-arena"],
  ["Richmond Raceway","richmond-raceway"],["MetLife Stadium","metlife-stadium"]
]);
function stadiumImage(entry) {
  const id=entry.venue==="Capital One Arena" && entry.kind==="basketball"?"capital-one-arena-court":stadiums.get(entry.venue);
  return id && "landmarks.svg#"+id;
}
export function venueImage(entry) {
  if (entry.kind==="concert") return "icons.svg#art-concert";
  const stadium=stadiumImage(entry);
  if (stadium) return stadium;
  if (entry.kind==="football") return "landmarks.svg#stadium";
  if (entry.venueType==="stadium" && /rugby/i.test(entry.title)) return "landmarks.svg#rugby";
  const symbol={stadium:"stadium",arena:"arena",baseball:"baseball",music:"arts",festival:"festival",
    motorsport:"race",aquarium:"aquarium",theater:"theater",museum:"museum",fair:"wheel",market:"market",
    tallship:"sail250",castle:"hanover-md",campus:"campus-cupola","boat-tour":"canal-boat",
    safari:"eudora-safari","travel-stop":"florida-travel-stop"}[entry.venueType];
  return symbol ? "landmarks.svg#"+symbol : "icons.svg#art-city";
}

// This order is also the reading order of the little icons along a city's base.
const categories={
  football:["Football game","Football games","landmarks.svg#stadium"],
  baseball:["Baseball game","Baseball games","icons.svg#badge-baseball"],
  hockey:["Hockey game","Hockey games","icons.svg#badge-hockey"],
  basketball:["Basketball game","Basketball games","icons.svg#badge-basketball"],
  rugby:["Rugby match","Rugby matches","landmarks.svg#rugby"],
  motorsport:["Race","Races","landmarks.svg#race"],
  renaissance:["Renaissance fair","Renaissance fairs","icons.svg#badge-faire"],
  festival:["Festival","Festivals","landmarks.svg#festival"],
  park:["Theme park visit","Theme park visits","landmarks.svg#wheel"],
  fair:["Fair visit","Fair visits","landmarks.svg#wheel"],
  museum:["Museum visit","Museum visits","landmarks.svg#museum"],
  aquarium:["Aquarium visit","Aquarium visits","landmarks.svg#aquarium"],
  safari:["Wildlife park visit","Wildlife park visits","landmarks.svg#eudora-safari"],
  campus:["Campus visit","Campus visits","landmarks.svg#campus-cupola"],
  market:["Market or shopping visit","Market and shopping visits","landmarks.svg#market"],
  tallship:["Tall ship visit","Tall ship visits","landmarks.svg#sail250"],
  "boat-tour":["Boat tour","Boat tours","landmarks.svg#canal-boat"],
  castle:["Castle visit","Castle visits","landmarks.svg#hanover-md"],
  theater:["Theater event","Theater events","landmarks.svg#theater"],
  "travel-stop":["Roadside stop","Roadside stops","landmarks.svg#florida-travel-stop"],
  concert:["Music event","Music events","icons.svg#badge-music"],
  attraction:["Attraction visit","Attraction visits","icons.svg#art-city"]
};
export const categoryOrder=Object.keys(categories);
const sports=new Set(["football","baseball","hockey","basketball","rugby","motorsport"]);
export function eventCategory(e) {
  if (e.kind==="concert" || e.venueType==="music") return "concert";
  if (e.kind!=="visit" && categories[e.kind]) return e.kind;
  if (/renaissance|ren faire/i.test(e.title+" "+e.venue)) return "renaissance";
  if (/busch gardens|theme park/i.test(e.venue)) return "park";
  return categories[e.venueType]?e.venueType:"attraction";
}
export function categoryInfo(key,events) {
  const [singular,plural,href]=categories[key];
  const concerts=key==="concert" && events.every(e=>e.kind==="concert");
  const stadium=sports.has(key) && events.length && events.every(e=>e.venue===events[0].venue) && stadiumImage(events[0]);
  return {label:concerts?(events.length===1?"Concert":"Concerts"):(events.length===1?singular:plural),href:stadium || href};
}
export function venueKey(e) {
  if (!e?.venue || !e.place || e.basis==="Ticketed") return null;
  return "venue/"+e.place+"/"+e.venue+"/"+(e.point || []).join(",");
}
const smooth=(lo,hi,value)=>{
  const t=clamp((value-lo)/(hi-lo),0,1);
  return t*t*(3-2*t);
};
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function baseOffset(index,count,radius,small,detail) {
  const columns=clamp(Math.ceil(count/2),3,5),row=Math.floor(index/columns),n=Math.min(columns,count-row*columns);
  const gap=2*small+.4;
  const y=radius*.72+small*.5+detail*(radius*.28+small*.5)+row*gap;
  return [(index%columns-(n-1)/2+(count===1 ? .45 : 0))*gap,y];
}
function unfold(city,offset,point,t) {
  return [0,1].map(i=>(city[i]+offset[i])*(1-t)+point[i]*t);
}

// At street scale several illustrations can occupy the same few pixels.
// Solve in local east/south coordinates, keeping cities fixed. Using the full
// set of unlocked pins makes the result independent of the viewport edges.
const stepsPerOctave=6;
function venuePairs(groups) {
  const cities=groups.filter(g=>g.city.art).map(g=>g.city);
  const sites=groups.flatMap(g=>g.sites).sort((a,b)=>a.key.localeCompare(b.key));
  const pairs=[],anchors=[...cities];
  for (const a of sites) {
    for (const b of anchors) {
      const dy=b.point[1]-a.point[1];
      if (Math.abs(dy)>2) continue;
      const dx=(a.point[0]-b.point[0])*Math.cos(a.point[1]*Math.PI/180);
      if (Math.abs(dx)>2) continue;
      // Radii are 17px for a city and 12px for a venue. Leave a 2px gutter.
      pairs.push({dx,dy,a,b,gap:b.type==="city"?31:26});
    }
    anchors.push(a);
  }
  return {sites,pairs};
}
function venueOffsets({sites,pairs},scale,previous) {
  // Start close to the next finer layout so neighbors keep their order.
  const shifts=new Map(sites.map(site=>[site,previous?previous.get(site).map(x=>x*.87):[0,0]]));
  const nearby=[];
  for (const {dx,dy,a,b,gap} of pairs) {
    if (Math.abs(dy*scale)>180 || Math.abs(dx*scale)>180) continue;
    nearby.push({dx:dx*scale,dy:dy*scale,shift:shifts.get(a),other:shifts.get(b),gap});
  }
  for (let pass=0;pass<40;pass++) {
    let moved=false;
    for (const {dx,dy,shift,other,gap} of nearby) {
      const x=dx+shift[0]-(other?.[0] || 0),y=dy+shift[1]-(other?.[1] || 0);
      if (x*x+y*y>=(gap-.05)**2) continue;
      const length=Math.hypot(x,y),push=(gap-length)/(other?2:1);
      // Venues recorded at the city center have no compass bearing.
      const mx=push*(length?x/length:.8),my=push*(length?y/length:-.6);
      shift[0]+=mx;shift[1]+=my;
      if (other) {other[0]-=mx;other[1]-=my;}
      moved=true;
    }
    if (!moved) break;
  }
  return shifts;
}
function catalog(entries,places) {
  const siteKeys=new Map(),sitesByPoint=new Map(),types=new Map(),visits=new Map();
  for (const e of entries) {
    for (const id of e.visits) {
      const city=places[id].mapCity || id;
      visits.set(city,(visits.get(city) || 0)+1);
    }
    const key=venueKey(e);
    if (!key) continue;
    const place=places[e.place],point=e.point || place.point;
    // Some places are the attraction itself. Keep their one illustrated pin.
    if (!place.mapCity && (placeImage(place)===venueImage(e) || place.name===e.venue) && distance(place.point,point)<.0005) continue;
    const location=e.place+"/"+point.join(",");
    if (!sitesByPoint.has(location)) sitesByPoint.set(location,key);
    siteKeys.set(e.id,sitesByPoint.get(location));
    const city=place.mapCity || e.place;
    if (!types.has(city)) types.set(city,new Set());
    types.get(city).add(eventCategory(e));
  }
  const rank=new Map();
  for (const [id,place] of Object.entries(places)) {
    const count=types.get(id)?.size || 0;
    rank.set(id,(place.priority || 0)*25+Math.min(10,visits.get(id) || 0)+8*Math.min(4,count));
  }
  // A town's footprint depends on geography and zoom, never on which neighbor unlocked last.
  const spacing=new Map();
  for (const [id,place] of Object.entries(places)) {
    let nearest=Infinity;
    for (const other of visits.keys()) {
      if (other===id || (places[other].priority || 0)<(place.priority || 0)) continue;
      nearest=Math.min(nearest,geoDistance(place.point,places[other].point));
    }
    spacing.set(id,nearest);
  }
  return {siteKeys,rank,spacing};
}

export class AtlasMarkers {
  constructor(parent,places,screen,entries,localRoom) {
    this.places=places;this.screen=screen;this.localRoom=localRoom;this.pins=new Map();this.hits=[];this.groups=[];
    this.catalog=catalog(entries,places);
    this.hoverSlot=document.createComment("Landmark paint order");
    this.cities=node("g",{"data-layer":"cities"});this.hubs=node("g",{"data-layer":"major-cities"});
    this.categories=node("g",{"data-layer":"categories"});this.venues=node("g",{"data-layer":"venues"});
    this.label=node("g",{"data-layer":"arrival","pointer-events":"none",visibility:"hidden"});
    this.labelBox=node("rect",{height:23,y:-23,rx:5,fill:"#142b32",stroke:"#d8b993","stroke-width":1});
    this.labelText=node("text",{y:-7,"text-anchor":"middle",fill:"#fff1d6","font-size":12,"font-family":"DM Sans, sans-serif","font-weight":650});
    this.label.append(this.labelBox,this.labelText);parent.append(this.cities,this.categories,this.venues,this.hubs,this.label);
  }
  setRecords(records,active,featured=false) {
    const specs=new Map(),unlocked=new Set(records.flatMap(e=>e.visits));
    const ensure=(key,spec)=>{
      if (!specs.has(key)) specs.set(key,{key,...spec,events:[]});
      return specs.get(key);
    };
    for (const e of records) {
      for (const id of [e.from,e.to,e.place,...e.visits].filter(Boolean)) {
        const cityId=this.places[id].mapCity || id,city=this.places[cityId];
        const pin=ensure("city/"+cityId,{id:cityId,type:"city",point:city.point,href:null});
        if (unlocked.has(id)) pin.href=placeImage(city);
      }
      const key=this.catalog.siteKeys.get(e.id);
      if (!key) continue;
      const id=e.place,cityId=this.places[id].mapCity || id,category=eventCategory(e);
      const group=ensure("category/"+cityId+"/"+category,{id:cityId,type:"category",category,sites:new Set(),href:categories[category][2]});
      const point=e.point || this.places[id].point;
      const artwork=stadiumImage(e) || venueImage(e);
      const site=ensure(key,{id,cityId,type:"venue",venue:e.venue,point,atCity:distance(point,this.places[cityId].point)<.00001,types:new Set(),href:artwork,venueBadge:false});
      group.events.push(e);group.sites.add(key);
      site.events.push(e);site.types.add(category);
      if (e.kind!=="concert") site.href=artwork;
      if (e.id===active?.id) site.activeHref=artwork;
    }
    for (const [key,pin] of this.pins) if (!specs.has(key)) {pin.el.remove();this.pins.delete(key);}
    const groups=new Map();
    this.activeEntry=active;
    this.activeCity=this.places[active?.place]?.mapCity || active?.place;
    this.selected=this.catalog.siteKeys.get(active?.id) || (this.activeCity && "city/"+this.activeCity);
    const activeBadge=featured && "category/"+this.activeCity+"/"+eventCategory(active);
    for (const [key,spec] of specs) {
      if (sports.has(spec.category)) spec.href=categoryInfo(spec.category,spec.events).href;
      if (spec.activeHref) spec.href=spec.activeHref;
      let pin=this.pins.get(key);
      if (!pin) {
        const el=node("g",{"data-pin":key,class:"map-pin"}),artwork=node("g",{class:"pin-artwork"});
        const dot=spec.type==="city"?node("circle",{r:2,class:"map-anchor"}):null;
        if (dot) artwork.append(dot);
        el.append(artwork);
        const layer=spec.type==="city"?(this.places[spec.id].priority?this.hubs:this.cities):spec.type==="category"?this.categories:this.venues;
        layer.append(el);pin={el,artwork,dot};this.pins.set(key,pin);
      }
      if (spec.href!==pin.href) {
        pin.art?.remove();pin.art=spec.href?use(spec.href,32):null;
        if (pin.art) pin.artwork.append(pin.art);
      }
      Object.assign(pin,spec);
      pin.el.classList.toggle("active-pin",key===this.selected);
      pin.el.classList.toggle("event-focus",featured && (key===this.selected || key===activeBadge));
      const cityId=pin.cityId || pin.id;
      if (!groups.has(cityId)) groups.set(cityId,{id:cityId,categories:[],sites:[]});
      const group=groups.get(cityId);
      if (pin.type==="city") group.city=pin;
      else if (pin.type==="venue") {
        group.sites.push(pin);
        if (pin.atCity) group.centerSite=pin;
      }
      else group.categories.push(pin);
    }
    this.groups=[...groups.values()];
    this.offsets=new Map();
    this.neighbors=null;
    for (const group of this.groups) {
      group.categories.sort((a,b)=>categoryOrder.indexOf(a.category)-categoryOrder.indexOf(b.category));
      for (const category of group.categories) {
        category.members=[...category.sites].map(key=>this.pins.get(key));
        const site=category.members[0];
        // A single outlying venue occupies its city's category slot and travels to its own coordinates.
        category.venueBadge=category.members.length===1 && site.types.size===1 && site.id!==group.id;
        if (category.venueBadge) site.venueBadge=true;
      }
    }
    this.orderCities();
  }
  focusOn(key) {
    const place=key?.split("/")[1],id=this.places[place]?.mapCity || place;
    if (this.focusCity===id) return;
    this.focusCity=id;this.orderCities();
  }
  orderCities() {
    const selected=this.activeCity || this.focusCity;
    const score=g=>this.catalog.rank.get(g.id)+(g.id===selected?500:0);
    this.groups.sort((a,b)=>score(b)-score(a) || a.id.localeCompare(b.id));
  }
  paint(pin,point,r,opacity,interactive=true) {
    if (!point || opacity<.015 || point[0]<-r || point[0]>this.width+r || point[1]<-r || point[1]>this.height+r) {
      if (pin.el.getAttribute("display")!=="none") pin.el.setAttribute("display","none");
      pin.layout=null;return;
    }
    const [x,y]=point;
    pin.el.removeAttribute("display");pin.el.setAttribute("transform",translate(x,y));
    pin.el.setAttribute("opacity",opacity.toFixed(3));
    if (pin.art) pin.art.setAttribute("transform","scale("+(r/16).toFixed(3)+")");
    pin.layout={x,y,r};
    if (interactive) this.hits.push({x,y,r,pin});
  }
  draw(zoom,width,height,radius) {
    this.width=width;this.height=height;this.hits=[];
    const scale=radius*Math.PI/180,cityR=clamp(10.5+1.3*Math.log2(zoom+1),11,17),small=clamp(5.8+.45*Math.log2(zoom+1),6.2,9);
    const categoryCenters=[];
    // Blend neighboring zoom levels so a crowded block never rearranges in
    // a single frame. Only the artwork moves, never the recorded coordinates.
    const detail=smooth(95,300,scale);
    const level=Math.log2(scale)*stepsPerOctave,lo=Math.floor(level);
    if (detail && (!this.offsets.has(lo) || !this.offsets.has(lo+1))) {
      this.neighbors ||= venuePairs(this.groups);
      // At 2^17 pixels per degree even venues a block apart have room.
      for (let i=Math.max(17*stepsPerOctave,lo+1);i>=lo;i--) {
        if (!this.offsets.has(i)) this.offsets.set(i,venueOffsets(this.neighbors,2**(i/stepsPerOctave),this.offsets.get(i+1)));
      }
    }
    const displaced=site=>{
      const p=site.projected;
      if (!detail || !p) return p;
      const a=this.offsets.get(lo).get(site),b=this.offsets.get(lo+1).get(site);
      return p.map((v,i)=>v+detail*(a[i]+(b[i]-a[i])*(level-lo)));
    };
    const hubs=this.groups.filter(g=>g.city.art && this.places[g.id].priority).map(g=>({id:g.id,point:this.screen(g.city.point)})).filter(h=>h.point);
    const clearOfSkyline=(point,ownCity)=>{
      let alpha=1;
      if (point) for (const hub of hubs) {
        if (hub.id===ownCity) continue;
        alpha=Math.min(alpha,smooth(cityR*.7,cityR+small,distance(hub.point,point)));
      }
      return alpha;
    };
    for (const group of this.groups) {
      const city=group.city,center=this.screen(city.point);
      const iconRadius=clamp(this.catalog.spacing.get(city.id)*radius*.45,6.5,cityR);
      city.dot.setAttribute("opacity",city.art?"0":"1");
      this.paint(city,center,city.art?iconRadius:2.4,1);
      const centerSplit=group.centerSite?smooth(110,530,scale):0;
      if (!group.sites.length) continue;
      // In a dense metro, tuck secondary event badges away until there is room. Every city stays on its anchor.
      let badgeOpacity=1;
      if (center) {
        for (const other of categoryCenters) badgeOpacity=Math.min(badgeOpacity,smooth(4,32,distance(center,other)));
        if (badgeOpacity>.4) categoryCenters.push(center);
      }
      const offsets=new Map(group.categories.map((c,i)=>[c.category,baseOffset(i,group.categories.length,iconRadius,small,detail)]));
      // At globe scale the city itself opens its events. Show separate badges only
      // when their illustrated footprint fits inside the local geographic area.
      const footprint=Math.max(...Array.from(offsets.values(),v=>Math.hypot(...v)+small+4));
      const fit=center?Math.min(1,this.localRoom(city.point)/footprint):0;
      const localOpacity=smooth(.35,.9,fit);
      for (const offset of offsets.values()) {offset[0]*=fit;offset[1]*=fit;}
      for (const site of group.sites) site.projected=this.screen(site.point);
      for (const site of group.sites) {
        const point=site.projected;
        if (site.venueBadge && site.venue==="Northwest Stadium" && center && point) {
          // Give the stadium its own space on the east side of DC at regional
          // zoom, then settle onto its recorded position as the city opens up.
          const gap=distance(point,center);
          const room=this.localRoom(city.point)*1.5;
          const footprint=iconRadius+small*.52;
          const separation=gap>=footprint?gap:Math.min(room,footprint);
          const bearing=gap?[(point[0]-center[0])/gap,(point[1]-center[1])/gap]:[1,0];
          site.position=displaced(site).map((v,i)=>v+bearing[i]*(separation-gap));
          site.split=smooth(8,footprint,gap);
          site.reveal=smooth(8,19,room);
          const opacity=site.reveal*clearOfSkyline(site.position,city.id);
          this.paint(site,site.position,small+(12-small)*site.split,opacity,opacity>=.32);
          continue;
        }
        // Unfold when there is room in screen pixels for the real venue to stand on its own.
        let gap=point && center?distance(point,center):Infinity;
        if (point) for (const neighbor of group.sites) {
          if (neighbor!==site && neighbor.projected) gap=Math.min(gap,distance(point,neighbor.projected));
        }
        site.split=site.atCity?centerSplit:Math.max(smooth(26,115,scale)*smooth(9,32,gap),smooth(160,500,scale));
        const offset=[0,0];
        for (const type of site.types) {
          const v=offsets.get(type);offset[0]+=v[0]/site.types.size;offset[1]+=v[1]/site.types.size;
        }
        const target=displaced(site);
        const open=site.split+detail*(smooth(0,.55,site.split)-site.split);
        site.position=center && point?unfold(center,offset,target,open):target;
        site.reveal=smooth(.22,.9,site.split);
        const startRadius=fit*small;
        const siteRadius=startRadius+(12-startRadius)*site.split;
        const clear=Math.max(detail,clearOfSkyline(site.position));
        const alpha=clear*(site.venueBadge?Math.max(site.reveal,localOpacity):site.reveal);
        this.paint(site,site.position,siteRadius,alpha,alpha>=.32 && (site.venueBadge || site.reveal>=.5));
      }
      for (const category of group.categories) {
        if (category.venueBadge) {this.paint(category,null,0,0);continue;}
        const sites=category.members;
        let reveal=1;
        for (const site of sites) reveal=Math.min(reveal,site.reveal);
        // Keep a crowded badge at the base as its venue fades in, so the
        // badge never has to travel across the skyline to get there.
        const one=sites.length===1 && sites[0].types.size===1;
        const offset=offsets.get(category.category);
        const position=one && center && sites[0].position?unfold(center,offset,sites[0].position,1-detail):
          center && [center[0]+offset[0],center[1]+offset[1]];
        const alpha=localOpacity*badgeOpacity*clearOfSkyline(position)*(1-reveal);
        this.paint(category,position,fit*small,alpha,alpha>=.32 && reveal<.5);
      }
    }
    this.positionLabel();
  }
  near(x,y,touch=false) {
    const order={venue:0,category:1,city:2};
    const hits=this.hits.map(h=>({...h,d:Math.hypot(x-h.x,y-h.y)}))
      .filter(h=>h.d<=Math.max(touch?15:6,h.r+(touch?4:2))).sort((a,b)=>a.d-b.d || order[a.pin.type]-order[b.pin.type]);
    const front=hits.findIndex(h=>h.pin.type==="city" && h.pin.art && this.places[h.pin.id].priority && h.d<h.r*.65);
    if (front>0) hits.unshift(...hits.splice(front,1));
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
      (pin.type==="city"?this.label:this.hubs).before(pin.el);
      pin.el.classList.add("is-hovered");
    }
    this.hovered=pin;
    return true;
  }
  positionFor(entry) {
    const site=this.pins.get(this.catalog.siteKeys.get(entry.id));
    if (site?.layout && (site.venueBadge || site.reveal>=.5)) return site.layout;
    const cityId=this.places[entry.place]?.mapCity || entry.place;
    return this.pins.get("category/"+cityId+"/"+eventCategory(entry))?.layout || this.pins.get("city/"+cityId)?.layout;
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
    const here=this.activeEntry?.place===this.anchorId;
    const badge=this.anchor && (here && this.places[this.anchorId].mapCity?
      this.positionFor(this.activeEntry):this.pins.get("city/"+this.anchorId)?.layout);
    const p=badge?[badge.x,badge.y]:this.anchor && this.screen(this.anchor);
    const visible=p && p[0]>=0 && p[0]<=this.width && p[1]>=0 && p[1]<=this.height;
    this.label.setAttribute("visibility",visible?"visible":"hidden");
    if (!visible) return;
    const gap=(badge?.r || 3)+4, half=this.labelWidth/2+2;
    const below=p[1]+gap+23+(here?18:0);
    const preferBelow=(here && below<=this.height) || p[1]-gap<24;
    const y=preferBelow?Math.min(below,this.height-1):p[1]-gap;
    this.label.setAttribute("transform",translate(clamp(p[0],half,this.width-half),y));
  }
  clearLabel() {
    clearTimeout(this.labelTimer);
    if(this.fade){this.fade.onfinish=null;this.fade.cancel();this.fade=null;}
    this.anchor=null;this.label.setAttribute("visibility","hidden");
  }
}
