# Data in Dialogue

**An Atlas of Critical Data Visualization**

<img src="src/img/walkthrough.webp" width="600" height="600" alt="Screen recording that switches between the three views, opens the book Data Feminism, and filters the items by the tag art.">

This growing collection gathers projects and publications about data visualization for critique, deliberation, and empowerment.

Live at **[infovis.fh-potsdam.de/atlas/](https://infovis.fh-potsdam.de/atlas/)** 

---

## The interface

The atlas is a visual interface with three views, each offering a different angle on the collection, and the switcher in the bottom-left corner moves between them (while retaining the item selection, the tag filter, or any free-form search).

| View | What it shows | What it is for |
| --- | --- | --- |
| Map | Every entry at once, placed by keyword similarity | Seeing an overall shape of the field |
| Grid | A masonry of thumbnails, newest first | Browsing the collection along its images |
| List | A chronological reading list, grouped by year | Scrolling along titles and authors |

### Selecting an item

Opening an entry works differently in each of the three views.

On the **map**, selecting an item opens it in the monad view, with it being in the center surrounded by a ring of its most similar entries. Closing it returns to the map view.

In the **grid** and the **list**, the selected item expands its card or row in place, so the entry opens inside the sequence it belongs to rather than replacing it.

An entry that has been posted to [datavis.social](https://datavis.social/@DataInDialogue) carries a speech-bubble button beside the close button, which opens that post in a new tab.

### Filtering and finding

- **Tags** (on left, on desktop): alphabetical list of prominent keywords sized by how often they occur among the items in the current view. Hovering previews it as a filter, clicking activates it. On mobile, a search for `#tag` has the same effect.
- **Search** (top right, or `F`) runs across every text field, stemmed, so *visualizing* finds *visualization*, and without regard to accents, so *viegas* finds *Viégas*. The map layout adjusts to accommodate the results.
- **Shuffle** (bottom right, or `R`) opens a random entry. Hold <kbd>Shift</kbd> for a random walk: a new entry every ten seconds, until anything is pressed.
- **Trail** (top left, or `T`) lays out the entries opened so far in a row, with the tags they share. It shows once three have been opened. There they can be reordered, removed, or passed on as a link.
- **Idle**: left alone on the map for ten seconds, the atlas starts pointing at entries by itself, one every five seconds. Any movement cancels it.

<img src="src/img/trail.webp" width="600" height="600" alt="Screen recording that opens several entries one after another, then shows the trail: the opened entries in a row, linked by lines to the tags they share.">

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> | Switch to map, grid, and list |
| <kbd>F</kbd> or <kbd>⌘/Ctrl</kbd>+<kbd>F</kbd> | Search |
| <kbd>R</kbd> / <kbd>⌥</kbd>+<kbd>Space</kbd> | Random entry |
| <kbd>⇧</kbd>+<kbd>R</kbd> | Random walk |
| <kbd>T</kbd> | Trail |
| <kbd>C</kbd> | Copy trail link, while open |
| <kbd>I</kbd> | About panel |
| <kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd> | Step through list / grid, pan the map |
| <kbd>+</kbd> <kbd>-</kbd> | Zoom the map |
| <kbd>Space</kbd> | Page list and grid |
| <kbd>Enter</kbd> | Open selected item's URL in new tab |
| <kbd>Esc</kbd> | Back out one step |

### Addresses

Every significant state of the atlas is encoded in the address, so any of it can be linked or reloaded:

```
#about                      the about panel
#list  #grid                a view other than the map
#q:data%20science           a search
#t:feminism                 a tag filter
#i:dignazio2020data         a selected entry
#list/y:2020                a year in the list
#image                      the lightbox, after an entry
#trail/s:<id>,<id>          the trail, with its entries in order
```

Some of these are combined when the context warrants it:
```#list/t:feminism/i:dignazio2020data/image```

### Phones

A phone or tablet held upright gets a page of its own: there is no tag sidebar, and an entry opens in a full-screen detail in every view. Held sideways it gets the same page as a computer, and turning it switches between the two in place.

---

## File structure

The atlas is a static website: there are no external dependencies and no framework in use. The repository contains what a web server needs to host it. However, it does need a server because `items.json` is fetched when loaded.

```
index_dev.html      markup for controls and loader for scripts
index.html          deployed page, built from index_dev.html
items.json          the collection (see below)
items.bin           the thumbnails, all in one file
images/<id>.webp    large image tier
info.md             About panel content, rendered at runtime
feed.xml            RSS, generated alongside items.json
favicon.*           the Data in Dialogue icon
prepare.js          builds all of the generated files, uploads, posts to Mastodon
src/
  app/
    core.js         shared state and machinery
    components.js   logic behind buttons and lightbox
    map.js          map, link canvas, search view
    list.js         list view
    grid.js         grid view
    tag.js          tag cloud and curves in list (desktop only)
    trail.js        trail of opened entries
    item.js         full-screen entry detail (phones only)
    main.js         fetches items.json, starts app
  app.js            scripts in app/ bundled, built by prepare.js
  atkinson.*        Atkinson Hyperlegible Next (variable font) and its license
  img/              logos, speech-bubble drawing, social banner
  style.css         whole stylesheet  
```

There is no bundler and no module system. These are plain scripts sharing one global scope, inserted by a loader in `index_dev.html` and run in the order listed above, with `main.js` last.

`index_dev.html` is the page to develop against: it loads the stylesheet and each script as a separate file, comments and all. The page that is deployed, `index.html`, is built from it by `prepare.js` on every run: the scripts are joined in the same order into `src/app.js`, loaded with `defer` so the page paints before they arrive, the stylesheet stays `src/style.css`, both carry a content hash in their address, and every comment is stripped, which roughly halves the code. Nothing else changes, so the deployed code stays readable. Each script is labelled with its file name in the bundle. Without `--upload`, `prepare.js` also rebuilds `index.html` whenever `index_dev.html`, `src/style.css` or `src/app` changes; with `--upload` it builds once at startup, and the stylesheet goes up only as it stood then, so code only goes live when a run starts, never in the middle of an edit.

`--upload` sends every file the site is served from (the page, its code, the data, the feed, the images, the font and the icons) whose content differs from what was last uploaded. A local ledger, `.uploaded.json`, keeps a checksum of each file as it was sent, so anything built while `prepare.js` ran without `--upload` still goes up with the next run that has it. The first run without a ledger sends everything; deleting the ledger does that again.

`--mastodon` posts one entry a day. A `Postdate` in the BibTeX file books an entry for a day of its own, and once an entry has been posted, its `Postdate` is set to the day it went out. BibDesk makes that change, asked through AppleScript, since it would overwrite an edit made directly to the file. If BibDesk is closed, the days are filled in later. `node prepare.js --postdates` does only this and exits; `POSTDATE_WRITEBACK=0` turns it off. The record of what has been posted remains `mastodon-posted.json`.

---

## The data: `items.json`

A flat JSON **array** of records, one per entry, such as this:

```json
{
  "id":      "dignazio2020data",
  "title":   "Data Feminism",
  "authors": "Catherine D'Ignazio, Lauren F Klein",
  "source":  "MIT Press",
  "date":    "2020",
  "added":   "2020-05-29",
  "tags":    ["data", "ethics", "feminism", "history", "power"],
  "url":     "https://datafeminism.io",
  "links":   ["battlebaptiste2018web"],
  "text":    "A new way of thinking about data science…",
  "umap_x":  0.6746,
  "umap_y":  0.6949,
  "image":   { "w": 900, "h": 1013, "r": 173, "g": 164, "b": 161 }
}
```

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | ✓ | Citation key. The primary key used in image file name, address (`#i:<id>`) and entries in `links` |
| `title` | string | ✓ | Full title, including any subtitle (see below) |
| `authors` | string | | Creators in one string |
| `source` | string | | Publication, venue and/or institution |
| `date` | string | ✓ | Year of the work, with the month and day where known (`2026-07`). Only the year is shown |
| `added` | string | ✓ | When the entry joined the collection: `YYYY-MM-DD`, or a full timestamp for newer entries |
| `tags` | string[] | ✓ | Sorted at load, so display order does not depend on the file |
| `url` | string | ✓ | Hyperlink to the original work |
| `text` | string | ✓ | Quoted abstract or description |
| `umap_x`, `umap_y` | number | ✓ | Map coordinates (`0…1`). Precomputed by UMAP over tag sets |
| `links` | string[] | | Related entries by `id`, meant as direct influence |
| `image` | object | | Size and average colour of the entry's image (the thumbnail itself is in `items.bin`) |
| `similar` | object[] | | The ring's neighbours, `[{id, s}]` best first. Written by the build, not by hand |
| `mastodon` | object | | The entry's post on datavis.social, once the daily thread has reached it: `id`, `at` and `url` |
| `postdate` | string | | Day the entry is booked to be posted there, `YYYY-MM-DD`. Left out once it has been posted. Not used by the interface |

### Three derived fields

**Subtitle.** Where a title breaks into a main title and a subtitle (academics love their colon-gerund titles), it is a question of formatting to make it legible as such. So the data file includes the whole string and the split happens when loaded. The first separator present in `": "`, `" - "`, `"? "`, `"! "` wins. `title` stays the full string, which is what alt text, the document title, and the search index want.

**Links.** The `links` array may be written one-directionally, but in the interface it is treated bilaterally, the closure is computed at load, so if A lists B, then B links back to A. Any ids pointing at entries that are not in the file are dropped.

**Similar.** `similar` is computed in `prepare.js` as tf-idf cosine similarity over each entry's title, abstract and tags, stemmed and without stopwords. Combined, these recover more of the curated `links` than tags or text alone (68% vs. 57%). Curated `links` come first and are not repeated; the two share one capacity, `SIMILAR_CAP` (10), so five links leave room for five similar entries. A pair is kept only if it is strong relative to the local scale of both entries (how strong each one's seventh-best neighbour is), so entries with short descriptions are not penalised. The nearest neighbour is kept whenever there is room. `SIMILAR_CAP`, `SIMILAR_LOCAL_FLOOR`, `SIMILAR_LOCAL_K` and the field weights are the knobs.

### Two image sizes

| Size | Location | Use |
| --- | --- | --- |
| small | all of them in one file, `items.bin`, about 20,000 pixels each | Requested alongside `items.json` and filled in when it arrives, in the list, the grid, the trail and the map up close |
| large | `images/<id>.webp` | Fetched on demand when an item is opened or hovered |

`image.w` and `image.h` are the large image's dimensions, which reserve its aspect ratio before anything loads. `image.r`, `image.g` and `image.b` are its average color, shown underneath until the picture arrives and when the map is zoomed out. An entry with no `image` is accompanied by a small gray square in every view.

`items.bin` keeps the thumbnails out of `items.json`, so the view can be drawn before they arrive. They come in one request, as raw bytes (a third smaller than base64). Format: `DIDS`, the header length (uint32, little-endian), a JSON header `[[id, offset, length], …]` with offsets counted from its end, then the WebP files back to back.

---

## Colophon

Data in Dialogue was conceived and is maintained by <a href="https://mariandoerk.de">Marian Dörk</a>. The interface concept is based on the ideas behind the <a href="#i:doerk2011information">Information Flaneur</a>, <a href="#i:doerk2014monadic">Monadic Exploration</a>, and <a href="#i:brueggemann2020fold">The Fold</a>. All text is set in <a href="https://www.brailleinstitute.org/freefont/">Atkinson Hyperlegible Next</a>. The search relies on the <a href="https://tartarus.org/martin/PorterStemmer/">Porter stemmer</a>, and the map uses <a href="https://umap-learn.readthedocs.io/">UMAP</a> to place entries with similar sets of keywords close to each other.

While the design and curation are my own, and many of the ideas build on prototypes I (co)developed in the past, the <a target="_blank" href="https://github.com/uclab-potsdam/data-in-dialogue">code</a> of the interface was written with Claude (Opus 4.5–5.5). It began as a personal experiment in prototyping with a large language model. Since then, I have become increasingly uneasy about the immense energy these tools consume and the human labor they make invisible. Alas, the interface exists and works, and I would rather be candid about how it came to be than let it pass as handmade. Building it this way taught me something about agentic coding, which was new to me, though I actually learned little about the underlying web technologies. It is an odd shift from writing code by hand to iteratively describing how something should look and behave. Whether what I learned justifies the costs, I am not so sure.

This webpage does not track you. It sets no cookies and collects nothing about your visit. Your trail of selected items stays in your browser until you close the tab.

## License

The interface code is available under the [MIT License](LICENSE). The font is under the SIL Open Font License, included beside it in `src/`. The collection itself is not mine to license: each entry quotes an abstract or description and a teaser image from the work it describes, for the purpose of learning and scholarly exchange, with credit and a link to the original source. 

If you know of something that should be added, notice something that needs fixing, or hold the rights to an item whose entry should be changed or removed, please [email me](mailto:marian.doerk@fh-potsdam.de).
