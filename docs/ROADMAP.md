# Upari: where to go

Upari began as a story of eleven chapters about the planet at this moment; today it is six
stories and a free exploration, published at https://upari.earth. This is the plan it grew by: a
small living atlas of the Earth: more stories, a complete free exploration, the data of
humanity next to the physical ones. The same eye everywhere: few words, real light, no
invented data, every image with its source.

The phases are in working order. Each one is published on its own, after checks with
screenshots, build and frame time.

## 1. Up there, the journey

The chapter becomes a sequence in three movements.

1. **From afar.** The whole Earth with the real terminator; the complete orbit drawn as a
   thread of light, the station as a running dot, in real time.
2. **The journey.** The camera follows the station along its orbit, still high: you can see
   where it is going (day, night, the next sunrise).
3. **Close up.** The camera comes down to a few hundred metres and stops: the NASA model of
   the ISS, in its real attitude, with the Earth below.
   - Discreet telemetry: altitude, speed, which country or sea it is over, whether it is day
     or night on board, minutes to the next sunrise or sunset, the orbit of the day.
   - Caption: "This is what the crew sees from the window right now".
   - At night the station is lit by the real Moon and the glow of the cities.
4. **In exploration too.** A "Reach the Station" item in the panel, and the model always
   appears when you get close.

## 2. People: the atlas, redone

The data of the previous version come back, with the new graphics. They stay verified
snapshots (World Bank WDI CC BY 4.0, UN IGME, UNHCR CC BY 4.0, Natural Earth public domain).

- **Indicators:** population, birth rate, death rate, natural balance, life expectancy,
  under-5 mortality, access to electricity, employment and unemployment (with their
  warning: modelled estimates, no rankings), share of renewables in the EU.
- **Rendering:** countries become light on the surface, not a flat mosaic: a country
  identity map on the GPU, the values per year in a texture, colours flowing from one year to
  the next (colours are interpolated, never the measurements). Borders as thin, glowing
  threads, the country under the cursor lighting up.
- **Population as dust of light:** one dot for every million people, scattered inside each
  country; over the years the dust thickens.
- **Migration:** asylum applications from Syria, Ukraine and Afghanistan as particle trails
  from the origin to the country where they were filed, thickness proportional to the
  numbers. Schematic trails, not itineraries: we say so.
- **Time:** a 1960–2025 year slider with play; gaps stay gaps.
- **Reading:** on hover, name, value and year; on click, a country card with the curve
  since 1960.

## 3. More stories

The current story becomes the first of a series. On opening, you choose which one to see.

- **The planet, right now.** The first eleven chapters (eighteen today).
- **People.** Eight billion; Fewer births; Longer lives; The children; Electric light;
  Fleeing; Work; The balance.
- **Your place.** After a search: the place right now, with solar time, sunrise and sunset,
  wind, rain and sea around it, and the next visible pass of the ISS computed locally with
  SGP4.
- **A day on Earth.** Twenty-four hours in a minute: terminator, clouds, city lights coming
  on, the station going round sixteen times.
- **The Earth shakes** (new data, below). Earthquakes of the last seven days.

## 4. Complete free exploration

- **Layer panel.** The sky (clouds, night, atmosphere, stars); The air (wind); The sea
  (currents, temperature, anomaly, plankton, ice); Water (rain); Fire; Lights; The Station;
  People (every indicator).
- **Controls:** real or studio light, automatic rotation, time (forwards and backwards over
  24 hours, the Sun moves), year for the statistical data, rain frame.
- **Shareable links:** position, layer and year in the address.
- **Postcard:** save the view as an image with title, date and sources.

## 5. New data, all open

- Earthquakes of the last 7 days (USGS, public domain).
- Active tropical cyclones (NOAA NHC / JTWC).
- Smoke and dust: aerosol optical depth (NASA GIBS).
- Snow and vegetation (NASA GIBS, MODIS).
- Long series: CO₂ at Mauna Loa, Arctic ice, global temperature anomaly.

## 6. Platform

- Tablet and phone: touch, compact panels, adaptive quality.
- Accessibility: reduced motion, full keyboard, alternative texts.
- English next to Italian.
- [x] Its own domain, upari.earth (published by the workflow over FTPS).
- Automated tests of the data transformations.

## Status

Done and published on 26 October 2026:

- **Up there, the journey**: the whole Earth with the orbit as a thread of light, the chase,
  the descent to the ISS, live telemetry, the caption "This is what the crew sees right now".
- **People**: the atlas engine (countries as light, population dust, asylum trails) and a
  story of seven chapters.
- **Choice of story** on opening and in the top bar; at the end of a story, "Continue".
- **Explore**: every layer, year, time, real light, clouds, rotation, "Reach the Station",
  shareable links.
- **The Earth shakes**: USGS earthquakes of the last seven days, refreshed every morning, a
  new chapter of the first story and a layer in Explore.

Done and published on 26 October 2026, evening:

- **Nature**, the third story: green breath (monthly NDVI), lost forests (2001–2024, year by
  year), air (monthly MERRA-2 aerosols), coral reefs (Coral Reef Watch). Layers in Explore
  too.
- **Animated layers**: sea temperature, anomaly, plankton and ice are series of twelve
  months up to today, with the month's clock.
- **Audio**: four characters of the same music (calm, grave, curious, open) crossfading; an
  ambience for each chapter; quieter effects.
- **Graphics**: clouds with relief, sharp city lights, a bluer ocean, a crisper sun glint;
  a line on the night side fixed.

Done on 27 October 2026 (report "Nuove fonti e proposte per Upari"):

- **The sky, right now**, the fourth story: this morning's Sun (SDO), the aurora of the next
  half hour with Kp (NOAA SWPC, requested live), every active satellite moved on the GPU
  (CelesTrak), the next launches, fireballs since 1988, the asteroids of the next 60 days,
  the Voyagers at one light day (JPL).
- **The planet**: "The thermometer" (every day since 1940, Climate Pulse), "The storms"
  (IBTrACS cyclones with their tracks), erupting volcanoes inside "The Earth shakes",
  icebergs inside "Ice".
- **Nature**: "The breath of carbon" (Keeling curve), "Snow", "The air of cities" (NO₂),
  "The shield" (ozone), "The wounded sea" (SkyTruth oil slicks, CC BY-SA).
- **People**: "Cities grow" (GHSL 1975–2030), "The lanes" (ships 2015–2021).
- **Explore**: all the new layers, the "Sky" group, a note on how to read each layer with
  its source. **Happening now** on the title, with high thresholds. The date of the frame
  sits above the planet.

Done on 27 October 2026, evening: "The sky, right now" revised after the user's notes:

- **The Sun** as a 3D body, at the right size against the Earth (not the right distance):
  from afar with the Earth as a measure, then close up; the face towards us is the morning's
  SDO HMI image.
- **The aurora** as curtains of light above the oval forecast by NOAA OVATION: oxygen green
  below, red above, the pink hem of nitrogen; from above and then from the side.
- **Departures**: yesterday's launches climbing from their pads, labelled with their
  destination, then the last year of launches (335) pad by pad.
- **Passing by**: the asteroid's real path around the Earth and the Moon's orbit (JPL
  Horizons), labelled; no more background satellites.
- **One light day**: Voyager 1 marked among the stars in its real direction; the sunlight
  now sets behind the Earth as a disc (before, clipped by depth, it looked square).

Done on 14 December 2026, published as 1.6.0 (fifth round, "People in scenes"):

- **People**: the seven chapters that were only countries coloured by a number (fewer births,
  longer lives, children, the balance, electric light, the footprint, far from home) are now
  scenes: countries rise as solids with heights linear in the value, the camera visits the
  places the data names, each stop has its sentence and its labels.
- **The balance** is a live pulse: a warm flash for each birth and a cold light for each death,
  drawn at random at the true 2024 pace where each country's people live, with a running count.
- **Electric light** shows people as dots, lit with power and dim without, 2000 to 2024.
- **Tests**: 17 unit tests (pulse, astronomy, atlas) run before every build in the workflow.
- New texts in zh, ja, ko, ar, hi, ru await native review.

## Plan from the report, with its status

Licences: by the user's decision (27 October) Upari is a free project; non-commercial and
share-alike licences are used with the required credits, paid data are not, and nothing
that needs an account or a key the user has not given.

### Now
- [x] A "how to read" note and the source for every layer in Explore (from the chapter text).
- [x] Data-kind labels (measured, model, forecast, reanalysis, estimate, official
  statistics, inventory, computed, with projections): next to the title of every chapter
  and in the Explore note.
- [x] The planet today: temperature (Climate Pulse), CO₂ (NOAA GML), NSIDC v4 sea ice
  (downloaded every day into `public/climate/seaice.json`).
- [x] OMPS ozone. [x] TROPOMI NO₂. [x] TROPOMI SO₂ (in Explore, with the volcanoes).
  [ ] OMPS Aerosol Index (MERRA-2 is already there).
- [x] Monthly VIIRS NDSI snow. [x] Cloud-free IMS (northern hemisphere only): layer "Snow
  and ice, yesterday".
- [x] IBTrACS ACTIVE cyclones. [x] Forecast tracks in every basin (GDACS, CC BY 4.0 stated on
  every resource).
- [x] Shipping lanes (World Bank/IMF). [x] Aurora and Kp.

### Next
- [x] The sky, right now. [x] Launches. [x] Icebergs. [x] Cities 1975–2030. [x] Happening now.
- [x] Sea level (CoastWatch ERDDAP, 12 months). [x] Waves (WaveWatch III via PacIOOS, last
  24 hours). [ ] Floods, freeze and thaw (MODIS Flood, SMAP): unreadable at global scale,
  they need close views.
- [x] NSIDC v4 ice inside "Ice" (today against the 1981–2010 mean of the same day).
- [x] Your place, first part: a searched place shows solar time, sunrise and sunset, wind
  and sea around it. [x] The year-of-birth part: an optional field in the search panel
  (device only); the place then says what changed in its country and on the planet since.
- [x] `?kiosk` mode (the stories in a loop, cursor hidden) and `?embed` (a quiet frame
  with the link to the site).
- [x] The sea turning acidic (OceanSODA-ETHZ v2025 on NCEI, public access with a citation
  but no explicit licence): chapter "The sea turning acidic", published on the user's
  decision (28 October) while the authors are asked to keep or remove it, letter in
  `docs/outreach/oceansoda.md`. WRI dead zones: the dataset is no longer online.
- [x] Biodiversity intactness (Impact Observatory and Vizzuality via Planetary Computer,
  CC BY 4.0, 2017 and 2020 at 0.05°): chapter "How much nature is left". [x] Mangroves
  1996–2020 (Global Mangrove Watch v3.0, CC BY 4.0 checked on Zenodo): chapter "The
  mangroves".
- [x] Born abroad (UN DESA via WDI, every five years, the data show their year).
  [x] Refugees by country of origin (UNHCR, per thousand inhabitants): chapter "Far from
  home". [x] Asylum flows from every origin (UNHCR, the thirty largest routes of each year,
  coloured by region of departure): chapter "The routes of asylum" and a layer in Explore.
- [x] CO₂ per person 1970–2024 (EDGAR via WDI, not IEA-EDGAR): chapter "The footprint".
  [x] Dams over time (Global Dam Watch v1.0, CC BY 4.0): chapter "The dams", lit in the
  order of their construction year, and a layer in Explore.
- [x] Before/after slider in Explore (atlas and series). [x] Year of birth in "The
  thermometer".
- [x] "For the classroom" page (from "Why Upari").
- [ ] A fallback for the orbital elements: SatNOGS relays Space-Track data, whose
  redistribution is unclear; for now the last good file of the day stays.

### To evaluate
- [x] SkyTruth Cerulean oil slicks (CC BY-SA, credits and a note on the derived images).
- [x] Smithsonian GVP volcanoes ("non commercial" terms, accepted for a free project).
- [ ] MCD64A1 burned area: needs a free Earthdata account as a workflow secret.
- [ ] Fishing and dark vessels (Global Fishing Watch): needs a personal token.
- [ ] WDPA protected areas: no downloads, written permission for commercial uses (letter in
  `docs/outreach/wdpa.md`).
- [ ] GBIF / OBIS (mixed licences, sampling bias). [ ] Climate TRACE (beta API).
- [ ] Ember, Global Energy Monitor: key or form. [ ] CAMS, Copernicus Marine: account.
- [ ] HYDE 3.5 (licence to be confirmed, letter in `docs/outreach/hyde.md`).
  [x] Night lights 1992–2024 (Li, Zhou et al., CC BY 4.0): chapter "The world lights up".
- [x] UCDP GED 26.1 conflicts (CC BY 4.0): chapter "The wars", 2025 deaths per cell and a
  1989–2025 chart.
- [ ] Plastic as a slow story (only models or samples, licences to be checked).
- [x] Lightning: chapter "Lightning", the last half hour of the two GOES (GLM) over the
  twenty-year LIS/OTD map.
- [x] Marine heatwaves (Hobday on OISST, the 1991–2020 climate computed once and saved):
  chapter "Marine heatwaves". [x] ODIAC 2024 fossil CO₂ (CC BY 4.0, summed to 0.05° once):
  chapter "Where it burns".
- [x] Multi-scattering in the atmosphere: dropped (28 October). A cheap isotropic term with a
  wider twilight shadow was tried and compared frame by frame: from orbit the difference is a
  faint haze that cannot be told apart from the single-scattering image, and a real LUT version
  (Hillaire 2020) would cost a precompute pass for the same small gain.
- [ ] Letters to providers (OceanSODA, WDPA, OpenSky, Blitzortung, HYDE, TeleGeography):
  drafts in `docs/outreach/`, to be signed and sent.
- [x] Spacing and leading tokens (`--lead-*`, `--space-*` in `src/styles.css`), measured on the
  glyph boxes by `tools/qa/gaps.js` and `tools/qa/spacing.sh` in 12 languages at 1600×1000,
  1280×800 and on a phone; the home title no longer touches its tagline.
- [x] The Earth pointed out as a miniature globe (day texture, sunlight, city lights at night,
  thin stroke, soft shadow) beside the Sun, in "Passing by" and in the charts; the old ring
  sprite painted an opaque black square over the Sun.
- [x] Voyager panel redrawn as an illustration: larger, near-opaque, the Sun named, each probe
  in its colour with a legend of today's distances, one label per planet met, placed without
  collisions; the Earth far behind it.
- [x] Aurora rebuilt as five folding curtains standing 95–300 km on the OVATION oval, with
  physical colours along the height and a limb shot.
- [x] A credit line always on screen for every chapter, layer and country card: each holder
  of the data linked in a new tab, with its licence (`src/story/holders.ts`).

### Excluded
ACLED, Ookla, WHO GHO, NHM BII (NC-SA, replaced by the CC BY one), SOS data taken directly
from the catalogue. OpenSky, Blitzortung and TeleGeography stay out unless their letters
get a yes.

Done on 5 December 2026 (version 1.3.0, published that evening):

- **Three ways to draw the Earth**: real, relief (hypsometric colours, heights exaggerated
  45 times, the sea floor laid bare) and lines (coasts, contours, graticule). Explore has a
  switch for them on every layer; under the cursor, the height of the ground or the depth
  of the sea floor.
- **The planet**: "The shape", the Earth without water with the boundaries of the plates
  (PB2002), which also appear under the earthquakes.
- **The machine**, the fifth story: power plants by fuel (WRI), air routes that draw
  themselves (OpenFlights, 2014), who is online (ITU), who knocks (a day of scans seen by
  DShield, on the globe in lines), wealth (GDP per person, each country raised as a prism by
  its number), prices (inflation) and poverty (World Bank WDI). In Explore: the same layers,
  mobile subscriptions, and "countries raised" for every statistic.
- **The sky**: "The debris", the fragments of four breakups still in orbit (CelesTrak, daily
  in the workflow; a local copy is only for testing).
- Legends with classes (fuels, kinds of boundary, breakups) next to the continuous ones.

Second round, the same evening (published in 1.4.0):

- Raised countries drawn as volumes: walls lit from the side and coloured by their height, a
  notch at every tenth of the scale, shade on the sea and on lower neighbours, a finer mesh on
  large screens, names and numbers on the tallest ones. Prices and poverty are raised too.
- Scenes inside a chapter: a beat can say its own line, put its own labels on the globe and
  keep the replays running (`say`, `badges`, `keep`); spots can be lit one band at a time
  (`spotBand`). Power plants are told one fuel at a time; air routes gain the hubs, the
  airports with a single route, the longest flight and the passengers per year (ICAO, through
  the World Bank); the attacks chapter gains the ports tried most and CISA's count of flaws
  used in real attacks.
- A correction: DShield's list of sources is its summary of the last thirty days, sorted by
  the number of sensors reached, not "the most insistent addresses of the day before" as the
  first texts said. Texts, script and notices now say so.
- Names under discussion with the maintainer: the story "The machine" (tried: "The threads of
  the world") and the chapter "Who knocks" (tried: "Under attack").
- abuse.ch exports (malware hosts, botnet servers) need a personal Auth-Key since 21 October
  2026: the maintainer's to ask for, if wanted.

Third round, 6 December 2026 (published in 1.4.0), after the maintainer's review of the
live site ("every view must move people, or it has no reason to be"):

- Raised countries are real solids now (`src/engine/blocks.ts`): flat walls, real shadows on
  the sea and on lower neighbours, heights read on the GPU from the atlas. The jagged walls of
  the vertex-lifted globe are gone.
- The story split in two, as proposed on 5 December: "The threads of the world" (power plants,
  air routes, sea lanes, cables, attacks, the invisible war) and "The haves and the have-nots"
  (wealth, prices, poverty).
- Wealth on a doubling scale with the world's average as a line of light; prices as what cost
  100 in 2019, compounded from inflation (towers for Lebanon, Sudan, Argentina, Zimbabwe);
  poverty as people of light, the poor lit warm among everyone else.
- Online rebuilt around the submarine cables (TeleGeography, CC BY-NC-SA 3.0): they appear
  year by year with pulses running along them; the longest, the Red Sea passage, and who is
  still offline.
- The sea lanes: ship traffic through Malacca, Bab el-Mandeb, Suez, Hormuz, Gibraltar and
  Panama. IMF PortWatch's daily transits were left out: their licence could not be verified.
- The invisible war: 431 cyber incidents between rival states, 2000–2020 (DCID 2.0, CC0), as
  arcs from the state that started each to the state hit; Stuxnet, Shamoon, the Ukrainian
  grid, NotPetya. Other sources checked and refused for their licence: CFR Cyber Operations
  Tracker, CSIS, ransomware.live; Cloudflare Radar needs a token; EuRepoC's latest release is
  on Zenodo, unreachable from the maintainer's Mac.
- Migrations, in "Nature": a year in the lives of 390 tagged animals of six species (Arctic
  terns, Hudsonian and bar-tailed godwits, humpback whales, green turtles, southern elephant
  seals), all setting off together, the head of each line where the animal is on that day.
  Sources: OBIS-SEAMAP (CC BY-NC), Movebank Data Repository (CC0, CC BY), IMOS (CC BY).
  Not found with a licence that could be verified: shark tracks, long caribou migrations;
  Dryad and USGS ScienceBase refused automated downloads.

Fourth round, 7 December 2026 (published as 1.5.0):

- The goods, in "The threads of the world": the seventy richest routes of six everyday goods
  (coffee, cocoa, wheat, crude oil, chips, smartphones) in 2024, from the seller to the buyer,
  one colour each (CEPII BACI, Etalab 2.0). Switzerland, third seller of coffee, sells 99% of
  it roasted; chips weigh 25 times less than the world's coffee and are worth 18 times more.
- The gap, in "The haves and the have-nots": how many times the richest tenth's share of income
  is the poorest tenth's, as solids (World Bank WDI, CC BY 4.0), with the warning that many
  countries survey spending rather than income.
- Not built: remittances (the KNOMAD bilateral matrix has no licence that could be verified,
  and KNOMAD has closed); public debt (no open series complete enough). abuse.ch left out: its
  servers would mostly mark where data centres are, not who attacks.

Sixth round, 22 December 2026 (1.7.0), after visitors said that the first story was slow and left
it halfway ("start with a bang, and every scene must land"):

- The first version (1.7.0) opened every chapter with a cut, a flash and a low blow, and halved the
  times: the maintainer rejected it the same day as rushed. Version 1.7.1 flies from scene to scene
  in one movement, fades one light into the next, gives the words time and plays every chapter half
  as long again (`PACE`). The sound between chapters is soft and bright (`src/engine/chime.ts`).
  Version 1.7.2 draws winds and currents as ribbons measured in screen pixels (`src/engine/flow.ts`):
  painted on a map of the planet they showed their texels from close by. A data map keeps the true
  grid of its source, never an enlarged copy, or its cells show as squares.
- The narrations are told in scenes: a bar in the dictionaries divides them, each shot says its
  own part, and a shot never leaves before its words can be read, in any language.
- "The planet, right now" opens on the Sun rising over the
  sleeping cities and goes straight to the storms and the lightning.
- "The thermometer" is no longer a chart: every year since 1940 is a ring of light around the
  planet, farther out the warmer it was (`src/engine/rings.ts`).
- Each chapter's figure is set large under its title.
- Few scenes, the strongest ones: about three for a chapter. What lost its
  scene (the other goods, straits, animals and cyber attacks, the notes on method) is told in the
  panel, in paragraphs (`more` in `src/story/words.ts`).
- The Sun is a round disc with its own glare, and the title screen opens as it rises. Light can now
  also come from behind the planet (`sun: 'night'`): flights and city air are always seen at night.

Seventh round, 24 December 2026 (1.8.0), "make the opening Sun better, and the graphics of any other
scene": every chapter was photographed at several moments, the weak ones were redrawn, the strong
ones left alone.

- **The opening Sun** rises through the air: an ember line along the horizon, a disc flattened and
  reddened while it is low, then white with fine rays; blue air and a glint on the sea below it. The
  bloom was rebuilt (its blur kernels had been cut short and drew boxes), and the glare is a pass of
  its own after it.
- **Night has light in it**: airglow, moonlit sea and air at the edge, brighter cities; stars by
  their real magnitude and a Milky Way with its dark lanes.
- **Data that look like what they are**: heat that shimmers in the water (marine heatwaves, corals),
  dust in the wind, ice in plates, snow on the relief, oil as an iridescent film, the ozone map
  fading where the polar night leaves no measurement. The effects move only the texture: colours and
  shapes remain those of the data.
- **The aurora** is thin folded curtains, as bright at every point as NOAA's forecast says there.
- **Camera**: flights go where the data are strongest today (`heart` in `src/story/chapters.ts`).
- **Phones**: points are sized by the screen (`src/engine/pixel.ts`); the same dots as on a desktop
  used to burn the picture out. Labels stack instead of overlapping and stay clear of legend and words.
- **The asteroid** passing by is a rock, larger than to scale: nobody has a picture of these bodies, and
  the chapter's panel says that shape and size are imagined.
- **Sound**: three ambiences for "The threads of the world" (a substation, a cabin, a data centre).
- **Sturdier** (66 faults found by five testers): a missing file no longer stops the planet, a chapter
  whose data did not come says so in one line and gives way to the next, and one that is late starts
  its years when they can be seen. With the sound off no audio is downloaded.
- **Every screen**: the title gives way to the words when they are long (`fit` in
  `src/story/director.ts`), with rules for tablets, small phones and phones held sideways; the clock
  leaves the top bar when the names of the stories need its place; Arabic reads the right way in charts
  and panels.
- `tools/qa/survey.mjs` photographs every chapter, random views or every entry of the exploration, and
  counts the pixels that are not finite numbers before the bloom.

Left open by the fourth round:

- Done the same evening: "Who knocks" is daily. The workflow runs
  `scripts/prepare-machine.mjs scans` and keeps the monthly DB-IP City Lite file in its
  cache; the committed day is the fallback when a source fails.
- The texts of the new chapters in Chinese, Japanese, Korean, Arabic, Hindi and Russian
  await a native review, like the rest of those dictionaries.
- [x] New sounds for the machine (a power-grid hum, a cabin in flight, a data centre): done in the
  seventh round.
- An idea from watched.earth: "the satellites that passed over you this week", from the
  place the visitor chose in Your place.
- Submarine cables: TeleGeography's map is CC BY-NC-SA, to be checked before using it.

### Still on the roadmap
1. [x] **Your place**: the next visible pass of the Station, computed on the device with
   SGP4. [x] The year-of-birth part (see above).
2. [x] **Country card**: a click on a country, when people are shown, opens its curve since
   1960 for the indicator in view and the other numbers, each with the year of the
   measurement.
3. [x] **A day on Earth**: the last chapter of "The planet, right now", the next twenty-four
   hours in half a minute with the real Sun, the lights and the Station.
4. [x] **Postcard**: the view saved as an image with title, date and sources (icon next to
   the caption, item in Explore, P key).
5. **Graphics**: [x] clouds 10 km up with parallax and offset shadows; [x] a sea glint that
   runs with the wind; [x] multi-scattering dropped (see above).
6. **Platform**: [x] phone held upright (planet above, words below, date and legend on one
   line, the Sun above the Earth); [x] accessibility: reduced motion, Shift + arrows turn the
   planet, Enter reads the centre for screen readers.

Eighth round, 24 December 2026 (1.9.0), "make sure it can be installed as a web app and uses all the
space":

- **An app on the home screen**: a manifest, icons (`scripts/prepare-app-icons.py`) and safe areas
  (`--sat`, `--sab` in `src/styles.css`). The planet fills the whole glass; words and buttons keep clear of
  the clock, the camera and the home bar. No service worker: the data change every morning.
- **What iOS does**, seen in the simulator (iOS 27.2): an installed page shorter than the glass loses the
  height of the clock at the bottom (hence `height: 100vh`), changes size after the start without a
  `resize` event (hence the observer in `src/main.ts`), and blurs a strip under the clock.
- **The opening Sun on a phone held upright** rises in the sky between the icons and the name, wherever the
  name is: `titleShift` measures it, and makes the words smaller when there are many.

