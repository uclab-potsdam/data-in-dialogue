/* ══ MAIN ══════════════════════════════════════════════════════════════════════
   Loaded last: fetches items.json, prepares the collection and shows the first view. Everything it calls is
   defined in the files before it. */

let _bootBase = null;        // the root's and the body's classes and the root's inline style, as boot left them
let _appBooted = false;      // the collection is in and the first view is up
let _modeSwitchTo = null;    // the mode the latest turn of the screen asked for

/* The request was started in the page's <head> (window._itemsRequest), so it downloads alongside the stylesheet and
   the scripts instead of after them; the fetch here is only for a page that lacks that script.
   `no-cache`, because the collection changes on its own schedule and nothing in a deploy announces it. It does NOT mean "do not cache": it means revalidate before use, so the
   browser sends its ETag and the server answers 304 with no body whenever the file is unchanged. The cost is one
   small round trip per load; the alternative is an atlas that quietly shows yesterday's collection. */
(window._itemsRequest || fetch('items.json', { cache: 'no-cache' }))
    .then(r => r.json())
    .then(async data => {
        items = hydrate(data);
        // Aspect ratios, no-image verdicts and stub colours travel inside items.json, so they are known
        // synchronously here and the first paint already has all three.
        _ingestItemImages(items);
        _applyImageBundle(items);
        // The thumbnails come in items.bin, requested in the page's <head> alongside items.json. Nothing
        // waits for them: they go in wherever they are wanted once they are here, and each one is its stub colour
        // until then. If they never come, the colours stay.
        (window._smallRequest || fetch('items.bin', { cache: 'no-cache' }))
            .then(r => { if (!r.ok) throw new Error('items.bin: ' + r.status); return r.arrayBuffer(); })
            .then(_applySmallBundle)
            .catch(err => console.warn(err));

        await _yieldToBrowser();

        // ---- Map positions ----
        // Computed by prepare.js and carried in items.json as umap_x / umap_y; all that is
        // left is to seed the display positions the breathing layout works from.
        for (let i = 0; i < items.length; i++) {
            items[i]._dx = items[i].umap_x;
            items[i]._dy = items[i].umap_y;
        }
        await _yieldToBrowser();

        // Precompute ALL pairwise cos/sin for monad view (N² values, <2ms for 100 items)
        // This avoids per-frame trig when switching monads
        _pairCos = {};
        _pairSin = {};
        for (const a of items) {
            _pairCos[a.id] = {};
            _pairSin[a.id] = {};
            for (const b of items) {
                if (a.id === b.id) continue;
                const angle = getRelativeAngle(b, a);
                _pairCos[a.id][b.id] = Math.cos(angle);
                _pairSin[a.id][b.id] = Math.sin(angle);
            }
        }

        // Precompute the full monad class state per (centre, peripheral) pair, so setupMonadClasses() is a pure write loop: item._mc[centerId] = { cls, att, imgScale, isLow }, plus per-centre linked id arrays reused by updateMonadView.
        {
            const _itemById = _getTagItemById();
            // Pre-build normalised linked-id arrays and sets per center item (once)
            _preLinkedIds = {};
            _preLinkedSet = {};
            for (const it of items) {
                const ids = (it.links || [])
                    .map(x => (x || '').toString().trim())
                    .filter(id => id && id !== it.id && _itemById[id]);
                _preLinkedIds[it.id] = [...new Set(ids)];
                _preLinkedSet[it.id] = new Set(_preLinkedIds[it.id]);
            }
            for (const a of items) {
                a._mc = {};
            }
            // For each possible center, compute peripheral state
            for (const center of items) {
                const linkedSet = _preLinkedSet[center.id];
                /* How large each peripheral is drawn, taken as a fraction of THIS centre's own best neighbour
                   rather than as an absolute score. prepare.js ranks by tf-idf cosine, whose top value varies by
                   more than a factor of two between a densely-written item and a sparsely-written one, so an
                   absolute figure would leave whole rings uniformly small. A curated link takes the full 1: it is
                   the strongest statement of relatedness the collection has, and the ring already says so with a
                   larger label. */
                const simRel = Object.create(null);
                const sim = center.similar || [];
                const topS = sim.length ? (sim[0].s || 0) : 0;
                if (topS > 0) for (const e of sim) simRel[e.id] = (e.s || 0) / topS;

                const ring = _monadRingMembers(center.id);
                for (const p of items) {
                    if (p.id === center.id) continue;
                    const isLinked = linkedSet.has(p.id);
                    const att = isLinked ? 1 : (simRel[p.id] || 0);
                    const isLow = !ring.has(p.id);
                    let cls = '';
                    if (isLinked) cls = ' monad-linked';
                    /* Every item on the ring shows its title, not only the linked ones: with the ring capped there
                       are a dozen or so of them, few enough to read at once. The two tiers still differ in size,
                       through --monad-h2-scale. */
                    cls += isLow ? ' monad-low' : ' monad-show-label';
                    const baseScale = 0.022 + att * 0.063;   // attraction-based monad scale, static during zoom
                    const imgScale = isLow ? 0 : (isLinked ? Math.max(baseScale, 0.04) : baseScale);
                    p._mc[center.id] = { cls, att, imgScale, isLow };
                }
            }
        }
        await _yieldToBrowser();

        // Suppress article and image transitions during the first paint, or items slide in from the CSS default
        // origin instead of appearing in place. (_applyImageBundle has already set item._isPlaceholderImg, so the
        // views built below get the placeholder-img class from the start.)
        // The page as it stands before any address is routed, which is where a mode switch starts the views again.
        _bootBase = {
            html: document.documentElement.className,
            // Without `booting`: a mode switch starts the views again from here, but the atlas is loaded by then.
            body: document.body.className.replace(/\bbooting\b/, '').replace(/\s+/g, ' ').trim(),
            rootStyle: document.documentElement.getAttribute('style') || ''
        };
        document.body.classList.add('notransition');

        // Check for hash on load
        handleHashChange(true);

        // Force an initial layout so the map isn't empty until first interaction
        if (!_isPanelView()) update();

        // Web fonts arriving after first layout change the measured title height that monad centring derives from, so reconcile once fonts settle if the page loaded straight into a monad.
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(() => {
                if (viewMode === 'monad' && selectedMonadId) _monadReconcileLayout(selectedMonadId);
            }).catch(() => {});
        }

        // Listen for hash changes (browser back/forward): always animated
        window.addEventListener('hashchange', () => handleHashChange(false));

        // Transitions come back, and the boot cover lifts, once layout and paint have committed: two rAFs, or five
        // when a phone boots into a filtered list, so the cover also hides the list's sizing pause and snap.
        const _a = _parseAddress();
        const _isMobileListHashLoad = isMobile && viewMode === 'list' && !!(_a.i || _a.t || _a.q || _a.y);
        const _waitFrames = (n, cb) => {
            if (n <= 0) return cb();
            requestAnimationFrame(() => _waitFrames(n - 1, cb));
        };
        _waitFrames(_isMobileListHashLoad ? 5 : 2, () => {
            // Also clears any stray `animated` class so the next frame doesn't animate from (0,0).
            document.body.classList.remove('notransition');
            document.body.classList.remove('animated', 'stagger-reveal');
            _endBooting();
            // Defensive post-boot sweep: booting into a parameterised view (#q:, #tag, #id) puts items into hidden states that can strip src on mobile, and a later return to the unfiltered map can miss some. No-op when healthy.
            _scheduleImageHealthSweep(600);
            // A turn of the screen while the page was still loading waited for this.
            _appBooted = true;
            if (_modeSwitchTo !== null && _modeSwitchTo !== isMobile) _switchMode(_modeSwitchTo);
        });
    })
    .catch(err => { console.error(err); _endBooting(); });

/** The atlas is up: the cover lifts and the controls come to full strength, and the words on the welcome card's buttons fade in. */
function _endBooting() {
    const b = document.body;
    if (!b.classList.contains('booting')) return;
    b.classList.add('booted-now');
    b.classList.remove('booting');
    // booted-now carries the fade only; the controls' own transitions come back after it.
    _after('boot.fade', () => b.classList.remove('booted-now'), _cssMs('--midTrans', 400) + 60);
}

// First paint of the (still empty) map while items.json loads. update() also writes the initial --zoom.
update();
_netRequestDraw(0);


/* ══ MODE SWITCH ═══════════════════════════════════════════════════════════════
   Called by the mode script (index_dev.html) when the screen turns, or the window is reshaped, across the line
   between the phone page and the desktop page. It used to reload the page; it now switches in place, and does what
   a reload did without fetching anything again: the views are taken back to how boot left them, the mode is changed,
   and the address is routed as boot routes it. The collection and what was derived from it at load stay.
   The two modes' views differ too much to convert one into the other: an open item is a ring on the desktop page and
   a scrolling full-screen detail on the phone, and every article carries classes, sizes and image tiers written for
   its mode. So nothing is carried over but the address, which names the view, the filter and the item, and the row
   or card at the top of a list or grid scrolled without a selection, which the address does not record.
   It all happens under the curtain, which the mode script raised the moment the window crossed the line. A
   transition still running finishes first, briefly, since its callbacks were armed against the page going away. */
function _switchMode(mobile) {
    _modeSwitchTo = mobile;
    if (!_appBooted) return;   // boot calls this again once it has finished
    _modeSwitching = true;
    const curtain = document.getElementById('mode-curtain');
    if (curtain) curtain.classList.add('up');
    if (_pending('mode.switch')) return;   // already waiting, and it reads _modeSwitchTo when it runs
    const busy = () => _viewTransitionActive() || _zoomAnimating || _modeBridgeInFlight || _stubBridgeActive;
    if (!busy()) { _runModeSwitch(); return; }
    _afterSettled('mode.switch', _runModeSwitch, { busy, stepMs: 40, capMs: 1500 });
}

function _runModeSwitch() {
    const mobile = _modeSwitchTo;
    if (mobile === isMobile) { _lowerModeCurtain(); return; }
    const anchor = _modeSwitchAnchor();
    try {
        // What sits over the views is closed by its own code, in the mode it was opened in; the router opens it again
        // if the address asks for it.
        if (lightboxOpen) closeLightbox(true);
        if (infoIsOpen()) closeInfo(false);
        _cancelAllTimers('welcome.hide');
        _coreResetForModeSwitch();
        _mapResetForModeSwitch();
        _listResetForModeSwitch();
        _gridResetForModeSwitch();
        _tagResetForModeSwitch();
        _itemResetForModeSwitch();
        _componentsResetForModeSwitch();
        window.scrollTo(0, 0);   // the list and the grid scroll the page itself

        const de = document.documentElement;
        de.className = _bootBase.html;
        document.body.className = _bootBase.body;
        if (_bootBase.rootStyle) de.setAttribute('style', _bootBase.rootStyle);
        else de.removeAttribute('style');

        isMobile = mobile;
        de.classList.toggle('is-mobile', isMobile);
        document.body.classList.toggle('is-mobile', isMobile);
        _runModeChangeHooks();
        _pinRootFont();
        _publishLayoutWidth();
        _publishTagsInSidebar();
        /* Boot paints the map once while items.json is still loading (the update() at the end of this file), with no
           items, and the first pass that has them finds what that paint left: the root's values for zoom 0, the
           labels hidden, the stubs' crossing already taken. The same paint here, for the same start. */
        const collection = items;
        items = [];
        try { update(); } finally { items = collection; }
        _netRequestDraw(0);

        // From here on as boot goes on from the same point.
        document.body.classList.add('notransition');
        handleHashChange(true);
        if (!_isPanelView()) update();
        _netRequestDraw(0);
        /* The list and the grid scroll the page itself, through inline styles on the root that a class observer
           writes when one of them comes or goes (_installBodyScrollProxies). Going from one to one of them again it
           sees no change, and those styles went with the rest of the root's above. */
        if (_isPanelView()) _applyBodyScroller();
    } catch (err) {
        // A switch that fails part of the way leaves a page that is neither mode, so it falls back to what a turn did before.
        console.error(err);
        try {
            const welcome = document.getElementById('welcome');
            sessionStorage.setItem('atlas.modeReload', welcome && !welcome.hidden ? 'welcome-open' : 'welcome-closed');
        } catch (e) {}
        location.reload();
        return;
    }
    // As boot: transitions come back once layout and paint have committed, later for a phone's filtered list.
    let frames = (isMobile && viewMode === 'list') ? 5 : 2;
    const step = () => {
        if (--frames > 0) { requestAnimationFrame(step); return; }
        document.body.classList.remove('notransition', 'animated', 'stagger-reveal');
        _restoreModeSwitchAnchor(anchor);
        _scheduleImageHealthSweep(600);
        _lowerModeCurtain();
    };
    requestAnimationFrame(step);
}

function _lowerModeCurtain() {
    _modeSwitching = false;
    const curtain = document.getElementById('mode-curtain');
    // The window may have crossed back while the switch ran: then the mode script's next check raises it again.
    if (curtain) curtain.classList.remove('up');
}

/** The row or card at the top of a list or grid scrolled without a selection, with where it stood, or null. The
 *  address names a selection and a year, so the router puts those back itself; a plain scroll position it does not
 *  record. */
function _modeSwitchAnchor() {
    let sel = '';
    if (viewMode === 'list' && !listSelectedId) sel = '#list-view .list-item:not(.list-out)';
    else if (viewMode === 'grid' && !gridSelectedId) sel = '#grid-view .grid-card:not(.grid-out)';
    if (!sel || (window.scrollY || 0) < 1) return null;
    const els = document.querySelectorAll(sel);
    for (let i = 0; i < els.length; i++) {
        const r = els[i].getBoundingClientRect();
        if (r.bottom > 0) return { id: els[i].getAttribute('data-id'), top: Math.max(0, r.top) };
    }
    return null;
}

function _restoreModeSwitchAnchor(anchor) {
    if (!anchor || !_isPanelView()) return;
    const sel = viewMode === 'list' ? '#list-view .list-item' : '#grid-view .grid-card';
    const el = document.querySelector(sel + '[data-id="' + CSS.escape(anchor.id) + '"]');
    if (!el) return;
    window.scrollTo(0, Math.max(0, (window.scrollY || 0) + el.getBoundingClientRect().top - anchor.top));
}
