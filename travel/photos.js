// A stop on a replay can show several trip photographs. Coordinates stay in the private review.
export class TripPhotos {
  constructor(catalog, pause) {
    this.catalog = catalog;
    this.pause = pause;
    this.card = document.getElementById("trip-postcard");
    [this.thumb, this.second] = this.card.querySelectorAll("img");
    this.label = document.getElementById("postcard-label");
    this.count = document.getElementById("postcard-count");
    this.viewer = document.getElementById("photo-viewer");
    this.fullImage = document.getElementById("viewer-image");
    this.previous = document.getElementById("photo-previous");
    this.next = document.getElementById("photo-next");
    this.close = document.getElementById("photo-close");
    this.card.onclick = () => {
      this.pause();
      this.renderViewer();
      this.viewer.showModal();
      this.close.focus({preventScroll:true});
    };
    this.close.onclick = () => this.viewer.close();
    this.viewer.addEventListener("click", event => {
      if (event.target === this.viewer) this.viewer.close();
    });
    this.viewer.addEventListener("close", () => {
      this.fullImage.removeAttribute("src");
      if (!this.card.hidden) this.card.focus({preventScroll:true});
    });
    this.previous.onclick = () => this.step(-1);
    this.next.onclick = () => this.step(1);
    this.viewer.addEventListener("keydown", event => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        this.step(event.key === "ArrowLeft" ? -1 : 1);
      }
    });
    this.reset();
  }

  reset() {
    this.cues = [];
    this.show(null);
  }

  // Set up timing once per frame. Refocus a route selected in the journal on its own photos.
  setEntry(entry, places, inspect = false) {
    this.cues = [];
    const match = this.catalog.entries[entry?.id];
    if (!match) {this.show(null);return;}
    const album = this.catalog.albums[match.album];
    for (const [id, indices] of Object.entries(match.stops)) {
      let at = 0, until = 1;
      if (entry.route) {
        if (id === entry.to && entry.from !== entry.to) at = .92;
        else if (id === entry.from) until = .065;
        else {
          const near = entry.route.fractionNear(places[id].point);
          const center = entry.back ? 1 - near : near;
          at = Math.max(0, center - .022);
          until = Math.min(1, center + .04);
        }
      }
      this.cues.push({album, indices, place:places[id].name, key:match.album + "/" + id + "/" + indices.join(","), at, until});
      if (entry.route && id === entry.to && id === entry.from) {
        this.cues.push({...this.cues.at(-1), at:.96, until:1});
      }
    }
    this.cues.sort((a,b) => a.at - b.at);
    if (inspect) this.show(this.cues.find(cue => cue.at > 0) || this.cues[0]);
  }

  update(progress) {
    const cue = this.cues.findLast(cue => progress >= cue.at && progress <= cue.until);
    return this.show(cue);
  }

  show(cue) {
    if (this.active?.key === cue?.key) {
      if (!cue) this.card.hidden = true;
      return false;
    }
    if (this.viewer.open) this.viewer.close();
    this.active = cue;
    this.position = 0;
    this.card.hidden = !cue;
    if (!cue) {
      this.thumb.removeAttribute("src");
      this.second.removeAttribute("src");
      return false;
    }
    const {album, indices, place} = cue;
    this.thumb.src = "photos/" + album.photos[indices[0]].file;
    this.second.hidden = indices.length < 2;
    if (this.second.hidden) this.second.removeAttribute("src");
    else this.second.src = "photos/" + album.photos[indices[1]].file;
    this.label.textContent = place;
    const number = indices.length;
    this.count.textContent = number + (number === 1 ? " photo" : " photos");
    this.card.setAttribute("aria-label", "Open " + this.count.textContent + " from " + place + ", " + album.title);
    return true;
  }

  step(by) {
    const total = this.active?.indices.length;
    if (!total || total < 2) return;
    this.position = (this.position + by + total) % total;
    this.renderViewer();
  }

  renderViewer() {
    const {album, indices, place} = this.active;
    const photo = album.photos[indices[this.position]];
    this.fullImage.src = "photos/" + photo.file;
    this.fullImage.alt = photo.alt;
    document.getElementById("viewer-title").textContent = album.title;
    document.getElementById("viewer-caption").textContent = photo.alt;
    document.getElementById("viewer-position").textContent = place + " · " + (this.position + 1) + " / " + indices.length;
    this.previous.hidden = this.next.hidden = indices.length < 2;
  }
}
