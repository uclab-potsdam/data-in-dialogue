/* ══ COMPONENTS ═════════════════════════════════════════════════════════════
   The controls that sit over every view: the info overlay, the search box with its reset/cancel button, the
   random shuffle, the view switcher and the image lightbox, plus the tooltip and the press feedback they share.
   See the file list in core.js. */

/* ══ TOOLTIP ═════════════════════════════════════════════════════════════════
   The labels on the corner controls, in place of the browser's `title`. Written because a native tooltip is a
   piece of window chrome and not a piece of the page: it cannot be styled to belong here, and once it is on
   screen it will not re-read its own attribute. That last one is what forced the issue — the shuffle button
   becomes a walk while Shift is down, and it had no way of saying so to a pointer already resting on it.
   One node, moved and refilled, reading `data-tip` off whatever the pointer is over. Mouse only: a tooltip is a
   thing a pointer that can rest somewhere asks for, and a finger has nowhere to rest. */

const TIP_DELAY_MS = 250;   // how long the pointer holds still before the label appears
const TIP_GAP_REM = 0.5;    // and how far off the control it then sits, which is also its margin from the window edge

let _tipEl = null;
let _tipFor = null;   // the control the label currently belongs to, shown or pending

/** The one node, made on first use so a session that never hovers a control never grows one. */
function _tipNode() {
    if (!_tipEl) {
        _tipEl = document.createElement('div');
        _tipEl.id = 'ui-tip';
        /* Spoken by the controls' own aria-label, not by this: a live region would announce every passing hover. */
        _tipEl.setAttribute('aria-hidden', 'true');
        document.body.appendChild(_tipEl);
    }
    return _tipEl;
}

/** What a control wants to say, or '' for one that should stay quiet just now. */
function _tipText(el) {
    if (!el) return '';
    /* The search box open is a text field rather than a button, and a label hanging off a field being typed into
       is in the way of reading what was typed. In monad view it is a single control again — the cross that closes
       the open item — so the label comes back with it. */
    if (el.id === 'search-box' && el.classList.contains('open')
        && !document.body.classList.contains('monad-view')) return '';
    return el.getAttribute('data-tip') || '';
}

/** Beside the control and toward the middle of the window: below it unless that would run off the bottom, and
 *  clamped to the window's edges, which is what turns each corner button's label inward. */
function _tipPlace(el) {
    const node = _tipNode();
    const r = el.getBoundingClientRect();
    const t = node.getBoundingClientRect();
    const gap = TIP_GAP_REM * _rootRemPx();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    let y = r.bottom + gap;
    if (y + t.height > vh - gap) y = r.top - gap - t.height;
    let x = r.left + (r.width - t.width) / 2;
    x = Math.max(gap, Math.min(x, vw - gap - t.width));
    node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function _tipHide() {
    /* Cheap exit: this is on scroll and on every pointer that leaves a control, and most of those calls have
       nothing to take down. */
    if (!_tipFor && !(_tipEl && _tipEl.classList.contains('visible'))) return;
    _cancel('tip.show', 'tip.ride');
    _tipFor = null;
    if (_tipEl) _tipEl.classList.remove('visible');
}

/** Fill, place, show. Filling before placing, because the width of the words is what the placement is clamped on. */
function _tipShow(el) {
    const text = _tipText(el);
    if (!text) { _tipHide(); return; }
    const node = _tipNode();
    node.textContent = text;
    _tipPlace(el);
    node.classList.add('visible');
}

/** The label already up, when what it says has changed under it: the shuffle button's Shift, and anything else
 *  that rewrites a data-tip while the pointer is still on the control. */
function _tipRefresh(el) {
    if (!el || _tipFor !== el || !_tipEl || !_tipEl.classList.contains('visible')) return;
    _tipShow(el);
}

/** Keep a label with its control while the CONTROL is the thing travelling: the about panel's inset carries the
 *  info button out beside the panel, and a label placed once would be left behind at the corner. A rect a frame
 *  for the length of that slide, which only runs when a label happens to be up as the panel opens. */
function _tipRide(el, ms) {
    if (!el || _tipFor !== el) return;
    const until = performance.now() + ms;
    const step = () => {
        if (_tipFor !== el || !_tipEl || !_tipEl.classList.contains('visible')) return;
        _tipPlace(el);
        if (performance.now() < until) _onFrame('tip.ride', step);
    };
    _onFrame('tip.ride', step);
}

function _tipEnter(el) {
    if (_tipFor === el) return;
    if (!_tipText(el)) { _tipHide(); return; }
    const wasUp = !!(_tipEl && _tipEl.classList.contains('visible'));
    _tipFor = el;
    /* The delay is there to keep the label off a pointer that is only crossing the corner. Once one is up that
       question is already answered, so moving between the controls is immediate — the same grace the browser's
       own tooltips give, and the reason comparing two buttons does not cost two waits. */
    if (wasUp) _tipShow(el);
    else _after('tip.show', () => { if (_tipFor === el) _tipShow(el); }, TIP_DELAY_MS);
}

/* Delegated rather than bound per button, so a control that is only in the DOM in some views, or gains its
   data-tip later, is covered without being registered. */
document.addEventListener('pointerover', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (el) _tipEnter(el);
    else if (_tipFor) _tipHide();
});
document.addEventListener('pointerout', (e) => {
    if (!_tipFor) return;
    /* relatedTarget is where the pointer went. Still inside the same control (over the svg, over the ::after that
       extends the target into the window's corner) is not leaving it. */
    const to = e.relatedTarget;
    if (to && to.closest && to.closest('[data-tip]') === _tipFor) return;
    _tipHide();
});
/* A press answers the control itself, so the label has nothing left to explain; and what it opens is very often
   somewhere else entirely, which the label would then be sitting over. */
document.addEventListener('pointerdown', _tipHide, true);
/* The control moves out from under its label when the panel slides, when the window changes shape, or when the
   view is scrolled; rather than chase it, drop the label and let the next hover ask again. */
window.addEventListener('resize', _tipHide);
window.addEventListener('blur', _tipHide);
window.addEventListener('scroll', _tipHide, { passive: true, capture: true });


/* ══ INFO OVERLAY ════════════════════════════════════════════════════════════ */
// Info button: load info.md and show overlay
const infoOverlay = _infoOverlayRef;
const infoCloseBtn = document.getElementById('info-overlay-close');
// Prefetch info.md eagerly so it's ready before the user opens the panel.
// The fetch fires immediately; parsing happens on resolve, well before images load.
// Revalidated rather than versioned, for the reason items.json is: see the fetch in main.js.
// The request itself was started in the page's <head> (window._infoRequest), so it runs alongside the scripts.
const _infoPrefetch = (window._infoRequest || fetch('info.md', { cache: 'no-cache' }))
    .then(r => r.text())
    .then(md => {
        const lines = md.split('\n');
        let html = '';
        let inList = false;

        for (const line of lines) {
            // Apply inline formatting
            const fmt = line
                .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />')
                .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
                .replace(/\*(.+?)\*/g, '<em>$1</em>')
                .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>');

            if (fmt.match(/^### /)) {
                if (inList) { html += '</ul>'; inList = false; }
                html += '<h3>' + fmt.slice(4) + '</h3>';
            } else if (fmt.match(/^## /)) {
                if (inList) { html += '</ul>'; inList = false; }
                html += '<h2>' + fmt.slice(3) + '</h2>';
            } else if (fmt.match(/^# /)) {
                if (inList) { html += '</ul>'; inList = false; }
                html += '<h1>' + fmt.slice(2) + '</h1>';
            } else if (fmt.match(/^[-*] /)) {
                if (!inList) { html += '<ul>'; inList = true; }
                html += '<li>' + fmt.replace(/^[-*] /, '') + '</li>';
            } else if (fmt.trim() === '') {
                if (inList) { html += '</ul>'; inList = false; }
            } else {
                if (inList) { html += '</ul>'; inList = false; }
                html += '<p>' + fmt + '</p>';
            }
        }
        if (inList) html += '</ul>';
        return html;
    });
// Inject the prefetched HTML as soon as it resolves (no user action needed).
_infoPrefetch.then(html => {
    infoOverlay.innerHTML = html;
}).catch(() => {
    infoOverlay.innerHTML = '<p>Could not load info.</p>';
});

/* The panel takes a strip off the left rather than covering one, so opening and closing it is a layout change
   for whatever view is underneath.
   - map, search and monad position articles by JS transform, so they are recomputed and animated to the new
   centre on the map's clock;
   - the grid measures its columns from the container's width, so the cards are re-laid out and glide to their
   new columns;
   - the list reflows from CSS and needs nothing. Both content containers are deliberately untransitioned (see
   their rules), so what moves is the content itself, once, rather than a box sliding under content that is also
   sliding. */
/* The button carries both glyphs and so both meanings: the control that opened the panel is the one that closes
   it, and from the open panel's side "about" is no longer what pressing it does. Both the label under the pointer
   and the accessible name change with it, so what the button is called does not depend on hovering it. */
const INFO_TIP = 'About this webpage (I)';
const INFO_TIP_OPEN = 'Close about panel (I)';
function _syncInfoBtnLabel(open) {
    const el = document.getElementById('info-btn');
    if (!el) return;
    el.setAttribute('data-tip', open ? INFO_TIP_OPEN : INFO_TIP);
    el.setAttribute('aria-label', open ? 'Close about panel' : 'About this webpage');
    /* The words change now, where the panel's own clock is what the button then travels on: a pointer already
       resting here reads the new meaning in this frame and the label follows the button out. */
    _tipRefresh(el);
    _tipRide(el, _cssMs('--midTrans', 400) + 60);
}

/** Open or close the info panel. The view underneath is pushed aside by the panel's width, whole: main by a transform, the list and the grid by an offset at their full width (see --main-inset), so nothing re-lays out or re-centres. */
function _setInfoOpen(open) {
    if (document.body.classList.contains('info-open') === open) return;
    document.body.classList.toggle('info-open', open);
    _syncInfoBtnLabel(open);
    _updateDocTitle();
    // The edges follow main's slide on their own: its transform transition counts as motion for the net draw (see _netMotionTarget), which reads live rects until it ends and then re-seeds its cached offsets.
    // Marks the slide, during which main still carries a transform and so must keep its stacking context (see THE ITEM BEING READ in the stylesheet). Removed a little past the end so the last frame isn't cut short.
    document.body.classList.add('info-moving');
    _after('info.moving', () => document.body.classList.remove('info-moving'), _cssMs('--midTrans', 400) + 70);
    _invalidateMapOcc();
    /* And again once the panel has finished travelling, the way _setTagSidebarW already pairs its own invalidation. */
    _after('info.occ', _invalidateMapOcc, SLOW_MS + 50);
    // The pane rides the panel's edge, so its reach (see _peekReach in tag.js) is read again once it has arrived.
    if (typeof _peekReachInvalidate === 'function') _after('peek.reach', _peekReachInvalidate, _cssMs('--midTrans', 400) + 80);
}

/** Whether the about panel is open. One answer for every caller: body.info-open and the panel's .visible are set
 *  and cleared together by openInfo and closeInfo. */
function infoIsOpen() {
    return infoOverlay.classList.contains('visible');
}

/** Open the about panel, adding #about to the address unless updateHash is false. The one way in, for the about
 *  button, the I key, the welcome card's "Learn More" and the router. The welcome card goes with it: the panel is
 *  the long version of what the card says. */
function openInfo(updateHash) {
    _hideWelcome();
    _setInfoOpen(true);
    /* Commit the panel's off-screen start before it is told to come in, so the slide always has somewhere to come
       from, and set .visible in this same task rather than a timeout later: in between, body.info-open said open
       while .visible said closed, and whichever a caller asked decided what it did. */
    void infoOverlay.offsetWidth;
    infoOverlay.classList.add('visible');
    infoCloseBtn.classList.add('visible');

    if (updateHash !== false && !(window.location.hash || '').startsWith('#about')) {
        /* Prefixed onto whatever the address already said, rather than replacing it. */
        const _under = (window.location.hash || '').slice(1);
        history.pushState(null, '', _under ? ('#about/' + _under) : '#about');
    }
}

/** Close the about panel, handing the address back unless updateHash is false. The one way out. */
function closeInfo(updateHash) {
    _setInfoOpen(false);
    infoOverlay.classList.remove('visible');
    infoCloseBtn.classList.remove('visible');
    if (updateHash !== false && (window.location.hash || '').startsWith('#about')) {
        /* Hand the address back to what it said before rather than clearing it: the panel never changed the view
           underneath, so a reload or a shared link has to land on the same item, tag or list. pushState rather than
           back(), matching the open: there is no state to restore, only an address to correct. */
        const _under = (window.location.hash || '').slice(1).replace(/^about\/?/, '');
        history.pushState(null, '', _under
            ? ('#' + _under)
            : (window.location.pathname + window.location.search));
    }
}

/** The about button and the I key: open or close, with the press shown on whichever control does it. */
function toggleInfo(flash) {
    if (infoIsOpen()) {
        if (flash) _flashInfoClose();
        closeInfo();
    } else {
        if (flash) _flashButton('info-btn');
        openInfo();
    }
}


/* A press outside the panel closes it, and that is all the press does. It closes at once, exactly as the × and
   Escape do, so the view and the tag pane slide back on the panel's own clock. But the view starts moving under a
   pointer that is still down, and the click this press ends in would land on whatever has slid there, so that one
   click is swallowed. Released by the next press as well as by a timeout, so a press that never became a click (a
   drag, a long hold) can't eat a later one. */
function _closeInfoFromOutsidePress() {
    closeInfo(true);
    let timer = 0;
    const release = () => {
        clearTimeout(timer);
        window.removeEventListener('click', swallow, true);
        window.removeEventListener('pointerdown', release, true);
    };
    const swallow = (e) => {
        e.preventDefault();
        e.stopPropagation();
        release();
    };
    window.addEventListener('click', swallow, true);
    // Armed after this press's own pointerdown has passed, which fired before the mousedown or touchstart that got here.
    window.addEventListener('pointerdown', release, true);
    timer = setTimeout(release, 1500);
}

// Close info overlay when clicking outside
['mousedown','touchstart'].forEach(evt => {
    document.addEventListener(evt, (e) => {
        if (!infoIsOpen()) return;
        if (e.target.closest && (e.target.closest('#info-overlay') || e.target.closest('#info-overlay-close') || e.target.closest('#info-btn'))) return;
        /* The view switcher is left alone: its press is a request for another view, which closes the panel on its own (see switchToListView), and swallowing its click would lose it. Only reachable on a phone: on desktop the shield covers it while the panel is open. */
        if (e.target.closest && e.target.closest('#mode-btn')) return;
        _closeInfoFromOutsidePress();
    }, { passive: true });
});
// No flash here: the press itself already lit the button (see _attachHeldActive).
document.getElementById('info-btn').addEventListener('click', () => toggleInfo(false));

infoCloseBtn.addEventListener('click', () => closeInfo());

// Prevent scroll/zoom passthrough and drag when overlay is visible
infoOverlay.addEventListener('wheel', (e) => e.stopPropagation(), { passive: false });
infoOverlay.addEventListener('mousedown', (e) => e.stopPropagation());
infoOverlay.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });


/* Scrolling the view behind the panel closes it. The panel is an aside to whatever is on screen rather than a
   mode of its own, so reaching for the map or the list is already the reader saying they are done with it:
   before this they had to travel back to the × to say the same thing. wheel rather than scroll, because the map
   does not scroll at all: a wheel there is a zoom, and a scroll listener would miss the one view where the panel
   takes the most room. */
{
    // Desktop only, by the mode at the time of the wheel rather than at load, since the mode can change.
    window.addEventListener('wheel', (e) => {
        if (isMobile || !document.body.classList.contains('info-open')) return;
        const t = e.target;
        if (t && t.closest && t.closest('#info-overlay')) return;
        closeInfo(true);
    }, { passive: true });
    /* Over the shield the wheel only closes. Stopped here, or it would bubble on to the map's zoom (a window
       listener) and chain to the body, which scrolls the list and the grid. And a trackpad keeps sending its
       momentum after the first event, by which time the shield is gone, so the rest of that gesture is swallowed
       too: in the capture phase, before anything else hears it, until the wheel has been quiet for a moment. */
    const shield = document.getElementById('info-shield');
    let quietTimer = 0;
    const swallowWheel = (e) => {
        e.preventDefault();
        e.stopPropagation();
        clearTimeout(quietTimer);
        quietTimer = setTimeout(() => window.removeEventListener('wheel', swallowWheel, { capture: true }), 250);
    };
    if (shield) shield.addEventListener('wheel', (e) => {
        if (isMobile) return;
        swallowWheel(e);
        window.addEventListener('wheel', swallowWheel, { capture: true, passive: false });
        closeInfo(true);
    }, { passive: false });
}

/* ══ WELCOME POPOVER ═════════════════════════════════════════════════════════
   A greeting over the loaded atlas, on a first sight of it and nothing else: an address that named an item, a tag,
   a query, a view or the about panel is either a reader who knows where they are going or a link someone shared,
   and a card in front of what they asked for is in the way. */

const _welcomeEl = document.getElementById('welcome');
/* Whether this load showed the card is decided by the small script after the card's markup (index_dev.html), so the
   card is up at the first paint, while the atlas is still loading behind it. Its buttons' words fade in once the
   atlas is ready (body.booting), and _hideWelcome waits for that too. */

/** Whether the card is on screen. */
function _welcomeOpen() {
    return !!_welcomeEl && !_welcomeEl.hidden;
}

/** Take the card away. Nothing is remembered past this visit: the greeting belongs to an address with nothing in it,
 *  and asking for that address again is asking for it again. The visit itself is noted (_noteVisit, index_dev.html),
 *  so a page the browser ended and reloaded on its own comes back without the card. */
function _hideWelcome() {
    if (!_welcomeOpen() || _booting()) return;
    _welcomeEl.classList.remove('visible');
    if (typeof window._noteVisit === 'function') window._noteVisit(true);
    const done = () => {
        if (!_welcomeEl) return;
        _welcomeEl.hidden = true;
        // The card is off screen, so the title can name the view again.
        _updateDocTitle();
    };
    if (_prefersReducedMotion()) done();
    else _after('welcome.hide', done, _cssMs('--midTrans', 400) + 40);
}

if (_welcomeEl) {
    const more = document.getElementById('welcome-more');
    const start = document.getElementById('welcome-start');
    // "Learn More" hands the reader to the panel that holds the long version, and takes the card away behind it.
    if (more) more.addEventListener('click', () => { if (!_booting()) openInfo(); });
    if (start) start.addEventListener('click', _hideWelcome);
    /* A press on the scrim says the same thing as "Start Exploring". Only on the scrim itself: a press that lands
       on the card is a press on the card, including the drag that selects a line of it. */
    _welcomeEl.addEventListener('click', (e) => {
        if (e.target !== _welcomeEl || _booting()) return;
        if (start) _pressFeedback(start);
        _hideWelcome();
    });
    // The card is over the map: keep its own wheel and drag off the camera underneath.
    _welcomeEl.addEventListener('wheel', (e) => e.stopPropagation(), { passive: false });
    _welcomeEl.addEventListener('mousedown', (e) => e.stopPropagation());
    _welcomeEl.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
}


/* ══ SEARCH BOX ══════════════════════════════════════════════════════════════
   The box itself, its tag mirroring, and the reset/cancel button beside it. */
/** Mirror an active tag filter in the search box as "#tag" wherever the box carries tags (_tagsInSearchBox). Where the
 *  tag pane shows (again, after a window grew), the mirrored "#tag" is taken back out. */
function _syncTagToSearchBox() {
    if (!_tagsInSearchBox()) {
        // Only the mirror of the active tag: a "#..." typed as a full-text search stays.
        if (activeTag && (searchInput.value || '').trim() === '#' + activeTag) {
            searchInput.value = '';
            document.body.classList.remove('search-has-query');
            if (viewMode !== 'search') {
                searchBox.classList.remove('open');
                document.body.classList.remove('search-open');
            }
        }
        return;
    }

    const cur = (searchInput.value || '').trim();
    if (activeTag) {
        const want = '#' + activeTag;
        if (cur !== want) searchInput.value = want;
        document.body.classList.add('search-has-query');
        searchBox.classList.add('open');
        document.body.classList.add('search-open');
    } else {
        if (cur.startsWith('#')) searchInput.value = '';
        // Keep "search-has-query" if the user is typing a real full-text search.
        if (!searchInput.value.trim()) document.body.classList.remove('search-has-query');
        if (viewMode !== 'search' && !searchInput.value.trim()) {
            searchBox.classList.remove('open');
            document.body.classList.remove('search-open');
        }
    }
}

/** Show or hide the cancel (x) button on desktop: visible whenever there is a tag filter, a monad selection or a search query: any state that can be cancelled back to the default overview. */
function _updateCancelButton() {
    const hasTarget = !!(
        activeTag ||
        (viewMode === 'monad' && selectedMonadId) ||
        (viewMode === 'search' && searchQuery) ||
        (viewMode === 'list' && listSelectedId) ||
        (viewMode === 'grid' && gridSelectedId)
    );
    document.body.classList.toggle('has-cancel-target', hasTarget);
    _updateMastodonButton();
}


/* ══ MASTODON LINK ══════════════════════════════════════════════════
   The collection posts one item a day to datavis.social, and the post's address comes back into items.json as the
   item's `mastodon` object. Where an item has one, the open item carries a button out to it: the atlas is the
   place the entry lives, and that thread is where it was said out loud, so the two should be one click apart.
   Only the items that have been posted have one, which for now is the newest end of the collection working back. */

const mastodonBtn = document.getElementById('mastodon-btn');

/** The open item's post url, or '' when there is no open item or it has not been posted. The selection is read the
 *  same way everywhere it can exist: the map's open item (and the phone's detail), a list row, a grid card. */
function _mastodonUrl() {
    const id = viewMode === 'monad' ? selectedMonadId
        : viewMode === 'list' ? listSelectedId
        : viewMode === 'grid' ? gridSelectedId
        : null;
    if (!id) return '';
    const it = _getTagItemById()[id];
    return (it && it.mastodon && it.mastodon.url) ? it.mastodon.url : '';
}

/** Whether the selected row or card is on screen at all, by the rule the tag cloud uses to stop leading with its
 *  tags: any part of it overlapping the window. Desktop list and grid only — a map selection is always in view,
 *  and on a phone a selection IS the full-screen detail. */
function _mastodonItemInView() {
    if (isMobile) return true;
    if (viewMode === 'list' && listSelectedId) {
        const row = listView.querySelector('.list-item.selected');
        if (!row) return false;
        const r = row.getBoundingClientRect();
        return r.bottom >= 0 && r.top <= window.innerHeight;
    }
    if (viewMode === 'grid' && gridSelectedId) {
        return _gridCardsNear(0).some(p => p.id === gridSelectedId);
    }
    return true;
}

/** Show the button while the open item has a post, faded out while that selection is scrolled out of view.
 *  Called from _updateCancelButton, which nearly every state change passes through, and on scroll below. */
function _updateMastodonButton() {
    if (!mastodonBtn) return;
    const has = !!_mastodonUrl();
    document.body.classList.toggle('has-mastodon-target', has);
    mastodonBtn.classList.toggle('mastodon-off-screen', has && !_mastodonItemInView());
}

// Scrolling the list or the grid moves the selection in and out of view; one check per frame at most.
window.addEventListener('scroll', () => {
    if (isMobile || (viewMode !== 'list' && viewMode !== 'grid')) return;
    if (!document.body.classList.contains('has-mastodon-target')) return;
    if (!_pending('mastodon.inView')) _onFrame('mastodon.inView', _updateMastodonButton);
}, { passive: true });

if (mastodonBtn) {
    mastodonBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const url = _mastodonUrl();
        if (!url) return;
        // noopener: the post opens as its own page, with no handle back to this one.
        window.open(url, '_blank', 'noopener');
    });
}


// Search input handling
const searchInput = document.getElementById('search-input');
const searchBox = document.getElementById('search-box');
const searchIcon = document.getElementById('search-icon');

/** Open search. */
function openSearch() {
    /* The about panel closes as the box opens: the focus handler below does the same for Tab, but a focus() call
       raises no focus event while the window itself is unfocused, and the shortcut should not wait on it. */
    if (infoIsOpen()) closeInfo(true);
    // The box grows leftwards from a fixed right edge, so the loupe that was just pressed slides away from under the pointer. The cross sits where it was, and takes the press with it.
    _pressFeedback(document.getElementById('search-cancel-btn'));
    searchBox.classList.add('open');
    document.body.classList.add('search-open');
    // Focus immediately (synchronous with user gesture) so mobile browsers
    // recognise this as user-initiated and open the keyboard.
    searchInput.focus();
    // Also focus after the CSS transition in case the browser ignored the
    // early call (input was still width:0 / opacity:0).
    setTimeout(() => searchInput.focus(), 120);
}

/* The open box grows leftwards when the query is longer than its resting width, so the text is not cut off, and
   stops one --edge short of #info-btn. The CSS takes the larger of its resting width and --search-fit-w. */
let _searchFitCtx = null;
function _fitSearchBox() {
    const q = searchInput.value;
    if (!q || !searchBox.classList.contains('open')) {
        document.documentElement.style.removeProperty('--search-fit-w');
        if (searchBox.classList.contains('search-fit')) searchBox.classList.remove('search-fit');
        document.body.classList.remove('search-overflow', 'search-scrolled');
        return;
    }
    const cs = getComputedStyle(searchInput);
    _searchFitCtx = _searchFitCtx || document.createElement('canvas').getContext('2d');
    _searchFitCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    // Loupe, text, the input's padding (which makes room for the cross), and 12px of air between the text and the cross.
    // (The room for the cross is the cross's own width, not the padding as it is now: an overflowing query is given
    // less, see below, and measured by that it would count as fitting again.)
    const cross = document.getElementById('search-cancel-btn').offsetWidth || parseFloat(cs.paddingRight);
    const need = searchIcon.offsetWidth + _searchFitCtx.measureText(q).width
        + parseFloat(cs.paddingLeft) + cross + 12;
    const info = document.getElementById('info-btn').getBoundingClientRect();
    const edge = _cssLengthPx(document.documentElement, '--edge');
    const room = searchBox.getBoundingClientRect().right - (info.width ? info.right : 0) - edge;
    /* On the root rather than on the box. The box reads it by inheritance exactly as it did, and so can anything
       else that has to know how much room this corner is taking: the datavis.social button stands to the left of
       the open field and travels with it as a query grows. */
    document.documentElement.style.setProperty('--search-fit-w', Math.ceil(Math.min(need, room)) + 'px');
    if (!searchBox.classList.contains('search-fit')) searchBox.classList.add('search-fit');
    /* A query longer than the box can grow to (the window's width, less the buttons on the left, which the
       stylesheet may cap further): the stylesheet then lets it run on under the cross, which is translucent and
       blurs it, so the query is seen to continue rather than to end at the cross. See body.search-overflow. */
    const cap = parseFloat(getComputedStyle(searchBox).maxWidth);
    document.body.classList.toggle('search-overflow', need > Math.min(room, isFinite(cap) ? cap : Infinity) + 1);
    _onFrame('search.scrolled', _markSearchScrolled);
}
function _scheduleSearchFit() { _onFrame('search.fit', _fitSearchBox); }
/* Whether the query is scrolled along inside the field, as it is while the end of a long one is being typed: its
   beginning is then out of sight on the left, and the stylesheet fades the text out towards the loupe to say so
   (body.search-scrolled), as it fades under the cross on the right. Looked at after anything that can move it. */
function _markSearchScrolled() {
    document.body.classList.toggle('search-scrolled', searchBox.classList.contains('open') && searchInput.scrollLeft > 1);
}
['scroll', 'input', 'keyup', 'click', 'focus', 'blur', 'select'].forEach((type) =>
    searchInput.addEventListener(type, () => _onFrame('search.scrolled', _markSearchScrolled)));
searchInput.addEventListener('input', _scheduleSearchFit);
window.addEventListener('resize', _scheduleSearchFit);
if (document.fonts) document.fonts.ready.then(_scheduleSearchFit);
// Only the three classes that change the box's width or the input's padding count: the body's classes change on
// every transition and drag, and a fit reads layout.
let _searchFitKey = '';
const _searchFitClassWatch = new MutationObserver(() => {
    const b = document.body.classList;
    const key = [searchBox.classList.contains('open'), b.contains('search-open'), b.contains('search-has-query')].join();
    if (key === _searchFitKey) return;
    _searchFitKey = key;
    _scheduleSearchFit();
});
_searchFitClassWatch.observe(searchBox, { attributes: true, attributeFilter: ['class'] });
_searchFitClassWatch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
{
    const _valueProp = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    Object.defineProperty(searchInput, 'value', {
        get() { return _valueProp.get.call(this); },
        set(v) { _valueProp.set.call(this, v); _scheduleSearchFit(); },
        configurable: true,
    });
}

/** Blur search input if focused (hides mobile keyboard on pan/scroll). */
function _blurSearchIfFocused() {
    if (document.activeElement === searchInput) {
        searchInput.blur();
    }
}

/** Close search. */
function closeSearch() {
    _cancel('search.input');
    const prev = (searchInput.value || '').trim();
    const hadMobileTag = _tagsInSearchBox() && prev.startsWith('#');

    searchInput.value = '';
    document.body.classList.remove('search-has-query');
    document.body.classList.remove('search-open');
    searchInput.blur();
    searchBox.classList.remove('open');
    searchQuery = '';
    searchScores = {};

    // Where the box carries tags, a "#tag" in it is the tag filter: cancel clears the tag filter too.
    if (hadMobileTag && activeTag) {
        const t = prev.slice(1).trim();
        if (!t || t === activeTag) {
            activeTag = '';
            _applyTagFilterToMap();
        }
    }
    _syncTagToSearchBox();
    _updateCancelButton();

    if (viewMode === 'list') {
        // The query is gone from the address; an open row and a tag stay in it.
        _updateListHash(true, !!(listSelectedId || activeTag));
        _updateDocTitle();
        // Search state is already cleared, so this folds the previously hidden rows back in around a stable anchor instead of an abrupt rebuild and jump to the top.
        _animateListFilter();
        _scheduleTagCloudUpdate(true);
        return;
    }

    if (viewMode === 'grid') {
        _setHashForCurrentState(true);
        _updateDocTitle();
        renderGrid(true);
        return;
    }

    if (viewMode === 'search') {
        switchToMapView();
        // Clear hash (or keep tag if it exists)
        _writeAddress(activeTag ? { t: activeTag } : {}, false);
        _updateDocTitle();
        _scheduleTagCloudUpdate(true);
        return;
    }

    // Map view: if we just cleared a mobile tag filter, also clear the URL hash/title.
    if (viewMode === 'map' && hadMobileTag && !activeTag) {
        history.replaceState(null, '', window.location.pathname + window.location.search);
        _updateDocTitle();
        _scheduleTagCloudUpdate(true);
    }
}

searchIcon.addEventListener('click', (e) => {
    e.stopPropagation();
    if (viewMode === 'monad') {
        switchToMapView();
        openSearch();
        return;
    }
    if (searchBox.classList.contains('open')) {
        // Open: loupe is inert apart from refocusing the input. Closing/
        // resetting is the cancel button's job.
        searchInput.focus();
        return;
    }
    openSearch();
});

// Clicking the collapsed box (not yet open) also opens it, but not in monad view
searchBox.addEventListener('click', (e) => {
    e.stopPropagation();
    if (viewMode === 'monad') return;
    // Ignore clicks on interactive children: they handle themselves
    if (e.target.closest('#search-icon')) return;
    if (!searchBox.classList.contains('open')) {
        openSearch();
    }
});

/* ── An item key typed into search ─────────────────────────────────────────────
   A query that is exactly an item's key (the BibTeX citation key, any case) names one item, so it selects it in
   the view the reader is in, inside the search as a click on its one result would: the list's row opens, the
   grid's card, the map's detail (on a phone, the shared detail, by the same paths a tap takes), and the address
   gains the item beside the query. A key that also begins a longer key (bhargava2016data, bhargava2016databasic)
   could be the longer one half typed, so that one waits for Enter. */
let _searchKeyIds = null;
function _searchKeyMatch(query, enter) {
    const q = (query || '').trim().toLowerCase();
    if (q.length < 2) return null;
    if (!_searchKeyIds || _searchKeyIds.n !== items.length) {
        _searchKeyIds = { n: items.length, byLower: new Map(items.map(it => [it.id.toLowerCase(), it.id])) };
    }
    const id = _searchKeyIds.byLower.get(q);
    if (!id) return null;
    if (!enter) {
        for (const k of _searchKeyIds.byLower.keys()) if (k !== q && k.startsWith(q)) return null;
    }
    return id;
}

/** Select the item a typed key names, in the view on screen. A selection it already has is left alone: the list's
 *  and the grid's selections toggle, so asking again would close it. */
function _selectSearchedKey(id) {
    if (!id || (searchInput.value || '').trim().toLowerCase() !== id.toLowerCase()) return;   // the box has moved on
    // On a phone the item opens over the view: the keyboard goes first, or it stays up over the detail.
    if (isMobile) searchInput.blur();
    if (viewMode === 'list') {
        if (listSelectedId !== id) setListSelection(id, true, true, true, true, 'center');
        return;
    }
    if (viewMode === 'grid') {
        if (gridSelectedId !== id) _gridSelect(id, { scroll: 'center' });
        return;
    }
    if (viewMode === 'map' || viewMode === 'search') {
        searchInput.blur();
        // As a tap on the item's picture: on a phone it travels into the detail (item.js, _itemBridge).
        if (isMobile && typeof _itemBridge === 'function' && _itemBridge(id, () => switchToMonadView(id, true, false), true)) return;
        switchToMonadView(id);
    }
}

/** After the search itself has been applied: select the item, once the view has settled when it has just been
 *  switched or refolded under it (the map's search view, the list's fold), so the two moves do not run at once. */
function _queueSearchedKey(id, delay) {
    _cancel('search.keySelect');
    if (!id) return;
    _after('search.keySelect', () => _selectSearchedKey(id), delay || 0);
}

searchInput.addEventListener('input', (e) => {
    const raw = (e.target.value || '');
    const query = raw.trim();

    // Where the box carries tags (_tagsInSearchBox), "#tag" is a tag filter, not a full-text search for "#tag".
    // Immediate (no debounce), since it only toggles classes.
    if (_tagsInSearchBox() && query.startsWith('#')) {
        const tag = query.slice(1).trim();

        // A search still waiting on an earlier keystroke would read this "#tag" as its query.
        _cancel('search.input');
        // Clear full-text search state (tag filters are a separate mode).
        searchQuery = '';
        searchScores = {};
        listSelectedId = null;

        activeTag = tag;
        _applyTagFilterToMap();

        // Keep the box open so the tag is visible and can be cancelled.
        document.body.classList.toggle('search-has-query', !!query && query !== '#');
        searchBox.classList.add('open');

        // If we were in search view, exit it but keep the map camera.
        if (viewMode === 'search') {
            switchToMapView(true, false, true);
        }

        if (viewMode === 'list') {
            renderList();
            if (tag) {
                _writeAddress({ view: 'list', t: tag }, false);
                _updateDocTitle();
            } else {
                _writeAddress({ view: 'list' }, false);
                _updateDocTitle();
            }
            _scrollListToTop(MID_MS);
        } else if (viewMode === 'grid') {
            renderGrid(true);
            _gridScrollToTop();
            _setHashForCurrentState(false);
            _updateDocTitle();
        } else if (tag) {
            _writeAddress({ t: tag }, false);
            _updateDocTitle();
            // Match desktop tag behavior: zoom/pan reset also recenters.
            if (zoom > 0.02 || Math.abs(panX) > 0.5 || Math.abs(panY) > 0.5) resetView(true);
            else {
                // Do not let beginInteraction() kill transitions on tag (un)filter.
                _resumeTransitions();
                requestAnimationFrame(() => update());
            }
        } else {
            history.replaceState(null, '', window.location.pathname + window.location.search);
            _updateDocTitle();
            _resumeTransitions();
            requestAnimationFrame(() => update());
        }

        _scheduleTagCloudUpdate(true);
        return;
    }

    // Immediate visual feedback for the search box state. search-has-query is kept while the input is focused, or the has-cancel-target:not(.search-has-query) rule hides the box.
    const inputFocused = document.activeElement === searchInput;
    document.body.classList.toggle('search-has-query', query.length > 0 || inputFocused);
    // Keep box open while the input has focus (even if query is empty)
    if (query.length > 0 || inputFocused) {
        searchBox.classList.add('open');
    }

    // Debounce the heavy search computation + layout update
    _after('search.input', () => _runSearchInput(false), 500);
});

/** The search as typed so far, applied to the view on screen. enter: the reader pressed Enter, which settles a key
 *  that could still be the start of a longer one (_searchKeyMatch). */
function _runSearchInput(enter) {
    const currentQuery = (searchInput.value || '').trim();
    const isEffectiveSearch = currentQuery.length >= 2;
    const keyId = _searchKeyMatch(currentQuery, enter);

    const hidden = _hiddenOnMap();   // before the tag lets its items go

    // Full-text search and tag filter are distinct: entering search clears tag filter
    if (activeTag) {
        activeTag = '';
        _applyTagFilterToMap();
        _syncTagToSearchBox();
    }

    if (viewMode === 'list') {
        searchQuery = isEffectiveSearch ? currentQuery : '';
        searchScores = isEffectiveSearch ? computeSearchScores(currentQuery) : {};
        // Search is a predicate over the permanent chronological DOM, so typing folds matches in and out around a stable anchor instead of rebuilding and jumping to the top. A selected row is pinned and collapsed as part of the fold.
        _animateListFilterDeselecting();

        if (isEffectiveSearch) {
            _writeAddress({ view: 'list', q: currentQuery }, false);
            _updateDocTitle();
            searchBox.classList.add('open');
        } else {
            _writeAddress({ view: 'list', ...(activeTag ? { t: activeTag } : {}) }, false);
            _updateDocTitle();
            searchBox.classList.add('open');
        }

        _scheduleTagCloudUpdate(false);
        // After the fold the search just started, so the row opens into a list that has stopped moving.
        _queueSearchedKey(keyId, SLOW_MS);
        return;
    }

    if (viewMode === 'grid') {
        // As in the list: a predicate over the kept DOM, the layout from the top.
        searchQuery = isEffectiveSearch ? currentQuery : '';
        searchScores = isEffectiveSearch ? computeSearchScores(currentQuery) : {};
        renderGrid(true);
        _gridScrollToTop();
        _setHashForCurrentState(false);
        _updateDocTitle();
        searchBox.classList.add('open');
        _queueSearchedKey(keyId, SLOW_MS);
        return;
    }

    if (viewMode === 'search') {
        if (isEffectiveSearch) {
            searchQuery = currentQuery;
            searchScores = computeSearchScores(currentQuery);
            _settleReveals((it) => !(searchScores[it.id] > 0), MID_MS + 100);
            triggerAnimation();
            update();
            _scatterIntoSearch(hidden);
            history.replaceState(null, '', '#q:' + encodeURIComponent(currentQuery));
            _updateDocTitle();
            _scheduleTagCloudUpdate(false);
            _queueSearchedKey(keyId, SLOW_MS);
        } else {
            searchQuery = '';
            searchScores = {};
            switchToMapView(true, true, false);
            _scheduleTagCloudUpdate(true);
        }
    } else if (isEffectiveSearch) {
        switchToSearchView(currentQuery, true, null, hidden);
        _scheduleTagCloudUpdate(true);
        // The map gathers the results first; the item opens from where the search view put it.
        _queueSearchedKey(keyId, SLOW_MS + 100);
    } else {
        searchQuery = '';
        searchScores = {};
        _scheduleTagCloudUpdate(false);
    }
}

// Open the search box when the input receives focus (e.g. via Tab)
searchInput.addEventListener('focus', () => {
    /* Focus in the box is the reader turning to the atlas, so the about panel closes here, at the focus, rather
       than later when the first query reaches update(): the shortcuts (F, Cmd/Ctrl+F), the loupe and Tab all
       pass through this one place. The address is handed back, since nothing else sets it until a query is typed. */
    if (infoIsOpen()) closeInfo(true);
    if (!searchBox.classList.contains('open')) {
        openSearch();
    }
    // Select existing query so it can be replaced
    if (searchInput.value) {
        searchInput.select();
    }
});

// Keep the search box open when focus leaves; reset is handled explicitly via Escape
// or Enter/Return for 0–1 character queries.
searchInput.addEventListener('blur', () => {
    setTimeout(() => {
        // Clean up the focus-held search-has-query when the input is empty
        const q = (searchInput.value || '').trim();
        if (!q) {
            document.body.classList.remove('search-has-query');
            // Not while the input still (or again) has focus.
            if (document.activeElement !== searchInput && searchBox.classList.contains('open')) {
                searchBox.classList.remove('open');
                document.body.classList.remove('search-open');
            }
        }
        _updateCancelButton();
    }, 100);
});

searchInput.addEventListener('keydown', (e) => {
    // Cmd/Ctrl+F while the input is already focused: nothing needs opening, but the browser's native find bar must still be prevented. The window-level handler also does that, but the stopPropagation below keeps the event from reaching it, so handle it here.
    if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    // Prevent keyboard navigation while typing
    e.stopPropagation();
    const q = (searchInput.value || '').trim();

    if (e.key === 'Escape') {
        e.preventDefault();
        _flashCancelButton(); // keyboard twin of clicking the ×
        closeSearch();
        return;
    }

    // "#tag" + Enter: if the text after the # matches an existing tag case-insensitively, drop the query and
    // activate that tag instead of a full-text search for the literal string.
    if (e.key === 'Enter' && q.charAt(0) === '#') {
        const match = _resolveTagName(q.slice(1));
        if (match) {
            e.preventDefault();
            _cancel('search.input');
            searchInput.blur();
            if (activeTag === match) {
                // Already active (mobile applies #tag live as you type): don't toggle it off, just reset the query and collapse the box.
                _clearSearchState();
                _syncTagToSearchBox();
                _updateCancelButton();
            } else {
                _toggleTagFilter(match);
            }
            return;
        }
    }

    if (e.key === 'Enter') {
        e.preventDefault();
        if (q.length < 2) {
            closeSearch();
            return;
        }
        // A key, including one that also begins a longer key: select it, applying the search first if it is not
        // yet. Not re-applied when it is: in the list that refolds, closing the row it is about to open.
        const keyId = _searchKeyMatch(q, true);
        if (keyId) {
            searchInput.blur();
            const sel = viewMode === 'list' ? listSelectedId : viewMode === 'grid' ? gridSelectedId : selectedMonadId;
            if (sel === keyId) return;
            if (_pending('search.input') || (searchQuery || '') !== q) {
                _cancel('search.input');
                _runSearchInput(true);
            } else {
                _queueSearchedKey(keyId, 0);
            }
            return;
        }
        // Nothing to submit: the search has been running as you type since the second character, so the results are
        // already behind the keyboard. What Enter can do is hand the screen back, and blurring the field is what
        // dismisses a soft keyboard.
        searchInput.blur();
    }
});

// Prevent search box mousedown from triggering drag
searchBox.addEventListener('mousedown', (e) => {
    e.stopPropagation();
});

// Search cancel button (top-right cross during search view)
const searchCancelBtn = document.getElementById('search-cancel-btn');
function _runSearchCancel(e) {
    e.stopPropagation();

    /* The × is the reset, and an open info panel is part of what there is to reset. It doesn't close on its own
       here: this button stops mousedown from propagating, so the document-level outside-press handler never sees the
       press that reached it. */
    if (infoIsOpen()) closeInfo(false);

    // 0a. A detail opened from the list or the grid closes on its own and nothing else happens.
    if (isMobile && viewMode === 'monad' && _detailPanelPrefix()) {
        // A frame before the leave, so the press state actually paints. Leaving synchronously runs the whole monad exit and the panel rebuild in the same task as the tap, so the button's own feedback and the finished panel arrived together and the × read as dead until it was already over.
        _onFrame('monad.leaveFromCancel', () => {
            if (viewMode === 'monad') _monadLeaveToOrigin();
        });
        return;
    }

    // 0. The grid's selection closes first and quietly, so the filter clearing below writes the one history entry for both.
    const _gridHadSel = (viewMode === 'grid' && !!gridSelectedId);
    if (_gridHadSel) _gridSelect(null, { updateHash: false, scroll: false });
    // The list's selection and filter fold away together, as Escape does.
    if (viewMode === 'list' && listSelectedId && (activeTag || (searchQuery || '').trim() || searchInput.value.trim())) {
        if (searchInput.value.trim() || searchQuery) { _clearSearchState(); searchInput.blur(); }
        if (activeTag) _clearTagFilterState();
        _animateListFilterDeselecting();
        _updateListHash(true, true);
        _updateDocTitle();
        _updateCancelButton();
        _scheduleTagCloudUpdate(true);
        return;
    }

    // Noted before step 1 clears it, for the camera reset at the end.
    const _hadQuery = !!(searchInput.value.trim() || (searchQuery || '').trim());

    // 1. Clear any search query (or close an open-but-empty box, since the × is now the sole close affordance once
    // the box is open).
    if (searchInput.value.trim() || searchQuery || searchBox.classList.contains('open')) {
        searchInput.blur();
        closeSearch();
    }
    // With nothing left to clear, a box marked open on the body alone would keep the × up over the reset view.
    document.body.classList.remove('search-open');

    // 2. Clear tag filter
    const hadTag = !!activeTag;
    if (activeTag) {
        _clearTagFilterKeepView(true);
    }

    // 3. Clear list selection
    if (viewMode === 'list' && listSelectedId) {
        setListSelection(listSelectedId, false, true, true, true);
    }

    // 3b. Re-render the list when a tag filter was cleared (the map-oriented
    //     _clearTagFilterKeepView does not rebuild the list DOM).
    if (viewMode === 'list' && hadTag) {
        _animateListFilter();
        _updateListHash(true, true);
        _updateDocTitle();
    }
    // (The grid re-renders inside closeSearch and _clearTagFilterKeepView; its selection closed at the top. With nothing else to clear, record the closed selection.)
    if (_gridHadSel && viewMode === 'grid' && !activeTag && !(searchQuery || '').trim()) _setHashForCurrentState(true);

    // 4. Exit monad → wherever it was opened from. On a phone the × IS the close for a detail opened in the list or the grid, so it has to read the hash like every other exit rather than heading straight for the map: that was the close still landing on the map with the right prefix sitting in the address.
    if (viewMode === 'monad') {
        /* The filter was cleared above, but the leave reads where to go from the address, which still carries it
           (#q:…/i:…): left there, the leave re-applied the search it had just cleared, and the × stayed on screen
           over a plain map. */
        if (_hadQuery || hadTag) {
            const a = _parseAddress();
            if (a.i) _writeAddress({ view: a.view, i: a.i }, false);
        }
        _monadLeaveToOrigin();
    }

    // 5. Exit search view → map
    if (viewMode === 'search') {
        switchToMapView();
    }

    /* 6. On a phone, the reset returns the map to its overview rather than only to no filter. A cleared tag has that
       in hand already: _clearTagFilterKeepView's staged move resets the camera on its own clock, and resetting it
       here as well, a beat ahead and with the touch's body.notransition still on, landed the whole move as a jump.
       With its motion switched off the phone page changes at once anyway. */
    if (isMobile && viewMode === 'map' && (hadTag || _hadQuery)) {
        if (_still()) _resetMapCamera();
        else if (!hadTag) {
            _resumeTransitions();
            triggerAnimation();
            _resetMapCamera();
        }
    }

    _updateCancelButton();
}

/* Two ways in, because on iOS a tap that also dismisses the keyboard often delivers touchend and no click at
   all: the keyboard goes down, the viewport resizes under the finger, and the click is never dispatched to what
   was tapped. */
let _searchCancelTouchT = 0;
searchCancelBtn.addEventListener('touchend', (e) => {
    _searchCancelTouchT = performance.now();
    e.preventDefault();
    _runSearchCancel(e);
}, { passive: false });
searchCancelBtn.addEventListener('click', (e) => {
    if (performance.now() - _searchCancelTouchT < 700) { e.stopPropagation(); return; }
    _runSearchCancel(e);
});

/* ══ RANDOM SHUFFLE ══════════════════════════════════════════════════════════ */


// Shuffle: pick a random item (excluding the current one) and open it. Shared by
// the shuffle button and the Alt/Option+Space shortcut so both behave identically.
/* Shuffle in the list or the grid on a phone. With its motion on, the panel first scrolls to where the item sits,
   brings it to the middle, and only once the scroll has come to rest opens it, so the picture grows into the detail
   from its own place (the bridge, item.js) rather than the detail arriving over a stretch of the panel that has
   nothing to do with it. A touch while the panel is travelling is the reader taking over: the opening is dropped.
   With the motion off, or nothing of the item's on screen to travel to, it opens at once as before. */
let _shuffleScrollToken = 0;
function _shuffleOpenInPanel(id, panel) {
    const el = document.scrollingElement;
    const img = (typeof _viewPicture === 'function') ? _viewPicture(id) : null;
    const r = img ? img.getBoundingClientRect() : null;
    if (!el || !r || !(r.height > 0.5) || _still() || _prefersReducedMotion()) { _openMobileItemDetail(id, panel); return; }
    const vh = window.innerHeight || 1;
    const max = Math.max(0, el.scrollHeight - vh);
    const want = Math.max(0, Math.min(max, Math.round(el.scrollTop + r.top + r.height / 2 - vh / 2)));
    if (Math.abs(want - el.scrollTop) < 2) { _openMobileItemDetail(id, panel); return; }
    const token = ++_shuffleScrollToken;
    const abandon = () => { _shuffleScrollToken++; };
    const done = () => window.removeEventListener('touchstart', abandon);
    window.addEventListener('touchstart', abandon, { passive: true });
    window.scrollTo({ top: want, behavior: 'smooth' });
    const t0 = performance.now();
    let last = el.scrollTop, settled = 0;
    const check = () => {
        if (token !== _shuffleScrollToken || viewMode !== panel) { done(); return; }
        const y = el.scrollTop;
        settled = Math.abs(y - last) < 0.5 ? settled + 1 : 0;
        last = y;
        // At rest for two looks in a row, or given up on after a while (a scroll the browser cut short).
        if (settled >= 2 || performance.now() - t0 > 2500) { done(); _openMobileItemDetail(id, panel); return; }
        _after('shuffle.panelScroll', check, 50);
    };
    _after('shuffle.panelScroll', check, 100);
}

function _doShuffle() {
    /* Same reason as the × in _runSearchCancel: every .ui-btn carries a mousedown stopPropagation (see the drag
       guard near the press-feedback block), so the document-level outside-press close never hears this button. */
    if (infoIsOpen()) closeInfo(false);

    // Shuffle picks from the whole collection, so a tag filter or a search goes first, in every view. The views below
    // then build from the unfiltered state, and the address they write carries no filter to come back to.
    const hadFilter = !!activeTag || !!searchInput.value.trim() || !!(searchQuery || '').trim();
    if (activeTag) _clearTagFilterState();
    if (searchInput.value.trim() || (searchQuery || '').trim()) {
        _clearSearchState();   // also drops search-open, which otherwise kept the × on screen
        searchInput.blur();
    }

    // In the grid: select a random card in place.
    if (viewMode === 'grid') {
        if (hadFilter) renderGrid();
        const pool = _gridPlaced.map(p => p.id).filter(id => id !== gridSelectedId);
        const randomId = pool[Math.floor(Math.random() * pool.length)];
        if (!randomId) return;
        // A phone opens the shared detail rather than expanding the card, as a tap does: the branch below does the same for the list. Both filters have just been cleared, so the hash is the bare panel plus the new id.
        if (isMobile) { _shuffleOpenInPanel(randomId, 'grid'); return; }
        _gridSelect(randomId, { scroll: 'center', animate: !isMobile });
        return;
    }

    // In list mode: pick a random item from the full chronological list
    if (viewMode === 'list') {
        listSelectedId = null;

        /* With its motion on, a phone travels to the item in the list as it is and opens it from there
           (_shuffleOpenInPanel), so the list is only rebuilt when a filter has just come off it. */
        const _travel = isMobile && !_still() && !_prefersReducedMotion();
        // Mobile: reset scroll to 0 BEFORE rendering, or the user sees a jump from the old scrollTop to the new selection that iOS Safari can render as animated motion. Snapping only ever runs 0 to target, with the row's resolution work hidden behind body.list-instant.
        if (isMobile && !_travel) {
            window.scrollTo(0, 0);
            document.body.classList.add('list-instant');
        }

        if (!_travel || hadFilter) renderList();

        const pool = (listOrderIds && listOrderIds.length) ? listOrderIds : items.map(i => i.id);
        const randomId = pool[Math.floor(Math.random() * pool.length)];
        // A phone opens the shared detail rather than expanding the row in place, as a tap does.
        if (isMobile && randomId) { _shuffleOpenInPanel(randomId, 'list'); return; }
        // Shuffle, the same case as a hash jump: nowhere the reader was, so centre what they land on.
        if (randomId) setListSelection(randomId, true, true, true, true, 'center');
        return;
    }

    // Map / search / monad: pick a random item for monad view (excluding current)
    const candidates = selectedMonadId
        ? items.filter(i => i.id !== selectedMonadId)
        : items;
    const randomItem = candidates[Math.floor(Math.random() * candidates.length)];
    if (!randomItem) return;
    // Only a detail opened from the list or the grid (_detailPanelPrefix also answers 'map' for an item on the map).
    const _panel = _detailPanelPrefix();
    if (isMobile && (_panel === 'grid' || _panel === 'list')) {
        const hash = _viewAddress(_panel, { i: randomItem.id });
        if (window.location.hash !== hash) history.pushState(null, '', hash);
        _enterMobileItemDetail(randomItem.id, true);
        return;
    }
    switchToMonadView(randomItem.id, true, true, true);
}
/* ══ SHUFFLE WALK ════════════════════════════════════════════════════════════
   The shuffle held down rather than pressed once: a new item opens every few seconds and the atlas reads itself
   out to someone who is not driving it. Shift+R, or a shift-click on the shuffle button, and the button stays
   inverted for the length of it, because the thing the press started has not ended.
   Map side only. The list and the grid reach a selection by moving the reader's own scroll position, which is not
   something to do to them every few seconds unasked; the map simply opens an item where it stands.
   It ends on Escape, on the button again, and on any other press anywhere in the interface. The pointer moving,
   an item answering a hover, the text being scrolled: none of those is a decision, so none of them ends it. */

const SHUFFLE_WALK_STEP_MS = 10000;  // how long each item is held: long enough to read what opened
/* What the button says while Shift is down, so the modifier announces the walk rather than the reader having to
   know it is there. */
const SHUFFLE_TITLE = 'Random item (R)';
const SHUFFLE_WALK_TITLE = 'Random item walk (⇧ R)';
let _walkOn = false;

/** Readable by map.js, which asks before writing the address: see the pushState in switchToMonadView. */
function _walkRunning() { return _walkOn; }

/** The map and its two states. A panel view is not one, and switching into one ends the walk. */
function _walkEligible() {
    return viewMode === 'map' || viewMode === 'monad' || viewMode === 'search';
}

function _walkStep() {
    if (!_walkOn) return;
    if (!_walkEligible()) { _walkStop(); return; }
    _doShuffle();
    _after('walk.step', _walkStep, SHUFFLE_WALK_STEP_MS);
}

function _walkStart() {
    if (_walkOn || !_walkEligible()) return;
    _walkOn = true;
    /* The button turns once per item, and the two start together: one figure drives both, so the glyph coming back
       round is the cue that the next item is due rather than a decoration that happens to be nearby. */
    document.documentElement.style.setProperty('--walk-step', (SHUFFLE_WALK_STEP_MS / 1000) + 's');
    document.body.classList.add('walk-running');
    _walkStep();   // the first item at once, so the shortcut answers in the same press
}

function _walkStop() {
    if (!_walkOn) return;
    _walkOn = false;
    _cancel('walk.step');
    document.body.classList.remove('walk-running');
}

function _walkToggle() { if (_walkOn) _walkStop(); else _walkStart(); }

/* Shift held is the walk offered: the button says so while the modifier is down, and says what it normally does
   the moment it comes up. Read off the event rather than tracked, so a Shift released over another window, or a
   press that never reached us, cannot leave the wrong label behind; the blur is the same guard for a window that
   goes away mid-press.
   This is the case the atlas's own tooltip was written for: the label is an element, so a pointer already resting
   on the button sees it change in the same frame the modifier arrives. A native `title` could not be made to. */
function _walkSyncShuffleTitle(down) {
    const el = document.getElementById('shuffle-btn');
    if (!el) return;
    const want = down ? SHUFFLE_WALK_TITLE : SHUFFLE_TITLE;
    if (el.getAttribute('data-tip') === want) return;
    el.setAttribute('data-tip', want);
    _tipRefresh(el);
}
window.addEventListener('keydown', (e) => _walkSyncShuffleTitle(!!e.shiftKey));
window.addEventListener('keyup', (e) => _walkSyncShuffleTitle(!!e.shiftKey));
window.addEventListener('blur', () => _walkSyncShuffleTitle(false));

/* Any press ends it, wherever it lands — including the one that is about to do something else, which still does it.
   Capture, so a handler that stops propagation cannot keep the walk running behind its own click. The shuffle
   button is exempt because its own handler decides: while the walk runs, a press there is the stop. */
document.addEventListener('pointerdown', (e) => {
    if (!_walkOn) return;
    const t = e.target;
    if (t && t.closest && t.closest('#shuffle-btn')) return;
    _walkStop();
}, true);

document.getElementById('shuffle-btn').addEventListener('click', (e) => {
    if (_walkOn) { _walkStop(); return; }
    if (e.shiftKey) { _walkStart(); return; }
    _doShuffle();
});

/* ══ VIEW SWITCHER ═══════════════════════════════════════════════════════════ */
/** Mark the view switcher's current segment (active class and aria-pressed). */
function _syncViewSwitcher() {
    const btn = document.getElementById('mode-btn');
    if (!btn) return;
    /* On a phone an open item is a mode of its own, whichever view it was opened in, and by the mode alone the
       map's segment was the one lit: seen while the switcher fades as an item chosen on the trail opens, and over the
       trail when it is brought up from an item. There the segment is the view the address names, the one the item
       closes back to (under the trail, the address the trail came up over). */
    let cur = _currentViewSeg();
    if (isMobile && viewMode === 'monad') {
        const a = _parseAddress();
        const v = a.trails && typeof _trailUnderView === 'function' ? _trailUnderView() : a.view;
        cur = v === 'list' || v === 'grid' ? v : 'map';
    }
    btn.querySelectorAll('.view-seg').forEach((seg) => {
        const on = seg.getAttribute('data-view') === cur;
        seg.classList.toggle('active', on);
        seg.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
}

const modeBtn = document.getElementById('mode-btn');

/** Switch to a view from the switcher or the 1/2/3 keys. The list and the map keep their bridged transitions between each other; the grid's switches use the rect bridge in direct mode. */
function _switchViewTo(target) {
    const cur = _currentViewSeg();
    if (!target || target === cur) return;
    /* The about panel goes the moment the switch is asked for, not when the bridge reaches its midpoint and the
       view function closes it (switchToListView and the others still do, for their other callers): on that clock
       the panel sat open a beat after the key or the press. The hash is left to the switch, which sets it. */
    if (infoIsOpen()) closeInfo(false);
    // The switch writes its address after the bridge's first stage, outside this gesture: take the history entry now, while the click still counts as one (see _reserveHistoryEntry).
    _reserveHistoryEntry();
    // A selection scrolled out of view is not carried: taking it into the next view (its monad, its list row, its grid card) would open something the reader no longer has in front of them.
    _dropSelectionOutOfView();
    if (target === 'grid') {
        _gridRectSwitch(() => switchToGridView(true, true));
        return;
    }
    if (cur === 'grid') {
        if (target === 'list') {
            _gridRectSwitch(() => switchToListView(true, true));
            return;
        }
        // To the map side: a selection opens its monad, as from the list; otherwise a query typed in the grid goes to the search view.
        const sel = gridSelectedId;
        const q = (searchQuery || '').trim();
        _gridRectSwitch(() => _openMapSide(sel, q));
        return;
    }
    if (cur === 'list') {
        _listToMain();
        return;
    }
    _mainToList();
}

if (modeBtn) {
    modeBtn.addEventListener('click', (e) => {
        const seg = e.target.closest('.view-seg');
        if (!seg) return;
        e.stopPropagation();
        _switchViewTo(seg.getAttribute('data-view'));
    });
    _syncViewSwitcher();
}

/* ══ LIGHTBOX ══════════════════════════════════════════════════════════════
   The full-size image over any view: opened from the monad centre, a list thumbnail or a grid card (and from an
   address ending in /image, see "The lightbox in the address" in core.js), with pan, wheel and pinch zoom, and
   zoom-out or drag to close. */

// ── Image lightbox ──
const lightboxEl = document.getElementById('lightbox');
let lightboxOpen = false;
let _lightboxClone = null;
let _lightboxSourceImg = null;

// Pan + zoom state for lightbox
let _lbPanning = false;
let _lbPanStartX = 0, _lbPanStartY = 0;
let _lbOffsetX = 0, _lbOffsetY = 0;
let _lbStartOffsetX = 0, _lbStartOffsetY = 0;
let _lbMaxPanX = 0, _lbMaxPanY = 0;
let _lbDidPan = false;
let _lbImageFits = false;
let _lbZoom = 1, _lbMinZoom = 1, _lbMaxZoom = 1.5;
let _lbNatW = 0, _lbNatH = 0;
let _lbCx = 0, _lbCy = 0; // element center (fixed)

// Drag-to-dismiss (mobile, at fitted zoom): with regular pan disabled because the image already fits, the image
// follows the finger vertically in either direction, shrinks with the absolute distance, and closes past ~15% of
// viewport height.
let _lbDragDismiss = false;
let _lbDDStartX = 0, _lbDDStartY = 0;
// Absolute vertical finger distance for the gesture, used by touchend to decide close versus snap-back: distinct from _lbOffsetY, since the image is dampened to ~60% of the finger and the decision should follow what the user did.
let _lbDDFingerY = 0;
// 15vh, set per gesture in touchstart so rotation between gestures gets a fresh value; module-level so touchmove and touchend share it.
let _lbDDCloseDistance = 0;

// Suppress the synthetic click browsers fire after touchend: set once touchend has processed a tap or drag-dismiss, read and cleared by the click handler. Without it a single tap toggles twice and nets to nothing.
let _lbSuppressNextClick = false;

// Pinch state
let _lbPinching = false;
let _lbPinchStartDist = 0;
let _lbPinchStartZoom = 1;
let _lbPinchMidX = 0, _lbPinchMidY = 0;
let _lbPinchStartOffsetX = 0, _lbPinchStartOffsetY = 0;


// Allow pulling the lightbox image *under* its fitted min zoom, to enable a zoom-out-to-close gesture.
const _LB_UNDER_MIN_FACTOR = 0.6; // can shrink to 60% of fitted size
const _LB_CLOSE_THRESHOLD = 0.75; // release below 75% of fitted size to close

/* ── Opening, pan and zoom, closing ── */

/** Helper: lb maybe dismiss on release. */
function _lbMaybeDismissOnRelease(clone) {
    if (!lightboxOpen) return;
    if (!_lightboxClone || clone !== _lightboxClone) return;

    const closeBelow = _lbMinZoom * _LB_CLOSE_THRESHOLD;

    // If the user released while noticeably under 100% (fitted), close the lightbox.
    if (_lbZoom < closeBelow) {
        closeLightbox();
        return;
    }

    // Otherwise, if they just dipped slightly under, gently snap back to 100% (fitted).
    if (_lbZoom < _lbMinZoom) {
        _lbZoomToward(_lbCx, _lbCy, _lbMinZoom, clone);
    }
}

/** Helper: lb update bounds. */
function _lbUpdateBounds() {
    // Allow pointer-anchored zoom even when the image is smaller than the viewport (zoom < fitted size).
    // When smaller, we allow offsets within the available "letterbox" margin so the zoom origin stays under the cursor.
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    _lbMaxPanX = Math.abs((_lbNatW * _lbZoom - vw) / 2);
    _lbMaxPanY = Math.abs((_lbNatH * _lbZoom - vh) / 2);
    _lbImageFits = (_lbNatW * _lbZoom <= vw && _lbNatH * _lbZoom <= vh);
}

/** Helper: lb clamp offset. */
function _lbClampOffset() {
    // When the image fits the viewport, force it centred: _lbMaxPanX/Y otherwise allow a letterbox pan budget so the zoom origin can track the cursor, which can leave the image off-centre after zooming back out.
    if (_lbImageFits) {
        _lbOffsetX = 0;
        _lbOffsetY = 0;
        return;
    }
    _lbOffsetX = Math.max(-_lbMaxPanX, Math.min(_lbMaxPanX, _lbOffsetX));
    _lbOffsetY = Math.max(-_lbMaxPanY, Math.min(_lbMaxPanY, _lbOffsetY));
}

/** Helper: lb exit cue t. */
function _lbExitCueT() {
    // 0 at fitted size (100%), 1 at the close threshold (e.g. 75%).
    if (!_lbMinZoom) return 0;
    const closeBelow = _lbMinZoom * _LB_CLOSE_THRESHOLD;

    if (_lbZoom >= _lbMinZoom) return 0;
    const denom = Math.max(1e-6, _lbMinZoom - closeBelow);
    return _clamp01((_lbMinZoom - _lbZoom) / denom);
}


// Lightbox exit cues: fade in only the UI controls actually visible behind the lightbox, so overlapping controls (search loupe plus cancel cross) don't blend.
const _LB_CUE_IDS = ['info-btn','shuffle-btn','mode-btn','search-box','search-cancel-btn','mastodon-btn', 'trail-btn'];

/** Helper: lb clear exit cue targets. */
function _lbClearExitCueTargets() {
    for (const id of _LB_CUE_IDS) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.classList.remove('lb-exit-cue-target');
        el.classList.remove('lb-exit-hide');
    }
}

/** Helper: lb is element visually active. */
function _lbIsElementVisuallyActive(el) {
    if (!el) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (cs.pointerEvents === 'none') return false;
    const op = parseFloat(cs.opacity || '1');
    if (!Number.isFinite(op) || op < 0.05) return false;
    // offset* catches zero-size and detached nodes
    if ((el.offsetWidth || 0) < 2 || (el.offsetHeight || 0) < 2) return false;
    return true;
}

/** Helper: lb set exit cue targets. */
function _lbSetExitCueTargets() {
    _lbClearExitCueTargets();

    const body = document.body;

    // Top-right: pick exactly ONE control.
    // The cancel button is considered "active" in search view, or when a query is present (except in monad view).
    const cancelShouldBeActive =
        body.classList.contains('search-view') ||
        (body.classList.contains('search-has-query') && !body.classList.contains('monad-view'));

    const cancelBtn = document.getElementById('search-cancel-btn');

    if (cancelShouldBeActive && cancelBtn) {
        cancelBtn.classList.add('lb-exit-cue-target');
        searchBox.classList.add('lb-exit-hide');
    } else {
        searchBox.classList.add('lb-exit-cue-target');
        if (cancelBtn) cancelBtn.classList.add('lb-exit-hide');
    }

    // A link out of the atlas has nothing to do over the lightbox, which is the item's own image: it goes with the
    // rest of the furniture and comes back when the image is dismissed.
    if (mastodonBtn) mastodonBtn.classList.add('lb-exit-hide');

    // Other visible UI buttons (corners / helpers)
    for (const id of ['info-btn','trail-btn','shuffle-btn','mode-btn']) {
        const el = document.getElementById(id);
        if (_lbIsElementVisuallyActive(el)) el.classList.add('lb-exit-cue-target');
    }
}

/** Helper: lb update exit cue. */
function _lbUpdateExitCue(t) {
    // Drives UI fade-in while the user "pulls" the image under 100%.
    document.body.style.setProperty('--lb-exit', (Number.isFinite(t) ? t : 0).toFixed(3));
}

/** Helper: lb apply transform. */
function _lbApplyTransform(clone) {
    const t = _lbExitCueT();

    // Standard lightbox behavior: zoom/pan around the current offsets,
    // while allowing temporary zoom-out under 100% for the pull-to-close gesture.
    clone.style.transform = `translate(${_lbOffsetX}px, ${_lbOffsetY}px) scale(${_lbZoom})`;

    // Fade in corner UI as an exit cue (0 at 100%, 1 at the close threshold).
    if (lightboxOpen) _lbUpdateExitCue(t);
}
/** Helper: lb update cursor. */
function _lbUpdateCursor(clone) {
    clone.classList.toggle('fits', _lbImageFits);
}

/** Start a pan from a pointer position. */
function _lbBeginPan(x, y, clone) {
    _lbPanning = true;
    _lbPanStartX = x;
    _lbPanStartY = y;
    _lbStartOffsetX = _lbOffsetX;
    _lbStartOffsetY = _lbOffsetY;
    clone.classList.add('panning');
}

/** Follow a pan to a pointer position. More than 3px either way counts as a pan rather than a click. */
function _lbPanTo(x, y, clone) {
    const dx = x - _lbPanStartX;
    const dy = y - _lbPanStartY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) _lbDidPan = true;
    _lbOffsetX = _lbStartOffsetX + dx;
    _lbOffsetY = _lbStartOffsetY + dy;
    _lbClampOffset();
    _lbApplyTransform(clone);
}

/** Apply a new zoom whose offsets are already set. */
function _lbCommitZoom(newZoom, clone) {
    _lbZoom = newZoom;
    _lbUpdateBounds();
    _lbClampOffset();
    _lbApplyTransform(clone);
    _lbUpdateCursor(clone);
}

// Zoom toward a viewport point (px, py)
function _lbZoomToward(px, py, newZoom, clone) {
    const oldZoom = _lbZoom;
    const hardMin = _lbMinZoom * _LB_UNDER_MIN_FACTOR;
    newZoom = Math.max(hardMin, Math.min(_lbMaxZoom, newZoom));
    if (newZoom === oldZoom) return;
    const ratio = newZoom / oldZoom;
    _lbOffsetX = (px - _lbCx) * (1 - ratio) + _lbOffsetX * ratio;
    _lbOffsetY = (py - _lbCy) * (1 - ratio) + _lbOffsetY * ratio;
    _lbCommitZoom(newZoom, clone);
    // Keep the at-max class in sync with the zoom level. The cursor is zoom-out by default now, so this class no longer drives it and is retained only as a state hook for the zoomed-in level.
    if (clone) {
    }
}


// Compute an <img>'s actually visible content rectangle from its intrinsic ratio and current object-fit / object-position, so letterboxed boxes (fixed 4:3 list slots) don't produce squash artefacts.
function _objPosFrac(tok) {
    tok = (tok || '').trim().toLowerCase();
    if (!tok) return 0.5;
    if (tok.endsWith('%')) {
        const v = parseFloat(tok);
        return isFinite(v) ? Math.min(1, Math.max(0, v / 100)) : 0.5;
    }
    if (tok === 'left' || tok === 'top') return 0;
    if (tok === 'right' || tok === 'bottom') return 1;
    if (tok === 'center') return 0.5;
    // px values are rare here; treat as center.
    return 0.5;
}

/** Get fitted img rect. */
function _getFittedImgRect(img, natW, natH) {
    const r = img.getBoundingClientRect();
    const boxW = r.width, boxH = r.height;
    if (!boxW || !boxH || !natW || !natH) return r;

    const cs = getComputedStyle(img);
    const fit = (cs.objectFit || '').trim();
    if (!fit || fit === 'fill') return r;

    const ar = natW / natH;
    const boxAr = boxW / boxH;

    let w = boxW, h = boxH;

    if (fit === 'contain' || fit === 'scale-down') {
        if (ar > boxAr) { w = boxW; h = boxW / ar; }
        else { h = boxH; w = boxH * ar; }
    } else if (fit === 'cover') {
        if (ar > boxAr) { h = boxH; w = boxH * ar; }
        else { w = boxW; h = boxW / ar; }
    } else {
        return r;
    }

    const pos = (cs.objectPosition || '50% 50%').trim().split(/\s+/);
    const fx = _objPosFrac(pos[0]);
    const fy = _objPosFrac(pos[1] || pos[0]);

    const extraX = boxW - w;
    const extraY = boxH - h;

    return {
        left: r.left + extraX * fx,
        top: r.top + extraY * fy,
        width: w,
        height: h
    };
}


/** Open lightbox from image. */
function openLightboxFromImage(srcImg, natW, natH) {
    if (!srcImg) return;

    natW = natW || srcImg.naturalWidth;
    natH = natH || srcImg.naturalHeight;
    if (!natW || !natH) return;

    // An open during a close's landing (Back then Forward, say): finish that close now. Its timer would otherwise be
    // cancelled below with the old clone still in the page. No purge: this image is about to be shown large.
    if (_lightboxClone && !lightboxOpen) {
        _cancel('lightbox.close');
        _lbFinishClose(_lightboxClone, _lightboxSourceImg, false);
    }

    // Use the actually visible content rect (accounts for object-fit letterboxing in list thumbnails)
    const rect = _getFittedImgRect(srcImg, natW, natH);
    // Opens also when the image is already on screen at (or beyond) its native size: the lightbox is for looking at it on its own and into its pixels, not only for enlarging.

    const vw = window.innerWidth;
    const vh = window.innerHeight;

    _lbNatW = natW;
    _lbNatH = natH;

    // Element is placed at native size, centered
    const targetLeft = (vw - natW) / 2;
    const targetTop = (vh - natH) / 2;
    _lbCx = targetLeft + natW / 2;
    _lbCy = targetTop + natH / 2;


    // Min zoom = fit in viewport; max = 1.5× native resolution. The max is set afresh on every open: a smaller file's correction below lowers it, and that must not carry over to the next image.
    _lbMinZoom = Math.min(1, Math.min(vw / natW, vh / natH));
    _lbMaxZoom = 1.5;
    _lbZoom = _lbMinZoom;
    _lbOffsetX = 0;
    _lbOffsetY = 0;
    _lbDidPan = false;
    _lbPinching = false;
    _lbUpdateBounds();

    // Create clone at native size: start from whatever the source already shows
    // so the scale-up animation is seamless, then confirm the full image below.
    const clone = document.createElement('img');
    clone.id = 'lightbox-img';
    const _lbId = _inferImgId(srcImg);
    // Always start from whatever the source image currently shows. A selection is
    // already at 'l', so this is usually the final image and the preload below is
    // a cache hit; opening straight off the map it can still be the inline 's'.
    clone.src = srcImg.currentSrc || srcImg.src;
    clone.removeAttribute('srcset');
    clone.removeAttribute('sizes');
    if (_lbId) {
        clone.dataset.id = _lbId;
        clone.dataset.tier = _imgTier(srcImg);
        // Load the full-size image and swap when ready. Even when the src is
        // already it, this pass is worth running: its onload is where the zoom
        // limits get corrected against the file's real natural size (see below).
        const largeSrc = _imgUrl(_lbId);
        const preload = new Image();
        preload.onload = () => {
            // Only swap if this lightbox instance is still open and clone is still ours.
            if (lightboxOpen && _lightboxClone === clone) {
                clone.src = largeSrc;
                clone.dataset.tier = 'l';

                // The cached _lbNatW/_lbNatH reflect theoretical large-tier dimensions, always upscaled to the cap, but the file on disk may be smaller. Cap min and max zoom by the real natural size so a small image isn't upscaled past its native resolution.
                const realW = preload.naturalWidth;
                const realH = preload.naturalHeight;
                if (realW > 0 && realH > 0 && _lbNatW > 0 && _lbNatH > 0) {
                    const naturalFrac = Math.min(realW / _lbNatW, realH / _lbNatH);
                    // Only tighten (never loosen) and only if meaningfully different.
                    if (naturalFrac < 0.999) {
                        const vw = window.innerWidth;
                        const vh = window.innerHeight;
                        const prevMin = _lbMinZoom;
                        const fitFrac = Math.min(vw / _lbNatW, vh / _lbNatH);
                        _lbMinZoom = Math.min(naturalFrac, fitFrac);
                        _lbMaxZoom = Math.max(_lbMinZoom, naturalFrac * 1.5);
                        // If the user hasn't manually zoomed, snap to the corrected minimum and re-render (the CSS transform transition smooths the shrink); if they were already past the new maximum, clamp down to it.
                        if (Math.abs(_lbZoom - prevMin) < 1e-4) {
                            _lbZoom = _lbMinZoom;
                            _lbOffsetX = 0;
                            _lbOffsetY = 0;
                            _lbUpdateBounds();
                            _lbApplyTransform(clone);
                            _lbUpdateCursor(clone);
                        } else if (_lbZoom > _lbMaxZoom) {
                            _lbZoom = _lbMaxZoom;
                            _lbUpdateBounds();
                            _lbClampOffset();
                            _lbApplyTransform(clone);
                            _lbUpdateCursor(clone);
                        }
                    }
                }
            }
        };
        preload.src = largeSrc;
    }
    clone.draggable = false;

    clone.style.left = targetLeft + 'px';
    clone.style.top = targetTop + 'px';
    clone.style.width = natW + 'px';
    clone.style.height = natH + 'px';

    _lbUpdateCursor(clone);

    // Start at original's position via scale + translate
    const initialScale = rect.width / natW;
    const srcCx = rect.left + rect.width / 2;
    const srcCy = rect.top + rect.height / 2;
    clone.style.transform = `translate(${srcCx - _lbCx}px, ${srcCy - _lbCy}px) scale(${initialScale})`;

    // Append to body (not inside #lightbox) so clone opacity is independent of backdrop
    document.body.appendChild(clone);
    _lightboxClone = clone;

    // Hide source image to avoid double-rendering during backdrop fade
    _lightboxSourceImg = srcImg;
    if (srcImg && srcImg.dataset) {
        if (srcImg.dataset._lbPrevOpacity === undefined) srcImg.dataset._lbPrevOpacity = (srcImg.style.opacity || '');
        srcImg.style.opacity = '0';
    }

    document.body.classList.add('lightbox-active');
    // A re-open inside a close would otherwise inherit the closing state and leave the text visible under the backdrop.
    document.body.classList.remove('lightbox-closing');
    document.body.style.setProperty('--lb-exit', '0');
    _lbSetExitCueTargets();
    lightboxEl.classList.add('visible');
    lightboxOpen = true;
    _cancel('lightbox.close');
    _pushImageAddress(srcImg);

    // Force browser to render initial state before animating
    _reflow(clone);

    setTimeout(() => {
        clone.style.transform = `translate(0, 0) scale(${_lbZoom})`;
    }, 0);

    // ── Mouse: pan ──
    clone.addEventListener('mousedown', (e) => {
        // Touch devices fire synthetic mouse events after touchend. Ignoring the synthetic mousedown matters because it would add `panning`, disabling the CSS transition and snapping the in-flight tap-toggle animation to its end state.
        if (_lbSuppressNextClick) return;
        if (!_lbImageFits) {
            _lbDidPan = false;
            _lbBeginPan(e.clientX, e.clientY, clone);
        }
        e.stopPropagation();
        e.preventDefault();
    });

    const onMouseMove = (e) => {
        if (!_lbPanning) return;
        _lbPanTo(e.clientX, e.clientY, clone);
    };

    const onMouseUp = () => {
        if (_lbPanning) {
            _lbPanning = false;
            clone.classList.remove('panning');
        }
        _lbMaybeDismissOnRelease(clone);
    };

    clone._lbMouseMove = onMouseMove;
    clone._lbMouseUp = onMouseUp;
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    // ── Mouse: scroll to zoom ──
    const onWheel = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const delta = -e.deltaY * 0.001;
        const factor = 1 + delta * (1 + _lbZoom * 2);
        clone.classList.add('panning'); // disable transition during scroll zoom
        // Show zoom-in or zoom-out cursor while actively scrolling
        if (delta > 0) {
            clone.classList.add('lb-zoom-in-cursor');
            clone.classList.remove('lb-zoom-out-cursor');
        } else {
            clone.classList.add('lb-zoom-out-cursor');
            clone.classList.remove('lb-zoom-in-cursor');
        }
        _lbZoomToward(e.clientX, e.clientY, _lbZoom * factor, clone);
        // Re-enable transition after a brief pause
        clearTimeout(clone._lbWheelTimer);
        clone._lbWheelTimer = setTimeout(() => {
            if (!_lbPanning) clone.classList.remove('panning');
            clone.classList.remove('lb-zoom-in-cursor', 'lb-zoom-out-cursor');
            _lbMaybeDismissOnRelease(clone);
        }, 45);
};

    clone._lbWheel = onWheel;
    clone.addEventListener('wheel', onWheel, { passive: false });

    // Clicking the image never zooms in: scrolled in past fitted size it returns to fitted, already fitted it closes. Zooming in is the wheel's job, the backdrop closes separately, and _lbDidPan suppresses the action after a real pan.
    clone.addEventListener('click', (e) => {
        // Touch devices fire a synthetic click after touchend, so if touchend already processed the tap it sets _lbSuppressNextClick: read and cleared here. Without it a single mobile tap toggles twice and nets to nothing.
        if (_lbSuppressNextClick) {
            _lbSuppressNextClick = false;
            e.stopPropagation();
            return;
        }
        if (_lbDidPan) {
            _lbDidPan = false;
            return;
        }
        // Stop propagation so the lightboxEl backdrop click handler
        // doesn't ALSO fire and close the lightbox.
        e.stopPropagation();
        // A click never zooms in: past fitted size it returns there, at fitted size it closes, matching the zoom-out cursor and backdrop dismissal. The 1.05 tolerance absorbs slight drift past _lbMinZoom.
        if (_lbZoom > _lbMinZoom * 1.05) {
            // Anchor at the element centre so the image lands centred, as when freshly opened; _lbZoomToward updates bounds and transform through its animation path, and at fitted size the offsets clamp back to centre.
            _lbZoomToward(_lbCx, _lbCy, _lbMinZoom, clone);
        } else {
            closeLightbox();
        }
    });

    // ── Touch: pan + pinch ──
    clone.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
            // Start pinch
            _lbPanning = false;
            _lbPinching = true;
            _lbDragDismiss = false; // pinch overrides drag-dismiss
            _lbDidPan = true; // suppress tap-to-close
            const t0 = e.touches[0], t1 = e.touches[1];
            _lbPinchStartDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
            _lbPinchStartZoom = _lbZoom;
            _lbPinchMidX = (t0.clientX + t1.clientX) / 2;
            _lbPinchMidY = (t0.clientY + t1.clientY) / 2;
            _lbPinchStartOffsetX = _lbOffsetX;
            _lbPinchStartOffsetY = _lbOffsetY;
            clone.classList.add('panning');
        } else if (e.touches.length === 1 && !_lbPinching) {
            if (!_lbImageFits) {
                // Start pan (image larger than viewport: standard pan)
                _lbDidPan = false;
                _lbBeginPan(e.touches[0].clientX, e.touches[0].clientY, clone);
            } else {
                // Start drag-dismiss tracking (the image fits, so it can't pan). Not committed until touchmove sees a clear downward motion: before that the touch should still resolve as a tap on touchend.
                _lbDragDismiss = true;
                _lbDidPan = false;
                _lbDDStartX = e.touches[0].clientX;
                _lbDDStartY = e.touches[0].clientY;
                _lbDDFingerY = 0;
                // Close distance scales with the viewport (15vh, ~120px on a typical phone). Both the shrink ramp and the close trigger derive from it, so a shorter value shrinks sooner and dismisses on a shorter swipe.
                _lbDDCloseDistance = window.innerHeight * 0.15;
            }
        }
        e.stopPropagation();
    }, { passive: true });

    clone.addEventListener('touchmove', (e) => {
        if (_lbPinching && e.touches.length === 2) {
            const t0 = e.touches[0], t1 = e.touches[1];
            const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
            const hardMin = _lbMinZoom * _LB_UNDER_MIN_FACTOR;
            const newZoom = Math.max(hardMin, Math.min(_lbMaxZoom, _lbPinchStartZoom * (dist / _lbPinchStartDist)));
            const midX = (t0.clientX + t1.clientX) / 2;
            const midY = (t0.clientY + t1.clientY) / 2;

            // Zoom toward the original pinch midpoint
            const ratio = newZoom / _lbPinchStartZoom;
            _lbOffsetX = (_lbPinchMidX - _lbCx) * (1 - ratio) + _lbPinchStartOffsetX * ratio;
            _lbOffsetY = (_lbPinchMidY - _lbCy) * (1 - ratio) + _lbPinchStartOffsetY * ratio;

            // Also allow panning by tracking midpoint drift
            _lbOffsetX += midX - _lbPinchMidX;
            _lbOffsetY += midY - _lbPinchMidY;

            _lbCommitZoom(newZoom, clone);
            e.preventDefault();
            e.stopPropagation();
        } else if (_lbPanning && e.touches.length === 1) {
            _lbPanTo(e.touches[0].clientX, e.touches[0].clientY, clone);
            e.preventDefault();
            e.stopPropagation();
        } else if (_lbDragDismiss && e.touches.length === 1) {
            // Drag-dismiss: with the image fitting the viewport, a vertical drag in either direction follows the finger and
            // shrinks the image toward the close threshold; past it on release the lightbox closes, otherwise it snaps back.
            const dx = e.touches[0].clientX - _lbDDStartX;
            const dy = e.touches[0].clientY - _lbDDStartY;
            const DEAD_ZONE = 3;
            const absDy = Math.abs(dy);
            // Below the dead zone, don't move the image and don't preventDefault, so a tap-toggle resolves cleanly from a clean rest position.
            if (Math.abs(dx) < DEAD_ZONE && absDy < DEAD_ZONE) return;
            // First crossing: disable CSS transition so the transform
            // follows the finger directly without animation lag.
            if (!_lbDidPan) {
                _lbDidPan = true;
                clone.classList.add('panning');
            }
            _lbDDFingerY = absDy; // record for touchend close check
            // Drag progress from 0 to 1 at the close threshold, measured on the absolute finger distance so "15vh in either direction" is the criterion, independent of the dampened visual offset.
            const _t = Math.min(1, absDy / _lbDDCloseDistance);
            // Dampened follow at 60% of the finger's travel, so the image resists slightly rather than snapping to it. The vertical offset preserves the finger's sign, so it moves the way the user pulls.
            const FOLLOW_RATE = 0.6;
            _lbOffsetX = dx * FOLLOW_RATE;
            _lbOffsetY = dy * FOLLOW_RATE;
            // Shrink up to 40% toward the close threshold, so the impending close is clear at a glance; the shrink also fades in the exit-cue backdrop UI via _lbExitCueT.
            _lbZoom = _lbMinZoom * (1 - _t * 0.4);
            _lbUpdateBounds();
            _lbApplyTransform(clone);
            e.preventDefault();
            e.stopPropagation();
        }
    }, { passive: false });

    clone.addEventListener('touchend', (e) => {
        if (_lbPinching) {
            if (e.touches.length < 2) {
                _lbPinching = false;
                clone.classList.remove('panning');
                // If one finger remains, start panning from it
                if (e.touches.length === 1 && !_lbImageFits) {
                    _lbBeginPan(e.touches[0].clientX, e.touches[0].clientY, clone);
                }
            }
            // On iOS, "pinch release" often ends in touchend (not touchmove). Decide close here.
            if (e.touches.length === 0) _lbMaybeDismissOnRelease(clone);
            e.stopPropagation();
            return;
        }
        if (_lbPanning) {
            _lbPanning = false;
            clone.classList.remove('panning');
        }
        // Drag-dismiss release: past the close distance, close; a shorter but real drag (_lbDidPan set) snaps back. A pure tap with _lbDragDismiss armed but _lbDidPan false falls through to the tap-toggle below.
        if (_lbDragDismiss && _lbDidPan) {
            // The close decision uses the raw finger distance, not the dampened image offset: intent is best measured by what the finger did, and the slower follow rate is purely visual.
            const droppedFar = (_lbDDFingerY >= _lbDDCloseDistance);
            _lbDragDismiss = false;
            // Re-enable transitions: `panning` was added during touchmove so the transform tracked the finger without lag, but snap-back and close should animate.
            clone.classList.remove('panning');
            // Always suppress the synthetic click after touchend, or it arrives after closeLightbox() or the snap-back and tries to toggle zoom or hit the backdrop close.
            _lbSuppressNextClick = true;
            if (droppedFar) {
                // The image's current translated and shrunk position is the visible starting point for the close animation in closeLightbox().
                closeLightbox();
            } else {
                // Snap back through the clone's existing CSS transform transition so the recovery animates.
                _lbSnapBack(clone);
            }
            _lbDidPan = false;
            e.stopPropagation();
            return;
        }
        // Clear the armed flag for pure-tap cases: the drag-dismiss
        // never engaged, the user just tapped.
        _lbDragDismiss = false;
        // Tap with no pan or pinch, mirroring the desktop click handler: past fitted size it returns to fitted, at
        // fitted size it closes. Zooming in is pinch's job; the backdrop and a drag past the close distance also
        // dismiss.
        if (!_lbDidPan && e.changedTouches.length) {
            // Reset any sub-commit drag offset from the pre-commit hint phase, which would otherwise persist into the zoom-out animation.
            if (_lbOffsetX !== 0 || _lbOffsetY !== 0) {
                _lbOffsetX = 0;
                _lbOffsetY = 0;
            }
            if (_lbZoom > _lbMinZoom * 1.05) {
                // Pinched in: return to fitted size, centered.
                _lbZoomToward(_lbCx, _lbCy, _lbMinZoom, clone);
            } else {
                // Already fitted: a tap dismisses the lightbox.
                closeLightbox();
            }
            _lbSuppressNextClick = true;
        }
        _lbDidPan = false;
        if (e.touches.length === 0) _lbMaybeDismissOnRelease(clone);
        e.stopPropagation();
    });

    clone.addEventListener('touchcancel', (e) => {
        _lbPanning = false;
        _lbPinching = false;
        // Always re-enable transitions on touchcancel, and do it BEFORE any snap-back transform write so the recovery animates rather than snapping.
        clone.classList.remove('panning');
        // A drag-dismiss in progress snaps back rather than closing: touchcancel usually means a system gesture (notification swipe), not an intentional release.
        if (_lbDragDismiss) {
            _lbDragDismiss = false;
            _lbSnapBack(clone);
        }
        if (e && e.touches && e.touches.length === 0) _lbMaybeDismissOnRelease(clone);
    });
}


/** Return the lightbox image to its fitted, centred resting state. The clone
 *  keeps its transform transition, so this animates rather than jumping. */
function _lbSnapBack(clone) {
    _lbOffsetX = 0;
    _lbOffsetY = 0;
    _lbZoom = _lbMinZoom;
    _lbUpdateBounds();
    _lbApplyTransform(clone);
    _lbUpdateExitCue(0);
}

/** Open lightbox unified. */
function openLightboxUnified(srcImg, idHint) {
    if (!srcImg) return;

    const id = ((idHint || (srcImg.dataset && srcImg.dataset.id) || _inferImgId(srcImg) || '') + '').trim();

    // Don't open lightbox for solid-color placeholder images
    const item = id && _getTagItemById()[id];
    if (item && item._isPlaceholderImg) return;

    // Prefer nat-w/h set on map/monad articles (these point to the large-tier native size),
    // but treat them as a hint only: we may need to refresh meta from a loaded thumbnail.
    let natW = 0;
    let natH = 0;
    const art = (srcImg.closest) ? srcImg.closest('article') : null;
    if (art) {
        natW = parseInt(art.style.getPropertyValue('--nat-w')) || 0;
        natH = parseInt(art.style.getPropertyValue('--nat-h')) || 0;
    }

    // The file's own size, from items.json.
    if ((!natW || !natH) && id && imageMeta[id]) {
        natW = imageMeta[id].nw;
        natH = imageMeta[id].nh;
    }

    // Still no dimensions (image not loaded yet): load the small tier once to derive correct meta.
    if ((!natW || !natH) && id) {
        const tmp = new Image();
        tmp.decoding = 'async';
        tmp.src = _imgUrl(id);
        tmp.onload = () => {
            if (!lightboxOpen && srcImg.isConnected) openLightboxFromImage(srcImg, tmp.naturalWidth, tmp.naturalHeight);
        };
        return;
    }

    natW = natW || srcImg.naturalWidth;
    natH = natH || srcImg.naturalHeight;
    if (!natW || !natH) return;

    openLightboxFromImage(srcImg, natW, natH);
}


/** Open lightbox. */
function openLightbox(article) {
    if (!article) return;
    // Don't open lightbox for solid-color placeholder images
    if (article.classList.contains('placeholder-img')) return;
    const srcImg = article.querySelector('img');
    openLightboxUnified(srcImg);
}


/** The end of a close: the source image back in place, the clone gone, the state cleared. Runs when the close
 *  animation has landed, straight away for an immediate close, and early when an open arrives mid-close. */
function _lbFinishClose(clone, srcImg, purge = true) {
    document.body.classList.remove('lightbox-active', 'lightbox-closing');
    _lbClearExitCueTargets();
    if (srcImg) {
        // Reappear instantly (no opacity transition). The inline override is cleared after a verified paint: a double rAF guarantees at least one frame rendered with transition:none, which setTimeout(0) doesn't on Safari.
        srcImg.style.transition = 'none';
        srcImg.style.opacity = (srcImg.dataset._lbPrevOpacity || '');
        delete srcImg.dataset._lbPrevOpacity;
        requestAnimationFrame(() => { requestAnimationFrame(() => { srcImg.style.transition = ''; }); });
    }
    if (clone) { clone.src = ''; clone.removeAttribute('srcset'); clone.removeAttribute('sizes'); clone.remove(); }
    _lightboxClone = null;
    _lightboxSourceImg = null;
    if (purge) purgeHighResImages();
}

/** Close the lightbox: animated back onto the source image, or at once with immediate. */
function closeLightbox(immediate) {
    if (!lightboxOpen) return;
    lightboxOpen = false;
    // A close the reader made (animated) goes back in history; a forced one (immediate) edits the address.
    _dropImageAddress(!immediate);
    _lbPanning = false;
    _lbPinching = false;

    const clone = _lightboxClone;
    const centerArticle = _centerArticle();
    const srcImg = _lightboxSourceImg || (centerArticle ? centerArticle.querySelector('img') : null);

    // Clean up mouse/wheel listeners
    if (clone) {
        if (clone._lbMouseMove) {
            window.removeEventListener('mousemove', clone._lbMouseMove);
            window.removeEventListener('mouseup', clone._lbMouseUp);
        }
        if (clone._lbWheel) {
            clone.removeEventListener('wheel', clone._lbWheel);
        }
        clearTimeout(clone._lbWheelTimer);
    }

    if (immediate) {
        lightboxEl.classList.remove('visible');
        _cancel('lightbox.close');
        _lbFinishClose(clone, srcImg);
        return;
    }

    // Animate clone back to original position
    if (clone && srcImg) {
        const rect = _getFittedImgRect(srcImg, (_lbNatW || srcImg.naturalWidth || 0), (_lbNatH || srcImg.naturalHeight || 0));
        const cloneW = parseFloat(clone.style.width);
        const cloneLeft = parseFloat(clone.style.left);
        const cloneTop = parseFloat(clone.style.top);
        const cloneCx = cloneLeft + cloneW / 2;
        const cloneCy = cloneTop + parseFloat(clone.style.height) / 2;
        const srcCx = rect.left + rect.width / 2;
        const srcCy = rect.top + rect.height / 2;
        const returnScale = rect.width / cloneW;
        // Re-enable transition for close animation
        clone.classList.remove('panning');
        clone.style.transform = `translate(${srcCx - cloneCx}px, ${srcCy - cloneCy}px) scale(${returnScale})`;
    }

    lightboxEl.classList.remove('visible');
    // Everything that was only hidden BEHIND the backdrop comes back now, on the backdrop's own clock. lightbox-active stays until the clone has landed, for the source image alone.
    document.body.classList.add('lightbox-closing');

    // Wait for the full close shrink (transform var(--slowTrans)) to finish, plus a frame, before snapping back.
    _after('lightbox.close', () => _lbFinishClose(clone, srcImg), SLOW_MS + 30);
}

// Backdrop click/tap closes lightbox
lightboxEl.addEventListener('click', () => closeLightbox());
// Block all events from reaching the canvas underneath
lightboxEl.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
lightboxEl.addEventListener('mousedown', (e) => e.stopPropagation());
lightboxEl.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
lightboxEl.addEventListener('touchmove', (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false });

/* ══ BUTTON PRESS FEEDBACK ═══════════════════════════════════════════════════
   Shared by every .ui-btn. */
// Prevent all UI buttons from triggering drag
document.querySelectorAll('.ui-btn').forEach(el => {
    el.addEventListener('mousedown', (e) => e.stopPropagation());
});

// Held active-state feedback: CSS :active only persists while the user is physically pressing, so a quick tap flashes for milliseconds and reverts before the view transition even starts.
const _RECENT_PRESS_MS = SLOW_MS;
/* Not the search box: the press that opens it is answered by the box itself growing into the open field, and an
   inverted loupe held over that read as lagging behind the box it had just opened. */
const _recentPressTargets =
    '.ui-btn, .view-seg, .welcome-btn';
// Core feedback: identical for pointer presses and programmatic triggers
// (keyboard shortcuts light up the equivalent button via _flashButton).
function _pressFeedback(el) {
    if (!el) return;
    el.classList.add('recent-press');
    if (el._recentPressTimer) clearTimeout(el._recentPressTimer);
    el._recentPressTimer = setTimeout(() => {
        el._recentPressTimer = null;
        el.classList.remove('recent-press');
    }, _recentPressMs(el));
}
/* The info button travels with the panel it opens and turns into the close on the way, so the press that opens it
   is held only as long as the slide leaves room for the fade back: the cross is at its own colour as the panel
   lands, rather than surfacing from the inversion half a second after. The press that closes it keeps the full
   hold, so the highlight lingers and then gives way to the info glyph. Read at the press, before the click flips
   the panel. */
function _recentPressMs(el) {
    if (el.id !== 'info-btn' || document.body.classList.contains('info-open')) return _RECENT_PRESS_MS;
    return Math.max(0, _cssMs('--midTrans', 400) - _cssMs('--quickTrans', 200));
}
/** Flash whichever control actually closes the about panel. It is not the same element in both layouts. */
function _flashInfoClose() {
    const x = document.getElementById('info-overlay-close');
    const shown = x && getComputedStyle(x).display !== 'none';
    _flashButton(shown ? 'info-overlay-close' : 'info-btn');
}

// Light up a button by id as if clicked, so keyboard shortcuts give the same held-active confirmation as taps. Flashing a hidden button is a harmless no-op.
function _flashButton(id) {
    _pressFeedback(document.getElementById(id));
}
// Cancel-button variant with a visibility guard: .recent-press forces opacity 1 so the glow survives the button's own hide, which means flashing it while hidden would pull a cross into view even though Escape had nothing to cancel.
function _flashCancelButton() {
    const el = document.getElementById('search-cancel-btn');
    if (!el) return;
    if (parseFloat(getComputedStyle(el).opacity) < 0.1) return;
    _pressFeedback(el);
}
function _attachHeldActive(el) {
    if (!el || el._recentPressBound) return;
    el._recentPressBound = true;
    // pointerdown fires immediately on tap (before click), giving the most
    // responsive feedback. Both touch and mouse map to it.
    el.addEventListener('pointerdown', () => _pressFeedback(el), { passive: true });
}
document.querySelectorAll(_recentPressTargets).forEach(_attachHeldActive);

/* user-select: none on the controls stops their OWN text being selected; it does not stop a drag that begins on one from running out across the page and selecting everything it crosses. */
document.addEventListener('mousedown', (e) => {
    // Pointers only. On a touch device mousedown is a compatibility event synthesised after the tap, and preventing it there can swallow the click that follows, which is a real interaction lost to guard against a drag that cannot happen.
    if (isMobile) return;
    const ctrl = e.target.closest(
        '.ui-btn, #mode-btn, .view-seg, #search-icon, #search-box, #tag-sidebar');
    if (ctrl && !e.target.closest('#search-input')) e.preventDefault();
});

/* ── Mode switch ─────────────────────────────────────────────────────────────
   The controls' part of starting the views afresh (see _coreResetForModeSwitch): the search box goes back to shut
   and empty (the router opens it again for a query in the address), and the label and the walk stop. The welcome
   card is left as it is: it belongs to the visit, not to the mode. */
function _componentsResetForModeSwitch() {
    _tipHide();
    _walkStop();
    searchInput.value = '';
    searchBox.classList.remove('open', 'search-fit');
    document.documentElement.style.removeProperty('--search-fit-w');
    _searchFitKey = '';
}
