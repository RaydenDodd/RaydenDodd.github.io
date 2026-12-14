# Away Days

The travel atlas is a static GitHub Pages page. From the repository root, run `python -m http.server` and open `/travel/`. The globe, fonts, map geometry, and journal load from this site.

## Adding a journey

Edit [the public journal](data/journal.json). Add a place once, with a name, country, and public city, station, airport, or port coordinates in longitude–latitude order. Set `state` for a U.S. state and `city: false` for an island or other non-city stop.

Add or reuse a route with a mode (`road`, `rail`, `air`, `sea`, or `coach`), `from` and `to` place keys, and optional `path`, `miles`, and `minutes`. A path is an ordered array of coordinates. A multi-port cruise uses one loop with the ports in sailing order.

Each journey needs a stable entry ID, a public `month` in `YYYY-MM` form, its route key, a short evidence label in `basis`, and the IDs of places actually visited in `visits`. Use `back: true` to reverse a route. Entry-specific miles and minutes override the route defaults. Add a separate entry for each supported traversal. The journal groups repeated routes by transport mode and endpoint pair. Keep entries chronological within a month.

The replay follows those entries in order. Each local connection gives two public endpoint names, a mode, a basis, and an ordered path. A dotted line joins known endpoints where the route is unrecorded. Journey totals and stamps come from the journal. An event’s optional `connections.in` and `connections.out` arrays identify the recorded legs that bracket its outing in a filtered replay.

Use `briefStops` for quick roadside stops and `localGroups` for activities that share a city or regional view. Both refer to journal entry IDs. [Replay links](data/replay-links.json)

Games and concerts use `kind`, `place`, `point` (the public venue), `venue`, `title`, and the public event `date`. Supported game types are football, rugby, baseball, basketball and hockey. Festivals, museums and other stops use `kind: "visit"` and a public month. A confirmed flight with an unknown origin can use `kind: "air"` and the arrival place. It counts as a flight with unknown mileage and time.

Group each place’s stamped entry IDs into distinct outings in its `stays` array. Each stay has a `month`, an optional `throughMonth` and the associated `entries`. A city’s `landmark` is the symbol ID in the local landmark sprite. Hover or tap a drawing, or open the journal’s Places tab, to see visits and events. Airports used only for connections appear as dots.

An outlying place can set `mapCity` to the city that hosts its event icons at overview zoom. Venues open at their own coordinates as you zoom in, and visits count toward their recorded town.

Run `node travel/check.mjs` from the repository root after changing the data.

## Trip photographs

The public atlas contains no personal photos or photo catalog. Keep private builds outside this checkout. Only the private copy of the page opts in with `data-private-scrapbook` on its HTML element. Selecting a print pauses playback and opens the full picture. **Browse journal** returns to the entry list.

In the private build, each photo has a WebP filename, alt text, and its exported pixel width and height. An entry links to an album by index. Its `stops` map identifies where individual pictures were taken. An empty `stops` map lets a route or stop share the trip’s scrapbook. A `collections` item can join albums from the same outing.

For a photo taken at an intermediate stop, set the photo link's `showAt` to a place ID in both `stops` and the drive's `visits`. Playback reveals the scrapbook on arrival. Selecting the drive in the journal opens it immediately.

## Personal dates

The **Open private dates** control under **About the travel records** accepts a local JSON file with `format` set to `away-days-private-dates-v1`. Its `dates` object maps stable entry IDs to travel days in their public month. Optional `ends` records multi-day journeys, `approximate` lists inferred days, and `windows` maps an ID to its earliest and latest plausible day. For multi-port trips, `portDays` can map an entry to ordered `{fraction, day}` pairs that synchronize the on-map date with the route. Optional `atPlaces` gives each visited place its own date range within an entry. The browser reads the file into memory for the current tab. Keep it outside this public repository.

Regional rides in the replay can have their own private dates, including a return the day after an event. In the private file, `accessDays` maps an entry ID to `in` or `out` lists of `{from, to, day}`. Use the endpoint names in the replay links. A date applies only to the matching leg within the entry’s public month or month range.

## Map assets

The Bahamas in `vendor/world.json` use [Natural Earth 1:10m country outlines](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/) simplified to 0.005° and quantized to the World Atlas grid. Keep the island outlines in both the land and country layers so the Baltimore cruise has visible shorelines at all three stops.

The [Natural Earth 1:10m lakes](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-lakes/) layer in `vendor/great-lakes.js` covers the five Great Lakes and Lake St. Clair. It includes island cutouts and uses clockwise outer rings for D3. Draw it after political boundaries and before travel routes. The shared US–Canada border around the lakes in `vendor/world.json` uses [Natural Earth 1:10m boundary lines](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-boundary-lines/).

The globe uses [D3 Geo](https://d3js.org/d3-geo), [TopoJSON Client](https://github.com/topojson/topojson-client), [Natural Earth via World Atlas](https://github.com/topojson/world-atlas), and [U.S. Census boundaries via US Atlas](https://github.com/topojson/us-atlas). The local Geo module bundles the D3 orthographic projection, path, graticule, distance and interpolation functions with TopoJSON feature and mesh conversion. Road estimates use [OSRM](https://project-osrm.org/) and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Font and library notices are in [vendor/LICENSES.txt](vendor/LICENSES.txt).
