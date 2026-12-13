// Public albums contain only reviewed prints. Place labels come from their original stop.
export function scrapbookLayout(photos) {
  const count = photos.length;
  const upright = photos.filter(photo => photo.height > photo.width).length;
  if (count === 1) return upright ? "single-portrait" : "single-landscape";
  if (count >= 4) return "mosaic";
  if (!upright) return "landscapes";
  if (upright === count) return "portraits";
  if (count === 2) return "mixed-pair";
  return upright === 1 ? "portrait-lead" : "landscape-lead";
}

export class TripPhotos {
  constructor(catalog, places, pause) {
    this.places = places;
    this.setCatalog(catalog);
    this.pause = pause;
    this.figure = document.getElementById("trip-scrapbook");
    this.prints = document.getElementById("scrapbook-prints");
    this.viewer = document.getElementById("photo-viewer");
    this.fullImage = document.getElementById("viewer-image");
    this.previous = document.getElementById("photo-previous");
    this.next = document.getElementById("photo-next");
    this.scope = document.getElementById("scrapbook-scope");
    this.scope.onclick = () => {
      this.wholeTrip = !this.wholeTrip;
      this.renderScope();
    };
    const close = document.getElementById("photo-close");
    close.onclick = () => this.viewer.close();
    this.viewer.addEventListener("click", event => {
      if (event.target === this.viewer) this.viewer.close();
    });
    this.viewer.addEventListener("close", () => {
      this.fullImage.removeAttribute("src");
      if (this.opener?.isConnected) this.opener.focus({preventScroll:true});
      this.opener = null;
    });
    this.previous.onclick = () => this.step(-1);
    this.next.onclick = () => this.step(1);
    this.viewer.addEventListener("keydown", event => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        this.step(event.key === "ArrowLeft" ? -1 : 1);
      }
    });
  }

  setCatalog(catalog) {
    this.entries = catalog.entries;
    this.segmentAlbums = new Map();
    this.albums = catalog.albums.map(album => ({
      title: album.title,
      photos: album.photos.map(photo => ({...photo, place: ""}))
    }));
    for (const {album, stops} of Object.values(this.entries)) {
      for (const [id, indices] of Object.entries(stops)) {
        for (const index of indices) this.albums[album].photos[index].place ||= this.places[id].name;
      }
    }
    this.trips = this.albums.slice();
    for (const {title, albums} of catalog.collections || []) {
      const collection = {title, photos: albums.flatMap(index => this.albums[index].photos)};
      for (const index of albums) this.trips[index] = collection;
    }
  }

  tripFor(id) {
    const link = this.entries[id];
    return link && this.trips[link.album];
  }

  albumsFor(records, cityId) {
    const choices = new Map();
    const inCity = id => id === cityId || this.places[id]?.mapCity === cityId;
    for (const entry of [...records].reverse()) {
      const link = this.entries[entry.id];
      if (!link) continue;
      if (!cityId) {
        const trip = this.trips[link.album];
        if (!choices.has(trip)) choices.set(trip, {trip, month:entry.month});
        continue;
      }
      const album = this.albums[link.album];
      const indices = Object.entries(link.stops).filter(([id]) => inCity(id)).flatMap(([, list]) => list);
      // A print without a stop can belong to an event album, but an outbound route
      // alone doesn't make its destination photos pictures of the departure city.
      if (inCity(entry.place) && album.photos.every(photo => !photo.place)) {
        indices.push(...album.photos.keys());
      }
      if (!indices.length) continue;
      if (!choices.has(album)) choices.set(album, {month:entry.month, indices:new Set()});
      for (const index of indices) choices.get(album).indices.add(index);
    }
    for (const [album, choice] of choices) {
      if (choice.indices) choice.trip = {title:album.title, photos:album.photos.filter((_, i) => choice.indices.has(i))};
    }
    return [...choices.values()];
  }

  setFrame(frame) {
    const entry = frame?.entry;
    let trip = this.tripFor(frame?.owner || entry?.id);
    if (frame?.between) {
      const [from, to] = frame.between.map(entry => this.tripFor(entry.id));
      trip = from === to ? from : undefined;
    }
    let segment;
    const link = this.entries[entry?.id];
    const indices = link?.prints || link?.stops[entry?.place];
    if (trip && indices?.length && indices.length < trip.photos.length) {
      if (!this.segmentAlbums.has(entry.id)) {
        const album = this.albums[link.album];
        const title = entry.venue || this.places[entry.place]?.name || entry.title;
        this.segmentAlbums.set(entry.id, {title, photos: indices.map(index => album.photos[index])});
      }
      segment = this.segmentAlbums.get(entry.id);
    }
    this.present(trip, segment);
  }

  show(trip) {
    this.present(trip);
  }

  present(trip, segment) {
    if (trip === this.trip && segment === this.segment) return;
    this.trip = trip;
    this.segment = segment;
    this.wholeTrip = false;
    this.renderScope();
  }

  renderScope() {
    this.scope.hidden = !this.segment;
    this.scope.textContent = this.wholeTrip ? "This stop" : "Whole trip";
    const trip = !this.wholeTrip && this.segment ? this.segment : this.trip;
    if (trip === this.active) return;
    if (this.viewer.open) this.viewer.close();
    this.active = trip;
    this.figure.hidden = !trip;
    this.prints.replaceChildren();
    if (!trip) return;
    this.prints.dataset.layout = scrapbookLayout(trip.photos);
    this.prints.style.setProperty("--rows", Math.ceil(trip.photos.length / 2));
    document.getElementById("scrapbook-title").textContent = trip.title;
    document.getElementById("scrapbook-count").textContent = trip.photos.length + (trip.photos.length === 1 ? " photo" : " photos");
    const mixedStops = new Set(trip.photos.map(photo => photo.place)).size > 1;
    for (const [index, photo] of trip.photos.entries()) {
      const slot = document.createElement("div");
      slot.className = "print-slot";
      slot.dataset.shape = photo.height > photo.width ? "portrait" : "landscape";
      const print = document.createElement("button");
      print.type = "button";
      print.className = "scrap-print";
      print.setAttribute("aria-haspopup", "dialog");
      print.setAttribute("aria-label", "Open photo " + (index + 1) + ". " + photo.alt);
      const image = document.createElement("img");
      const sizePrint = (width, height) => {
        image.width = width;
        image.height = height;
        print.style.setProperty("--ratio", String(width / height));
      };
      if (photo.width && photo.height) sizePrint(photo.width, photo.height);
      else {
        print.style.setProperty("--ratio", "1");
        image.addEventListener("load", () => {
          photo.width = image.naturalWidth;
          photo.height = image.naturalHeight;
          sizePrint(photo.width, photo.height);
          slot.dataset.shape = photo.height > photo.width ? "portrait" : "landscape";
          if (this.active === trip) this.prints.dataset.layout = scrapbookLayout(trip.photos);
        }, {once:true});
      }
      image.alt = photo.alt;
      image.decoding = "async";
      image.draggable = false;
      image.src = "photos/" + photo.file;
      print.append(image);
      if (mixedStops && photo.place) {
        const label = document.createElement("span");
        label.className = "print-place";
        label.textContent = photo.place;
        print.append(label);
      }
      print.onclick = () => {
        this.pause();
        this.position = index;
        this.opener = print;
        this.renderViewer();
        this.viewer.showModal();
        document.getElementById("photo-close").focus({preventScroll:true});
      };
      slot.append(print);
      this.prints.append(slot);
    }
  }

  step(by) {
    const total = this.active?.photos.length;
    if (!total || total < 2) return;
    this.position = (this.position + by + total) % total;
    this.renderViewer();
  }

  renderViewer() {
    const {title, photos} = this.active;
    const photo = photos[this.position];
    this.fullImage.src = "photos/" + photo.file;
    this.fullImage.alt = photo.alt;
    document.getElementById("viewer-title").textContent = title;
    document.getElementById("viewer-caption").textContent = photo.alt;
    document.getElementById("viewer-position").textContent = [photo.place, (this.position + 1) + " / " + photos.length].filter(Boolean).join(" · ");
    this.previous.hidden = this.next.hidden = photos.length < 2;
  }
}
