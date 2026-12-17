/* ══ ITEM DETAIL (PHONE) ═══════════════════════════════════════════════════════
   On a phone an open item is a full-screen detail rather than a state of the view behind it. The list and the
   grid hand the selection to the monad (see map.js), which covers the screen, so all three views show the same
   detail. This file holds the phone-only parts: opening the detail from a panel, the page's scroll space for
   reading it, and the taps inside it. It is loaded in both modes, since the mode can change while the page is open,
   and every call from another file sits behind an isMobile check. */

// Mobile monad at zoom 1 uses native page scrolling to read the detail text, and the centre item is absolutely positioned, so padding is set dynamically to match the actual content height.
/* Two earlier sources now: a pass two frames after the zoom-in or swap, and a ResizeObserver on the centre's .detail-fields, which catches content that lays out late (the first build of the details, a font swap, a late image). */
let _monadScrollRO = null;
let _monadScrollObserved = null;
function _observeMonadDetails(el) {
    if (el === _monadScrollObserved) return;
    if (!_monadScrollRO) {
        if (typeof ResizeObserver !== 'function') return;
        _monadScrollRO = new ResizeObserver(() => updateMobileItemDetailScrollSpace(_zoomAnimating || _viewTransitionActive()));
    }
    if (_monadScrollObserved) _monadScrollRO.unobserve(_monadScrollObserved);
    _monadScrollObserved = el;
    if (el) _monadScrollRO.observe(el);
}

/** Open the page's scroll space for the mobile monad centre at zoom 1. growOnly keeps an existing larger value, for passes made while the layout may still be settling. */
function updateMobileItemDetailScrollSpace(growOnly = false) {
    const mainEl = document.querySelector('main');
    if (!mainEl) return;

    const active = isMobile && viewMode === 'monad' && document.body.classList.contains('monad-zoomed-in') && selectedMonadId;
    if (!active) {
        mainEl.style.paddingBottom = '';
        _observeMonadDetails(null);
        return;
    }

    const centerArticle = _articleById(selectedMonadId);
    if (!centerArticle) return;
    const details = centerArticle.querySelector('.detail-fields');
    if (!details) return;
    _observeMonadDetails(details);

    const vh = window.innerHeight || 1;

    // Measure in scroll-space coordinates so padding stays stable as user scrolls.
    const scrollEl = document.scrollingElement || document.documentElement;
    const scrollTop = (scrollEl && scrollEl.scrollTop) || document.body.scrollTop || document.documentElement.scrollTop || 0;

    // Use the detail-fields bounding rect: it's a flex column that encompasses all children.
    const detailsBottom = details.getBoundingClientRect().bottom + scrollTop;

    // Padding needed so the user can scroll the very bottom into view + comfort margin. The margin is the slack the
    // reader can pull past the end of the text.
    const _detailCs = getComputedStyle(details);
    let _lineHeightPx = parseFloat(_detailCs.lineHeight);
    if (!Number.isFinite(_lineHeightPx)) _lineHeightPx = (parseFloat(_detailCs.fontSize) || 16) * 1.5;
    const tailPad = Math.max(0, 80 - _lineHeightPx * 1.5);
    const requiredPad = Math.ceil(Math.max(0, detailsBottom - vh + tailPad));
    if (growOnly && requiredPad <= (parseFloat(mainEl.style.paddingBottom) || 0)) return;

    mainEl.style.paddingBottom = requiredPad + 'px';
}

/** The early pass: two frames after a zoom-in or a centre swap, once the snapped zoom-1 layout exists. */
function _earlyMobileItemDetailScrollSpace() {
    requestAnimationFrame(() => requestAnimationFrame(() => updateMobileItemDetailScrollSpace(true)));
}

/* Inside an open detail on a phone, a keyword and a linked item are plain hash anchors (#<tag> and #<id>) which
   land in the map's namespace and take the reader out of the panel they came from. */
document.addEventListener('click', (e) => {
    if (!isMobile || viewMode !== 'monad') return;
    const a = e.target.closest && e.target.closest('.detail-fields .tags a, .detail-fields .seealso a');
    if (!a) return;
    const panel = _detailPanelPrefix();
    if (!panel) return;
    if (panel === 'map') {
        /* A keyword tapped here means "show me the map of this keyword", which is the plain #<tag> the anchor already
           carries, and _tagClickFitIntent (set by the capture handler above) is what frames it. Left to navigate on its
           own. */
        if (a.closest('.tags')) return;
        e.preventDefault();
        e.stopPropagation();
        const linkedId = (() => {
            return _parseAddress(a.getAttribute('href') || '').i;
        })();
        if (!linkedId) return;
        const mh = _viewAddress('map', { i: linkedId });
        if (window.location.hash !== mh) history.pushState(null, '', mh);
        _enterMobileItemDetail(linkedId, true);
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    // The capture handler above set the map's fit-the-tag-subset intent, which the step through switchToMapView would then spend fitting a map nobody is going to see. This click lands in a panel instead.
    _tagClickFitIntent = false;
    if (a.closest('.tags')) {
        const tag = (a.getAttribute('data-tag') || a.textContent || '').trim();
        if (!tag) return;
        const h = _formatAddress({ view: panel, t: tag });
        if (window.location.hash !== h) history.pushState(null, '', h);
        handleHashChange(false);
        return;
    }
    const id = (() => {
        return _parseAddress(a.getAttribute('href') || '').i;
    })();
    if (!id) return;
    const h = _viewAddress(panel, { i: id });
    if (window.location.hash !== h) history.pushState(null, '', h);
    _enterMobileItemDetail(id, true);
}, true);

/** On a phone an open item is its own view rather than a state of the panel behind it: the list and the grid hand
 *  the selection to the monad, which already covers the screen and hides what is under it, so all three views
 *  show the same detail built by the same code and there is one layout to maintain rather than three. */
function _openMobileItemDetail(id, panel) {
    const hash = _viewAddress(panel, { i: id });
    if (window.location.hash !== hash) history.pushState(null, '', hash);
    _enterMobileItemDetail(id, true);
}

/** The entry itself, shared with the two hash branches. Note the argument order: switchToMonadView is (itemId,
 *  updateHash, animate), not (itemId, animate, updateHash). */
function _enterMobileItemDetail(id, animate) {
    const enter = (anim) => {
        const fromPanel = (viewMode === 'list' || viewMode === 'grid');
        if (fromPanel) {
            _panelScrollY[viewMode] = (document.scrollingElement && document.scrollingElement.scrollTop) || 0;
        }
        /* From a panel the monad is entered in place, with the animation off: the panel is an opaque overlay over the map,
           so there is no position on screen for the centre to travel from. The phone stylesheet holds the whole centre
           stack at transition: none for the same reason. The move the reader sees is the bridge's, below. */
        switchToMonadView(id, false, fromPanel ? false : anim);
    };
    // With the phone page's motion on, the picture travels from where the view had it to its place in the detail.
    if (animate && _itemBridge(id, () => enter(false), true)) return;
    enter(animate);
}

/* ── The picture's move into the detail, and back ────────────────────────────
   On a phone the detail is a page of its own over the view, so nothing in the two is the same element, and opening
   an item used to be a cut. With the phone page's motion on (core.js, MOTION ON A PHONE) it is staged as the other
   changes of view are. A veil in the page's colour comes up over the view; under it the switch is made, at once and
   unseen; a copy of the item's picture, which has stood over the veil since the tap, travels from where the view
   showed it to where the detail has it; and then the veil lifts and the rest of the detail is there around it.
   Leaving runs the same way back, to the picture's place in the list, the grid or the map. Where one end has no
   picture on screen (an item reached from another item's links, a row scrolled away) there is only the veil. */
let _itemBridgeBusy = false;

/** The picture the view on screen shows for an item: the grid's or the list's thumbnail, or the map's article image.
 *  (The trail uses it too, for the pictures its tiles stand in for.) */
function _viewPicture(id) {
    if (viewMode === 'grid') return document.querySelector('#grid-view img.grid-thumb[data-id="' + CSS.escape(id) + '"]');
    if (viewMode === 'list') return document.querySelector('#list-view img.list-thumb[data-id="' + CSS.escape(id) + '"]');
    const article = _articleById(id);
    return article ? article.querySelector('img') : null;
}

/** An image's rect when it can be seen: laid out, and at least partly in the window. */
function _itemBridgeRect(img) {
    if (!img) return null;
    const r = img.getBoundingClientRect();
    if (!(r.width > 0.5 && r.height > 0.5)) return null;
    if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return null;
    return r;
}

/** End, at their final values, the transitions still running on the map's items. The way back to the map is meant
 *  to land at once under the veil, but switchToMapView runs the map's own animated exit (it clears the
 *  body.notransition the leave puts up, and the departing centre's size is written a frame or two later), so the
 *  picture read a few frames into shrinking from detail size: its copy flew to a full-size box and handed over to a
 *  thumbnail. Unseen under the veil, the map's move has nothing to show anyway. */
function _finishMapMotion() {
    const main = document.querySelector('main');
    if (!main || typeof document.getAnimations !== 'function') return;
    const anims = document.getAnimations();
    for (let i = 0; i < anims.length; i++) {
        const a = anims[i];
        const t = a.effect && a.effect.target;
        // CSS transitions only (they carry transitionProperty): the copy's own animation is not in main anyway.
        if (!t || a.transitionProperty === undefined || !main.contains(t)) continue;
        try { a.finish(); } catch (e) { /* an infinite or idle one: leave it */ }
    }
}

/** Stage a change into or out of the detail around doSwitch, which makes the change itself, at once. False when
 *  there is to be no staging (motion off, the desktop page, one already running): the caller then switches itself. */
function _itemBridge(id, doSwitch, entering) {
    if (!isMobile || _still() || _itemBridgeBusy || !_appBooted || _prefersReducedMotion()) return false;
    // Into the detail from another item's detail there is no picture to take along: the centre is the other item's.
    const fromImg = (entering && viewMode === 'monad') ? null : _viewPicture(id);
    const from = _itemBridgeRect(fromImg);
    const fadeMs = _cssMs('--quickTrans', 200), moveMs = _cssMs('--midTrans', 400);
    let veil = document.getElementById('item-veil');
    if (!veil) { veil = document.createElement('div'); veil.id = 'item-veil'; document.body.appendChild(veil); }
    let fly = null;
    const place = (r) => { fly.style.left = r.left + 'px'; fly.style.top = r.top + 'px'; fly.style.width = r.width + 'px'; fly.style.height = r.height + 'px'; };
    if (from) {
        fly = document.createElement('img');
        fly.id = 'item-fly';
        fly.alt = ''; fly.draggable = false; fly.decoding = 'async';
        fly.src = fromImg.currentSrc || fromImg.src || '';
        const it = _getTagItemById()[id];
        if (it && it._isPlaceholderImg) fly.classList.add('placeholder-img');
        else fly.style.backgroundColor = _stubFillForId(id);
        place(from);
        document.body.appendChild(fly);
    }
    _itemBridgeBusy = true;
    veil.style.transitionDuration = fadeMs + 'ms';
    void veil.offsetWidth;
    veil.classList.add('on');
    const finish = (toImg) => {
        if (toImg) toImg.classList.remove('trail-lift');
        if (fly) fly.remove();
        _itemBridgeBusy = false;
    };
    // Timers rather than frames, so a window that is not being painted does not hold the change up.
    _after('item.bridge', () => {
        try { doSwitch(); } catch (err) { veil.classList.remove('on'); finish(null); throw err; }
        /* The detail may not be up yet: an item whose large picture has not arrived is entered only once it has
           (switchToMonadView waits for it). The veil stays until then, for three seconds at most. */
        const t0 = performance.now();
        const arrived = () => !entering || (viewMode === 'monad' && selectedMonadId === id) || performance.now() - t0 > 3000;
        const land = () => {
            if (!arrived()) { _after('item.bridge', land, 50); return; }
            if (entering) _settleMonadCentre();
            else _finishMapMotion();
            const toImg = _viewPicture(id), to = fly ? _itemBridgeRect(toImg) : null;
            if (to) {
                // The real picture waits out of sight while its copy comes to stand on it.
                toImg.classList.add('trail-lift');
                if (toImg.complete && toImg.naturalWidth > 1 && (toImg.currentSrc || toImg.src)) fly.src = toImg.currentSrc || toImg.src;
                /* Animated outright rather than left to a transition: the phone stylesheet holds every image of
                   the detail's view at transition: none, this copy included, and it went to its place in one step. */
                const box = (r) => ({ left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
                place(to);
                if (fly.animate) fly.animate([box(from), box(to)], { duration: moveMs, easing: 'ease-in-out' });
            } else if (fly) {
                // Nowhere to go: it leaves with the veil.
                fly.style.opacity = '0';
                if (fly.animate) fly.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fadeMs, easing: 'ease-in-out' });
            }
            _after('item.bridge', () => {
                veil.classList.remove('on');
                _after('item.bridge', () => finish(to ? toImg : null), fadeMs + 30);
            }, to ? moveMs + 20 : 0);
        };
        _after('item.bridge', land, 60);
    }, fadeMs + 20);
    return true;
}

/* ── Mode switch ─────────────────────────────────────────────────────────────
   The phone detail's part of starting the views afresh (see _coreResetForModeSwitch): the scroll space it opened
   under the page, and the observer that kept it. */
function _itemResetForModeSwitch() {
    if (_monadScrollRO) _monadScrollRO.disconnect();
    _monadScrollObserved = null;
    const mainEl = document.querySelector('main');
    if (mainEl) mainEl.style.paddingBottom = '';
}
