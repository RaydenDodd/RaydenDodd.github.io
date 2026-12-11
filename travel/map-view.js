// Keep the same globe and player alive when switching in and out of map-only mode.
export function setupFullscreen(map,closeCard) {
  const button=document.getElementById("map-fullscreen"),dialog=document.getElementById("fullscreen-dialog");
  const slot=document.createComment("Inline map");
  map.before(slot);
  let pending=false;
  function sync() {
    const active=document.fullscreenElement===map || dialog.open;
    map.classList.toggle("map-only",active);
    button.setAttribute("aria-pressed",String(active));
    button.title=active?"Exit fullscreen map":"Enter fullscreen map";
    button.setAttribute("aria-label",button.title);
    button.querySelector("use").setAttribute("href","icons.svg#"+(active?"contract":"expand"));
    button.focus({preventScroll:true});
  }
  function restoreInline() {
    if (dialog.open || map.parentNode!==dialog) return;
    slot.after(map);
    sync();
  }
  function closeDialog() {dialog.close();restoreInline();}
  dialog.addEventListener("cancel",event=>{event.preventDefault();closeDialog();});
  dialog.addEventListener("close",restoreInline);
  document.addEventListener("fullscreenchange",sync);
  button.onclick=async()=>{
    if (pending) return;
    pending=true;
    try {
      if (dialog.open) {closeDialog();return;}
      if (document.fullscreenElement===map) {await document.exitFullscreen();return;}
      closeCard();
      if (document.fullscreenEnabled && map.requestFullscreen) {
        try {await map.requestFullscreen();return;}
        catch { /* Some mobile browsers only allow native fullscreen for video. */ }
      }
      dialog.append(map);dialog.showModal();sync();
    } finally {pending=false;}
  };
}
