import {entryDate, showDate} from "./journal.js";
import {placeImage,venueKey} from "./markers.js";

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

export function placeHistory(id,place,records) {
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
  const events=related.filter(e=>e.place===id && e.venue && e.basis!=="Ticketed");
  return {related,periods,events};
}

export class PlaceCard {
  constructor(el,places,records) {
    this.el=el;this.places=places;this.records=records;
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
    const signature=[...ids,active.key || "",pinned].join("/");
    if (this.signature===signature) return;
    this.signature=signature;this.pinned=pinned;this.trigger=trigger;
    const place=this.places[active.id], history=placeHistory(active.id,place,this.records());
    const el=this.el;el.replaceChildren();el.hidden=false;
    el.classList.toggle("is-pinned",pinned);
    el.classList.toggle("place-card-right",!!active.layout && active.layout.x<el.parentElement.clientWidth/2);
    const head=node("div",null,"place-head"), art=miniature(placeImage(place));
    const title=node("div");
    title.append(node("small",[place.state,place.country].filter(Boolean).join(" · ")),node("h3",place.name));
    const close=node("button","×","place-close");close.type="button";close.setAttribute("aria-label","Close place details");
    close.onclick=()=>this.close(true);
    head.append(art,title,close);el.append(head);
    const body=node("div",null,"place-history");
    if (history.periods.length) {
      const counts=new Map();
      for (const period of history.periods) counts.set(period,(counts.get(period)||0)+1);
      body.append(node("strong",history.periods.length+(history.periods.length===1?" visit":" visits")),
        node("p",[...counts].reverse().map(([period,n])=>period+(n>1?" ×"+n:"")).join(" · ")));
    } else {
      const months=[...new Set(history.related.map(e=>showDate(e.month)))];
      body.append(node("strong","Route connection"),node("p",months.join(" · ")));
    }
    if (history.events.length) {
      const list=node("ul");
      const events=[...history.events].reverse();
      if (active.venue) events.sort((a,b)=>Number(venueKey(b)===active.key)-Number(venueKey(a)===active.key));
      for (const event of events) {
        const li=node("li");
        if (active.venue && venueKey(event)===active.key) li.classList.add("selected-venue");
        li.append(node("strong",event.title),node("small",event.venue+" · "+entryDate(event)));
        list.append(li);
      }
      body.append(list);
    }
    if (ids.length>1) {
      const label=node("label","Nearby landmarks"), select=node("select");
      for (const id of ids) select.add(new Option(this.places[id].name,id));
      select.onchange=()=>this.open([{id:select.value},...pins.filter(p=>p.id!==select.value)],true,trigger);
      label.append(select);body.append(label);
    }
    el.append(body);
  }
}
