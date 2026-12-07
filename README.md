# Protected Area News Map – India

An interactive website that places **Protected Area Update** news articles on a map of India's
protected areas (tiger reserves, national parks, wildlife sanctuaries, biosphere reserves) and
lets you explore them through **16 editable visualisation types**. It is a static site: no
server or database. It runs on GitHub Pages straight from this repository.

Sister project to the *Kampfmittel History Map*: the same idea (documents → events on a map),
applied to conservation news.

## What it does

* **Reads articles** from `data/articles.json` (built from the PA Update `.docx` tables) or
  from files you upload in the browser (`.docx`, `.csv`, `.json`).
* **Finds the protected areas each article mentions** using a gazetteer
  (`data/protected_areas.json`). It matches names and aliases ("Udanti-Sitanadi", "Sita Nadi",
  "Indira Gandhi WLS"…) and prefers the longest match.
* **Tags themes** automatically: tiger reserves, biosphere reserves, forest rights, relocation,
  monitoring/GIS, livestock and human pressure, governance and funding. You can override them
  per article.
* **Suggests new protected areas** it finds in the text but not in the gazetteer
  (e.g. "Barnawapara WLS"). Click one, then **Pick location on map**, save, and every article that
  mentions it is linked straight away.

## The 17 visualisations

| Group | Views |
|---|---|
| Point maps | Thematic map (symbol = PA type, colour = main theme, approximate area) · Proportional symbols · Spike map |
| Area maps | Choropleth (state **or district**, 4 metrics, 4 classification methods) · Bivariate choropleth · Dot density |
| Grid & surface | Pixel map · Hexbin map · Heatmap (kernel density) |
| Schematic | Schematic tile map (equal tiles per state) · Dorling cartogram |
| Relations | Connection (arc) map of PAs named in the same article · Network graph (PA ↔ theme or PA co-mentions) |
| Time & themes | Timeline (by theme or by PA) · Themes over time (theme × year heat table) · Theme matrix (PA × theme) · Small multiples (per period or theme) |

Click any symbol, area, pixel, tile or cell to list the matching articles, with the PA names
highlighted in the text.

## Everything is editable (Style tab)

* Background, land, no-data, text and legend colours
* Boundary levels: **country / state / district / uploaded PA polygons**, each with its own
  on/off switch, colour, width and line style (solid, dashed, dotted)
* Colour schemes: 18 sequential schemes (reversible), 6 categorical schemes, 2 bivariate schemes,
  and a colour picker for each theme
* Classification: quantile, equal interval, natural breaks (Jenks), continuous; 2–9 classes
* Opacity, symbol size, label size and font, labels for PAs and states, legend position, title
* Options per view: pixel or hexagon size and gap, heatmap smoothing, dots per mention,
  arc curvature, tile shape, network type, time-period length…
* Presets (Light, Dark, Forest, Print, Atlas). Save and load your style as JSON.
* Export the current map as **PNG** or **SVG**. The SVG stays editable in Illustrator or Inkscape.

## Adding new articles and protected areas

**On the website, published automatically (recommended):**

1. Create a token once at <https://github.com/settings/personal-access-tokens/new>:
   *Repository access → Only select repositories → `pa-news-map`*,
   *Permissions → Contents → Read and write*. Set an expiry date you're comfortable with.
2. On the website open *Add / data → Publish to GitHub*, paste the token and click **Connect**.
   Tick *Remember on this computer* only on your own computer.
3. Now drop `.docx`, `.csv` or `.json` files onto the map, or paste articles and add protected areas.
   Each change is committed to the repo automatically (one commit per change).
   GitHub Pages republishes the site about a minute later. Uploaded `.docx` files are also kept in `sources/`.

The website merges your changes onto the newest files in the repo, so it never overwrites
articles that were added another way. Visitors without a token can still try uploads, but their
changes stay in their own browser.

The token is kept only in your browser and is sent only to `api.github.com`. If you lose a
device, revoke the token in GitHub settings.

**Without a token:** changes are kept in your browser. Use *Download data files* and replace
`data/articles.json` and `data/protected_areas.json` in the repo yourself.

**With the script (batch):**

```bash
pip install python-docx
python scripts/docx_to_json.py path/to/*.docx      # appends to data/articles.json
git add data && git commit -m "Add articles" && git push
```

The script and the website give an article the same ID, so you can import the same file twice
without getting duplicates.

### Expected `.docx` layout

The first line is the collection name (e.g. `Achanakmar WLS TR`), followed by a table:

| No. | Issue No. | Published On | Headline | Description |
|---|---|---|---|---|
| 1 | 41&42 | Apr-03 | GIS based maps for Tiger habitat areas | The Union Ministry … |

## Dump many articles at once

*Add / data → Dump many articles at once* takes any amount of pasted text or files:

* a table copied from Word or Excel (tab-separated, with or without a header row);
* plain text with one article per block: headline on the first line, an optional date line
  (`Oct-05`, `March 2019`, `2021-05`) and issue line (`Issue 58`), then the text. Separate the
  articles with an empty line or `---`;
* `.docx`, `.csv`, `.json`, `.txt` or `.md` files.

Click **Visualise as a separate dump** to explore the articles without touching the main data
(switch between *Main data* and *Dump* at the top). Shortcuts open a timeline by theme, themes over
time, a map per theme or per period, the thematic map, the theme matrix, the network or the choropleth.
All 17 views work on a dump. **Move dump into main data** keeps the articles and publishes them if
you're connected to GitHub.

## PDF layout

**PDF layout** (top bar) opens a page composer with a live preview:

* paper A5–A2, Letter or Legal, portrait or landscape, margins and page frame;
* title, subtitle, author, date and a coloured rule;
* 1–4 maps per page, each any of the 17 views, arranged automatically, side by side, stacked or in a grid;
  map 1 can keep the area you zoomed to on screen;
* legend inside each map, in a panel at the right or at the bottom, or hidden; north arrow and scale bar;
* font (Helvetica, Times, Courier), title and text size, title and accent colours, map text size;
* notes, sources and credits, the active filters, page numbers;
* an optional table of all shown articles (headline list or full text) on the following pages;
* map resolution 150/200/300 dpi.

Map colours, boundaries and symbols come from the Style tab, and the data from the current filters.
Layout settings are remembered in your browser.

## Administrative boundaries down to village level

Turn the levels on and off in *Style → Boundaries*. Each has its own colour, width and line style:

| Level | File | Loaded |
|---|---|---|
| Country, states | `data/india_country.geojson`, `data/india_states.geojson` | always |
| Districts (~820) | `data/india_districts.geojson` | when switched on |
| Sub-districts / tehsils (~5,800) | `data/admin/subdistricts.topo.json` | when switched on |
| CD blocks (~6,400) | `data/admin/blocks.topo.json` | when switched on |
| Villages (~585,000) | `data/villages/<state>.topo.json`, one file per state | per state, on demand |

Village boundaries are large, so they load per state. With *Load automatically when zoomed in*,
the states in view load once you zoom past the level you set (default 4×). With *Only the states
I tick*, you choose them. Hover over the map to see the village, block, tehsil and district under
the cursor. **Find a village** (Visualise tab) searches village names and zooms to the result.
The choropleth can also use tehsils or blocks as units.

Source: LGD / Survey of India village boundaries from
[india-geodata](https://github.com/yashveeeeeeer/india-geodata) (CC0), simplified with mapshaper.
That dataset has no village polygons for Arunachal Pradesh, Himachal Pradesh, Jammu & Kashmir,
Ladakh, Manipur, Meghalaya, Mizoram, Nagaland and Sikkim. Boundaries are for orientation only
and are not survey-accurate.

## Protected-area locations and boundaries

The gazetteer starts with **41 protected areas** that appear in the Achanakmar articles. Their
coordinates are **approximate centroids** and their areas are approximate figures. Areas are drawn
as circles of the right size until you add real boundaries.

For real polygons, download a GeoJSON for India from the
[World Database on Protected Areas](https://www.protectedplanet.net/country/IND)
(or a state forest department source), and either:

* upload it under *Add / data → Protected area boundaries*, or
* save it as `data/pa_boundaries.geojson` in the repo (loaded automatically).

Features are matched to PAs by `NAME`, `name`, `ORIG_NAME` or `pa_id`.
Large files: simplify first, e.g. `npx mapshaper wdpa.geojson -simplify 5% -o data/pa_boundaries.geojson`.

## Publish on GitHub Pages

1. Create a repo (for example `pa-news-map`) and upload the contents of this folder.
2. Go to *Settings → Pages → Build and deployment → Deploy from a branch → `main` / root*.
3. After about a minute the site is live at `https://<user>.github.io/pa-news-map/`.

To run it locally: `python -m http.server` in this folder, then open http://localhost:8000.
Opening `index.html` by double-clicking doesn't work, because browsers block loading the data files that way.

## Files

```
index.html            page layout
css/style.css         styles
js/app.js             data loading, filters, style panel, forms, export
js/viz.js             the 16 visualisations + legend + boundaries
js/layout.js          PDF layout composer (jsPDF)
js/github.js          publish changes from the website to the repo (GitHub API)
js/extract.js         PA detection, theme tagging, date parsing, .docx/.csv import
data/articles.json            articles (source of truth in the repo)
data/protected_areas.json     gazetteer: id, name, type, states, lat, lon, area_km2, aliases
data/india_*.geojson          country, state (37) and district (~820) boundaries, simplified
data/admin/                   sub-district (tehsil) and block boundaries (TopoJSON)
data/villages/                village boundaries, one TopoJSON per state + index.json
scripts/docx_to_json.py       batch converter for PA Update .docx files
sources/                      original .docx files uploaded through the website
vendor/                       d3 v7, topojson-client, mammoth, jsPDF + autotable (bundled, so the site works offline)
```

## Data sources and credits

* Articles: *Protected Area Update* (Kalpavriksh). Credit the newsletter when you publish.
* State and district boundaries: [datta07/INDIAN-SHAPEFILES](https://github.com/datta07/INDIAN-SHAPEFILES),
  simplified with mapshaper. Boundaries are for visualisation only.
* Libraries: [D3](https://d3js.org) (ISC), [mammoth.js](https://github.com/mwilliamson/mammoth.js) (BSD-2), [jsPDF](https://github.com/parallax/jsPDF) and [jsPDF-AutoTable](https://github.com/simonbengtsson/jsPDF-AutoTable) (MIT).
