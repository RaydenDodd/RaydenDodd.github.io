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
  ["Northwest Stadium","northwest-stadium"],["Lane Stadium","lane-stadium"],["Scott Stadium","scott-stadium"],
  ["Bank of America Stadium","bank-of-america-stadium"],["SECU Stadium","secu-stadium"],
  ["Beaver Stadium","beaver-stadium"],["Jordan-Hare Stadium","jordan-hare"],
  ["Lincoln Financial Field","lincoln-financial-field"],["Nationals Park","nationals-park"],
  ["M&T Bank Stadium","mt-bank-stadium"]
]);
function stadiumImage(venue) {
  const id=stadiums.get(venue);
  return id && "landmarks.svg#"+id;
}
export function venueImage(entry) {
  if (entry.kind==="concert") return "icons.svg#art-concert";
  const stadium=stadiumImage(entry.venue);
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
  const stadium=key==="football" && events.length && events.every(e=>e.venue===events[0].venue) && stadiumImage(events[0].venue);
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
function baseOffset(index,count,radius,small) {
  const columns=count>6?4:3,row=Math.floor(index/columns),n=Math.min(columns,count-row*columns);
  const gap=2*small+1;
  return [(index%columns-(n-1)/2+(count===1 ? .45 : 0))*gap,radius*.59+small*.5+row*gap];
}
function unfold(city,offset,point,t) {
  const dx=point[0]-city[0],dy=point[1]-city[1];
  // Take a small arc around the skyline when a venue lies north of its base.
  const bend=clamp(-dy/18,0,1)*(offset[0]<0?-1:1)*17*4*t*(1-t);
  return [city[0]+offset[0]*(1-t)+dx*t+bend,city[1]+offset[1]*(1-t)+dy*t];
}
// Salem and Roanoke have separate city histories and share one small patch of the valley.
// Reserve two places in geographic order before the ordinary city collision pass.
function valleyLandmarks(pins,screen,cityRadius,occupied) {
  const cities=["salem","roanoke"].map(id=>pins.get("city/"+id));
  if (!cities.every(city=>city?.art)) return null;
  const points=cities.map(city=>screen(city.point));
  if (points.some(p=>!p)) return null;
  const [west,east]=points,gap=distance(west,east);
  const r=cityRadius*(.70+.30*smooth(3,38,gap));
  const dx=gap?(east[0]-west[0])/gap:1,dy=gap?(east[1]-west[1])/gap:0;
  const pad=Math.max(0,(r*2+4-gap)/2);
  const positions=[[west[0]-dx*pad,west[1]-dy*pad],[east[0]+dx*pad,east[1]+dy*pad]];
  let drop=0;
  for (const other of occupied) for (const p of positions) {
    const room=other.radius+r+3,spacing=distance(p,other.point)/room;
    if (spacing>=1) continue;
    const across=p[0]-other.point[0];
    const clearY=other.point[1]+Math.sqrt(Math.max(0,room*room-across*across))-p[1];
    drop=Math.max(drop,Math.min(30,clearY)*other.strength*(1-smooth(.72,1,spacing)));
  }
  drop*=1-smooth(20,44,gap);
  const pair=new Map();
  cities.forEach((city,i)=>{
    const point=[positions[i][0],positions[i][1]+drop];
    pair.set(city.id,{point,r});
    occupied.push({point,radius:r+4,strength:1,city});
  });
  return pair;
}
function catalog(entries,places) {
  const siteKeys=new Map(),sitesByPoint=new Map(),types=new Map(),visits=new Map();
  for (const e of entries) {
    for (const id of e.visits) visits.set(id,(visits.get(id) || 0)+1);
    const key=venueKey(e);
    if (!key) continue;
    const place=places[e.place],point=e.point || place.point;
    // Some places are the attraction itself. Keep their one illustrated pin.
    if ((placeImage(place)===venueImage(e) || place.name===e.venue) && distance(place.point,point)<.0005) continue;
    const location=e.place+"/"+point.join(",");
    if (!sitesByPoint.has(location)) sitesByPoint.set(location,key);
    siteKeys.set(e.id,sitesByPoint.get(location));
    if (!types.has(e.place)) types.set(e.place,new Set());
    types.get(e.place).add(eventCategory(e));
  }
  const rank=new Map();
  for (const [id,place] of Object.entries(places)) {
    const count=types.get(id)?.size || 0;
    rank.set(id,(place.priority || 0)*25+Math.min(10,visits.get(id) || 0)+8*Math.min(4,count));
  }
  return {siteKeys,rank};
}

export class AtlasMarkers {
  constructor(parent,places,screen,entries) {
    this.places=places;this.screen=screen;this.pins=new Map();this.hits=[];this.groups=[];
    this.catalog=catalog(entries,places);
    this.hoverSlot=document.createComment("Landmark paint order");
    this.cities=node("g",{"data-layer":"cities"});this.categories=node("g",{"data-layer":"categories"});this.venues=node("g",{"data-layer":"venues"});
    this.label=node("g",{"data-layer":"arrival","pointer-events":"none",visibility:"hidden"});
    this.labelBox=node("rect",{height:23,y:-23,rx:5,fill:"#142b32",stroke:"#d8b993","stroke-width":1});
    this.labelText=node("text",{y:-7,"text-anchor":"middle",fill:"#fff1d6","font-size":12,"font-family":"DM Sans, sans-serif","font-weight":650});
    this.label.append(this.labelBox,this.labelText);parent.append(this.cities,this.categories,this.venues,this.label);
  }
  setRecords(records,active) {
    const specs=new Map(),unlocked=new Set(records.flatMap(e=>e.visits));
    const ensure=(key,spec)=>{
      if (!specs.has(key)) specs.set(key,{key,...spec,events:[]});
      return specs.get(key);
    };
    for (const e of records) {
      for (const id of [e.from,e.to,e.place,...e.visits].filter(Boolean)) {
        const place=this.places[id];
        ensure("city/"+id,{id,type:"city",point:place.point,href:unlocked.has(id)?placeImage(place):null});
      }
      const key=this.catalog.siteKeys.get(e.id);
      if (!key) continue;
      const id=e.place,category=eventCategory(e);
      const group=ensure("category/"+id+"/"+category,{id,type:"category",category,sites:new Set(),href:categories[category][2]});
      const point=e.point || this.places[id].point;
      const artwork=stadiumImage(e.venue) || venueImage(e);
      const site=ensure(key,{id,type:"venue",venue:e.venue,point,atCity:distance(point,this.places[id].point)<.00001,types:new Set(),href:artwork});
      group.events.push(e);group.sites.add(key);
      site.events.push(e);site.types.add(category);
      if (e.kind!=="concert") site.href=artwork;
    }
    for (const [key,pin] of this.pins) if (!specs.has(key)) {pin.el.remove();this.pins.delete(key);}
    const groups=new Map();
    this.activeCity=active?.place;
    this.gameCity=active?.kind==="football"?active.place:null;
    this.selected=this.catalog.siteKeys.get(active?.id) || (this.activeCity && "city/"+this.activeCity);
    for (const [key,spec] of specs) {
      if (spec.category==="football") spec.href=categoryInfo("football",spec.events).href;
      let pin=this.pins.get(key);
      if (!pin) {
        const el=node("g",{"data-pin":key,class:"map-pin"}),artwork=node("g",{class:"pin-artwork"});
        const dot=spec.type==="city"?node("circle",{r:2,class:"map-anchor"}):null;
        if (dot) artwork.append(dot);
        el.append(artwork);
        const layer=spec.type==="city"?this.cities:spec.type==="category"?this.categories:this.venues;
        layer.append(el);pin={el,artwork,dot};this.pins.set(key,pin);
      }
      if (spec.href!==pin.href) {
        pin.art?.remove();pin.art=spec.href?use(spec.href,32):null;
        if (pin.art) pin.artwork.append(pin.art);
      }
      Object.assign(pin,spec);
      pin.el.classList.toggle("active-pin",key===this.selected);
      if (!groups.has(pin.id)) groups.set(pin.id,{id:pin.id,categories:[],sites:[]});
      const group=groups.get(pin.id);
      if (pin.type==="city") group.city=pin;
      else if (pin.type==="venue") {
        group.sites.push(pin);
        if (pin.atCity) group.centerSite=pin;
      }
      else group.categories.push(pin);
    }
    this.groups=[...groups.values()];
    for (const group of this.groups) {
      group.categories.sort((a,b)=>categoryOrder.indexOf(a.category)-categoryOrder.indexOf(b.category));
      for (const category of group.categories) category.members=[...category.sites].map(key=>this.pins.get(key));
    }
    this.orderCities();
  }
  focusOn(key) {
    const id=key?.split("/")[1];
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
    const occupied=[],dots=[];
    let valley;
    for (const group of this.groups) group.city.neighbors=[];
    for (const group of this.groups) {
      const city=group.city;
      if (valley===undefined && (city.id==="salem" || city.id==="roanoke")) {
        valley=valleyLandmarks(this.pins,this.screen,cityR,occupied);
      }
      const paired=valley?.get(city.id),center=paired?.point || this.screen(city.point);
      const iconRadius=paired?.r || cityR,footprint=iconRadius+(group.categories.length?9:1);
      let prominence=center && city.art?1:0;
      let dotOpacity=1;
      let host=null,nearest=Infinity;
      // Give the strongest city room first. Hidden neighbors can still be opened from its card.
      if (center && !paired) {
        for (const other of occupied) {
          const d=distance(center,other.point),spacing=d/(footprint+other.radius);
          prominence=Math.min(prominence,1-other.strength*(1-smooth(.42,1.06,spacing)));
          dotOpacity=Math.min(dotOpacity,1-other.strength*(1-smooth(other.radius-1,other.radius+8,d)));
          if (other.strength>.65 && d<nearest) {host=other.city;nearest=d;}
        }
        for (const other of dots) dotOpacity=Math.min(dotOpacity,smooth(4,10,distance(center,other)));
        if (prominence<.35 && host && nearest<footprint*2 && city.art) host.neighbors.push(city);
        if (prominence>.05) occupied.push({point:center,radius:footprint,strength:prominence,city});
        if (prominence<.5 && dotOpacity>.5) dots.push(center);
      }
      if (city.art) city.art.setAttribute("opacity",prominence.toFixed(3));
      city.dot.setAttribute("opacity",((1-prominence)*dotOpacity).toFixed(3));
      const centerSplit=group.centerSite?smooth(110,530,scale):0;
      const cityOpacity=Math.max(prominence,dotOpacity)*(1-smooth(.22,.9,centerSplit));
      this.paint(city,center,2.4+(iconRadius-2.4)*prominence,cityOpacity,cityOpacity>.4);
      if (!group.sites.length) continue;
      const offsets=new Map(group.categories.map((c,i)=>[c.category,baseOffset(i,group.categories.length,iconRadius,small)]));
      for (const site of group.sites) site.projected=paired && site.atCity?center:this.screen(site.point);
      for (const site of group.sites) {
        const point=site.projected;
        // Unfold when there is room in screen pixels for the real venue to stand on its own.
        let gap=point && center?distance(point,center):Infinity;
        if (point) for (const neighbor of group.sites) {
          if (neighbor!==site && neighbor.projected) gap=Math.min(gap,distance(point,neighbor.projected));
        }
        site.split=site.atCity?centerSplit:smooth(26,115,scale)*smooth(9,32,gap);
        const offset=[0,0];
        for (const type of site.types) {
          const v=offsets.get(type);offset[0]+=v[0]/site.types.size;offset[1]+=v[1]/site.types.size;
        }
        site.position=center && point?unfold(center,offset,point,site.split):point;
        site.reveal=smooth(.22,.9,site.split);
        this.paint(site,site.position,small+(12-small)*site.split,site.reveal,site.reveal>=.5);
      }
      for (const category of group.categories) {
        const sites=category.members;
        let reveal=1;
        for (const site of sites) reveal=Math.min(reveal,site.reveal);
        // A single attraction travels as one icon. A multi-venue category stays until its last venue opens.
        const one=sites.length===1 && sites[0].types.size===1;
        const offset=offsets.get(category.category);
        const position=one?sites[0].position:center && [center[0]+offset[0],center[1]+offset[1]];
        const alpha=prominence*(1-reveal);
        const playingHere=category.category==="football" && city.id===this.gameCity;
        const badgeRadius=playingHere?small+4*smooth(25,100,scale):small;
        this.paint(category,position,badgeRadius,alpha,alpha>=.32 && reveal<.5);
      }
    }
    this.positionLabel();
  }
  near(x,y,touch=false) {
    const hits=this.hits.map(h=>({...h,d:Math.hypot(x-h.x,y-h.y)}))
      .filter(h=>h.d<=Math.max(touch?15:6,h.r+(touch?4:2))).sort((a,b)=>a.d-b.d);
    const pins=hits.map(h=>h.pin);
    if (pins[0]?.type==="city") pins.push(...pins[0].neighbors);
    return pins;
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
    const site=this.pins.get(this.catalog.siteKeys.get(entry.id));
    if (site?.layout && site.reveal>=.5) return site.layout;
    return this.pins.get("category/"+entry.place+"/"+eventCategory(entry))?.layout || this.pins.get("city/"+entry.place)?.layout;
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
    const visible=p && p[0]>=0 && p[0]<=this.width && p[1]>=0 && p[1]<=this.height;
    this.label.setAttribute("visibility",visible?"visible":"hidden");
    if (!visible) return;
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
