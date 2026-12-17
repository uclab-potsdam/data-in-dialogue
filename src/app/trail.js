/* ══ TRAIL ════════════════════════════════════════════════════════════════════
   What the reader has selected so far, and the view that shows it, on the desktop page and the phone's alike. On a
   phone it comes and goes without transitions, and what belongs to a pointer resting on something (the cross that takes an
   item off the trail, the source line, the tags stepping back) is not there.

   The trail is a list of the items selected, in order. Tags picked, searches
   and changes of view are not on it. It lasts for the visit (sessionStorage).

   The view is not one of the three in the switcher but a layer over whichever of them is open, with an address of
   its own (#trail): a ground in the page colour, and on it
     the row    the items selected, left (first) to right (latest), all at one area in their own proportions,
                standing on one line. An item shows once, where it was first selected.
     above      the tags of the items now in the window, each over the middle of those that carry it. Its size and
                height come from the whole trail, so they hold while the row is panned. The heavier a tag (the more
                items carry it) the larger and higher.
     below      an arc between any two items the collection links.
   The view underneath stays as it is, so leaving the trail is taking the layer away again; clicking an item or a tag
   routes the address under the layer first (see _trailClose). Coming and going, the tags travel between the sidebar's
   cloud and their place here, and the items between where the view has them and their place in the row. */

const TRAIL_SHOW_AFTER = 3;          // items selected before the button shows
const TRAIL_CLUSTER_AREA = 0.13;   // of a picture's area in the row: what it has in a cluster under a tag being dragged
const TRAIL_GRID_SHARE = () => (isMobile ? 0.47 : 0.335);   // a picture's area here, as a share of a resting grid image's
const TRAIL_STORE = 'atlas.trail';
const TRAIL_UNDER_STORE = 'atlas.trailUnder';   // the address the trail came up over, for a reload on #trail

const _trailBtn = document.getElementById('trail-btn');
const _trailView = document.getElementById('trail-view');
const _trailPlane = document.getElementById('trail-plane');
const _trailTagsEl = document.getElementById('trail-tags');
const _trailTilesEl = document.getElementById('trail-tiles');
const _trailTiesEl = document.getElementById('trail-ties');
const _trailArcsEl = document.getElementById('trail-arcs');

let _trailSteps = [];        // [{ id, view }, …]: the reader's own trail
let _trailOpen = false;
let _trailBusy = false;      // coming or going
let _trailLastSel = '';
let _trailScrollX = 0;
let _trailSeenLatest = null;   // the latest item on the row when it was last shown
let _trailMaxScroll = 0;
let _trailLay = null;        // the row as laid out: { tiles, mid, tagTop, rem }
let _trailRel = {};          // what each tag and tile is tied to, for the hover
let _trailTagEl = {};        // tag -> its element
let _trailTagGone = {};      // tag -> { el, timer }: fading out, about to be removed (see _trailDrawTags)
let _trailTileEl = {};       // item id -> its tile
let _trailTagW = {};         // tag -> its unscaled width in px
let _trailDrag = null;
let _trailNoClickUntil = 0;
let _trailUnder = '';       // the address of the view underneath, as it was when the trail came up
let _trailRouting = false;  // while the trail itself is sending an address through the router

/* ── Recording ──────────────────────────────────────────────────────────── */

let _trailShown = false;     // the button has come up for this trail, and stays while anything is left on it

function _trailSave() {
    try { sessionStorage.setItem(TRAIL_STORE, JSON.stringify({ s: _trailSteps, on: _trailShown })); } catch (e) {}
    _trailMarkVisited();
}

/* ── Visited ─────────────────────────────────────────────────────────────────
   The items on the reader's own trail are told apart wherever their title is drawn outside the trail: on the map
   (and in an open item's ring), in the list and the grid, and among the linked and related titles under an item
   opened in either or in the item's own view. Not by a class written on each element, which every view would have to keep up as it builds and
   rebuilds its rows: by one small stylesheet that names the items, rewritten whenever the trail changes. The mark is a
   dotted underline on the words (.title-text, see _fillTitle), whose look is the stylesheet's (--visited-style); the item that is open is left out, its title being the
   link to the work itself. */
function _trailMarkVisited() {
    let el = document.getElementById('trail-visited');
    if (!el) {
        el = document.createElement('style');
        el.id = 'trail-visited';
        document.head.appendChild(el);
    }
    const ids = [...new Set(_trailSteps.map((x) => x.id))];
    if (!ids.length) { el.textContent = ''; return; }
    const sel = [], hoverLink = [];
    ids.forEach((id) => {
        const e = String(id).replace(/["\\]/g, '\\$&'), q = '"' + e + '"';
        sel.push('article[id="i_' + e + '"]:not(.monad-center) h2 .title-text',
            '#list-view .list-item[data-id=' + q + ']:not(.selected) .list-title .title-text',
            '#grid-view .grid-card[data-id=' + q + ']:not(.selected) .grid-title .title-text',
            '#list-view .list-seealso-link[data-id=' + q + '] .title-text',
            '#grid-view .grid-seealso a[data-id=' + q + '] .title-text',
            '.detail-fields .seealso a[data-id=' + q + '] .title-text');
        hoverLink.push('#list-view .list-seealso-link[data-id=' + q + ']:hover',
            '#grid-view .grid-seealso a[data-id=' + q + ']:hover');
    });
    // On the words' own element, not on the title around them: Safari draws a dotted underline that reaches the text
    // through an element in between (the title's link) as a solid one.
    /* Hovered, a visited linked or related title in the list or the grid gets its underline as every other one
       does, by the dotted mark it already carries turning solid where it lies. The link's own hover underline
       is taken off for these: it sat a hair above the dots and under their weight, so the hover changed nothing
       that could be seen. */
    el.textContent = sel.join(',\n') + ' { text-decoration-line: underline; text-decoration-style: var(--visited-style);'
        + ' text-decoration-thickness: var(--visited-thickness); text-underline-offset: var(--visited-offset); }\n'
        + '@media (hover: hover) {\n'
        + hoverLink.join(',\n') + ' { text-decoration: none; }\n'
        + hoverLink.map((s) => s + ' .title-text').join(',\n') + ' { text-decoration-style: solid; }\n'
        + '}';
}
(function _trailRestore() {
    try {
        const d = JSON.parse(sessionStorage.getItem(TRAIL_STORE) || 'null');
        if (d && Array.isArray(d.s)) _trailSteps = d.s.filter((s) => s && s.id).map((s) => ({ id: s.id }));
        _trailShown = !!(d && d.on);
    } catch (e) {}
    _trailMarkVisited();
})();

/** The trail being shown: one from a shared link while that is up, and otherwise the reader's own. */
function _trailList() { return _trailSteps; }

/* A trail in an address: its items in order, once each: <id>,<id>,… Which view an item was selected in is not
   kept: an item or a tag chosen on the trail opens in the view the trail came up over, the one last in use. (It
   used to be, as :g or :l after the id; such an address is still read, and the mark passed over.) */
function _trailEncode(list) {
    const seen = new Set(), out = [];
    list.forEach((s) => {
        if (seen.has(s.id)) return;
        seen.add(s.id);
        out.push(s.id);
    });
    return out.join(',');
}
function _trailDecode(str) {
    const byId = _getTagItemById();
    return String(str || '').split(',').map((part) => {
        return { id: part.trim().split(':')[0] };
    }).filter((s) => s.id && byId[s.id]);
}

/** How many different items the reader's own trail holds. */
function _trailCount() {
    const seen = new Set();
    _trailSteps.forEach((s) => seen.add(s.id));
    return seen.size;
}
/** The button comes up once the trail holds TRAIL_SHOW_AFTER items, and from then on stays for as long as it holds
 *  any: items taken off it again do not take the way to the rest away. An emptied trail starts over. */
function _trailSyncButton() {
    const n = _trailCount(), was = _trailShown;
    if (n >= TRAIL_SHOW_AFTER) _trailShown = true;
    else if (n < 1) _trailShown = false;
    if (was !== _trailShown) _trailSave();
    document.body.classList.toggle('has-trail', _trailShown);
}

/** Called after every change of selection (from _updateDocTitle): a newly selected item joins the trail. */
function _trailNote() {
    const id = _selectedItemId();
    if (id === _trailLastSel) return;
    _trailLastSel = id;
    if (!id || !_getTagItemById()[id]) return;
    _trailSteps.push({ id });
    _trailSave();
    _trailSyncButton();
}

/* ── Layout ─────────────────────────────────────────────────────────────── */

/** The side of the grey square of an item without an image, measured from the grid's own rule. */
function _trailSquarePx() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;height:0;width:calc(var(--ui-btn-w) * ' + (isMobile ? 0.24 : 0.32) + ')';
    document.body.appendChild(probe);
    const w = probe.getBoundingClientRect().width;
    probe.remove();
    // In step with the pictures, which stand at a share of the grid's area here.
    return Math.round(w * Math.sqrt(TRAIL_GRID_SHARE())) || Math.round(_rootRemPx());
}

/** A picture's box at a given area, in its own proportions, and the colour its stub is painted in. */
function _trailBox(id, area) {
    const it = _getTagItemById()[id];
    if (!it || it._isPlaceholderImg) {
        // No image: the small grey square the grid shows (see .grid-card.placeholder-img in the stylesheet).
        const s = _trailSquarePx();
        return { w: s, h: s, ph: true };
    }
    // A picture as a grid card shows it at rest (_gridCardHtml): the same area for all, no wider than a column and
    // no taller than a column is wide.
    const m = imageMeta[id];
    const ar = (m && m.nw && m.nh) ? m.nw / m.nh : 4 / 3;
    const col = Math.sqrt(area * GRID_FILL_RATIO);
    const w = col * Math.min(1, Math.sqrt(ar / GRID_FILL_RATIO), ar * GRID_MAX_TALL);
    return { w: Math.round(w), h: Math.round(w / ar), ph: false };
}

/** Lay the row out from the trail as it stands. */
function _trailLayout(order) {
    const byId = _getTagItemById();
    const rem = _rootRemPx();
    const W = window.innerWidth, H = window.innerHeight;
    /* Clear of the corner buttons, which are larger on a phone, and measured rather than assumed: in a low window (a
       phone held sideways) the buttons are large against the rem the rest is set in. */
    const edgeOf = (id, side) => { const el = document.getElementById(id), r = el ? el.getBoundingClientRect() : null; return r && r.height ? r[side] : 0; };
    const tagTop = Math.max((isMobile ? 9.5 : 6.75) * rem, edgeOf('info-btn', 'bottom') + 2.2 * rem);
    // Between a list row's picture and a grid card's: a share of the grid's resting image area at this window size
    // (the list's is a tenth of it, see LIST_REST_AREA). A phone's two grid columns are small already, so more of it.
    const area = ((typeof _gridRestArea === 'function' && _gridRestArea()) || (7.9 * rem) * (5.25 * rem) / TRAIL_GRID_SHARE()) * TRAIL_GRID_SHARE();
    const picH = Math.sqrt(area / 1.5);   // how tall a landscape picture stands
    /* The line the pictures stand on: two thirds down the window, low enough for the tags to have room above, and
       never so low that the captions under it (some six and a half rem of text) reach the buttons along the bottom.
       In a low window that last one decides, and the tags make do with what is left above. */
    const floor = (edgeOf('mode-btn', 'top') || H - 5 * rem) - 7.6 * rem;
    const mid = Math.max(tagTop + 2 * rem + picH, Math.min(floor, Math.max(tagTop + 10.75 * rem + picH, Math.round(H * 0.68) + picH / 2)));
    // Captions a little narrower and closer on the phone page, where a row of wide ones shows few items at a time.
    const gap = 1.6 * rem, capW = (isMobile ? 12.75 : 17) * rem, capGap = (isMobile ? 1.25 : 2.25) * rem;

    // One place per item, in the order met. An item selected again keeps the place it has.
    const cols = [], first = {};
    _trailList().forEach((s, n) => {
        if (!byId[s.id]) return;
        if (first[s.id]) return;
        const c = { id: s.id, n };
        first[s.id] = c; cols.push(c);
    });
    // While an item is being dragged to another place (see Reordering), the row is laid out in the order it would have.
    if (order) cols.sort((p, q) => order.indexOf(p.id) - order.indexOf(q.id));
    /* One row with the same gap throughout. Where the captions of two neighbours would still run into each other, the
       later one, and everything after it, moves right until they clear. */
    const tiles = [];
    // The room at either end of the row, measured from the first and the last item's caption (wider than its
    // picture, and far wider than a placeholder square), so it is the same whatever stands at the end.
    const side = (isMobile ? 2.5 : 5.5) * rem;
    /* The items a tag in the hand has gathered (see Dragging a tag) stand in the row as a group of their own: small,
       the pictures alone, side by side with a little room between, in the order they have on the trail, their
       feet level and a little above the line the others stand on. So even several of them take little room, and
       are in sight together on a phone. */
    const small = _trailTagDrag && _trailTagDrag.armed ? new Set(_trailTagDrag.group) : null;
    let x = side, prev = null, nth = 0;
    cols.forEach((c) => {
        c.sm = !!(small && small.has(c.id));
        Object.assign(c, _trailBox(c.id, c.sm ? area * TRAIL_CLUSTER_AREA : area));
        c.lw = c.sm ? c.w : Math.max(c.w, capW);
        nth = c.sm ? nth + 1 : 0;
        if (!prev) x += (c.lw - c.w) / 2;
        if (prev && prev.sm && c.sm) x += 0.5 * rem;
        else if (prev) x = Math.max(x + 2 * gap, prev.x + (prev.lw + c.lw) / 2 + capGap - c.w / 2);
        // Every picture stands on the same line, whatever its height, so the captions start level too.
        c.x = x + c.w / 2; c.y = mid - c.h / 2 - (c.sm ? picH * 1.0 : 0); x += c.w;
        c.nth = nth;
        tiles.push(c);
        prev = c;
    });
    if (prev) x += (prev.lw - prev.w) / 2;
    // A row shorter than the window stands in its middle.
    if (tiles.length && x + side < W) {
        const shift = (W - (x + side)) / 2;
        tiles.forEach((o) => { o.x += shift; });
    }
    _trailMaxScroll = Math.max(0, x + side - W);
    _trailPlane.style.width = (W + _trailMaxScroll) + 'px';   // what #trail-view scrolls over
    _trailLay = { tiles, mid, tagTop, rem, picH, area };
}

/** A tile's markup: the picture over its stub colour, the caption as a grid card's, and the cross that removes it. */
function _trailTileHtml(o) {
    const it = _getTagItemById()[o.id];
    const bg = o.ph ? '' : ' style="background-color:' + _stubFillForId(o.id) + '"';
    // The lines a grid card has: title, subtitle, authors, source. At rest a tile shows the first and the third;
    // under the pointer all four (see the stylesheet).
    const sub = it.subtitle ? '<div class="grid-subtitle">' + _esc(it.subtitle) + '</div>' : '';
    const authors = it.authors ? '<div class="grid-authors">' + _esc(it.authors) + '</div>' : '';
    const source = _sourceLine(it);
    const sourceLine = source ? '<div class="grid-source">' + _esc(source) + '</div>' : '';
    return '<div class="trail-pic"><img class="trail-thumb" src="' + _esc(_smallSrcFor(o.id)) + '"' + bg + ' alt="" decoding="async" draggable="false">'
        + '<div class="trail-rm" role="button" aria-label="Remove from the trail">'
        + '<svg viewBox="0 0 24 24"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg></div></div>'
        + '<div class="grid-text"><div class="grid-title">' + _esc(it.shorttitle || it.title || '') + '</div>' + sub
        + '<div class="grid-meta">' + authors + sourceLine + '</div></div>';
}

function _trailPlaceTile(el, r) {
    el.style.left = r.x + 'px'; el.style.top = r.y + 'px';
    el.style.width = r.w + 'px'; el.style.height = r.h + 'px';
}
const _trailTileRect = (o) => ({ x: o.x - o.w / 2, y: o.y - o.h / 2, w: o.w, h: o.h });

/** What to add to a place in the window to have it on the plane: how far the row is scrolled, less how far the whole
 *  layer stands aside (it moves over with the views when the about panel slides out, see #trail-view). */
function _trailPlaneX() {
    return _trailScrollX - _trailView.getBoundingClientRect().left;
}

/** Bring the tiles in line with the layout. Tiles are kept from one drawing to the next and only moved, so that when
 *  one is removed the row closes up in one motion. `from` gives new tiles a place to start from (viewport rects by
 *  item id): they are put there first and travel to the row; without one they fade in where they belong. */
function _trailRenderTiles(from) {
    const old = _trailTileEl, fresh = [];
    _trailTileEl = {};
    _trailLay.tiles.forEach((o) => {
        let el = old[o.id];
        if (el) delete old[o.id];
        else {
            el = document.createElement('div');
            el.innerHTML = _trailTileHtml(o);
            _trailTilesEl.appendChild(el);
            const src = from && from[o.id];
            // With a place to come from it starts there. Without one it waits where it belongs: for the others to
            // arrive when the trail is coming up (.stay, see the stylesheet), or just to fade in otherwise.
            if (src) _trailPlaceTile(el, { x: src.x + _trailPlaneX(), y: src.y, w: src.w, h: src.h });
            else { _trailPlaceTile(el, _trailTileRect(o)); if (from) el._stay = true; else el.style.opacity = '0'; }
            fresh.push(el);
            // The image file itself, once it has arrived.
            if (!o.ph) {
                const img = el.querySelector('img'), full = new Image();
                full.onload = () => { if (img.isConnected) img.src = full.src; };
                full.src = _imgUrl(o.id);
            }
        }
        // The one in the reader's hand keeps the class that says so: without it the tile took up the row's transitions
        // again at the first change of order, and trailed after the pointer from then on.
        el.className = 'trail-tile' + (o.ph ? ' placeholder-img' : '') + (el._stay ? ' stay' : '')
            + (_trailReorder && _trailReorder.el === el ? ' reordering' : '') + (o.sm ? ' small' : '');
        el.style.zIndex = o.sm ? String(10 + o.nth) : '';   // in a cluster, the later over the earlier
        el.setAttribute('data-id', o.id);
        el.style.setProperty('--trail-cap-w', (o.lw || (isMobile ? 12.75 : 17) * _trailLay.rem) + 'px');
        el._tile = o;
        _trailTileEl[o.id] = el;
    });
    Object.keys(old).forEach((id) => old[id].remove());
    if (fresh.length) void _trailTilesEl.offsetWidth;   // the starting places are in before the row's own are written
    _trailLay.tiles.forEach((o) => {
        const el = _trailTileEl[o.id];
        if (_trailReorder && _trailReorder.el === el) return;   // being dragged: the pointer has it
        _trailPlaceTile(el, _trailTileRect(o));
        el.style.opacity = '';
    });
    _trailDrawArcs();
}

/** An arc under the row between any two tiles the collection links (drawn in _trailFollow). */
function _trailDrawArcs() {
    const byId = _getTagItemById(), t = _trailLay.tiles, out = [];
    const links = (id) => (byId[id] && byId[id].links) || [];
    for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
        if (!links(t[i].id).includes(t[j].id) && !links(t[j].id).includes(t[i].id)) continue;
        if (t[i].sm || t[j].sm) continue;   // not to or from the cluster under a tag being dragged: it has the tag's lines
        out.push('<path class="trail-arc" data-a="' + _esc(t[i].id) + '" data-b="' + _esc(t[j].id) + '"/>');
    }
    _trailArcsEl.innerHTML = out.join('');
}

/* ── Tags ────────────────────────────────────────────────────────────────── */

/** The sidebar's chips that are showing: tag -> { x, y, s }, the left edge, the vertical middle and the scale. */
function _trailChipRects() {
    const out = {};
    if (!_tagSidebarEnabled() || !_tagCloudEl) return out;
    _tagCloudEl.querySelectorAll('.tag-chip:not(.hidden)').forEach((chip) => {
        const r = chip.getBoundingClientRect();
        if (r.width < 1 || r.bottom < 0 || r.top > window.innerHeight) return;
        out[chip.getAttribute('data-tag')] = { x: r.left, y: r.top + r.height / 2, s: parseFloat(chip.style.getPropertyValue('--ts')) || 1, el: chip };
    });
    return out;
}

/** Put a tag at x (its left edge, on the plane), y (its middle) and scale s. The box is drawn at 2rem and scaled,
 *  about its left middle, as the sidebar's chips are. */
function _trailPlaceTag(el, x, y, s) {
    const baseH = __TAG_MAX_REM * _trailLay.rem * __TAG_LINE_EM;
    el.style.setProperty('--tx', x + 'px');
    el.style.setProperty('--ty', (y - baseH / 2) + 'px');
    el.style.setProperty('--ts', s);
    el._at = { x, y, s };   // where it has been put: the sway works from this
}

/** Two numbers between -1 and 1 that depend on nothing but a tag's name. */
function _trailJitter(tag) {
    let h = 2166136261;
    for (let i = 0; i < tag.length; i++) { h ^= tag.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
    return [((h & 0xffff) / 0x7fff) - 1, (((h >>> 16) & 0xffff) / 0x7fff) - 1];
}

/** The tags of what is in the window now, laid out over it. `from` gives new tags a place to start from (the chips'
 *  rects by tag): they are put there first and travel to their place; without one they fade in where they belong. */
function _trailDrawTags(from) {
    if (!_trailLay) return;
    const byId = _getTagItemById();
    const { tiles, mid, tagTop, rem, picH } = _trailLay;
    /* The window is taken to reach about half an item's place in the row further on either side than it does. So an
       item partly past the edge still counts in full, with its lines and its tags as strong as any, and they begin
       to go only about as the last of it leaves, not while half of it still shows. */
    const beyond = (isMobile ? 7 : 9.5) * rem;
    const a = _trailScrollX - beyond, b = _trailScrollX + window.innerWidth + beyond;
    /* A tag's weight, and so its size and its height, counts every item on the trail, in the window or not, so
       neither changes as the row is panned. Where it stands along the row is another matter: over the middle of the
       items that carry it and are in the window now, and it shows only while one is. Its lines go to those, each as
       strong as its item is in the window, so a line fades with an item leaving at the edge. */
    // How much of a picture is inside that wider window, 0 to 1: one half out of it counts half, so tags ease in and out.
    const part = (o) => Math.max(0, Math.min(1, (Math.min(b, o.x + o.w / 2) - Math.max(a, o.x - o.w / 2)) / o.w));
    _trailRel = {};
    const tie = (p, q) => { (_trailRel[p] = _trailRel[p] || new Set()).add(q); (_trailRel[q] = _trailRel[q] || new Set()).add(p); };
    const tags = {};
    tiles.forEach((o) => {
        const v0 = part(o), w = 1;
        ((byId[o.id] && byId[o.id].tags) || []).forEach((raw) => {
            const t = (raw || '').trim();
            if (!t) return;
            const g = tags[t] = tags[t] || { tag: t, of: [], wt: 0, sx: 0, sw: 0, vis: 0 };
            /* The tag in the reader's hand (see Dragging a tag) has every one of its items in full, in the window
               or not: all its lines are drawn, also to the ones that are still to come in from beyond the edge, so
               it shows how many it is bringing and from which side. */
            const v = _trailTagDrag && _trailTagDrag.name === t ? 1 : v0;
            g.only = o.id; g.wt += w; g.sx += o.x * w * v; g.sw += w * v; g.vis = Math.max(g.vis, v);
            if (v > 0) g.of.push({ o, f: v });
            tie('t:' + t, 'i:' + o.id);
        });
    });
    const all = Object.keys(tags).map((t) => tags[t].wt);
    const hi = Math.max(1, ...all), lo = Math.min(hi, ...all);
    const list = Object.keys(tags).map((t) => tags[t]).filter((t) => t.sw > 0);
    const baseH = __TAG_MAX_REM * rem * __TAG_LINE_EM;

    // Elements first, so each tag's width can be read; new ones start at the chip they come from, or unseen.
    const old = _trailTagEl, fresh = [];
    _trailTagEl = {};
    list.forEach((t) => {
        let el = old[t.tag];
        if (el) delete old[t.tag];
        else if (_trailTagGone[t.tag]) {
            // On its way out (below) and wanted again: the same one comes back from where it stands.
            el = _trailTagGone[t.tag].el;
            if (el._held) { el._lag = el._held.lag + _trailView.scrollLeft - el._held.sx; el._held = null; }
            clearTimeout(_trailTagGone[t.tag].timer);
            delete _trailTagGone[t.tag];
            el.classList.remove('gone', 'removing');
        }
        else {
            el = document.createElement('a');
            el.className = 'trail-tag';
            el.setAttribute('data-tag', t.tag);
            /* Not a link (no href), though a click on it goes where one would: a tag is held to be dragged, and a
               link that is held brings up the browser's own business with links, on every platform another (Safari's
               preview and menu, Firefox's link preview, the link lifted off the page to be dropped elsewhere). */
            el.setAttribute('role', 'button');
            el.draggable = false;
            el.textContent = t.tag;
            // Its cross, at the top right corner: takes the tag off the trail, with every item that carries it.
            el.insertAdjacentHTML('beforeend', '<span class="trail-tag-rm" role="button" aria-label="Remove these items from the trail">'
                + '<svg viewBox="0 0 24 24"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg></span>');
            el.style.setProperty('--o', '0');
            _trailTagsEl.appendChild(el);
            t.fresh = true;
            fresh.push(t);
        }
        _trailTagEl[t.tag] = el;
        // How much of it each of its items in the window holds (see _trailTagsFollow): all of it, for a single one.
        el._share = {};
        t.of.forEach(({ o, f }) => { el._share[o.id] = f / t.sw; });
        if (!_trailTagW[t.tag]) _trailTagW[t.tag] = el.offsetWidth;
    });
    /* A tag none of whose items is in the window any longer fades where it stands, on the slow clock, and is taken
       away after that: removed at once it vanished, where every tag that comes in fades. */
    Object.keys(old).forEach((t) => {
        const el = old[t];
        el.classList.add('gone');
        el.style.setProperty('--o', '0');
        // One whose item was taken off the trail stays where it is on the screen while it fades (_trailSyncSx): the
        // row closing up, or gliding to its new end, is not its move to make any more.
        if (el.classList.contains('removing')) el._held = { sx: _trailView.scrollLeft, lag: el._lag || 0 };
        _trailTagGone[t] = { el, timer: setTimeout(() => { el.remove(); if (_trailTagGone[t] && _trailTagGone[t].el === el) delete _trailTagGone[t]; }, _cssMs('--slowTrans', 800) + 40) };
    });

    /* Packed as closely as they read, the tags often fill only the lower part of the room over the row, crowding on a
       tall picture with nothing above them. So the stacks are opened by as much as the room allows, up to three times
       the pitch. How much is told from the trail as a whole (the tallest stack any one item has of tags that are its
       alone), not from what is in the window, so the spacing does not change as the row is panned. */
    const alone = {};
    Object.keys(tags).forEach((k) => { const g = tags[k]; if (g.wt === 1) { const id = g.only; alone[id] = (alone[id] || 0) + 1; } });
    const tallest = Math.max(0, ...Object.keys(alone).map((id) => alone[id]));
    const floorY = mid - picH - 1.9 * rem, room = floorY - tagTop, need = (tallest + 2) * 1.3 * rem;
    const open = Math.max(1, Math.min(3, 0.9 * room / need));
    /* Size and height from the weight: the lightest sit just above a landscape picture's top edge, the heaviest at
       the top. Where two would overlap, the heavier one moves up. */
    list.forEach((t) => {
        // The sidebar's range, whatever the length of the trail: the tags the fewest items carry at its smallest size
        // (0.55, __S_MIN in tag.js), those the most carry at its largest (1.1), the rest between in proportion. Where
        // every tag is carried by as many items as every other (each by one, on a short trail) they are all of the
        // size halfway.
        t.s = hi > lo ? 0.55 + 0.55 * (t.wt - lo) / (hi - lo) : 0.825;
        t.w = _trailTagW[t.tag] * t.s; t.hh = baseH * t.s * 0.8;
        /* Two tags carried by the same items come out at the same place along the row, and all tags of one weight at
           the same height, which reads as a table. So each tag is set a little off, sideways and upward, by an amount
           taken from its own name: always the same for that tag, so nothing oscillates as the row is panned. A tag
           over a single item is left to the fan below. */
        const [jx, jy] = _trailJitter(t.tag);
        // (Told by how many items on the trail carry it, not how many of them are in the window: that changes as the
        // row is panned, and the tag hopped sideways each time it did.)
        t.x = t.sx / t.sw + (t.wt === 1 ? 0 : jx * 1.3 * rem);
        const base = mid - picH - 1.9 * rem;   // mid is the line the pictures stand on; a landscape one is picH tall
        // From the lightest tag on the trail at the bottom to the heaviest at the top, on a curve that gives the light
        // ones, of which there are many, the larger share of the height: a straight scale left the middle empty.
        // And only as much of the height as the weights differ: with a tag or two barely heavier than the rest, as on a
        // short trail, they stay near the others instead of going to the top.
        const rise = hi > lo ? Math.pow((t.wt - lo) / (hi - lo), 0.55) * Math.min(1, (hi - lo) / 3) : 0;
        /* Of the room, four fifths (or as much as the stacks under them take, if that is more): the heaviest stand
           high over the rest but not at the very top, under the buttons. */
        const reach = Math.min(base - tagTop, Math.max(need * open + 4 * rem, 0.8 * (base - tagTop)));
        t.y0 = t.y = Math.max(tagTop, base - rise * reach - (jy + 1) / 2 * 1.3 * rem);
    });
    let placed = [], gap = 0.3 * rem;   // between two, one above the other: room enough for each to read as its own word
    // Side by side they keep more air on a wide window than a phone has to give: there every bit of it is height a
    // stack then needs, and a stack that reaches the top has to step aside (below).
    const air = (isMobile ? 0.8 : 1.1) * rem;
    const clash = (t) => placed.some((o) => Math.abs(o.x - t.x) < (o.w + t.w) / 2 + air && Math.abs(o.y - t.y) < (o.hh + t.hh) / 2 + gap);
    // Nor may one lie on a picture: over a tall one, whether or not that item carries the tag, it stands higher.
    const onPicture = (t) => tiles.some((o) => Math.abs(o.x - t.x) < (o.w + t.w) / 2 + 0.4 * rem && t.y + t.hh / 2 > mid - o.h - 2.3 * rem);
    list.sort((p, q) => p.wt - q.wt || p.x - q.x);
    list.forEach((t) => { t.x1 = t.x; t.y1 = t.y; });
    /* Place them all, and say how many found no room at all. A tag that cannot stand where it belongs looks for the
       nearest free place, and not only straight up: beside its own place too, a step or two to either side (within the
       window), so a crowd over one item opens out sideways and diagonally into the room next to it instead of
       climbing in one column to the top. A step sideways counts as much as the same distance upward. The tags one
       item alone carries stay over it, one above the other: the fan below takes those apart. */
    const place = () => {
        placed = [];
        let none = 0;
        const up = 0.4 * rem, side = 1.6 * rem;
        list.forEach((t) => {
            t.x = t.x1; t.y = t.y1;
            while (onPicture(t) && t.y > tagTop) t.y -= up;
            t.y0 = t.y;
            const lo = a + t.w / 2 + 0.5 * rem, hi = b - t.w / 2 - 0.5 * rem;
            const sides = t.wt === 1 ? [0] : [0, 1, -1, 2, -2, 3, -3];
            let best = null;
            for (let k = 0; k < 200; k++) {
                if (best && k * up >= best.cost) break;
                // Upward, and downward too (a tag that belongs at the top finds the room under it): no higher than the
                // corner buttons leave room, no lower than the lowest tags stand.
                for (let v = -1; v <= (k ? 1 : -1); v += 2) {
                    const y = t.y0 + v * k * up;
                    if (y - t.hh / 2 < tagTop - 0.8 * rem || y > floorY) continue;
                    for (let q = 0; q < sides.length; q++) {
                        const x = t.x1 + sides[q] * side, cost = k * up + Math.abs(sides[q]) * side;
                        if (best && cost >= best.cost) continue;
                        if (sides[q] && hi > lo && (x < lo || x > hi)) continue;
                        t.x = x; t.y = y;
                        if (!clash(t) && !onPicture(t)) best = { x, y, cost };
                    }
                }
            }
            if (best) { t.x = best.x; t.y = best.y; }
            else { t.x = t.x1; t.y = t.y0; none++; }   // nowhere: where it belongs, over another, rather than out of sight
            placed.push(t);
        });
        return none;
    };
    if (open > 1.05) gap = (0.3 + 1.3 * (open - 1)) * rem;
    // Opened that far some may not fit under the top any more: then half as far, and failing that packed closely.
    if (place() && gap > 0.3 * rem) {
        gap = (0.3 * rem + gap) / 2;
        if (place()) { gap = 0.3 * rem; place(); }
    }
    const ties = [];
    list.forEach((t) => t.of.forEach(({ o, f }) => ties.push('<path class="trail-tie" style="--o:' + f.toFixed(3) + '" data-a="' + _esc(o.id) + '" data-b="' + _esc(t.tag) + '"/>')));

    /* Tags that one item alone carries all stand over that item's middle, one above the other. From the second up
       they step aside, left and right in turn, so the stack opens out and their lines fan from the item like a
       flower's stems. Alone on the whole trail, that is, and taken in the order they were placed in: a tag whose
       other items are merely out of the window does not join the fan, since it would leave it again as the row is
       panned, and every tag above it would change sides each time. */
    const stacks = {};
    list.forEach((t) => { if (t.wt === 1) (stacks[t.only] = stacks[t.only] || []).push(t); });
    Object.keys(stacks).forEach((id) => {
        stacks[id].forEach((t, k) => { if (k) t.x += (k % 2 ? -1 : 1) * 1.7 * rem; });
    });

    // New tags that have a chip to come from start there, and the chip itself is taken out of sight for as long.
    fresh.forEach((t) => {
        const src = from && from[t.tag], el = _trailTagEl[t.tag];
        // Its width has been read, so it has a style already, and would glide to this starting place from nowhere.
        el.style.transition = 'none';
        if (!src) { _trailPlaceTag(el, t.x - t.w / 2, t.y, t.s); if (from) el.classList.add('stay'); return; }
        _trailPlaceTag(el, src.x + _trailPlaneX(), src.y, src.s);
        el._came = (t.x - t.w / 2) - (src.x + _trailPlaneX());   // how far sideways it travels: it arrives with some of that way still in it
        el.style.setProperty('--o', '1');
        src.el.classList.add('trail-lift');
    });
    if (fresh.length) void _trailTagsEl.offsetWidth;
    /* A tag whose place has changed (the row was panned, reordered, or lost an item) is not slid there. It is put
       there at once and at the same moment held back by as much (its sway, see Sway below), so it stays where it was
       on the screen and then swings over to the new place as it does behind a moved row. Coming up from the view
       underneath (`from`) the tags travel as the items do instead. */
    const sway = !from && !_trailBusy && _trailSwayOn(), sprung = [];
    list.forEach((t) => {
        const el = _trailTagEl[t.tag], x = t.x - t.w / 2, at = el._at;
        if (sway && !t.fresh && at && (Math.abs(at.x - x) > 0.5 || Math.abs(at.y - t.y) > 0.5)) {
            el._lag = (el._lag || 0) + at.x - x; el._lagY = (el._lagY || 0) + at.y - t.y;
            el._far = (el._far || 0) + Math.hypot(at.x - x, at.y - t.y);   // how far its place has gone from it: the further, the slower it follows
            el.style.setProperty('--lag', el._lag.toFixed(2) + 'px'); el.style.setProperty('--lagY', (el._lagY + (el._dip || 0)).toFixed(2) + 'px');
            el.style.transition = 'none';
            sprung.push(el);
        }
        else el.style.transition = '';
        el.classList.remove('hl');
        el.style.setProperty('--shift', '0px');
        _trailPlaceTag(el, x, t.y, t.s);
        el.style.setProperty('--o', t.vis.toFixed(3));   // as visible as the most visible picture that carries it
        el.style.zIndex = String(1000 - Math.min(999, t.wt));   // where two overlap, the rarer (and smaller) one is on top
    });
    if (sprung.length) {
        void _trailTagsEl.offsetWidth;
        sprung.forEach((el) => { el.style.transition = ''; });
        _trailSwayKick();
    }
    _trailPlane.classList.remove('focus', 'tag-focus');
    _trailTiesEl.innerHTML = ties.join('');
    /* The lines are new elements with no path yet: drawn here, in this same frame, and not left to the loop below,
       which may have had its turn in this frame already, so that a row redrawn every frame (scrolled under a tag
       being dragged) showed no lines at all. And a tag in the hand keeps what marks it and its items out, which
       the redraw has just taken off: whoever asked for the redraw (the scroller itself, for one). */
    _trailDrawLines();
    _trailMapDraw();
    if (_trailTagDrag && _trailTagEl[_trailTagDrag.name]) {
        const held = _trailTagEl[_trailTagDrag.name];
        _trailFocus(null, held);
        held.classList.add('dragging');
        held.classList.toggle('doomed', !!_trailTagDrag.doomed);
    }
    _trailFollow(_cssMs('--slowTrans', 800) + 150);
}

/* ── The row in small ───────────────────────────────────────────────────────
   Between the view switcher and the shuffle button: a square for each item of the trail, in the row's order. Those
   in the window are --fg2 and the rest --gray, and one cut by the window's edge is both, divided as the item is: how many there are, and where in them
   the window stands. Not a control. */
let _trailMapEl = null;
/** While a tag is pointed at (or held): the squares of the items that carry it are marked, in --fg (see
 *  #trail-map.peek in the stylesheet). Without `rel` the squares are as ever. */
function _trailMapPeek(rel) {
    if (!_trailMapEl || !_trailLay) return;
    _trailMapEl.classList.toggle('peek', !!rel);
    _trailLay.tiles.forEach((o, i) => { const el = _trailMapEl.children[i]; if (el) el.classList.toggle('hl', !!rel && rel.has('i:' + o.id)); });
}
function _trailMapDraw() {
    if (!_trailLay) return;
    if (_trailMapEl) _trailMapEl.classList.remove('peek');
    if (!_trailMapEl) {
        _trailMapEl = document.createElement('div');
        _trailMapEl.id = 'trail-map';
        _trailMapEl.setAttribute('aria-hidden', 'true');
        document.body.appendChild(_trailMapEl);
    }
    const tiles = _trailLay.tiles, rem = _trailLay.rem, W = window.innerWidth;
    const m = document.getElementById('mode-btn'), sh = document.getElementById('shuffle-btn');
    const a = m ? m.getBoundingClientRect() : null, b = sh ? sh.getBoundingClientRect() : null;
    const left = (a && a.width ? a.right : 0) + rem, right = (b && b.width ? b.left : W) - rem, room = right - left;
    if (room < 2 * rem || !a || !a.height) { _trailMapEl.style.display = 'none'; return; }
    _trailMapEl.style.display = '';
    _trailMapEl.style.left = left + 'px';
    _trailMapEl.style.width = room + 'px';
    _trailMapEl.style.top = (a.top + a.height / 2) + 'px';
    // As large as half a rem, and smaller where that many do not fit side by side, with a gap of half a square.
    const n = tiles.length, size = Math.max(1.5, Math.min(0.5 * rem, room / (1.5 * n)));
    _trailMapEl.style.setProperty('--s', size.toFixed(2) + 'px');
    if (_trailMapEl.children.length !== n) _trailMapEl.innerHTML = new Array(n + 1).join('<i></i>');
    const x0 = _trailScrollX, x1 = x0 + W;
    tiles.forEach((o, i) => {
        // The part of the item that is in the window, as the same part of its square: from --a to --b across it.
        const l = o.x - o.w / 2, w = Math.max(1, o.w), el = _trailMapEl.children[i];
        const from = Math.max(0, Math.min(1, (x0 - l) / w)), to = Math.max(from, Math.min(1, (x1 - l) / w));
        el.style.setProperty('--a', (from * 100).toFixed(1) + '%');
        el.style.setProperty('--b', (to * 100).toFixed(1) + '%');
        // (Those a tag in the hand has gathered: smaller, closer and a little raised, as in the row.)
        el.className = (to - from > 0.995 ? 'in' : '') + (o.sm ? ' sm' : '');
    });
    // Only while some of them are not, or not wholly, in the window: with all in sight there is nothing to say.
    _trailMapEl.classList.toggle('all', !_trailMapEl.querySelector('i:not(.in)'));
}

/** While tags or tiles are moving, the lines between them are redrawn every frame from where both ends are at that
 *  moment, so the curves bend along. */
let _trailFollowUntil = 0, _trailFollowing = false;
function _trailDrawLines() {
        /* The arcs are drawn on the plane and scroll with it, as the items do. The tags' lines are drawn where their
           own layer stands: on the plane too, or, while the sway is on, held to the window as the tags' layer is (see
           #trail-plane.sway #trail-ties), so that both are moved by script alone and a line's end stays on its tag. */
        const left = _trailView.getBoundingClientRect().left, sx = _trailView.scrollLeft - left;
        const tx = -_trailTiesEl.getBoundingClientRect().left;
        _trailTiesEl.querySelectorAll('.trail-tie').forEach((l) => {
            const tag = _trailTagEl[l.getAttribute('data-b')], tile = _trailTileEl[l.getAttribute('data-a')];
            if (!tag || !tile) return;
            const r = tag.getBoundingClientRect(), q = tile.getBoundingClientRect();
            const x0 = r.left + r.width / 2 + tx, y0 = r.bottom - r.height * 0.14, x1 = q.left + q.width / 2 + tx, y1 = q.top - 2, m = (y0 + y1) / 2;
            l.setAttribute('d', 'M' + x0 + ' ' + y0 + ' C' + x0 + ' ' + m + ' ' + x1 + ' ' + m + ' ' + x1 + ' ' + y1);
        });
        _trailArcsEl.querySelectorAll('.trail-arc').forEach((l) => {
            const p = _trailTileEl[l.getAttribute('data-a')], q = _trailTileEl[l.getAttribute('data-b')];
            if (!p || !q) return;
            const pr = p.getBoundingClientRect(), qr = q.getBoundingClientRect();
            const xa = pr.left + pr.width / 2 + sx, xb = qr.left + qr.width / 2 + sx, ya = pr.bottom + 2, yb = qr.bottom + 2;
            /* Half an ellipse hung between the two: a half circle where the room under the row allows it, so it reads
               as round, and never shallower than the captions are tall, so the bend shows below the text; between
               items far apart it flattens to the depth the window leaves. */
            const rem = _trailLay.rem, y = Math.max(ya, yb), rx = Math.abs(xb - xa) / 2;
            const room = Math.max(6 * rem, window.innerHeight - 1.2 * rem - y);
            const ry = Math.min(room, Math.max(6 * rem, rx));
            l.setAttribute('d', 'M' + xa + ' ' + ya + ' L' + xa + ' ' + y + ' A' + rx + ' ' + ry + ' 0 0 ' + (xb > xa ? 0 : 1) + ' ' + xb + ' ' + y + ' L' + xb + ' ' + yb);
        });
}
function _trailFollow(ms) {
    _trailFollowUntil = Math.max(_trailFollowUntil, performance.now() + ms);
    const step = () => {
        _trailDrawLines();
        if (_trailOpen && performance.now() < _trailFollowUntil && !document.hidden) requestAnimationFrame(step);
        else _trailFollowing = false;
    };
    if (_trailFollowing) return;
    _trailFollowing = true;
    step();
}

/* The row scrolls as any page does: #trail-view is the scroller and the plane is as wide as the row, so a finger
   flicks it with the browser's own momentum, and a trackpad's sideways swipe moves it. _trailScrollX is where it
   stands, kept by the scroll listener below; the wheel, a drag with the mouse and the arrow keys write the scroller's
   position through _trailScrollTo. */
function _trailScrollTo(x) {
    _trailScrollX = Math.max(0, Math.min(_trailMaxScroll, x));
    if (Math.abs(_trailView.scrollLeft - _trailScrollX) > 0.5) _trailView.scrollLeft = _trailScrollX;
    _trailSyncSx();
    if (_trailOpen && !_trailBusy) _trailDrawTags(null);
}
/** The arrow keys' way of moving the row: it is not put at its new place but eases over to it, quickly at first and
 *  ever slower as it arrives. A key pressed again, or held, moves the place it is heading for further on. Anything
 *  else that moves the row meanwhile (a wheel, a drag) takes over, and this lets go. */
let _trailGlideTo = null, _trailGlideAt = 0, _trailGlideLast = 0;
function _trailGlideBy(dx) {
    const going = _trailGlideTo !== null;
    _trailGlideTo = Math.max(0, Math.min(_trailMaxScroll, (going ? _trailGlideTo : _trailScrollX) + dx));
    if (_still()) { _trailScrollTo(_trailGlideTo); _trailGlideTo = null; return; }
    if (going) return;
    _trailGlideAt = performance.now();
    _trailGlideLast = _trailScrollX;
    const step = (now) => {
        if (_trailGlideTo === null) return;
        if (!_trailOpen || _trailBusy || Math.abs(_trailScrollX - _trailGlideLast) > 1) { _trailGlideTo = null; return; }
        const dt = Math.min(50, now - _trailGlideAt), left = _trailGlideTo - _trailScrollX;
        _trailGlideAt = now;
        if (Math.abs(left) < 0.5) { _trailScrollTo(_trailGlideTo); _trailGlideTo = null; _trailDrawLines(); return; }
        _trailScrollTo(_trailScrollX + left * (1 - Math.exp(-dt / MID_MS)));
        _trailGlideLast = _trailScrollX;
        _trailDrawLines();   // in this frame: the tags' lines were just made anew, and are without a shape until drawn
        requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}
/* ── Sway ────────────────────────────────────────────────────────────────────
   The tags do not go with the row at once when it is moved. Each stays where it was on the screen and is drawn after
   by its lines, as a water plant is by its stem: it swings back over its item with a lag, past it and back again,
   each time by less, until it is still. The higher a tag stands over the row the longer its stem, the further it
   can hang back and the slower it comes round, so a moved row is followed by its tags from the bottom up. The same
   when a tag's own place changes (an item reordered or removed, see _trailDrawTags): it swings over to the new one.
   Kept apart from a tag's place (--tx, --ty): the lag is an offset of its own (--lag and --lagY, the element's
   translate), which no transition is set on. */
const TRAIL_SWAY = true;         // false: the tags go with the row as the items do
const TRAIL_SWAY_DAMP = 0.72;    // 1 comes to rest without swinging past; the lower, the longer it goes on swinging
const TRAIL_SWAY_NEAR = 1.4;     // seconds for one swing there and back, for a tag just over the items
const TRAIL_SWAY_HIGH = 4;       // and for one at the top of the room over the row: as slow as under water
let _trailSwaying = false, _trailSwayX = 0, _trailSwayAt = 0;
/* The tags' layer does not scroll with the plane. A browser scrolls on a thread of its own, ahead of the page's
   scripts by a frame or so (mobile Safari most of all), and a tag that is moved against the scrolling by script, to
   hang back, then shook between the two. So while the sway is on the layer is held to the window's edge (sticky, see
   #trail-plane.sway #trail-tags) and moved by script alone, by as much as the row is scrolled: this number. */
let _trailSx = 0;
function _trailSyncSx() {
    if (!_trailView) return;
    _trailSx = _trailView.scrollLeft;
    _trailTagsEl.style.setProperty('--sx', _trailSx + 'px');
    // The fading tags of a removed item do not go with the row (see _trailDrawTags).
    Object.keys(_trailTagGone).forEach((t) => { const e = _trailTagGone[t].el; if (e._held) e.style.setProperty('--lag', (e._held.lag + _trailSx - e._held.sx).toFixed(2) + 'px'); });
}
function _trailSwayOn() {
    return TRAIL_SWAY && !_still() && !_prefersReducedMotion();
}
function _trailSwayStop() {
    Object.keys(_trailTagEl).forEach((t) => {
        const e = _trailTagEl[t];
        if (e._lag || e._lagY) { e.style.setProperty('--lag', '0px'); e.style.setProperty('--lagY', '0px'); }
        e._lag = e._lagY = e._vel = e._velY = e._pull = e._far = e._dip = e._dragX = e._dragY = e._holdX = e._holdY = 0;
    });
    _trailSwayX = _trailView ? _trailView.scrollLeft : 0;
    _trailSyncSx();
}
function _trailSwayKick() {
    if (_trailSwaying || !_trailOpen || !_trailLay || !_trailSwayOn()) return;
    _trailSwaying = true;
    _trailSwayAt = performance.now();
    const step = (now) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - _trailSwayAt) / 1000));
        _trailSwayAt = now;
        if (!_trailOpen || _trailBusy || !_trailLay || document.hidden) { _trailSwayStop(); _trailSwaying = false; return; }
        _trailSyncSx();
        const x = _trailSx, d = x - _trailSwayX, rem = _trailLay.rem;
        _trailSwayX = x;
        const foot = _trailLay.mid - _trailLay.picH, room = Math.max(1, foot - _trailLay.tagTop);
        let more = Math.abs(d) > 0.01;
        Object.keys(_trailTagEl).forEach((t) => {
            const e = _trailTagEl[t];
            if (!e._at) return;
            // Its stem: how far it stands over the row. The nearest swing quickest and the highest slowest
            // (TRAIL_SWAY_NEAR, TRAIL_SWAY_HIGH), and those between in proportion.
            const stem = Math.max(0, foot - e._at.y), h = Math.min(1, stem / room);
            if (e._swayJ === undefined) e._swayJ = _trailJitter(t)[0];
            let lag = e._lag || 0, vel = e._vel || 0, lagY = e._lagY || 0, velY = e._velY || 0;
            /* A tag whose place has gone a long way from it (an item came into the window or left it, and the tag
               stands over the middle of a different set now) crosses slowly and without swinging past: up to three
               times as long, the more of that way is still ahead of it. Near the end it is back to its own sway. */
            const far = Math.min(1, Math.min(e._far || 0, Math.hypot(lag, lagY)) / (12 * rem));
            const w0 = 2 * Math.PI / ((TRAIL_SWAY_NEAR + (TRAIL_SWAY_HIGH - TRAIL_SWAY_NEAR) * h) * (1 + 0.1 * e._swayJ) * (1 + 2 * far)), reach = stem * 0.9 + 1.5 * rem;
            let damp = TRAIL_SWAY_DAMP + (1 - TRAIL_SWAY_DAMP) * far;
            // The one in the reader's hand (see Dragging a tag) comes after the pointer on a shorter clock than any
            // stem swings on, and barely past it: still behind, as through water, but not seconds behind.
            const held = _trailTagDrag && _trailTagDrag.name === t;
            let w = w0;
            if (held) { w = 2 * Math.PI / TRAIL_TAGDRAG_S; damp = 0.85; }
            // The row moved by d: the tag stays where it was on the screen, as far as its stem lets it hang back.
            if (d) { const to = lag + d; lag = Math.abs(to) > reach && Math.abs(to) > Math.abs(lag) ? Math.sign(to) * Math.max(Math.abs(lag), reach) : to; }
            // It rests over its place, or a little towards the item pointed at (_pull, see the hover), or after an item
            // of its own that is being dragged (_dragX and _dragY, see _trailTagsFollow).
            const rest = (e._pull || 0) + (e._dragX || 0) + (e._holdX || 0), restY = (e._dragY || 0) + (e._holdY || 0);
            vel += (-w * w * (lag - rest) - 2 * damp * w * vel) * dt;
            lag += vel * dt;
            // Up and down (only a changed place sets it off) it comes to rest sooner: a stem swings, it does not bounce.
            velY += (-w * w * (lagY - restY) - 2 * (held ? damp : 0.7) * w * velY) * dt;
            lagY += velY * dt;
            if (Math.abs(lag - rest) < 0.1 && Math.abs(vel) < 1) { lag = rest; vel = 0; e._far = 0; } else more = true;
            if (Math.abs(lagY - restY) < 0.1 && Math.abs(velY) < 1) { lagY = restY; velY = 0; } else more = true;
            /* Hanging back it also comes down a little, as the tip of a stem does when it leans: along the arc a stem
               of its length would draw. So a moved row is followed on a slant, not on a level line. */
            /* Gently, though: by a third of that arc, and coming to it over about half a second rather than with the
               drag itself, so a tag near its item (a short stem, which leans far at once) does not drop as the row
               starts to move. */
            // (Not the one in the hand: that is where the pointer has it, however far its place in the row is from there.)
            const lean = Math.min(Math.abs(lag), 0.95 * stem), want = stem > 1 && !held ? 0.3 * (stem - Math.sqrt(stem * stem - lean * lean)) : 0;
            const dip = Math.abs(want - (e._dip || 0)) < 0.1 ? want : (e._dip || 0) + (want - (e._dip || 0)) * (1 - Math.exp(-dt / 0.5));
            if (dip !== want) more = true;
            if (lag !== e._lag) e.style.setProperty('--lag', lag.toFixed(2) + 'px');
            e.style.setProperty('--lagY', (lagY + dip).toFixed(2) + 'px');
            e._dip = dip;
            e._lag = lag; e._vel = vel; e._lagY = lagY; e._velY = velY;
        });
        _trailDrawLines();   // the lines bend along, in this same frame: left to their own loop they came a frame behind the tags
        if (more) requestAnimationFrame(step); else _trailSwaying = false;
    };
    requestAnimationFrame(step);
}

/** An item is being dragged, by dx and dy from its place in the row: its tags go after it, as plants drawn by the
 *  stem. Each by the share of it that the item holds: a tag of this item alone goes all the way sideways, one that
 *  other items in the window carry too is held back by them and goes only its part. Downward (an item on its way
 *  off the trail) they follow by less than the item goes. (0, 0) lets them all swing back. */
function _trailTagsFollow(id, dx, dy) {
    const sway = _trailSwayOn();
    Object.keys(_trailTagEl).forEach((t) => {
        const e = _trailTagEl[t], share = (dx || dy) && e._share ? (e._share[id] || 0) : 0;
        e._dragX = share * dx;
        e._dragY = share * dy * 0.6;
        if (sway) return;
        // Without the sway (motion reduced) they are simply put there.
        e.style.setProperty('--lag', e._dragX.toFixed(2) + 'px');
        e.style.setProperty('--lagY', e._dragY.toFixed(2) + 'px');
    });
    if (sway) _trailSwayKick(); else _trailFollow(100);
}

if (_trailView) _trailView.addEventListener('scroll', () => {
    _trailSyncSx();
    _trailSwayKick();
    const x = _trailView.scrollLeft;
    if (Math.abs(x - _trailScrollX) < 0.5) return;   // written by _trailScrollTo, which has drawn the tags already
    _trailScrollX = x;
    if (_trailOpen && !_trailBusy) _trailDrawTags(null);
}, { passive: true });

/* ── Coming and going ───────────────────────────────────────────────────── */

/** Where the view underneath has each item's picture now (viewport rects by id), for those in the window. */
function _trailViewRects() {
    const all = _stubCaptureRects(), out = {}, W = window.innerWidth, H = window.innerHeight;
    Object.keys(all).forEach((id) => {
        const r = all[id];
        if (r.x + r.w > 0 && r.x < W && r.y + r.h > 0 && r.y < H) out[id] = r;
    });
    return out;
}
function _trailDropLifts() {
    document.querySelectorAll('.trail-lift').forEach((el) => el.classList.remove('trail-lift'));
}

/** The address of the view underneath. #trail says nothing of it, so the trail keeps it: read from the address
 *  when the trail comes up from the button, and otherwise what the router last put on screen. */
function _trailUnderAddress(fromAddress) {
    if (fromAddress) return _shownBase || '';
    const a = _parseAddress();
    return a.trails ? (_shownBase || '') : _formatAddress({ ...a, about: false, image: false });
}
const _trailBarePath = () => window.location.pathname + window.location.search;
/** The view the trail came up over, by its address. Not the view mode in force: on a phone an item open underneath
 *  is a mode of its own, whichever of the three views it was opened in, and asked that way the answer was always the
 *  map, so an item or a tag chosen on the trail there went to the map, and closing the item ended up on it. */
function _trailUnderView() {
    const v = _parseAddress(_trailUnder).view;
    return v === 'list' || v === 'grid' ? v : 'map';
}

/* The trail's address names the trail itself, item by item (#trail/s:…), so the bar always holds a link to what is
   shown, and every change made here (an item taken off, the order changed) is a history entry of its own: Back
   undoes it, Forward does it again. An entry the reader's own trail wrote is marked as theirs (TRAIL_MINE), since a
   trail in an address that differs from theirs is otherwise somebody else's, from a link, and taken over as it is
   (see _trailRoute). */
const TRAIL_MINE = { trailOwn: true };
const _trailAddress = () => _formatAddress({ trails: true, s: _trailEncode(_trailList()) });
/** After a change to the trail on show: its new address, as a new entry. */
function _trailWriteEdit() {
    if (!_trailOpen || _trailList().length < 1 || !_parseAddress().trails) return;
    const h = _trailAddress();
    if (window.location.hash !== h) history.pushState(TRAIL_MINE, '', h);
}

/** Bring the trail up over the view that is open. What has a place in that view travels from it; the rest appears
 *  once that has arrived. From the button or the key the address becomes #trail, as a new history entry;
 *  the router passes fromAddress, since then the address already says so. */
function _trailShow(fromAddress) {
    // From the button it is the reader's own trail; the router has set a shared one up before it calls.
    const turned = _trailTurned;   // back up after a turn of the screen (see the mode hook at the end)
    _trailTurned = false;
    if (_trailOpen || _trailBusy || !_appBooted || _trailList().length < 1) return;
    if (lightboxOpen) closeLightbox(true);
    if (infoIsOpen()) closeInfo(false);
    _cancel('trail.done', 'trail.reveal', 'trail.show');
    _tipHide();
    _trailUnder = _trailUnderAddress(fromAddress);
    try { sessionStorage.setItem(TRAIL_UNDER_STORE, _trailUnder); } catch (e) {}
    if (!fromAddress) history.pushState(TRAIL_MINE, '', _trailAddress());
    // With the phone page's motion off (core.js, MOTION ON A PHONE) the trail is simply there, and simply gone.
    const still = _still() || turned;
    const rects = still ? null : _trailViewRects(), chips = still ? null : _trailChipRects();
    _trailOpen = true;
    _trailBusy = !still;
    _trailTileEl = {}; _trailTagEl = {}; Object.keys(_trailTagGone).forEach((t) => clearTimeout(_trailTagGone[t].timer)); _trailTagGone = {}; _trailTagW = {};
    _trailTilesEl.innerHTML = ''; _trailTagsEl.innerHTML = ''; _trailTiesEl.innerHTML = '';
    _trailView.hidden = false;
    _trailView.classList.remove('reveal', 'hide', 'leaving', 'lifting');
    if (!still) _trailView.classList.add('pre', 'flying');
    _trailLayout();
    /* The row opens on its latest end, where the item just selected is, whenever something has joined it since it
       was last seen (and the first time). Otherwise, coming back from an item or a tag chosen here, it is where it
       was left, as far as it still reaches. */
    const latest = _trailLay.tiles.length ? _trailLay.tiles[_trailLay.tiles.length - 1].id : '';
    if (latest !== _trailSeenLatest) _trailScrollX = _trailMaxScroll;
    _trailSeenLatest = latest;
    _trailScrollX = Math.max(0, Math.min(_trailMaxScroll, _trailScrollX));
    _trailView.scrollLeft = _trailScrollX;
    _trailPlane.classList.toggle('sway', _trailSwayOn());
    _trailSyncSx();
    // The pictures that have a tile coming for them step out, so each is seen once, travelling.
    if (rects) _trailLay.tiles.forEach((o) => { if (rects[o.id]) { const img = _viewPicture(o.id); if (img) img.classList.add('trail-lift'); } });
    _trailRenderTiles(rects);
    _trailDrawTags(chips);
    void _trailView.offsetWidth;
    _trailView.classList.add('on');
    document.body.classList.add('trail-open');
    _trailCrossTip(true);
    document.documentElement.classList.add('trail-noscroll');   // after the places were read: see the stylesheet
    _updateDocTitle();
    // Settled: from here the views underneath are out of sight on a phone (see body.trail-settled in the stylesheet).
    if (still) { document.body.classList.add('trail-settled'); _trailPeek(false); return; }
    // The ground covers the view first, then the travellers set off (see #trail-view.pre.flying in the stylesheet).
    const moveMs = _cssMs('--slowTrans', 800), coverMs = _cssMs('--quickTrans', 200);
    _trailFollow(coverMs + moveMs + 150);
    _after('trail.done', () => {
        // The travellers are in: now the rest, at half the move's length, as an item a filter adds comes in.
        _trailBusy = false;
        _trailSwayStop();   // from where the row stands now
        /* And the tags do not stop dead on arriving: each drifts a little past its place the way it came (those that
           only appeared, a touch to one side or the other) and sways to rest, as after any move of the row. */
        if (_trailSwayOn()) {
            const most = 2 * _trailLay.rem;
            Object.keys(_trailTagEl).forEach((t) => {
                const e = _trailTagEl[t], by = e._came ? Math.max(-most, Math.min(most, e._came * 0.06)) : _trailJitter(t)[0] * 0.3 * _trailLay.rem;
                e._came = 0;
                e._vel = by * 2.5;   // about that far past, at the sway's pace
            });
            _trailSwayKick();
        }
        _trailPeek(false);   // the preview the button gave while pointed at: the trail itself is up now
        document.body.classList.add('trail-settled');
        _trailView.classList.remove('pre', 'flying');
        _trailView.classList.add('reveal');
        _trailFollow(moveMs);
        _after('trail.reveal', () => {
            _trailView.classList.remove('reveal');
            _trailView.querySelectorAll('.stay').forEach((el) => { el.classList.remove('stay'); el._stay = false; });
        }, moveMs / 2 + 40);
    }, coverMs + moveMs + 40);
}

/** Leave the trail. With a target (address parts: a view and an item, or a tag) the address is routed under the
 *  layer first, as boot routes one, without transitions; without one the view underneath is as it was. Then what
 *  has no place in that view fades, after it the rest travels to where the view has it, and last the ground lifts
 *  and the view itself comes up around what has arrived. `instant` is for the
 *  other controls, whose own action follows with its own transition. `keepAddress` is the router's: the address
 *  already says where to. `bring` names items the list or the grid should be scrolled to once it is routed. */
function _trailClose(target, instant, keepAddress, bring) {
    if (!_trailOpen || (_trailBusy && !instant)) return;
    _cancel('trail.done', 'trail.route', 'trail.reveal', 'trail.show');
    _trailSwayStop();   // each tag over its place before any of them leaves
    document.body.classList.remove('trail-settled');
    if (_still()) {
        /* With the phone page's motion off the trail goes at once, and an item or a tag chosen on it is then an address like any other,
           routed the way the page routes Back and Forward: nothing is routed under a layer, and nothing travels. */
        const h = target ? _formatAddress(target) : null;
        if (!target && !keepAddress && _parseAddress().trails) {
            if (instant) history.replaceState(null, '', _trailUnder || _trailBarePath());
            else history.pushState(null, '', _trailUnder || _trailBarePath());
        }
        const under = _trailUnder;
        _trailEnd();
        if (target) {
            history.pushState(null, '', h || _trailBarePath());
            if (h !== under) handleHashChange(false);
            if (bring && bring.length) _after('trail.route', () => _trailBringIntoView(bring), 350);
        }
        return;
    }
    _trailBusy = true;
    _trailView.classList.remove('pre', 'reveal');
    _trailView.classList.add('leaving', 'flying');
    let routed = false;
    if (target && !instant) {
        const h = _formatAddress(target);
        history.pushState(null, '', h || _trailBarePath());
        if (h !== _trailUnder) {
            _trailDropLifts();
            document.body.classList.add('notransition');
            _trailRouting = true;
            try { handleHashChange(true); } finally { _trailRouting = false; }
            if (!_isPanelView()) update();
            routed = true;
        }
    } else if (!keepAddress && _parseAddress().trails) {
        // The address goes back to the view's own: a new entry when the reader left the trail, in place when another
        // control is about to write its own.
        if (instant) history.replaceState(null, '', _trailUnder || _trailBarePath());
        else history.pushState(null, '', _trailUnder || _trailBarePath());
    }
    const move = () => {
        /* Leaving an open item for the map runs the map's own animated exit, whatever the route asks for, and the item
           was still shrinking from its size in the detail as its place was read here: its tile grew to that size and
           then gave way to the small picture. Unseen under the layer, so it is ended first (see _finishMapMotion). */
        if (routed) _finishMapMotion();
        const rects = _trailViewRects(), chips = _trailChipRects(), sx = _trailPlaneX();
        Object.keys(_trailTileEl).forEach((id) => {
            const el = _trailTileEl[id], r = rects[id];
            if (!r) return;
            const img = _viewPicture(id);
            if (img) img.classList.add('trail-lift');
            _trailPlaceTile(el, { x: r.x + sx, y: r.y, w: r.w, h: r.h });
        });
        Object.keys(_trailTagEl).forEach((t) => {
            const el = _trailTagEl[t], c = chips[t];
            if (!c) return;
            c.el.classList.add('trail-lift');
            _trailPlaceTag(el, c.x + sx, c.y, c.s);
            el.style.setProperty('--o', '1');
        });
        const moveMs = _cssMs('--slowTrans', 800);
        _trailFollow(moveMs + 100);
        document.body.classList.remove('trail-open');
        _trailCrossTip(false);
        _updateDocTitle();
        // Last, once they have arrived: the ground lifts and the rest of the view comes up around them, at half the
        // move's length, as the rest of the trail did around what travelled in.
        _after('trail.done', () => {
            _trailView.classList.add('lifting');
            _trailView.classList.remove('on');
            _after('trail.done', _trailEnd, moveMs / 2 + 40);
        }, moveMs + 20);
    };
    const leave = () => {
        document.documentElement.classList.remove('trail-noscroll');   // before the places are read
        if (routed && bring && bring.length) _trailBringIntoView(bring);
        if (routed) {
            if (typeof _updateTagCloud === 'function') _updateTagCloud();
            void document.body.offsetWidth;
            document.body.classList.remove('notransition', 'animated', 'stagger-reveal');
        }
        if (instant) { _trailEnd(); return; }
        // First out: what the view underneath has no place for, with the captions and the lines.
        if (routed) _finishMapMotion();
        const rects = _trailViewRects(), chips = _trailChipRects();
        Object.keys(_trailTileEl).forEach((id) => _trailTileEl[id].classList.toggle('stay', !rects[id]));
        Object.keys(_trailTagEl).forEach((t) => {
            _trailTagEl[t].style.setProperty('--shift', '0px');
            _trailTagEl[t].classList.toggle('stay', !chips[t]);
        });
        _trailPlane.classList.remove('focus', 'tag-focus');
        _trailView.classList.add('hide');
        _after('trail.done', move, _cssMs('--quickTrans', 200) + 10);
    };
    // A moment for the routed view to lay itself out, on a timer so a hidden window does not hold it up.
    if (routed) _after('trail.route', leave, 60); else leave();
}

/** Leave for another of the three views: with the selection the view underneath had, and without its tag filter or
 *  search, so the view chosen shows the whole collection. On a phone an item that is selected fills the page, which
 *  is not what choosing a view asks for: there the view comes up with nothing open, and the list or the grid stands
 *  where that item is. */
function _trailCloseToView(view) {
    const a = _parseAddress(_trailUnder), was = isMobile ? a.i : '';
    _trailClose({ ...a, view, i: isMobile ? '' : a.i, t: '', q: '', y: '', about: false, trails: false, image: false, s: '' },
        false, false, was ? [was] : null);
}

/** Scroll the list or the grid, just routed under the layer, to where these items are: in the middle of the window
 *  when they fit, and otherwise the first near the top. So a tag chosen on the trail lands on the item that showed it
 *  there, which then travels to its row or card, rather than on the top of the filtered view. */
function _trailBringIntoView(ids) {
    if (!_isPanelView()) return;
    const sel = viewMode === 'list' ? '#list-view .list-item:not(.list-out)' : '#grid-view .grid-card:not(.grid-out)';
    let top = Infinity, bottom = -Infinity;
    ids.forEach((id) => {
        const el = document.querySelector(sel + '[data-id="' + CSS.escape(id) + '"]');
        const r = el ? el.getBoundingClientRect() : null;
        if (!r || r.height < 1) return;
        top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom);
    });
    if (top === Infinity) return;
    const H = window.innerHeight, lead = 6 * _rootRemPx();
    const offset = (bottom - top <= H - 2 * lead) ? (H - (bottom - top)) / 2 : lead;
    window.scrollTo(0, Math.max(0, (window.scrollY || 0) + top - offset));
}

/** The top right cross says what it does while the trail is up, and what it did before once it is gone. */
let _trailCrossTipWas = null;
function _trailCrossTip(on) {
    const el = document.getElementById('search-cancel-btn');
    if (!el) return;
    if (on) {
        if (_trailCrossTipWas === null) _trailCrossTipWas = { tip: el.getAttribute('data-tip'), label: el.getAttribute('aria-label') };
        el.setAttribute('data-tip', 'Return to previous view (Esc)');
        el.setAttribute('aria-label', 'Return to previous view');
    } else if (_trailCrossTipWas) {
        el.setAttribute('data-tip', _trailCrossTipWas.tip || '');
        el.setAttribute('aria-label', _trailCrossTipWas.label || '');
        _trailCrossTipWas = null;
    }
}

function _trailEnd() {
    _cancel('trail.done', 'trail.route', 'trail.reveal');
    _trailDropLifts();
    _trailView.hidden = true;
    _trailView.classList.remove('on', 'leaving', 'flying', 'pre', 'reveal', 'hide', 'lifting');
    document.body.classList.remove('trail-open', 'trail-settled');
    _trailTagDrag = null;
    _trailView.classList.remove('tag-dragging');
    _trailCrossTip(false);
    document.documentElement.classList.remove('trail-noscroll');
    _trailTilesEl.innerHTML = ''; _trailTagsEl.innerHTML = ''; _trailTiesEl.innerHTML = ''; _trailArcsEl.innerHTML = '';
    _trailTileEl = {}; _trailTagEl = {}; Object.keys(_trailTagGone).forEach((t) => clearTimeout(_trailTagGone[t].timer)); _trailTagGone = {};
    _trailOpen = false;
    _trailBusy = false;
    _trailLay = null;
    _trailSyncButton();
    _updateDocTitle();
}

/** What answers a press that toggles the trail. Coming up, the trail button. Going, the view it goes back to: its
 *  segment in the switcher lights up, as when that view is chosen there (on a phone too, where the switcher is
 *  shown over the trail). */
function _trailLeavingByPress() {
    // Not where the trail gives way to an item's detail on a phone: no view is shown there, and no switcher.
    if (isMobile && _parseAddress(_trailUnder).i) return false;
    return _trailOpen && !_trailUndo && !_trailView.classList.contains('leaving');
}
function _trailPressTarget() {
    if (!_trailLeavingByPress()) return _trailBtn;
    return document.querySelector('#mode-btn .view-seg[data-view="' + _trailUnderView() + '"]') || _trailBtn;
}
/** Light the view the trail is about to give way to, for a way out that is not the trail button: Escape, the cross. */
function _trailLightReturn() {
    const seg = _trailPressTarget();
    if (seg !== _trailBtn && !_trailBusy) _pressFeedback(seg);
}
/* The button's own press (every button lights on pointerdown, components.js) is taken off it again in that case and
   given to the segment. Registered after that listener, so it runs after it. */
if (_trailBtn) _trailBtn.addEventListener('pointerdown', () => {
    if (!_trailLeavingByPress()) return;
    const seg = _trailPressTarget();
    if (seg === _trailBtn) return;
    if (_trailBtn._recentPressTimer) { clearTimeout(_trailBtn._recentPressTimer); _trailBtn._recentPressTimer = null; }
    _trailBtn.classList.remove('recent-press');
    _pressFeedback(seg);
}, { passive: true });
let _trailWant = '';   // 'open' or 'close': asked for while the trail was still coming or going, and done once it has
function _trailToggle() {
    if (_trailUndo) { _trailUndoClear(); return; }   // just emptied: the button gives it back
    /* Asked while it is still on its way in or out (the button or T again, a moment after the first): neither
       _trailShow nor _trailClose starts anything then, and the press was lost though the button had shown it. So it
       is kept and done as soon as the move in flight has ended: the trail back up if it was leaving, away again if
       it was arriving. Asked once more before that, it is taken back. */
    if (_trailBusy) {
        if (_trailWant) { _trailWant = ''; _cancel('trail.want'); return; }
        _trailWant = _trailView.classList.contains('leaving') ? 'open' : 'close';
        const go = () => {
            if (!_trailWant) return;
            if (_trailBusy) { _after('trail.want', go, 60); return; }
            const want = _trailWant;
            _trailWant = '';
            if (want === 'open' && !_trailOpen) _trailShow(false);
            else if (want === 'close' && _trailOpen) _trailClose(null);
        };
        _after('trail.want', go, 60);
        return;
    }
    if (_trailOpen) _trailClose(null); else _trailShow(false);
}

/** The router's question (handleHashChange, core.js), for every address it is given: is this the trail's to answer?
 *  #trail brings the trail up over whatever view is showing; on a first load nothing is yet, so the view the trail
 *  last came up over is routed first. Any other address takes the trail away. True when nothing is left for the
 *  router to do. */
function _trailRoute(a, initial) {
    if (_trailRouting || a.about) return false;
    if (a.trails) {
        /* A trail in the address (a shared link) becomes the reader's own, to carry on from. */
        const shared = a.s ? _trailDecode(a.s) : [];
        /* An entry of the reader's own trail (see TRAIL_MINE). Reached by Back or Forward while the trail is up, it
           is a change being undone or redone: the trail becomes what the entry says. Reached with the trail away it
           may be out of date (items selected since), and then the trail as it is now is shown and the entry
           corrected; unless the trail has been emptied meanwhile, when the entry gives it back. */
        const mine = !!(history.state && history.state.trailOwn);
        const was = _trailEncode(_trailList());
        if (shared.length) {
            if (_trailCount() < 1) {
                _trailSteps = shared; _trailShown = true; _trailSave(); _trailSyncButton();
                if (_trailUndo) _trailUndoDrop();
            } else if (_trailEncode(shared) !== _trailEncode(_trailSteps)) {
                /* Somebody else's trail, opened from a link, becomes the reader's own as well, in place of the one
                   they had: what they select from here on is added to it. */
                if (!mine || _trailOpen) {
                    if (!mine) _trailLastSel = _selectedItemId();
                    _trailSteps = shared;
                    _trailSeenLatest = shared[shared.length - 1].id;
                    _trailSave();
                    _trailSyncButton();
                }
            }
        }
        const address = _formatAddress({ trails: true, s: _trailEncode(_trailSteps) });
        const state = TRAIL_MINE;
        if (_trailOpen) {
            // Already up: only what it shows may have changed.
            if (_trailEncode(_trailList()) !== was) _trailRedraw();
            if (window.location.hash !== address) history.replaceState(state, '', address);
            return true;
        }
        const nothing = _trailList().length < 1;   // a visit with no trail yet, and none in the address
        if (_shownBase === null || nothing) {
            // What it sits on, from the last time, routed as its own address; then the trail's back, if there is one to show.
            let under = '';
            try { under = sessionStorage.getItem(TRAIL_UNDER_STORE) || ''; } catch (e) {}
            if (_parseAddress(under).trails) under = '';
            history.replaceState(null, '', under || _trailBarePath());
            if (_shownBase === null || under !== _shownBase) {
                _trailRouting = true;
                try { handleHashChange(initial); } finally { _trailRouting = false; }
            }
            if (nothing) return true;
        }
        history.replaceState(state, '', address);
        // Once the page is up, on a first load.
        const show = () => {
            if (!_appBooted) { _after('trail.show', show, 120); return; }
            _trailShow(true);
        };
        show();
        return true;
    }
    _cancel('trail.show');
    if (!_trailOpen) return false;
    // Back, or an address from elsewhere. To the view that is underneath anyway, the trail goes as it came (at once
    // if it was still arriving); to anything else it goes at once and the router carries on.
    const to = _formatAddress({ ...a, image: false });
    if (to === _trailUnder) { _trailClose(null, _trailBusy, true); return true; }
    _trailClose(null, true, true);
    return false;
}

/** After the trail itself changed (an item removed) or the window did: the row again, and the tags over it. */
function _trailRedraw() {
    if (!_trailOpen) return;
    if (_trailList().length < 1) { _trailClose(null); return; }
    _trailLayout();
    _trailRenderTiles(null);
    _trailScrollTo(_trailScrollX);
    _trailFollow(_cssMs('--slowTrans', 800) + 150);
}

/** The redraw after an item was taken off. A shorter row cannot be scrolled as far, and where the window stood
 *  beyond its new end (the last item removed, or any while the row's end is in view) the browser put it there at
 *  once: the whole row jumped while its items were still closing up. So the plane keeps the old reach for now, and
 *  the window is taken to the new end over `ms`, with the items' own move; then the plane is cut to the row. */
function _trailRedrawGliding(ms) {
    const from = _trailScrollX;
    if (!_trailOpen || _trailList().length < 1) { _trailRedraw(); return; }
    _trailLayout();
    const to = _trailMaxScroll, W = window.innerWidth;
    if (from <= to + 0.5) { _trailRenderTiles(null); _trailScrollTo(from); _trailFollow(ms + 150); return; }
    _trailPlane.style.width = (W + from) + 'px';
    _trailRenderTiles(null);
    _trailView.scrollLeft = from;
    _trailSyncSx();
    _trailScrollX = from;
    _trailDrawTags(null);
    _trailFollow(ms + 150);
    const t0 = performance.now();
    const step = (now) => {
        if (!_trailOpen) return;
        const t = document.hidden ? 1 : Math.min(1, (now - t0) / ms), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        _trailScrollX = from + (to - from) * e;
        _trailView.scrollLeft = _trailScrollX;
        _trailSyncSx();
        _trailDrawTags(null);
        if (t < 1) { requestAnimationFrame(step); return; }
        _trailLayout();   // the row may have changed again meanwhile: its reach as it is now
        _trailScrollTo(_trailScrollX);
    };
    requestAnimationFrame(step);
}

/** What is an item's own on the plane: the lines that run to it (from its tags, and the arcs to the items it is linked
 *  with), and the tags that stand over it alone, those whose every line, as drawn now, runs to it. */
function _trailOwn(id) {
    // (One item, or several taken together: then what is theirs between them.)
    const ids = new Set(Array.isArray(id) ? id : [id]);
    const lines = [], others = {}, mine = {};
    _trailPlane.querySelectorAll('.trail-tie, .trail-arc').forEach((l) => {
        const a = l.getAttribute('data-a'), b = l.getAttribute('data-b');
        if (l.classList.contains('trail-arc')) { if (ids.has(a) || ids.has(b)) lines.push(l); return; }
        if (ids.has(a)) { lines.push(l); mine[b] = true; } else others[b] = true;
    });
    return { lines, tags: Object.keys(mine).filter((t) => !others[t] && _trailTagEl[t]).map((t) => _trailTagEl[t]) };
}

/** Take an item off the trail: every time it was selected. */
function _trailRemove(id) {
    // (One item, or several at once, a tag's: one change to the trail, and one history entry.)
    const ids = Array.isArray(id) ? id : [id], gone = new Set(ids);
    _trailSteps = _trailSteps.filter((s) => !gone.has(s.id));
    if (gone.has(_trailLastSel)) _trailLastSel = '';
    _trailSave();
    /* Seen leaving: the item, the lines that run to it and the tags it alone carries fade where they are, and only
       then does the row close up over the gap (see .removing and #trail-view.closing in the
       stylesheet). The last item takes the whole view with it, and with motion off it is simply gone. */
    const els = ids.map((i) => _trailTileEl[i]).filter(Boolean);
    const plain = !_trailOpen || !els.length || _still() || _trailList().length < 1 || _prefersReducedMotion();
    _trailWriteEdit();   // (the last item leaves no trail to name: the view's own address follows, from _trailClose)
    if (plain) { _trailRedraw(); return; }
    const ms = _cssMs('--quickTrans', 200), closeMs = _cssMs('--midTrans', 400);
    _cancel('trail.rmDone');
    els.forEach((el) => el.classList.add('removing'));
    const own = _trailOwn(ids);
    own.lines.forEach((l) => l.classList.add('removing'));
    own.tags.forEach((t) => t.classList.add('removing'));
    _trailView.classList.add('closing');
    _after('trail.rm', () => {
        _trailRedrawGliding(closeMs);
        // A tag that is still drawn after all (an item outside the window carries it too) comes back. The ones on
        // their way out keep the mark, and go on sinking as they fade (see .trail-tag.removing in the stylesheet).
        _trailTagsEl.querySelectorAll('.trail-tag.removing:not(.gone)').forEach((t) => t.classList.remove('removing'));
        _after('trail.rmDone', () => _trailView.classList.remove('closing'), closeMs + 40);
    }, ms);
}

/** Empty the reader's own trail and leave the view. The item open underneath, if any, does not start it again. */
function _trailClearAll() {
    if (!_trailOpen) return;
    // Kept for a few seconds, to be given back (see _trailUndoClear).
    _trailUndo = { steps: _trailSteps, seen: _trailSeenLatest, x: _trailScrollX };
    _trailSteps = [];
    _trailLastSel = _selectedItemId();
    _trailSeenLatest = null;
    _trailScrollX = 0;
    _trailSave();
    if (_trailBtn) _trailBtn.setAttribute('data-tip', 'Restore trail');
    _trailUndoOffer(TRAIL_UNDO_MS, TRAIL_UNDO_HOLD_MS);
    /* Said once, unasked: the button's label comes up by itself for the moment the button stays whole, on a touch
       screen too, where there is no pointer to ask for it. After the click that emptied the trail has finished
       (a press takes every label down), and taken down again unless a pointer has come to rest on a control. */
    if (_trailBtn && typeof _tipShow === 'function') _after('trail.undoTip', () => {
        if (!_trailUndo) return;
        _tipShow(_trailBtn);
        _after('trail.undoTip', () => { if (!_tipFor) _tipHide(); }, TRAIL_UNDO_HOLD_MS + 300);
    }, 250);
    _trailClose(null);
}

/* Emptying the trail cannot be seen coming back from, so for a few seconds it can be taken back. The trail button
   does not go with the trail: it fades out over TRAIL_UNDO_MS, and while it does a click on it (or T) brings the
   trail back as it was and opens it again. Under the pointer it is whole again and its label says "Restore trail";
   left again it fades over TRAIL_UNDO_AGAIN_MS. Items met in the meantime are kept, after the ones restored. Once
   it has faded the trail is gone for good. */
const TRAIL_UNDO_MS = 5000, TRAIL_UNDO_AGAIN_MS = 3000;
const TRAIL_UNDO_HOLD_MS = 1500;   // of the first five seconds: how long the button stays whole before it starts to fade
const TRAIL_BTN_TIP = 'Trail of items (T)';
let _trailUndo = null;
function _trailUndoOffer(ms, hold) {
    document.body.style.setProperty('--trail-undo-hold', (hold || 0) + 'ms');
    document.body.style.setProperty('--trail-undo-fade', (ms - (hold || 0)) + 'ms');
    document.body.classList.remove('trail-undo-hover');
    document.body.classList.add('trail-undo');
    _after('trail.undo', _trailUndoDrop, ms);
}
function _trailUndoDrop() {
    _cancel('trail.undo', 'trail.undoShow', 'trail.undoTip');
    _trailUndo = null;
    document.body.classList.remove('trail-undo', 'trail-undo-hover');
    document.body.style.removeProperty('--trail-undo-fade');
    document.body.style.removeProperty('--trail-undo-hold');
    if (_trailBtn) {
        _trailBtn.setAttribute('data-tip', TRAIL_BTN_TIP);
        if (typeof _tipRefresh === 'function') _tipRefresh(_trailBtn);
    }
}
function _trailUndoClear() {
    const u = _trailUndo;
    if (!u) return;
    _trailUndoDrop();
    const had = new Set(u.steps.map((st) => st.id));
    _trailSteps = u.steps.concat(_trailSteps.filter((st) => !had.has(st.id)));
    _trailSeenLatest = u.seen;
    _trailScrollX = u.x;
    _trailShown = true;
    _trailSave();
    _trailSyncButton();
    // Once the view has finished leaving, if it still is.
    const show = () => {
        if (_trailOpen || _trailBusy) { _after('trail.undoShow', show, 100); return; }
        _trailShow(false);
    };
    show();
}
if (_trailBtn) {
    // The pointer on the fading button holds it, whole; leaving it starts the shorter fade.
    _trailBtn.addEventListener('mouseenter', () => {
        if (!_trailUndo) return;
        _cancel('trail.undo');
        document.body.classList.add('trail-undo-hover');
    });
    _trailBtn.addEventListener('mouseleave', () => { if (_trailUndo) _trailUndoOffer(TRAIL_UNDO_AGAIN_MS); });
}

/** The address of the trail being shown, for someone else to open: copied, or on a phone handed to the share sheet. */
function _trailShareUrl() {
    return window.location.origin + _trailBarePath() + _formatAddress({ trails: true, s: _trailEncode(_trailList()) });
}
function _trailShare() {
    if (!_trailOpen) return;
    const url = _trailShareUrl(), btn = document.getElementById('trail-share-btn');
    /* On anything driven by touch, the system's share sheet. Browsers offer it (and the clipboard) only to pages
       served securely: over https, or from localhost. On a plain http address, a phone reaching a computer on the
       same network for one, neither is there, and the link is copied the old way instead. */
    if (isTouchFirst && navigator.share) { navigator.share({ title: document.title, url }).catch(() => {}); return; }
    // Said in the button's own label, shown now whether or not a pointer is on it, and put back after a moment.
    const said = (text) => {
        if (!btn) return;
        const was = 'Copy trail link (C)';
        btn.setAttribute('data-tip', text);
        if (typeof _tipShow === 'function') _tipShow(btn);
        _after('trail.shared', () => {
            btn.setAttribute('data-tip', was);
            if (typeof _tipRefresh === 'function') _tipRefresh(btn);
            if (isTouchFirst && typeof _tipHide === 'function') _tipHide();
        }, 2000);
    };
    const oldWay = () => {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, url.length);
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (e) {}
        ta.remove();
        said(ok ? 'Link copied' : 'Could not copy the link');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => said('Link copied'), oldWay);
    else oldWay();
}
(function () {
    const clear = document.getElementById('trail-clear-btn'), share = document.getElementById('trail-share-btn');
    if (clear) clear.addEventListener('click', (e) => { e.stopPropagation(); _trailClearAll(); });
    if (share) share.addEventListener('click', (e) => { e.stopPropagation(); _trailShare(); });
})();

/* ── Input ───────────────────────────────────────────────────────────────── */

if (_trailBtn) _trailBtn.addEventListener('click', (e) => { e.stopPropagation(); _trailToggle(); });

if (_trailView) {
    // The views underneath listen on the window for the wheel, a press and a click: none of it reaches them from here.
    _trailView.addEventListener('wheel', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (_trailBusy) return;
        _trailScrollTo(_trailScrollX + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY));
    }, { passive: false });
    _trailView.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); });
    _trailView.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        // A finger scrolls the row itself; this is for dragging it with a mouse.
        if (e.button || e.pointerType === 'touch' || _trailBusy || e.target.closest('.trail-rm, .trail-tag-rm')) return;
        // Pressed on an item, the drag moves that item to another place in the row; anywhere else it pans the row.
        // Pressed on a tag, it takes the tag, and with it the items that carry it (see Dragging a tag).
        const tile = e.target.closest('.trail-tile'), tag = tile ? null : e.target.closest('.trail-tag');
        _trailDrag = { x: e.clientX, y: e.clientY, on: false, tile: tile ? tile.getAttribute('data-id') : '', tag: tag ? tag.getAttribute('data-tag') : '' };
    });
    window.addEventListener('pointermove', (e) => {
        if (!_trailDrag) return;
        const dx = e.clientX - _trailDrag.x;
        if (_trailDrag.tile) {
            // An item follows the mouse down as well as along the row, and far enough down it comes off the trail:
            // the gesture a finger has for it (see Reordering), so whoever learned it there finds it here.
            if (!_trailDrag.on && Math.hypot(dx, e.clientY - _trailDrag.y) < 4) return;
            if (!_trailDrag.on) _trailReorderStart(_trailDrag.tile, _trailDrag.x, _trailDrag.y);
            _trailDrag.on = true;
            _trailReorderMove(e.clientX, e.clientY);
            return;
        }
        if (_trailDrag.tag) {
            if (!_trailDrag.on && Math.hypot(dx, e.clientY - _trailDrag.y) < 4) return;
            if (!_trailDrag.on) _trailTagDragStart(_trailDrag.tag, _trailDrag.x, _trailDrag.y);
            _trailDrag.on = true;
            _trailTagDragMove(e.clientX, e.clientY);
            return;
        }
        if (!_trailDrag.on && Math.abs(dx) < 4) return;
        _trailDrag.on = true; _trailDrag.x = e.clientX;
        _trailView.classList.add('dragging');
        _trailScrollTo(_trailScrollX - dx);
    });
    window.addEventListener('pointerup', () => {
        if (_trailDrag && _trailDrag.on) _trailNoClickUntil = Date.now() + 150;
        if (_trailDrag && _trailDrag.tile) _trailReorderEnd();
        if (_trailDrag && _trailDrag.tag) _trailTagDragEnd();
        _trailDrag = null;
        _trailView.classList.remove('dragging');
    });
    _trailView.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (_trailBusy || Date.now() < _trailNoClickUntil) return;
        const tile = e.target.closest('.trail-tile');
        if (e.target.closest('.trail-rm')) { if (tile) _trailRemove(tile.getAttribute('data-id')); return; }
        const tagRm = e.target.closest('.trail-tag-rm');
        if (tagRm) { _trailRemoveTag(tagRm.closest('.trail-tag').getAttribute('data-tag')); return; }
        // An item opens in the view underneath, the one the trail came up over; a tag filters that view.
        // Either way the view gone to lights up in the switcher, as when it is chosen there. Not for an item on a
        // phone, which opens as a page of its own with no view around it.
        const light = (view) => _pressFeedback(document.querySelector('#mode-btn .view-seg[data-view="' + view + '"]'));
        if (tile) {
            const view = _trailUnderView();
            if (!isMobile) light(view);
            _trailClose({ view, i: tile.getAttribute('data-id') });
            return;
        }
        const tag = e.target.closest('.trail-tag');
        if (tag) {
            // Of the items in the window that carry it, the one standing nearest the tag: that is the one the list or
            // the grid is scrolled to (see _trailBringIntoView).
            const name = tag.getAttribute('data-tag'), rel = _trailRel['t:' + name] || new Set();
            const a = _trailScrollX, b = a + window.innerWidth, tr = tag.getBoundingClientRect(), tx = tr.left + tr.width / 2 + _trailPlaneX();
            const near = _trailLay.tiles.filter((o) => rel.has('i:' + o.id) && o.x + o.w / 2 > a && o.x - o.w / 2 < b)
                .sort((p, q) => Math.abs(p.x - tx) - Math.abs(q.x - tx))[0];
            const bring = near ? [near.id] : [];
            // It leaves as the chip it becomes in the sidebar: filled and heavy (.chosen, the desktop page's alone). The
            // trail's tags are made anew each time it comes up, so there is nothing to take off again.
            tag.classList.add('chosen');
            light(_trailUnderView());
            _trailClose({ view: _trailUnderView(), t: name }, false, false, bring);
        }
    });

    /* Pointing at an item steps back the tags it does not carry, as the sidebar does for an item pointed at in the
       other views; pointing at a tag steps back the items that do not carry it, as a tag pointed at there does. */
    _trailPlane.addEventListener('pointerover', (e) => {
        if (_trailBusy || _trailDrag || _trailReorder || _trailTagDrag) return;
        const tile = e.target.closest('.trail-tile'), tag = tile ? null : e.target.closest('.trail-tag');
        if (!tile && !tag) return;
        _trailFocus(tile, tag);
    });
    _trailPlane.addEventListener('pointerout', (e) => {
        if (_trailTagDrag || !e.target.closest('.trail-tile, .trail-tag')) return;
        _trailPlane.classList.remove('focus', 'tag-focus');
        _trailMapPeek(null);
        _trailPlane.querySelectorAll('.hl').forEach((x) => x.classList.remove('hl'));
        Object.keys(_trailTagEl).forEach((t) => { _trailTagEl[t].style.setProperty('--shift', '0px'); _trailTagEl[t]._pull = 0; });
        _trailSwayKick();
        _trailFollow(_cssMs('--slowTrans', 800) + 100);
    });
}

/** What pointing at an item or a tag does to the rest (see the pointerover above); a tag being dragged keeps it. */
function _trailFocus(tile, tag) {
    if (!tile && !tag) return;
    {
        const k = tile ? 'i:' + tile.getAttribute('data-id') : 't:' + tag.getAttribute('data-tag');
        const rel = _trailRel[k] || new Set();
        _trailPlane.classList.add('focus');
        _trailPlane.classList.toggle('tag-focus', !!tag);
        _trailMapPeek(tag ? rel : null);
        Object.keys(_trailTagEl).forEach((t) => _trailTagEl[t].classList.toggle('hl', k === 't:' + t || rel.has('t:' + t)));
        Object.keys(_trailTileEl).forEach((id) => _trailTileEl[id].classList.toggle('hl', !!tag && rel.has('i:' + id)));
        const id = tile ? tile.getAttribute('data-id') : '', name = tag ? tag.getAttribute('data-tag') : '';
        _trailPlane.querySelectorAll('.trail-tie, .trail-arc').forEach((l) => {
            const a = l.getAttribute('data-a'), b = l.getAttribute('data-b');
            // An arc belongs to an item pointed at when it ends there, and to a tag when both its items carry the tag.
            l.classList.toggle('hl', l.classList.contains('trail-arc')
                ? (id ? (a === id || b === id) : (rel.has('i:' + a) && rel.has('i:' + b)))
                : (a === id || b === name));
        });
        if (tile) _trailGather();
        /* And the tags of the item pointed at lean in towards it: each a small part of the way to standing over its middle,
           by its sway, so it drifts there and swings back to its place when the pointer moves on. */
        if (tile && _trailSwayOn()) {
            const q = tile.getBoundingClientRect(), cx = q.left + q.width / 2, most = 1 * _trailLay.rem;
            Object.keys(_trailTagEl).forEach((t) => {
                const el = _trailTagEl[t];
                if (!el.classList.contains('hl')) { el._pull = 0; return; }
                const r = el.getBoundingClientRect(), off = cx - (r.left + r.width / 2 - (el._lag || 0));
                el._pull = Math.max(-most, Math.min(most, off * 0.12));
            });
            _trailSwayKick();
        }
    }
}

/* ── Reordering ─────────────────────────────────────────────────────────────
   An item is dragged along the row to another place in it: with the mouse by pressing on it and moving, with a
   finger by resting on it a moment first (a finger that moves at once scrolls the row). The item follows the pointer
   sideways only; the others close up behind it and make room ahead of it as it passes their middles. Let go, and it
   settles into the gap and the trail keeps that order. */
const TRAIL_PRESS_MS = 350;   // how long a finger rests on an item before it is picked up
let _trailReorder = null;     // { id, el, grab, order, k, x } while an item is being dragged

function _trailReorderStart(id, clientX, clientY) {
    const el = _trailTileEl[id];
    if (!el || !_trailLay || _trailBusy || _trailReorder) return;
    const o = el._tile;
    _trailReorder = { id, el, grab: clientX + _trailScrollX - (o.x - o.w / 2), order: _trailLay.tiles.map((t) => t.id), x: clientX, y0: clientY, armed: false };
    _trailReorder.k = _trailReorder.order.indexOf(id);
    el.classList.add('reordering');
    _trailView.classList.add('reordering');
    _trailPlane.classList.remove('focus', 'tag-focus');
    // Near either edge of the window the row scrolls under the item, so it can be taken further than what is in view.
    const edge = () => {
        const r = _trailReorder;
        if (!r) return;
        // From a walk just inside the zone to some two window widths a second at the edge itself and past it.
        const W = window.innerWidth, zone = 6 * _trailLay.rem;
        const pace = (d) => Math.ceil(Math.min(Math.max(28, W / 30), 3 + d / 2.5));
        const step = r.x < zone ? -pace(zone - r.x) : r.x > W - zone ? pace(r.x - (W - zone)) : 0;
        if (step && ((step < 0 && _trailScrollX > 0) || (step > 0 && _trailScrollX < _trailMaxScroll))) {
            _trailScrollTo(_trailScrollX + step);
            _trailReorderMove(r.x);
        }
        requestAnimationFrame(edge);
    };
    requestAnimationFrame(edge);
}

function _trailReorderMove(clientX, clientY) {
    const r = _trailReorder;
    if (!r) return;
    r.x = clientX;
    /* Under a finger it comes down with it as well, and far enough down it is on its way off the trail, as an item
       pulled down without being picked up first is (see Pulling off): whichever way the gesture began, down removes. */
    if (clientY !== undefined && r.y0 !== undefined) {
        const d = Math.max(0, clientY - r.y0);
        r.down = d;
        r.el.style.transform = d ? 'translateY(' + d + 'px)' : '';
        r.armed = d >= TRAIL_PULL_REM * _trailLay.rem;
        _trailPullArm(r.id, r.el, r.armed);
    }
    const o = r.el._tile, left = clientX + _trailScrollX - r.grab, mid = left + o.w / 2;
    r.el.style.left = left + 'px';
    // Its place is after every other item whose middle it has passed.
    const others = _trailLay.tiles.filter((t) => t.id !== r.id);
    const k = others.filter((t) => t.x < mid).length;
    if (k !== r.k) {
        r.k = k;
        r.order = others.map((t) => t.id);
        r.order.splice(k, 0, r.id);
        _trailLayout(r.order);
        _trailRenderTiles(null);   // leaves the dragged one where the pointer has it
        _trailDrawTags(null);
    }
    // Its tags after it: by as far as it is from the place the row keeps for it, and by as far as it has come down.
    const at = r.el._tile || o;
    _trailTagsFollow(r.id, mid - at.x, clientY !== undefined && r.y0 !== undefined ? Math.max(0, clientY - r.y0) : (r.down || 0));
    _trailFollow(_cssMs('--slowTrans', 800) + 100);
}

function _trailReorderEnd() {
    const r = _trailReorder;
    if (!r) return;
    _trailReorder = null;
    _trailTagsFollow(r.id, 0, 0);
    // The trail in the new order, each item once (a second selection of one had no place of its own to keep).
    const first = {};
    _trailList().forEach((s) => { if (!first[s.id]) first[s.id] = s; });
    const list = r.order.filter((id) => first[id]).map((id) => first[id]);
    _trailSteps = list; _trailSave();
    _trailSeenLatest = list.length ? list[list.length - 1].id : '';
    r.el.classList.remove('reordering');
    _trailView.classList.remove('reordering');
    // Pulled off: it goes from where it was let go, dimmed as it is (see _trailRemove).
    if (r.armed) { _trailNoClickUntil = Date.now() + 400; _trailRemove(r.id); return; }
    _trailPullArm(r.id, r.el, false);
    r.el.style.transform = '';
    _trailNoClickUntil = Date.now() + 400;
    _trailWriteEdit();
    _trailLayout();
    _trailRenderTiles(null);
    _trailDrawTags(null);
    _trailFollow(_cssMs('--slowTrans', 800) + 100);
}

/* Pulling off, with a finger: an item drawn downward follows the finger, and once it has come 5rem
   down its cross shows, on the plate's pressed colours: let go there and it is off the trail. Let go sooner, or take
   it back up first, and it returns to its place. */
const TRAIL_PULL_REM = 5;   // how far down, in rem
let _trailPull = null;        // { id, el, y, armed } while an item is being pulled down

/** Mark an item as on its way off the trail, or not: the item itself, and with it the lines that run to it, from
 *  its tags above and to the items it is linked with below. */
function _trailPullArm(id, el, on) {
    // (Several at once, the items of a tag drawn down: ids and their tiles.)
    (Array.isArray(el) ? el : [el]).forEach((e) => { if (e) e.classList.toggle('pull-armed', on); });
    _trailPlane.querySelectorAll('.pull-dim').forEach((x) => x.classList.remove('pull-dim'));
    if (!on) return;
    const own = _trailOwn(id);
    own.lines.forEach((l) => l.classList.add('pull-dim'));
    own.tags.forEach((t) => t.classList.add('pull-dim'));
}

function _trailPullStart(id, clientY) {
    const el = _trailTileEl[id];
    if (!el || _trailBusy || _trailReorder || _trailPull) return;
    _trailPull = { id, el, y: clientY, armed: false };
    el.classList.add('pulling');
}

function _trailPullMove(clientY) {
    const p = _trailPull;
    if (!p) return;
    const d = Math.max(0, clientY - p.y), far = TRAIL_PULL_REM * _trailLay.rem;
    p.el.style.transform = 'translateY(' + d + 'px)';
    p.armed = d >= far;
    _trailPullArm(p.id, p.el, p.armed);
    _trailTagsFollow(p.id, 0, d);
    _trailFollow(100);
}

function _trailPullEnd() {
    const p = _trailPull;
    if (!p) return;
    _trailPull = null;
    _trailNoClickUntil = Date.now() + 400;
    _trailTagsFollow(p.id, 0, 0);
    p.el.classList.remove('pulling');
    if (p.armed) { _trailRemove(p.id); return; }
    _trailPullArm(p.id, p.el, false);
    p.el.style.transform = '';
    _trailFollow(400);
}

if (_trailView) {
    // A finger: resting on an item picks it up; moving before that scrolls the row as ever.
    let press = null;
    _trailView.addEventListener('touchstart', (e) => {
        /* A touch on the trail goes no further. The map listens on the window for one finger down and moving, and
           pans by it: under the trail it went on doing so, unseen, and the view that came back when the trail was
           left had moved. (The wheel, the mouse and the click are kept from it the same way, above.) */
        e.stopPropagation();
        _cancel('trail.press');
        press = null;
        const one = e.touches.length === 1 && e.target.closest;
        const tile = one ? e.target.closest('.trail-tile') : null, tag = one && !tile ? e.target.closest('.trail-tag') : null;
        if ((!tile && !tag) || _trailBusy || e.target.closest('.trail-rm')) return;
        const t = e.touches[0];
        // A tag is picked up the same way, by resting on it (see Dragging a tag).
        press = { id: tile ? tile.getAttribute('data-id') : '', tag: tag ? tag.getAttribute('data-tag') : '', x: t.clientX, y: t.clientY };
        _after('trail.press', () => {
            if (!press) return;
            if (press.tag) _trailTagDragStart(press.tag, press.x, press.y); else _trailReorderStart(press.id, press.x, press.y);
        }, TRAIL_PRESS_MS);
    }, { passive: true });
    _trailView.addEventListener('touchmove', (e) => {
        e.stopPropagation();
        const t = e.touches[0];
        if (_trailReorder) { e.preventDefault(); if (t) _trailReorderMove(t.clientX, t.clientY); return; }
        if (_trailTagDrag) { e.preventDefault(); if (t) _trailTagDragMove(t.clientX, t.clientY); return; }
        if (_trailPull) { if (e.cancelable) e.preventDefault(); if (t) _trailPullMove(t.clientY); return; }
        if (!press || !t) return;
        const dx = t.clientX - press.x, dy = t.clientY - press.y;
        if (Math.hypot(dx, dy) <= 8) return;
        // Moved before it was picked up: more down than sideways it is being pulled off the trail, any other way the row scrolls.
        _cancel('trail.press');
        if (!press.tag && dy > 0 && dy > Math.abs(dx)) { _trailPullStart(press.id, press.y); if (e.cancelable) e.preventDefault(); _trailPullMove(t.clientY); }
        press = null;
    }, { passive: false });
    const lift = () => { _cancel('trail.press'); press = null; _trailReorderEnd(); _trailPullEnd(); _trailTagDragEnd(); };
    _trailView.addEventListener('touchend', lift);
    _trailView.addEventListener('touchcancel', lift);
    // The long press that picks an item up is not a request for the browser's menu on its picture.
    _trailView.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('.trail-tile, .trail-tag')) e.preventDefault(); });
}

/* ── Dragging a tag ─────────────────────────────────────────────────────────
   A tag is taken like an item (pressed and moved with the mouse, rested on with a finger) and brings the items that
   carry it. Until it has come TRAIL_PULL_REM from where it was taken, the distance an item comes down before it is
   off the trail, nothing changes place: those items only lean towards where they would go, the more the further it
   is drawn, to say that something is pulling. Past that they stand together in the row, where the pointer is along
   it, and are moved through the row as one as the tag is taken left or right; up or down gathers them just the
   same, and they stay gathered from then on (Back undoes it). The tag itself comes after the pointer on its
   sway, a little behind. */
const TRAIL_TAGDRAG_S = 0.55;   // seconds, the swing of a tag in the hand (the others: TRAIL_SWAY_NEAR to TRAIL_SWAY_HIGH)
const TRAIL_TAGDRAG_RISE_S = 0.4;   // seconds: how far behind the items come back up after a tag that pushed them down
const TRAIL_TAGDRAG_SINK_S = 0.25;   // and how far behind they go down ahead of one
let _trailTagDrag = null;       // { name, x0, y0, x, y, gx, gy, orig, order, group, others, sw, start, armed, k }

/** After the row was laid out anew around the items a tag has gathered, and before it is drawn: the window is put
 *  so that those items are under the pointer (as far as the row reaches). Gathered, they take far less room than
 *  they did apart, so the row is shorter and everything after them has moved up; left to itself the window then
 *  stood somewhere else in the row, and the cluster outside it. The window moves at once, and the items would be
 *  seen to jump by as much before they set off: so each is first put, with no transition, where it now stands in
 *  the window, and only then sent on to its new place (by _trailRenderTiles, which follows). */
function _trailAnchorTo(ids, px) {
    const set = new Set(ids), g = _trailLay.tiles.filter((t) => set.has(t.id));
    if (!g.length) return;
    const first = g[0], last = g[g.length - 1], c = (first.x - first.w / 2 + last.x + last.w / 2) / 2;
    const before = _trailScrollX, to = Math.max(0, Math.min(_trailMaxScroll, c - px));
    const els = Object.keys(_trailTileEl).map((id) => _trailTileEl[id]);
    if (Math.abs(to - before) >= 1) els.forEach((el) => { el.style.transition = 'none'; el.style.left = ((parseFloat(el.style.left) || 0) + to - before) + 'px'; });
    _trailView.scrollLeft = to;
    _trailScrollX = to;
    _trailSyncSx();
    if (Math.abs(to - before) < 1) return;
    void _trailTilesEl.offsetWidth;
    els.forEach((el) => { el.style.transition = ''; });
}

function _trailTagDragStart(name, clientX, clientY) {
    const el = _trailTagEl[name];
    if (!el || !_trailLay || _trailBusy || _trailReorder || _trailPull || _trailTagDrag) return;
    if (!(_trailRel['t:' + name] || new Set()).size) return;
    const r = el.getBoundingClientRect();
    const rel = _trailRel['t:' + name] || new Set(), tiles = _trailLay.tiles, ids = tiles.map((t) => t.id);
    const group = ids.filter((id) => rel.has('i:' + id));
    if (!group.length) return;
    // The room each item takes in the row as it stands, by which the row in any other order is worked out.
    const sw = {};
    tiles.forEach((t, i) => {
        const l = i ? (tiles[i - 1].x + t.x) / 2 : t.x - t.lw / 2, r = i < tiles.length - 1 ? (t.x + tiles[i + 1].x) / 2 : t.x + t.lw / 2;
        sw[t.id] = r - l;
    });
    _trailTagDrag = { name, x0: clientX, y0: clientY, x: clientX, y: clientY, gx: clientX - (r.left + r.width / 2), gy: clientY - (r.top + r.height / 2),
        cw: group.reduce((n, id) => n + _trailBox(id, _trailLay.area * TRAIL_CLUSTER_AREA).w + 0.5 * _trailLay.rem, 0) + 2 * _trailLay.rem,
        orig: ids, order: ids, group, others: ids.filter((id) => !rel.has('i:' + id)), sw, start: tiles[0].x - tiles[0].lw / 2, armed: false, k: -1 };
    _trailView.classList.add('tag-dragging');
    // Drawn again as the one in hand: with its lines to all its items (see _trailDrawTags), and held where it is.
    _trailDrawTags(null);
    _trailFocus(null, _trailTagEl[name]);
    if (_trailTagEl[name]) _trailTagEl[name].classList.add('dragging');
    // Near either edge of the window the row scrolls under it, as under an item being dragged.
    const edge = () => {
        const d = _trailTagDrag;
        if (!d || !_trailLay) return;
        // (The strip at either edge is a tenth of the window at most: on a phone six rem a side was half the screen,
        // and a cluster held anywhere but the middle ran off along the row.)
        const W = window.innerWidth, zone = Math.min(6 * _trailLay.rem, W * 0.1);
        const pace = (v) => Math.ceil(Math.min(Math.max(28, W / 30), 3 + v / 2.5));
        const step = !d.armed ? 0 : d.x < zone ? -pace(zone - d.x) : d.x > W - zone ? pace(d.x - (W - zone)) : 0;
        if (step && ((step < 0 && _trailScrollX > 0) || (step > 0 && _trailScrollX < _trailMaxScroll))) {
            _trailScrollTo(_trailScrollX + step);
            _trailFocus(null, _trailTagEl[d.name]);
            _trailTagDragMove(d.x, d.y);
        }
        _trailTagPush();
        requestAnimationFrame(edge);
    };
    requestAnimationFrame(edge);
    _trailTagDragMove(clientX, clientY);
}

/** The tag in the hand stays above its items: coming down on them (on the tallest of them) it pushes them on ahead
 *  of it, a rem below its foot, however far down that is. Pushed, they are where this puts them, at once and with
 *  nothing of their own in between (.led, see the stylesheet). The foot is the lower of two: where the pointer has
 *  the tag, and where the tag, coming after the pointer on its sway, still is. So on the way down they go ahead of
 *  the tag, with the pointer, and on the way up they wait for it, instead of rising into it. Every frame of the
 *  drag, since the tag goes on moving after the pointer has stopped. */
function _trailTagPush() {
    const d = _trailTagDrag;
    if (!d || !_trailLay) return;
    const tag = _trailTagEl[d.name], rem = _trailLay.rem, r = tag ? tag.getBoundingClientRect() : null;
    // (How far the highest of them reaches over the line: in a cluster every other one is raised.)
    const tallest = d.group.reduce((m, id) => { const o = _trailTileEl[id] && _trailTileEl[id]._tile; return o ? Math.max(m, _trailLay.mid - (o.y - o.h / 2)) : m; }, 0);
    const foot = r ? Math.max(d.y - d.gy + r.height / 2, r.bottom) : d.y;
    const push = Math.max(0, foot + rem - (_trailLay.mid - tallest));
    /* And they do not wait to be touched, nor go down step for step with the tag: they give way from the start,
       hardly at all at first and then faster and faster (the cube of how much of the way from where the tag was
       taken to the line the items stand on the pointer has come), so that with the tag at that line they are well
       more than their own height down. */
    const way = Math.max(1, _trailLay.mid - d.y0), part = Math.max(0, (d.y - d.y0) / way), most = 1.5 * tallest + 5 * rem;
    // Below that line they go down step for step with the tag, at the distance they had by then: no further ahead.
    const want = Math.max(push, part < 1 ? most * part * part * part : most + (d.y - _trailLay.mid));
    /* Down, they are there at once. Up again they come after: each frame a part of the way that is left, so they
       rise behind the tag as through water and ease onto their line (TRAIL_TAGDRAG_RISE_S). */
    const now = performance.now(), dt = Math.min(0.05, Math.max(0.001, (now - (d.pushAt || now)) / 1000)), was = d.drop || 0;
    d.pushAt = now;
    /* Either way they come after: each frame a part of the way that is left to where the tag has them, so they are
       still drifting on when it slows or stops, and arrive. Down a little quicker than up, and never less than the
       push itself, which is at once: the tag does not catch them up. */
    let drop = want + (was - want) * Math.exp(-dt / (want < was ? TRAIL_TAGDRAG_RISE_S : TRAIL_TAGDRAG_SINK_S));
    if (Math.abs(drop - want) < 0.3) drop = want;
    drop = Math.max(drop, push);
    if (drop === d.drop && !d.redrawn) return;
    d.drop = drop; d.redrawn = false;
    d.group.forEach((id) => {
        const el = _trailTileEl[id];
        if (!el) return;
        el.classList.toggle('led', drop > 0);
        el.style.transform = drop ? 'translateY(' + drop.toFixed(1) + 'px)' : '';
    });
    if (drop > 0) _trailFollow(100);
}

function _trailTagDragMove(clientX, clientY) {
    const d = _trailTagDrag;
    if (!d || !_trailLay) return;
    d.x = clientX; d.y = clientY;
    const rem = _trailLay.rem, far = TRAIL_PULL_REM * rem, dist = Math.hypot(clientX - d.x0, clientY - d.y0);
    // Once past the distance it stays so: brought back to where it was taken, the items stay gathered, there. (They
    // used to go back to their old places then, which on a small screen undid the gesture under the finger.)
    const armed = d.armed || dist >= far;
    // Where in the row the items would stand together: the place whose middle is nearest the pointer.
    const px = clientX + _trailScrollX, G = d.cw;
    let k = 0, best = Infinity, acc = d.start, at = d.start;
    for (let i = 0; i <= d.others.length; i++) {
        const off = Math.abs(acc + G / 2 - px);
        if (off < best) { best = off; k = i; at = acc; }
        if (i < d.others.length) acc += d.sw[d.others[i]];
    }
    const relay = (order) => {
        d.order = order;
        _trailLayout(order);
        _trailAnchorTo(d.group, clientX);
        _trailRenderTiles(null);
        _trailDrawTags(null);
        _trailFocus(null, _trailTagEl[d.name]);
        if (_trailTagEl[d.name]) _trailTagEl[d.name].classList.add('dragging');
        d.redrawn = true;   // the tiles' classes were written anew: .led again (see _trailTagPush)
    };
    const was = d.armed;
    d.armed = armed;   // before the row is laid out: armed, it has them as a cluster (see _trailLayout)
    if (armed && (!was || k !== d.k)) {
        d.k = k;
        const order = d.others.slice();
        order.splice(k, 0, ...d.group);
        // They set off one after the other, the nearest to the pointer first: drawn along, not sent.
        const byNear = d.group.slice().sort((p, q) => Math.abs(_trailTileEl[p]._tile.x - px) - Math.abs(_trailTileEl[q]._tile.x - px));
        byNear.forEach((id, n) => { _trailTileEl[id].style.transitionDelay = Math.min(240, n * 70) + 'ms'; });
        relay(order);
    }
    const tag = _trailTagEl[d.name];
    /* Brought down to the items (below the middle of the tallest picture's height over the line they stand on) it
       takes them down with it, on their way off the trail: marked as an item drawn down by itself is, the tag with
       them, and gone when let go there. Taken up again, they are back. */
    const line = _trailLay.mid - _trailLay.picH / 2 + (d.doomed ? -0.5 : 0.5) * rem, below = clientY - line;
    const doomed = below > 0;
    /* And the tag stays above its items: coming down on them (on the tallest of them) it pushes them on ahead of
       it, a rem below its foot, however far down that is. */
    // (Where that puts them is worked out once a frame, in the loop _trailTagDragStart runs: see _trailTagPush.)
    if (doomed !== !!d.doomed || (doomed && !_trailPlane.querySelector('.pull-armed'))) {
        d.doomed = doomed;
        _trailPullArm(d.group, d.group.map((id) => _trailTileEl[id]), doomed);
    }
    if (tag) tag.classList.toggle('doomed', doomed);
    // Not there yet: each leans towards the place it would take, by a part of the way that grows with the pull.
    let to = at;
    d.group.forEach((id) => {
        const el = _trailTileEl[id];
        if (!el) return;
        const want = to + d.sw[id] / 2; to += d.sw[id];
        const lean = armed ? 0 : Math.max(-2.5 * rem, Math.min(2.5 * rem, (want - el._tile.x) * 0.2 * Math.min(1, dist / far)));
        el.style.translate = lean ? lean.toFixed(1) + 'px 0' : '';
    });
    // The tag after the pointer: how far that is from the place the row gives it now.
    if (tag) {
        const r = tag.getBoundingClientRect();
        tag._holdX = clientX - d.gx - (r.left + r.width / 2 - (tag._lag || 0));
        tag._holdY = clientY - d.gy - (r.top + r.height / 2 - (tag._lagY || 0) - (tag._dip || 0));
        if (_trailSwayOn()) _trailSwayKick();
        else { tag.style.setProperty('--lag', tag._holdX.toFixed(2) + 'px'); tag.style.setProperty('--lagY', tag._holdY.toFixed(2) + 'px'); }
    }
    _trailFollow(_cssMs('--slowTrans', 800) + 300);
}

/** Take a tag off the trail: every item that carries it. */
function _trailRemoveTag(name, ids) {
    const rel = _trailRel['t:' + name] || new Set();
    const group = ids || (_trailLay ? _trailLay.tiles.map((t) => t.id).filter((id) => rel.has('i:' + id)) : []);
    if (!group.length) return;
    _trailNoClickUntil = Date.now() + 400;
    _trailRemove(group);
}

function _trailTagDragEnd() {
    const d = _trailTagDrag;
    if (!d) return;
    _trailTagDrag = null;
    _trailNoClickUntil = Date.now() + 400;
    _trailView.classList.remove('tag-dragging');
    const tag = _trailTagEl[d.name];
    if (tag) {
        tag.classList.remove('dragging', 'doomed');
        tag._holdX = tag._holdY = 0;
        if (!_trailSwayOn()) { tag.style.setProperty('--lag', '0px'); tag.style.setProperty('--lagY', '0px'); }
    }
    Object.keys(_trailTileEl).forEach((id) => { _trailTileEl[id].style.translate = ''; _trailTileEl[id].style.transitionDelay = ''; });
    // Let go down among the items: they come off the trail, from where they are, dimmed as they are.
    if (d.doomed) { _trailRemoveTag(d.name, d.group); return; }
    // Pushed down but not far enough to go: back up to the line, on the clock an item let go has.
    d.group.forEach((id) => { const el = _trailTileEl[id]; if (el) { el.classList.remove('led'); el.style.transform = ''; } });
    _trailPullArm(d.group, d.group.map((id) => _trailTileEl[id]), false);
    // Let go past the distance, the trail keeps the order (each item once, as after an item was dragged).
    if (d.armed && d.order.join() !== d.orig.join()) {
        const first = {};
        _trailList().forEach((s) => { if (!first[s.id]) first[s.id] = s; });
        const list = d.order.filter((id) => first[id]).map((id) => first[id]);
        _trailSteps = list; _trailSave();
        _trailSeenLatest = list.length ? list[list.length - 1].id : '';
        _trailWriteEdit();
    }
    // The row again, the gathered items at their own size in it, and still where the pointer let go of them.
    _trailLayout();
    if (d.armed) _trailAnchorTo(d.group, d.x);
    _trailRenderTiles(null); _trailDrawTags(null);
    _trailSwayKick();
    _trailFollow(_cssMs('--slowTrans', 800) + 300);
}

/** The tags of the item pointed at that lie partly outside the window slide in to its edge, and their lines with
 *  them. Those already in view stay where they are, and the ones coming in keep clear of them. */
function _trailGather() {
    const W = window.innerWidth, pad = _trailLay.rem;
    const hl = Object.keys(_trailTagEl).map((t) => _trailTagEl[t]).filter((el) => el.classList.contains('hl'))
        .map((el) => ({ el, r: el.getBoundingClientRect() }));
    const there = hl.filter((o) => o.r.left >= pad && o.r.right <= W - pad).map((o) => ({ l: o.r.left, r: o.r.right, t: o.r.top, b: o.r.bottom }));
    hl.forEach(({ el, r }) => {
        let dx = r.left < pad ? pad - r.left : r.right > W - pad ? W - pad - r.right : 0;
        if (!dx) return;
        const dir = dx > 0 ? 1 : -1, box = { l: r.left + dx, r: r.right + dx, t: r.top, b: r.bottom };
        for (let tries = 0; tries < 20; tries++) {
            const o = there.find((m) => m.l < box.r + 8 && m.r > box.l - 8 && m.t < box.b && m.b > box.t);
            if (!o) break;
            const sh = dir > 0 ? o.r + 10 - box.l : o.l - 10 - box.r;
            dx += sh; box.l += sh; box.r += sh;
        }
        there.push(box);
        el.style.setProperty('--shift', dx + 'px');
    });
    _trailFollow(_cssMs('--slowTrans', 800) + 100);
}

/* The other corner controls leave the trail for the view underneath, which they then act on as ever: at once, since
   what they start has a transition of its own. The switcher's segment for the view underneath has nothing more to
   do, so for that one the trail goes with its own transition. */
document.addEventListener('click', (e) => {
    if (!_trailOpen || !e.target.closest) return;
    const seg = e.target.closest('.view-seg');
    // (Not on a phone with an item open underneath: there even the segment that is lit means the view, not the item.)
    if (seg && seg.getAttribute('data-view') === _trailUnderView() && !(isMobile && _parseAddress(_trailUnder).i)) { e.stopPropagation(); _trailClose(null); return; }
    /* Another view: the trail goes to it directly, as it goes to an item or a tag chosen on it, instead of dropping
       away first for the switch from the view underneath to play. (With a phone's motion off nothing travels, but
       the way there is the same: see _trailClose.) */
    if (seg) { e.stopPropagation(); e.preventDefault(); _trailCloseToView(seg.getAttribute('data-view')); return; }
    /* The cross in the top right corner: over the trail it closes the trail and nothing else, whatever it would do to
       the view underneath (reset a selection, clear a filter), which comes back exactly as it was. */
    if (e.target.closest('#search-cancel-btn')) { e.stopPropagation(); e.preventDefault(); _trailLightReturn(); _trailClose(null); return; }
    if (seg || e.target.closest('#shuffle-btn, #search-box, #mastodon-btn')) _trailClose(null, true);
}, true);

/* On a touch screen the cross acts on touchend, ahead of any click and without one following (see _runSearchCancel's
   listeners in components.js), so the click above never came and the cross reset the view underneath instead. */
document.addEventListener('touchend', (e) => {
    if (!_trailOpen || !e.target.closest || !e.target.closest('#search-cancel-btn')) return;
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
    _trailLightReturn();
    _trailClose(null);
}, { capture: true, passive: false });

/* T opens and closes the trail. While it is open: Escape and T close it, the arrows pan, Home and End go to its ends, and the keys of the other
   controls leave it first (1, 2, 3, R, F), as their buttons do; I opens the about panel over it. Nothing else
   reaches the view underneath. Registered for the capture phase, ahead of the atlas's own key handler (core.js). */
window.addEventListener('keydown', (e) => {
    if (isMobile) return;
    if (typeof _welcomeOpen === 'function' && _welcomeOpen()) return;
    if (document.activeElement === searchInput) return;
    /* The keys that take a page to its top or its end take the row to its start or its end: Home and End (with Ctrl
       too), and Cmd with the up or down arrow. */
    const edge = e.altKey || e.shiftKey ? 0
        : (!e.metaKey && (e.key === 'Home' || e.key === 'End')) ? (e.key === 'Home' ? -1 : 1)
        : (e.metaKey && !e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) ? (e.key === 'ArrowUp' ? -1 : 1) : 0;
    if (_trailOpen && edge) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!_trailBusy) _trailGlideBy(edge * Infinity);
        return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) {
        if (_trailOpen && (e.metaKey || e.ctrlKey) && e.key === 'f') _trailClose(null, true);
        /* Copy, with nothing selected to copy: the link to the trail, as its button gives it, and the button shows
           the press. With text selected the key is the browser's, as ever. */
        if (_trailOpen && !_trailBusy && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === 'c' || e.key === 'C')
                && !String(window.getSelection ? window.getSelection() : '').trim()) {
            e.preventDefault(); e.stopImmediatePropagation();
            _pressFeedback(document.getElementById('trail-share-btn'));
            _trailShare();
        }
        return;
    }
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === 't') {
        if (!_trailOpen && !_trailUndo && !document.body.classList.contains('has-trail')) return;
        stop();
        _pressFeedback(_trailPressTarget());
        _trailToggle();
        return;
    }
    if (!_trailOpen) return;
    if (e.key === 'Escape') {
        stop();
        // The view gone back to answers, in the switcher, as for T (not the trail button, which Escape did not press).
        _trailLightReturn();
        _trailClose(null);
        return;
    }
    // C copies the link to the trail, as its button does (and as Cmd or Ctrl with C does, above).
    if (e.key === 'c' || e.key === 'C') {
        stop();
        if (!_trailBusy) { _pressFeedback(document.getElementById('trail-share-btn')); _trailShare(); }
        return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        stop();
        _trailGlideBy((e.key === 'ArrowRight' ? 1 : -1) * 0.5 * window.innerWidth);
        return;
    }
    if (e.key === '1' || e.key === '2' || e.key === '3') {
        const next = ({ '1': 'map', '2': 'grid', '3': 'list' })[e.key];
        stop();
        // The view asked for lights up in the switcher, as its key lights it anywhere else.
        if (!_trailBusy) _pressFeedback(document.querySelector('#mode-btn .view-seg[data-view="' + next + '"]'));
        if (next === _trailUnderView()) _trailClose(null); else _trailCloseToView(next);
        return;
    }
    if (e.key === 'r' || e.key === 'R' || e.key === 'f') { _trailClose(null, true); return; }
    if (e.key === 'i') return;
    if (e.key === 'Shift') return;
    stop();
}, true);

window.addEventListener('resize', () => { if (_trailOpen && !_trailBusy) _onFrame('trail.resize', _trailRedraw); });

/* A turn of the screen across the line between the two pages rebuilds the views underneath. The trail stays up through
   it: it is taken down here without a word to the address, which still says #trail, so the router, called next by
   the switch, puts the view underneath back first and then the trail over it (_trailRoute), as on a reload. That
   second coming is at once, with nothing travelling (_trailTurned, read by _trailShow): the switch happens behind
   its curtain. */
let _trailTurned = false;
_onModeChange(() => {
    if (_trailUndo) _trailUndoDrop();   // the switch wipes the page's classes and timers, the offer with them
    if (_trailOpen) {
        _trailSwayStop();
        _trailEnd();
        _trailTurned = true;
    }
    _trailSyncButton();
});

/* ── Trail peek ──────────────────────────────────────────────────────────────
   Pointing at the trail button previews what it holds, in whichever view is on screen: the items of the trail stay
   and the rest step back, exactly as when a tag is pointed at (the tag peek in tag.js, whose marks, classes and
   release this borrows), and in the sidebar the tags none of those items carries step back with them. */
const TRAIL_PEEK = '\u0000trail';   // stands in _tagPeek where a tag's name would, so the tag peek's release ends it

function _trailPeek(on) {
    if (!on) {
        if (typeof _tagPeek === 'undefined' || _tagPeek !== TRAIL_PEEK) return;
        _setTagPeek('');
        document.querySelectorAll('#tag-cloud .tag-chip.trail-dim').forEach((c) => c.classList.remove('trail-dim'));
        return;
    }
    if (_trailOpen || _trailBusy || !_appBooted || typeof _setTagPeek !== 'function' || _tagPeek) return;
    const ids = new Set(_trailSteps.map((s) => s.id));
    if (!ids.size) return;
    const byId = _getTagItemById(), tags = new Set();
    _clearTagPeekMarks();
    ids.forEach((id) => {
        const el = _tagPeekElFor(id);
        if (el) el.classList.add('tag-peek-match');
        ((byId[id] && byId[id].tags) || []).forEach((t) => tags.add(t));
    });
    _tagPeek = TRAIL_PEEK;
    _tagPeekIds = ids;
    _cancel('tag.peekFade');
    document.body.classList.remove('tag-peek-fade');
    document.body.classList.add('tag-peeking');
    if (_tagCloudEl) _tagCloudEl.querySelectorAll('.tag-chip').forEach((c) => c.classList.toggle('trail-dim', !tags.has(c.getAttribute('data-tag'))));
    _netRequestDraw(0);
}

if (_trailBtn && window.matchMedia && window.matchMedia('(hover: hover)').matches) {
    _trailBtn.addEventListener('mouseenter', () => { if (!_trailUndo) _trailPeek(true); });
    _trailBtn.addEventListener('mouseleave', () => _trailPeek(false));
}

