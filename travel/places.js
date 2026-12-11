import {entryDate, showDate} from "./journal.js";
import {placeImage,venueImage,eventCategory,categoryInfo,categoryOrder} from "./markers.js";

function node(tag, text, className) {
  const el=document.createElement(tag);
  if (text) el.textContent=text;
  if (className) el.className=className;
  return el;
}

export function miniature(href) {
  const ns="http://www.w3.org/2000/svg";
  const svg=document.createElementNS(ns,"svg"), use=document.createElementNS(ns,"use");
  svg.setAttribute("aria-hidden","true");
  use.setAttribute("href",href);svg.append(use);
  return svg;
}

export function placeHistory(id,place,records,places={}) {
  const related=records.filter(e=>e.place===id || e.from===id || e.to===id || e.visits.includes(id));
  const visits=new Map(related.filter(e=>e.visits.includes(id)).map(e=>[e.id,e]));
  const stays=(place.stays || []).filter(s=>s.entries.some(key=>visits.has(key)));
  const periods=stays.map(stay=>{
    const dated=stay.entries.map(key=>visits.get(key)).filter(e=>e && (e.atPlaces?.[id] || (!e.date && e.when.length===10)));
    if (dated.length) {
      const days=dated.flatMap(e=>e.atPlaces?.[id] || [e.when,e.endDay || e.when]).sort();
      return (dated.some(e=>e.approximateDay)?"Around ":"")+showDate(days[0])+(days.at(-1)!==days[0]?" – "+showDate(days.at(-1)):"");
    }
    return showDate(stay.month)+(stay.throughMonth?" – "+showDate(stay.throughMonth):"");
  });
  if (related.some(e=>e.undated && e.place===id)) {
    for (let i=0;i<place.undatedVisits;i++) periods.push("Date unknown");
  }
  const events=records.filter(e=>e.venue && e.basis!=="Ticketed" && (e.place===id || places[e.place]?.mapCity===id));
  return {related,periods,events};
}

function eventList(events,places,cityId,selectEvent,atVenue=false) {
  const list=node("ul");
  for (const event of [...events].reverse()) {
    const li=node("li",null,atVenue?"selected-venue":null);
    const town=event.place!==cityId && places[event.place]?.name;
    const button=node("button",null,"place-event");button.type="button";
    button.append(node("strong",event.title),node("small",[event.venue,town,entryDate(event)].filter(Boolean).join(" · ")));
    button.onclick=()=>selectEvent(event);
    li.append(button);
    list.append(li);
  }
  return list;
}

export class PlaceCard {
  constructor(el,places,records,onSelect) {
    this.el=el;this.places=places;this.records=records;
    this.onSelect=onSelect;
    this.selectEvent=event=>onSelect({id:event.place,type:"event",events:[event]},event.title,venueImage(event));
    this.leave=()=>{if (!this.pinned) this.timer=setTimeout(()=>this.close(),200);};
    el.addEventListener("pointerenter",()=>clearTimeout(this.timer));
    el.addEventListener("pointerleave",()=>this.leave());
    document.addEventListener("keydown",event=>{
      if (event.key==="Escape" && !el.hidden) this.close(true);
    });
  }
  close(restore=false) {
    clearTimeout(this.timer);
    this.pinned=false;this.signature="";this.el.hidden=true;
    if (restore && this.trigger?.isConnected) this.trigger.focus();
  }
  open(pins,pinned=false,trigger=null) {
    if (!pinned && this.pinned) return;
    clearTimeout(this.timer);
    if (!pins.length) {if (pinned) this.close();else this.leave();return;}
    const ids=[...new Set(pins.map(p=>p.id))], active=pins[0];
    const signature=[...ids,active.key || "",active.events?.length,pinned].join("/");
    if (this.signature===signature && !pinned) return;
    this.signature=signature;this.pinned=pinned;this.trigger=trigger;
    const place=this.places[active.id],specific=active.type==="category" || active.type==="venue";
    const el=this.el;el.replaceChildren();el.hidden=false;
    el.classList.toggle("is-pinned",pinned);
    el.classList.toggle("place-card-right",!!active.layout && active.layout.x<el.parentElement.clientWidth/2);
    const category=active.type==="category"?categoryInfo(active.category,active.events):null;
    const count=active.events?.length;
    const venues=new Set(active.events?.map(e=>e.venue));
    const shared=active.type==="venue" && venues.size>1;
    const heading=category?count+" "+category.label.toLowerCase():shared?
      (active.events.every(e=>e.venueType==="museum")?place.name+" museums":venues.size+" venues here"):active.venue || place.name;
    const href=category?.href || active.href || placeImage(place);
    if (pinned) this.onSelect(active,heading,href);
    const head=node("div",null,"place-head"), art=miniature(href);
    const title=node("div");
    const location=[specific?place.name:null,place.state,place.country].filter(Boolean).join(" · ");
    title.append(node("small",location),node("h3",heading));
    if (pinned) {
      const link=node("a","View photos","place-photos");link.href="#trip-scrapbook";
      title.append(link);
    }
    const close=node("button","×","place-close");close.type="button";close.setAttribute("aria-label","Close place details");
    close.hidden=!pinned;
    close.onclick=()=>this.close(true);
    head.append(art,title,close);el.append(head);
    const body=node("div",null,"place-history");
    if (specific) {
      if (!category) body.append(node("strong",count+(count===1?" event here":" events here")));
      body.append(eventList(active.events,this.places,active.id,this.selectEvent,active.type==="venue"));
      if (pinned) {
        const metro=active.type==="venue" && place.mapCity;
        const back=node("button",metro?this.places[metro].name+" area events":"All visits to "+place.name,"city-back");back.type="button";
        back.onclick=()=>{this.open([{id:metro || active.id}],true,trigger);el.querySelector(".place-close").focus({preventScroll:true});};
        body.append(back);
      }
    } else {
      this.cityDetails(body,active,place,pinned,trigger);
    }
    if (pinned && ids.length>1) {
      const label=node("label","Nearby landmarks"), select=node("select");
      for (const id of ids) select.add(new Option(this.places[id].name,id));
      select.onchange=()=>this.open([{id:select.value},...pins.filter(p=>p.id!==select.value)],true,trigger);
      label.append(select);body.append(label);
    }
    el.append(body);body.scrollTop=0;
  }
  cityDetails(body,active,place,pinned,trigger) {
    const history=placeHistory(active.id,place,this.records(),this.places);
    if (history.periods.length) {
      const counts=new Map();
      for (const period of history.periods) counts.set(period,(counts.get(period)||0)+1);
      body.append(node("strong",history.periods.length+(history.periods.length===1?" visit":" visits")),
        node("p",[...counts].reverse().map(([period,n])=>period+(n>1?" ×"+n:"")).join(" · ")));
    } else if (history.related.length) {
      const months=[...new Set(history.related.map(e=>showDate(e.month)))];
      body.append(node("strong","Route connection"),node("p",months.join(" · ")));
    }
    if (!history.events.length) return;
    if (pinned) {
      const byType=new Map();
      for (const event of history.events) {
        const key=eventCategory(event);
        if (!byType.has(key)) byType.set(key,[]);
        byType.get(key).push(event);
      }
      const choices=node("div",null,"city-categories");
      for (const key of categoryOrder.filter(key=>byType.has(key))) {
        const events=byType.get(key);
        const info=categoryInfo(key,events),button=node("button");button.type="button";
        button.append(miniature(info.href),document.createTextNode(events.length+" "+info.label.toLowerCase()));
        button.onclick=()=>{
          this.open([{id:active.id,key:"category/"+active.id+"/"+key,type:"category",category:key,events}],true,trigger);
          this.el.querySelector(".place-close").focus({preventScroll:true});
        };
        choices.append(button);
      }
      body.append(choices);
    }
    body.append(eventList(history.events,this.places,active.id,this.selectEvent));
  }
}
