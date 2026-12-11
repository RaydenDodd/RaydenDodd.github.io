const list = document.getElementById("journal-list");
const loading = document.getElementById("atlas-loading");
const errorMessage = document.getElementById("atlas-load-error");
const showLoadError = () => {
  document.getElementById("map-date").textContent = "Atlas unavailable";
  loading.hidden = true;
  list.replaceChildren(errorMessage);
  errorMessage.hidden = false;
  list.removeAttribute("aria-busy");
  document.getElementById("status").textContent = errorMessage.textContent;
};

import("./atlas.js").then(({start}) => start()).then(() => {
  list.removeAttribute("aria-busy");
  document.getElementById("globe-preview").hidden = true;
}).catch(error => {
  showLoadError();
  console.error(error);
});
