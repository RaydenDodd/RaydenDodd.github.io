import {eventCategory} from "./markers.js";

const effects={
  football:"fireworks", concert:"music-notes", hockey:"goal-light", basketball:"swish",
  baseball:"home-run", rugby:"conversion", motorsport:"checkered-lap", renaissance:"joust",
  fair:"midway-wheel", park:"coaster", aquarium:"school-of-fish", safari:"paw-trail",
  campus:"cap-toss", market:"shopping", tallship:"under-sail", "boat-tour":"river-wake",
  castle:"royal-banner", theater:"curtain-call", festival:"festival-flags",
  "travel-stop":"roadside-stop", attraction:"postmark"
};
const occasions={
  "alexandria-2023":"fireworks", "new-year-dc-2025":"fireworks", "fields-of-fear-2025":"halloween",
  "halloween-2023":"halloween", "halloween-cville-2023":"halloween", "halloween-2024":"halloween",
  "adirondacks-2023":"mountain-sun", "mountain-lake-2023":"mountain-sun", "safari-2023":"paw-trail",
  "dc-fourth":"fireworks", "roanoke-halloween":"halloween", "cox-fields-of-fear":"halloween", "dc-bbq":"cookout",
  "york-graduation":"cap-toss", "jax-may-graduation":"cap-toss", "harrisonburg-may-25":"cap-toss",
  "massanutten-ski-weekend":"mountain-sun",
  "greenville-marine-ball":"ballroom", "show-magic":"magic", "baltimore-sep":"shopping",
  "uetliberg-overlook":"mountain-sun", "clearwater-spring":"beach", "treasure-island-spring":"beach"
};
export function eventEffect(entry) {
  if (!entry?.place || entry.route || entry.basis==="Ticketed" || entry.venueType==="museum") return null;
  if (occasions[entry.id]) return occasions[entry.id];
  if (entry.venue) return effects[eventCategory(entry)];
  return entry.kind==="visit"?"postmark":null;
}

export const featuredEvent=entry=>Boolean(entry?.venue && eventEffect(entry));

// Each drawing is positioned relative to the top of the current landmark in CSS pixels.
// Travel progress controls every pose, including when the visitor pauses or scrubs backwards.
const turn=t=>2*Math.PI*t;
const arc=t=>4*t*(1-t);
const fixed=(x,y)=>()=>[x,y];
const drawing=(symbol,size,pose)=>({symbol,size,pose});
const flutter=(x,y,angle=9)=>t=>[x,y,angle*Math.sin(turn(t))];
const sail=t=>[-17+34*t,-7-Math.sin(turn(t)*2)*1.6,4*Math.sin(turn(t))];
function jumpShot(t) {
  const rimTime=.78;
  if (t<rimTime) {
    const flight=t/rimTime;
    return [-18+31*flight,-4-10*flight-21*arc(flight),230*t];
  }
  const drop=(t-rimTime)/(1-rimTime);
  return [13,-14+15*drop,230*t];
}
const scenes={
  "goal-light":[drawing("hockey-net",28,fixed(10,-11)),drawing("puck",10,t=>[-20+32*Math.min(1,t/.72),-4-3*arc(t)]),
    drawing("lamp",12,t=>[18,-23,0,t<.69?0:Math.sin(Math.PI*(t-.69)/.31)])],
  swish:[drawing("hoop",26,fixed(10,-14)),drawing("basketball",12,jumpShot)],
  "home-run":[drawing("bat",24,t=>[-12,-8,-60+105*Math.min(1,t*3)]),drawing("baseball",12,t=>{
    const hit=Math.max(0,(t-.25)/.75);return [-22+12*Math.min(1,t*4)+34*hit,-9-11*hit-17*arc(hit),240*t];
  })],
  conversion:[drawing("uprights",32,fixed(10,-14)),drawing("rugby-ball",14,t=>[-18+36*t,-6-12*t-19*arc(t),175*t])],
  "checkered-lap":[drawing("speedway",41,fixed(-2,-11)),drawing("racer",12,t=>{
    const a=turn(t);return [-2+15*Math.cos(a),-11+6*Math.sin(a),Math.atan2(6*Math.cos(a),-15*Math.sin(a))*180/Math.PI];
  }),drawing("checker",14,flutter(17,-19))],
  joust:[drawing("lance",24,t=>[-20+19*arc(t),-11,-7+12*arc(t)]),
    drawing("lance",24,t=>[20-19*arc(t),-12,173-12*arc(t)]),drawing("spark",12,t=>[0,-16,35*t,Math.max(0,1-Math.abs(t-.5)*6)])],
  "midway-wheel":[drawing("wheel-stand",28,fixed(0,-11)),drawing("wheel",29,t=>[0,-17,90*t])],
  coaster:[drawing("coaster-rail",42,fixed(0,-13)),drawing("coaster-car",15,t=>{
    const slope=-Math.cos(turn(t));return [-18+36*t,-14-6*Math.sin(turn(t)),slope*32];
  })],
  "school-of-fish":[drawing("bubbles",16,t=>[11+2*Math.sin(turn(t)),-8-15*t]),drawing("fish",19,t=>[-18+31*t,-13+3*Math.sin(turn(t)),5*Math.cos(turn(t))]),
    drawing("fish",13,t=>[-24+31*t,-5+3*Math.sin(turn(t)+1)])],
  "paw-trail":[0,1,2,3].map(i=>drawing("paw",12,t=>[-15+i*10,-5-i*4-(i%2)*3,-22,Math.min(1,Math.max(0,(t-i*.17)*8))])),
  "cap-toss":[drawing("cap",24,t=>[-10+20*t,-7-20*arc(t),-25+65*t])],
  shopping:[drawing("bag",23,t=>[-7,-8-6*Math.abs(Math.sin(turn(t))),-6*Math.sin(turn(t))]),
    drawing("parcel",17,t=>[9,-6-4*Math.abs(Math.cos(turn(t))),8*Math.sin(turn(t))])],
  "under-sail":[drawing("waves",34,fixed(0,-3)),drawing("sailing-ship",29,sail)],
  "river-wake":[drawing("waves",34,t=>[-5+5*t,-3]),drawing("riverboat",27,sail)],
  "royal-banner":[drawing("tower",25,fixed(0,-9)),drawing("pennant",19,flutter(4,-22,12))],
  "curtain-call":[drawing("curtain",31,fixed(0,-13)),drawing("star",13,t=>[0,-9-6*arc(t),22*Math.sin(turn(t))])],
  "festival-flags":[drawing("bunting",36,flutter(0,-18,5)),drawing("ribbon",12,t=>[-13+6*t,-4-14*arc(t),155*t]),
    drawing("ribbon",11,t=>[13-4*t,-6-12*arc(t),-150*t])],
  "roadside-stop":[drawing("pump",23,fixed(0,-11)),drawing("spark",12,t=>[8+6*t,-10-10*t,90*t])],
  ballroom:[drawing("mirror-ball",21,fixed(0,-21)),drawing("spark",12,t=>[-15+5*Math.sin(turn(t)),-10-5*Math.cos(turn(t)),100*t]),
    drawing("spark",10,t=>[14-5*Math.sin(turn(t)),-7+5*Math.cos(turn(t)),-100*t])],
  magic:[drawing("rabbit",18,t=>[0,-9-13*arc(t),5*Math.sin(turn(t))]),drawing("top-hat",23,fixed(0,-7))],
  cookout:[drawing("grill",27,fixed(0,-9)),drawing("steam",15,t=>[-4+2*Math.sin(turn(t)),-18-8*t,0,1-t*.65]),
    drawing("steam",12,t=>[4+2*Math.cos(turn(t)),-19-6*t,0,.55+.35*arc(t)])],
  halloween:[drawing("pumpkin",22,fixed(0,-7)),drawing("bat-flight",19,t=>[-16+32*t,-18-7*arc(t),13*Math.sin(turn(t))])],
  "mountain-sun":[drawing("sun",15,t=>[3+9*t,-12-10*arc(t)]),drawing("ridge",34,fixed(0,-7))],
  beach:[drawing("sun",17,t=>[8+4*t,-17-5*arc(t)]),drawing("waves",32,t=>[-3+6*t,-6+Math.sin(turn(t))])],
  postmark:[drawing("postmark",24,t=>[0,-10-4*arc(t),-10+10*t])]
};

export function drawScene(layer,name,r,t) {
  const actors=scenes[name];
  if (!actors) return;
  if (!layer.childElementCount) {
    layer.setAttribute("stroke","#394e50");
    layer.setAttribute("stroke-width","1.6");
    layer.setAttribute("stroke-linejoin","round");
    layer.setAttribute("stroke-linecap","round");
    for (const {symbol,size} of actors) {
      const use=document.createElementNS("http://www.w3.org/2000/svg","use");
      for (const [key,value] of Object.entries({href:"effects.svg#"+symbol,x:-size/2,y:-size/2,width:size,height:size})) use.setAttribute(key,value);
      layer.append(use);
    }
  }
  const fade=Math.min(1,t*12,(1-t)*9);
  actors.forEach(({pose},i)=>{
    const [x,y,angle=0,opacity=1]=pose(t);
    const use=layer.children[i];
    use.setAttribute("transform",`translate(${x.toFixed(2)} ${(y-r).toFixed(2)}) rotate(${angle.toFixed(1)})`);
    use.setAttribute("opacity",(opacity*fade).toFixed(3));
  });
}
