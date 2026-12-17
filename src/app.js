
// ---- src/app/core.js ----
const QUICK_MS = 200;
const MID_MS = 400;
const SLOW_MS = 800;
const UI_EASE = 'ease-in-out';

const _timerSlots = new Map();
const _timerGroups = new Map();

function _cancel(...slots) {
    for (let i = 0; i < slots.length; i++) {
        const entry = _timerSlots.get(slots[i]);
        if (!entry) continue;
        if (entry.isFrame) cancelAnimationFrame(entry.id);
        else clearTimeout(entry.id);
        _timerSlots.delete(slots[i]);
    }
}

function _afterSettled(slot, fn, { busy = _viewTransitionActive, stepMs = 90, capMs = 3000, keep = false } = {}) {
    if (keep && _pending(slot)) return;
    let waited = 0;
    const poll = () => {
        if (busy() && waited < capMs) {
            waited += stepMs;
            _after(slot, poll, stepMs);
            return;
        }
        fn();
    };
    _after(slot, poll, stepMs);
}

function _pending(slot) {
    return _timerSlots.has(slot);
}

function _after(slot, fn, ms) {
    _cancel(slot);
    const id = setTimeout(() => {
        _timerSlots.delete(slot);
        fn();
    }, ms);
    _timerSlots.set(slot, { id: id, isFrame: false });
    return id;
}

function _onFrame(slot, fn) {
    _cancel(slot);
    const id = requestAnimationFrame((t) => {
        _timerSlots.delete(slot);
        fn(t);
    });
    _timerSlots.set(slot, { id: id, isFrame: true });
    return id;
}

function _afterIn(group, fn, ms) {
    const ids = _timerGroups.get(group) || [];
    const id = setTimeout(() => {
        const live = _timerGroups.get(group);
        if (live) {
            const at = live.indexOf(id);
            if (at >= 0) live.splice(at, 1);
        }
        fn();
    }, ms);
    ids.push(id);
    _timerGroups.set(group, ids);
    return id;
}

function _cancelGroup(group) {
    const ids = _timerGroups.get(group);
    if (!ids) return;
    for (let i = 0; i < ids.length; i++) clearTimeout(ids[i]);
    _timerGroups.delete(group);
}

const _modeChangeHooks = [];
function _onModeChange(fn) {
    _modeChangeHooks.push(fn);
    fn();
}
function _runModeChangeHooks() {
    for (let i = 0; i < _modeChangeHooks.length; i++) _modeChangeHooks[i]();
}

const PHONE_MOTION = true;
const _phoneMotion = (() => {
    let on = PHONE_MOTION;
    try {
        const asked = new URLSearchParams(window.location.search).get('motion');
        if (asked === '0' || asked === '1') localStorage.setItem('atlas.phoneMotion', asked);
        const kept = localStorage.getItem('atlas.phoneMotion');
        if (kept === '0' || kept === '1') on = kept === '1';
    } catch (e) {}
    return on;
})();
document.body.classList.toggle('phone-motion', _phoneMotion);
function _still() { return isMobile && !_phoneMotion; }

function _cancelAllTimers(...keep) {
    for (const slot of [..._timerSlots.keys()]) if (!keep.includes(slot)) _cancel(slot);
    for (const group of [..._timerGroups.keys()]) _cancelGroup(group);
}

function _articleById(id) {
    return document.getElementById('i_' + id);
}

function _centerArticle() {
    return selectedMonadId ? _articleById(selectedMonadId) : null;
}

function _articleImg(article) {
    return (article.firstElementChild && article.firstElementChild.tagName === 'IMG')
        ? article.firstElementChild
        : article.querySelector('img');
}

function _imgTier(img) {
    return (img.dataset && img.dataset.tier) || 's';
}

function _imgSrc(img) {
    return img.currentSrc || img.getAttribute('src') || '';
}

function _hasRealSrc(img) {
    const cur = _imgSrc(img);
    return !!cur && cur !== _STUB_SRC;
}

function _hasStubSrc(img) {
    return _imgSrc(img) === _STUB_SRC;
}

function _clamp01(v) {
    return Math.max(0, Math.min(1, v));
}

function _clamp(n, a, b) {
    return Math.max(a, Math.min(b, n));
}

function _cssMs(name, fallback = 350) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const n = parseFloat(v);
    if (!Number.isFinite(n)) return fallback;
    if (v.endsWith('ms')) return n;
    if (v.endsWith('s')) return n * 1000;
    return fallback;
}

function _cssLengthPx(el, name) {
    if (!el) return 0;
    const v = getComputedStyle(el).getPropertyValue(name).trim();
    const n = parseFloat(v);
    if (!Number.isFinite(n) || n <= 0) return 0;
    if (v.endsWith('rem')) return n * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
    if (v.endsWith('vmin')) return n * Math.min(window.innerWidth, window.innerHeight) / 100;
    if (v.endsWith('vh')) return n * window.innerHeight / 100;
    return v.endsWith('px') ? n : 0;
}

function _esc(s) {
    return ((s === undefined || s === null) ? '' : s).toString()
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

let _tagPeekIds = null;

function _endsTextSelection() {
    const s = window.getSelection && window.getSelection();
    return !!(s && !s.isCollapsed && String(s).trim());
}

function _prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function _paragraphsHtml(textLines) {
    const paras = [];
    let cur = [];
    for (const ln of (textLines || [])) {
        if (ln === '') { if (cur.length) { paras.push(cur); cur = []; } }
        else cur.push(ln);
    }
    if (cur.length) paras.push(cur);
    return paras.map(p => `<span class="para">${p.map(_esc).join('<br>')}</span>`).join('');
}

const _imgCenterOut = { cx: 0, cy: 0 };
function _measureImgCenter(article) {
    const img = article.querySelector('img');
    if (!img || !img.complete || !img.naturalWidth) return false;
    const r = img.getBoundingClientRect();
    if (!r || r.width < 2 || r.height < 2) return false;
    _imgCenterOut.cx = r.left + r.width / 2;
    _imgCenterOut.cy = r.top + r.height / 2;
    return true;
}

function _updateActiveView() {
    if (viewMode === 'map') updateMapView();
    else if (viewMode === 'search') updateSearchView();
    else if (viewMode === 'monad') updateMonadView();
}

function _resumeTransitions(cancelPending = true) {
    document.body.classList.remove('notransition');
    if (cancelPending) _cancel('render.notransitionClass');
    isInteracting = false;
    _suppressBeginInteractionOnce = true;
}

function _resetMapCamera() {
    zoom = 0;
    panX = 0;
    panY = 0;
    update();
}

const _jitterOut = { dx: 0, dy: 0, d2: 0 };
function _coincidentJitter(i, j) {
    const h = (i * 73856093) ^ (j * 19349663);
    const a = (h % 6283) / 1000;
    _jitterOut.dx = Math.cos(a) * 1e-6;
    _jitterOut.dy = Math.sin(a) * 1e-6;
    _jitterOut.d2 = _jitterOut.dx * _jitterOut.dx + _jitterOut.dy * _jitterOut.dy;
    return _jitterOut;
}

const _SUPPRESSED_HIDE_CLASSES = ['monad-zero', 'monad-low', 'search-hidden', 'tag-filtered-out', 'tag-transition-hide', 'monad-stagger-hide'];
function _isSuppressedHidden(article) {
    for (let k = 0; k < _SUPPRESSED_HIDE_CLASSES.length; k++) {
        if (article.classList.contains(_SUPPRESSED_HIDE_CLASSES[k])) return true;
    }
    return false;
}

function _syncMonadNativeSize() {
    if (!selectedMonadId) return null;
    const ca = _articleById(selectedMonadId);
    if (!ca) return null;
    const img = ca.querySelector('img');
    const natW = parseInt(ca.style.getPropertyValue('--nat-w')) || (img && img.naturalWidth) || 0;
    ca.classList.toggle('monad-native-size',
        !!(img && natW > 0 && img.getBoundingClientRect().width >= natW));
    return ca;
}

(function _syncUiCssVars(){
    const r = document.documentElement;
    if (!r) return;
    r.style.setProperty('--quickTrans', QUICK_MS + 'ms');
    r.style.setProperty('--midTrans', MID_MS + 'ms');
    r.style.setProperty('--slowTrans', SLOW_MS + 'ms');
    r.style.setProperty('--uiEase', UI_EASE);
})();
let items = [];

function _suppressHoverForTransition() {
    if (_netHoverId) _netSetHover(_netHoverId, false);
}

function _booting() {
    return document.body.classList.contains('booting');
}

const __ua = navigator.userAgent || '';
const isAppleWebKit = /AppleWebKit/.test(__ua) && /Apple/.test(navigator.vendor || '');
document.body.classList.toggle('is-webkit', isAppleWebKit);
const isEmbedded = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
document.body.classList.toggle('is-embedded', isEmbedded);

let _rootFontLastW = -1;
function _pinRootFont() {
    if (!isTouchFirst) return;
    const w = window.innerWidth || 0;
    if (!w || w === _rootFontLastW) return;
    _rootFontLastW = w;
    const de = document.documentElement;
    de.style.fontSize = '';
    de.style.fontSize = getComputedStyle(de).fontSize;
}
_pinRootFont();
requestAnimationFrame(_pinRootFont);
{
    let tapAt = 0, tapX = 0, tapY = 0, downX = 0, downY = 0, moved = false, fingers = 0, taken = false;
    const field = (t) => !t || !t.closest || !!t.closest('input, textarea, select, [contenteditable]');
    const click = (e) => {
        const c = e.changedTouches && e.changedTouches[0];
        e.target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: c ? c.clientX : downX, clientY: c ? c.clientY : downY }));
    };
    window.addEventListener('touchstart', (e) => {
        fingers = e.touches.length;
        taken = false;
        if (fingers !== 1) return;
        downX = e.touches[0].clientX; downY = e.touches[0].clientY; moved = false;
        if (performance.now() - tapAt < 400 && Math.hypot(downX - tapX, downY - tapY) < 40 && e.cancelable && !field(e.target)) {
            e.preventDefault();
            taken = true;
        }
    }, { passive: false, capture: true });
    window.addEventListener('touchmove', (e) => {
        if (e.touches.length === 1 && Math.hypot(e.touches[0].clientX - downX, e.touches[0].clientY - downY) > 10) moved = true;
    }, { passive: true, capture: true });
    window.addEventListener('touchend', (e) => {
        if (fingers !== 1 || e.touches.length || moved) { tapAt = 0; return; }
        const now = performance.now(), quick = now - tapAt < 400;
        tapAt = now; tapX = downX; tapY = downY;
        if (taken) { if (e.cancelable) e.preventDefault(); click(e); return; }
        if (!quick || !e.cancelable || field(e.target)) return;
        e.preventDefault();
        click(e);
    }, { passive: false, capture: true });

    const meta = document.querySelector('meta[name="viewport"]');
    const pinned = meta ? meta.getAttribute('content') : '';
    const unzoom = () => {
        const vv = window.visualViewport;
        if (!meta || !vv || !(vv.scale > 1.01)) return;
        meta.setAttribute('content', 'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no');
        requestAnimationFrame(() => meta.setAttribute('content', pinned));
    };
    if (window.visualViewport) {
        let wait = 0;
        window.visualViewport.addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(unzoom, 150); });
    }
    window.addEventListener('pageshow', () => setTimeout(unzoom, 50));
    setTimeout(unzoom, 50);
}

let _resizeLastW = window.innerWidth;
let _resizeWidthChanged = true;
let _readerScrollAt = -Infinity;
let _readerInputAt = -Infinity;
let _readerTouchDown = false;
{
    const opts = { passive: true, capture: true };
    const input = () => { _readerInputAt = performance.now(); };
    window.addEventListener('touchstart', () => { _readerTouchDown = true; input(); }, opts);
    window.addEventListener('touchend', () => { _readerTouchDown = false; input(); }, opts);
    window.addEventListener('touchcancel', () => { _readerTouchDown = false; input(); }, opts);
    window.addEventListener('wheel', input, opts);
    window.addEventListener('scroll', () => {
        const now = performance.now();
        if (_readerTouchDown || now - _readerInputAt < 2500) _readerScrollAt = now;
    }, opts);
}
function _heightOnlyResizeOnTouch() {
    return !_resizeWidthChanged && isTouchFirst && (_isPanelView() || viewMode === 'monad')
        && (_readerTouchDown || performance.now() - _readerScrollAt < 600);
}
function _modeSwitchAhead() {
    return _modeSwitching || (isTouchFirst && !_windowSideways() !== isMobile);
}
function _publishLayoutWidth() {
    const de = document.documentElement;
    const w = (de && de.clientWidth) || window.innerWidth || 0;
    if (w > 0) de.style.setProperty('--app-vw', w + 'px');
}
_publishLayoutWidth();

window.addEventListener('resize', () => {
    _resizeWidthChanged = window.innerWidth !== _resizeLastW;
    _resizeLastW = window.innerWidth;
    _publishLayoutWidth();
    _publishTagsInSidebar();
    _pinRootFont();
    _rootRemPxVal = 0;
    if (typeof _netInvalidateRootCSCache === 'function') _netInvalidateRootCSCache();
});
window.addEventListener('orientationchange', () => {
    setTimeout(() => { _rootFontLastW = -1; _pinRootFont(); _publishLayoutWidth(); }, 250);
});

let SCROLL_BEHAVIOR;
_onModeChange(() => { SCROLL_BEHAVIOR = isMobile ? 'instant' : 'smooth'; });

let viewMode = 'map';
function _isPanelView() { return viewMode === 'list' || viewMode === 'grid'; }
let selectedMonadId = null;
let _selectedMonadItem = null;

let _monadLinkedSet = new Set();
let _preLinkedIds = {};
let _preLinkedSet = {};

let _rootRemPxVal = 0;
function _rootRemPx() {
    if (!_rootRemPxVal) _rootRemPxVal = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    return _rootRemPxVal;
}

function _uiBtnWpx() {
    const b = document.getElementById('info-btn');
    const w = b ? parseFloat(getComputedStyle(b).width) : 0;
    return w > 0 ? w : Math.max(36, Math.min(3 * _rootRemPx(), 48));
}

const MOBILE_SELECTION_GAP_REM = 0.9;

function _mobileSelectionTopPx() {
    const rem = _rootRemPx();
    const edge = _cssLengthPx(document.documentElement, '--edge') || 1.3 * rem;
    const btn = _cssLengthPx(document.documentElement, '--ui-btn-w') || 4 * rem;
    return edge + btn + MOBILE_SELECTION_GAP_REM * rem;
}

const MAX_IMG_RETRIES = 2;
let _imgSweepDeferrals = 0;
function _sweepImageHealth() {
    if (viewMode !== 'map') return 0;
    if (items.length === 0) return 0;

    if (_viewTransitionActive()
        && _imgSweepDeferrals < 20) {
        _imgSweepDeferrals++;
        _scheduleImageHealthSweep(250);
        return 0;
    }
    _imgSweepDeferrals = 0;

    let _retried = 0;
    for (let i = 0, len = items.length; i < len; i++) {
        const article = items[i]._article;
        if (!article) continue;
        if (_isSuppressedHidden(article)) continue;
        if (article.classList.contains('placeholder-img')) continue;
        if (article.classList.contains('map-offscreen')) continue;

        const img = article.querySelector('img');
        if (!img) continue;

        const _src = img.getAttribute('src') || '';
        if (!_src) {
            if (isMobile) setImgTier(img, 's');
            continue;
        }

        const _isStubSrc = _src === _STUB_SRC;
        const _wantReal = !!(img.dataset && img.dataset._wantReal === '1');
        if (_isStubSrc && !_wantReal) continue;

        const _failedFlag = img.dataset && img.dataset._loadFailed === '1';
        const _decodeFailed = img.complete && img.naturalWidth === 0;
        const _lostReveal = _isStubSrc && _wantReal;
        if (!_failedFlag && !_decodeFailed && !_lostReveal) continue;
        if (!_lostReveal && !img.complete) continue;

        let _retries = (img.dataset && parseInt(img.dataset._retryCount, 10)) || 0;
        const _recordedFailedSrc = (img.dataset && img.dataset._failedSrc) || '';
        if (_recordedFailedSrc && _recordedFailedSrc !== _src) {
            _retries = 0;
            delete img.dataset._failedSrc;
        }
        if (_retries >= MAX_IMG_RETRIES) continue;

        img.dataset._retryCount = String(_retries + 1);
        delete img.dataset._loadFailed;
        delete img.dataset._failedSrc;
        const _tier = _imgTier(img);
        if (_tier === 's') {
            _setSmallSrc(img, items[i].id, { forceReal: true });
        } else {
            delete img.dataset.tier;
            setImgTier(img, _tier);
        }
        _retried++;
    }
    return _retried;
}

function _scheduleImageHealthSweep(delayMs) {
    _after('img.healthSweep', function() {
        _sweepImageHealth();
    }, typeof delayMs === 'number' ? delayMs : 250);
}

let activeTag = '';

function __mainVW() {
    return Math.max(1, window.innerWidth);
}

const _TAG_PANE_CENTER_BIAS_PX = 73;

function __mainCenterX() {
    const cx = __mainVW() / 2;
    if (document.body.classList.contains('has-tag-sidebar') && _tagSidebarW > 0) {
        return cx + _TAG_PANE_CENTER_BIAS_PX;
    }
    return cx;
}

function _clearSearchState() {
    searchInput.value = '';
    document.body.classList.remove('search-has-query');
    document.body.classList.remove('search-open');
    searchBox.classList.remove('open');
    searchQuery = '';
    searchScores = {};
    _searchBreathingKey = '';
    _subsetFitZoom = 0;
    if (!activeTag) _resetBreathingLayout();
}

function _restoreCarriedQuery(q) {
    searchInput.value = q;
    searchBox.classList.add('open');
    document.body.classList.add('search-open', 'search-has-query');
}

const tagVis = {
    update(force) {},
    updateAfterTransition() {},
    updateAfterListMotion(extraEl) {},
    requestSettle() {},
    quietForFilterChange() {},
    setActiveOnly() {},
    setSelectionOnly() {},
    updateIfKnown() {},
    invalidateSizes() {},
    bindLinkRows() {},
    linksSettle(ms) {},
    drawLinksNow() {},
};

function _scheduleTagCloudUpdate(force = false) {
    _updateCancelButton();
    requestAnimationFrame(_updateCancelButton);
    tagVis.update(force);
}

const _tagSidebarEl = document.getElementById('tag-sidebar');

let _tagSidebarW = 0;

const TAG_SIDEBAR_MIN_W = 220;

function _tagSidebarEnabled() {
    if (isMobile) return false;
    const w = window.innerWidth;
    return w > 800 || w - TAG_SIDEBAR_MIN_W >= window.innerHeight;
}
function _publishTagsInSidebar() {
    document.documentElement.classList.toggle('tags-in-sidebar', _tagSidebarEnabled());
}
_publishTagsInSidebar();

function _tagsInSearchBox() {
    return !_tagSidebarEnabled();
}
let _tagItemByIdCache = null;
let _tagItemByIdCacheN = 0;

function _selectedItemId() {
    if (viewMode === 'monad') return selectedMonadId || '';
    if (viewMode === 'grid') return gridSelectedId || '';
    if (viewMode === 'list') return listSelectedId || '';
    return '';
}

function _getTagItemById() {
    if (!_tagItemByIdCache || _tagItemByIdCacheN !== (items ? items.length : 0)) {
        _tagItemByIdCache = Object.create(null);
        _tagItemByIdCacheN = items ? items.length : 0;
        for (let i = 0; i < (items ? items.length : 0); i++) {
            const it = items[i];
            if (it && it.id) _tagItemByIdCache[it.id] = it;
        }
    }
    return _tagItemByIdCache;
}

function _clearTagFilterState() {
    activeTag = '';
    _subsetFitZoom = 0;
    _applyTagFilterToMap();
    _syncTagToSearchBox();
}

function _clearTagFilterKeepView(push = true) {
    if (!activeTag) return;
    const oldTag = activeTag;
    activeTag = '';
    if (!(searchQuery || '').trim()) _subsetFitZoom = 0;
    _resumeTransitions();

    _syncTagToSearchBox();

    if (viewMode === 'list') {
        _applyTagFilterToMap();
        _commitFilterChange(push);
        return;
    }
    if (viewMode === 'grid') {
        _applyTagFilterToMap();
        _gridFilterChanged(push);
        return;
    }

    if (viewMode === 'map') _tagCloudPassOwnedByStage = true;

    const entering = [];
    for (let i = 0; i < items.length; i++) {
        const a = items[i]._article;
        const wasVis = items[i].tags && items[i].tags.includes(oldTag)
            && !(a && a.classList.contains('tag-filtered-out'));
        if (!wasVis) entering.push(i);
    }

    triggerAnimation();
    for (let i = 0; i < entering.length; i++) {
        const article = getOrCreateArticle(items[entering[i]]);
        article.classList.add('tag-filtered-out');
    }

    const phaseDelay = 20;
    setTimeout(() => {
        if (activeTag !== '') return;

        _resetBreathingLayout();
        _applyTagFilterToMap();

        for (let i = 0; i < entering.length; i++) {
            const article = getOrCreateArticle(items[entering[i]]);
            article.classList.add('tag-filtered-out');
        }

        _resumeTransitions(false);
        triggerAnimation();

        if (viewMode === 'map') {
            _resetMapCamera();
            tagVis.updateIfKnown();
        } else {
            update();
        }

        if (entering.length > 0) {
            setTimeout(() => {
                if (activeTag !== '') return;
                triggerAnimation();
                _revealScattered(entering.map((i) => items[i]), 'tag-filtered-out');
                setTimeout(() => {
                    if (activeTag !== '') return;
                    _scheduleTagCloudUpdate(true);
                }, SLOW_MS + 50);
            }, 500);
        }

        setTimeout(() => {
            if (activeTag !== '') return;
            _scheduleTagCloudUpdate(true);
        }, SLOW_MS + 50);
    }, phaseDelay);

    _commitFilterChange(push);
}

let _tagCloudPassOwnedByStage = false;

function _commitFilterChange(push) {
    _setHashForCurrentState(push);
    _updateDocTitle();
    tagVis.setActiveOnly();
    if (_tagCloudPassOwnedByStage) _tagCloudPassOwnedByStage = false;
    else tagVis.updateIfKnown();
    tagVis.quietForFilterChange();
    tagVis.updateAfterTransition();
    _updateCancelButton();
}

let _deferredTagHideToken = 0;

function _clearDeferredTagHideState() {
    _cancel('tag.deferredHide', 'tag.deferredHideFinalize');
    _deferredTagHideToken++;
    for (let i = 0, len = items.length; i < len; i++) {
        const it = items[i];
        const article = it._article;
        if (!article) continue;
        article.classList.remove('tag-transition-hide');
    }
}

function _scheduleDeferredTagHide(itemIds, tag) {
    const ids = Array.isArray(itemIds) ? itemIds.filter(Boolean) : [];
    const targetTag = (tag || '').trim();
    if (!ids.length || !targetTag) return;

    _clearDeferredTagHideState();
    const token = _deferredTagHideToken;
    const startDelay = Math.max(70, Math.min(120, Math.round(SLOW_MS * 0.18)));

    const stillCurrent = () => token === _deferredTagHideToken
        && viewMode === 'map'
        && (activeTag || '').trim() === targetTag;
    const swapClass = (from, to) => {
        for (let i = 0; i < ids.length; i++) {
            const article = _articleById(ids[i]);
            if (!article) continue;
            article.classList.remove(from);
            article.classList.add(to);
        }
    };

    _after('tag.deferredHide', () => {
        if (!stillCurrent()) return;
        swapClass('tag-filtered-out', 'tag-transition-hide');

        _after('tag.deferredHideFinalize', () => {
            if (!stillCurrent()) return;
            swapClass('tag-transition-hide', 'tag-filtered-out');
            _scheduleTagCloudUpdate(true);
        }, SLOW_MS);
    }, startDelay);
}

function _parseAddress(raw = window.location.hash) {
    const a = { about: false, trails: false, view: 'map', t: '', q: '', i: '', y: '', s: '', image: false };
    let h = String(raw || '').replace(/^#/, '');
    if (h === 'about' || h.startsWith('about/')) { a.about = true; h = h.slice(6); }
    const tm = /^trails?(\/|$)/.exec(h);
    if (tm) { a.trails = true; h = h.slice(tm[0].length); }
    if (!h) return a;
    const segs = h.split('/');
    const glued = /^(map|list|grid):(.*)$/.exec(segs[0]);
    if (glued) { a.view = glued[1]; segs[0] = glued[2]; }
    for (const seg of segs) {
        if (!seg) continue;
        let v;
        try { v = decodeURIComponent(seg).trim(); } catch (e) { v = seg.trim(); }
        if (v === 'map' || v === 'list' || v === 'grid') a.view = v;
        else if (v === 'image') a.image = true;
        else if (/^[tqiys]:/.test(v)) a[v[0]] = v.slice(2);
        else if (_getTagItemById()[v]) a.i = v;
        else a.t = v;
    }
    if (a.q) a.t = '';
    if (a.i) a.y = ''; else a.image = false;
    return a;
}

function _formatAddress({ about = false, trails = false, view = 'map', t = '', q = '', i = '', y = '', s = '', image = false } = {}) {
    const segs = [];
    if (view === 'list' || view === 'grid') segs.push(view);
    if (q) segs.push('q:' + encodeURIComponent(q));
    else if (t) segs.push('t:' + encodeURIComponent(t));
    if (i) {
        segs.push('i:' + encodeURIComponent(i));
        if (image) segs.push('image');
    } else if (y) segs.push('y:' + encodeURIComponent(y));
    const body = trails ? ('trail' + (s ? '/s:' + s : '')) : segs.join('/');
    if (about) return '#about' + (body ? '/' + body : '');
    return body ? '#' + body : '';
}

function _filterParts() {
    const q = (searchQuery || '').trim();
    const t = (activeTag || '').trim();
    return (q.length >= 2) ? { q } : (t ? { t } : {});
}

function _viewAddress(view, extra) {
    return _formatAddress({ view, ..._filterParts(), ...extra });
}

function _writeAddress(parts, push) {
    const h = _formatAddress(parts) || (window.location.pathname + window.location.search);
    if (push) _pushAddress(h);
    else history.replaceState(null, '', h);
}

let _historyReserved = false;
function _reserveHistoryEntry() {
    history.pushState(null, '', window.location.href);
    _historyReserved = true;
    _after('history.reserve', () => { _historyReserved = false; }, 4000);
}
function _pushAddress(h) {
    if (_historyReserved) {
        _historyReserved = false;
        _cancel('history.reserve');
        history.replaceState(null, '', h);
        return;
    }
    history.pushState(null, '', h);
}
window.addEventListener('popstate', () => {
    _historyReserved = false;
    _cancel('history.reserve');
});

function _setPanelFilterFromAddress(a) {
    const q0 = (searchQuery || '').trim();
    const t0 = (activeTag || '').trim();
    const filter = a.q ? '' : a.t;
    if (a.q) {
        const q = a.q;
        if (t0) _clearTagFilterState();
        searchInput.value = q;
        searchQuery = q;
        searchScores = (q.length >= 2) ? computeSearchScores(q) : {};
        document.body.classList.toggle('search-has-query', !!q);
        searchBox.classList.toggle('open', q.length > 0);
        document.body.classList.toggle('search-open', q.length > 0);
    } else if (filter) {
        if (q0 || (searchInput && searchInput.value.trim())) _clearSearchState();
        activeTag = _tagExists(filter) ? filter : '';
        _syncTagToSearchBox();
        _applyTagFilterToMap();
    } else {
        if (q0 || (searchInput && searchInput.value.trim())) _clearSearchState();
        if (t0) _clearTagFilterState();
    }
    return q0 !== (searchQuery || '').trim() || t0 !== (activeTag || '').trim();
}

function _setHashForCurrentState(push = false) {
    const q = (searchQuery || '').trim();
    const t = (activeTag || '').trim();
    const filter = (q.length >= 2) ? { q } : (t ? { t } : {});
    if (viewMode === 'grid') return _writeAddress({ view: 'grid', ...filter, i: gridSelectedId }, push);
    if (viewMode === 'list') return _writeAddress({ view: 'list', ...filter, i: listSelectedId }, push);
    if (viewMode === 'search' && q.length >= 2) return _writeAddress({ q }, push);
    if (viewMode === 'monad' && selectedMonadId) return _writeAddress({ view: _parseAddress().view, ...filter, i: selectedMonadId }, push);
    _writeAddress(t ? { t } : {}, push);
}

const REVEAL_SPREAD_MS = 500;
function _revealsScatter() { return !_still() && !_prefersReducedMotion(); }

function _revealScattered(list, hideClass) {
    const n = list.length;
    if (!n) return;
    const spread = _revealsScatter() ? REVEAL_SPREAD_MS : 0;
    const now = performance.now();
    for (let i = 0; i < n; i++) {
        const item = list[i], article = getOrCreateArticle(item), img = article.querySelector('img');
        const delay = Math.round(Math.random() * spread);
        item._edgeGraceUntil = now + SLOW_MS + delay;
        if (img) {
            img.style.transition = 'none';
            if (hideClass === 'monad-stagger-hide') img.style.removeProperty('--scale');
        }
        article.style.transition = 'opacity ' + MID_MS + 'ms ease ' + delay + 'ms';
        article.classList.remove(hideClass);
        if (_stubBridgeActive && article.animate) article.animate([{ opacity: 0 }, { opacity: 0 }], { duration: _SB_STAGE_MS + 100 });
        clearTimeout(article._tagRevealTransTimer);
        article._tagRevealTransTimer = setTimeout(_endTagReveal, SLOW_MS + 30 + delay, article);
    }
    void document.body.offsetWidth;
    if (!isMobile) return;
    for (let i = 0; i < n; i++) {
        const item = list[i], img = _articleImg(item._article);
        if (img && !img.getAttribute('src')) setImgTier(img, 's');
        if (zoom > _labelStackZoom() && !_mapLabelHold && !item._mapOffscreen && !item._labelStackBuilt) _ensureLabelStack(item);
    }
}

function _endTagReveal(article) {
    if (!article || !article._tagRevealTransTimer) return;
    clearTimeout(article._tagRevealTransTimer);
    article._tagRevealTransTimer = null;
    article.style.removeProperty('transition');
    const img = _articleImg(article);
    if (img) img.style.removeProperty('transition');
}

function _settleReveals(leaves, holdMs, holdAll = false) {
    const running = items.filter((it) => it._article && it._article._tagRevealTransTimer);
    const shown = (isTouchFirst && !holdAll) ? null : running.map((it) => getComputedStyle(it._article).opacity);
    running.forEach((it, k) => {
        const article = it._article, img = _articleImg(article);
        if (leaves(it)) {
            if (shown && shown[k] !== '1' && article.animate) article.animate([{ opacity: shown[k] }, { opacity: shown[k] }], { duration: holdMs });
            _endTagReveal(article);
            return;
        }
        if (!/transform/.test(article.style.transition)) article.style.transition = 'transform var(--slowTrans) ease-in-out, ' + article.style.transition;
        if (img) img.style.removeProperty('transition');
    });
}

function _runStagedTagTransition(oldTag, newTag) {
    const isOldVisible = oldTag
        ? function(it) { return it.tags && it.tags.includes(oldTag); }
        : function() { return true; };
    const isNewVisible = newTag
        ? function(it) { return it.tags && it.tags.includes(newTag); }
        : function() { return true; };

    const leaving = [];
    const entering = [];
    for (let i = 0; i < items.length; i++) {
        const a = items[i]._article;
        const wasVis = isOldVisible(items[i]) && !(a && a.classList.contains('tag-filtered-out'));
        const willVis = isNewVisible(items[i]);
        if (wasVis && !willVis) leaving.push(i);
        else if (!wasVis && willVis) entering.push(i);
    }

    _suppressBeginInteractionOnce = true;

    const goes = new Set(leaving.map((i) => items[i]));
    _settleReveals((it) => goes.has(it), QUICK_MS + 100);

    triggerAnimation();
    for (let i = 0; i < leaving.length; i++) {
        const article = getOrCreateArticle(items[leaving[i]]);
        article.classList.remove('tag-filtered-out');
        article.classList.add('tag-transition-hide');
    }
    for (let i = 0; i < entering.length; i++) {
        const article = getOrCreateArticle(items[entering[i]]);
        article.classList.add('tag-filtered-out');
    }

    const fadeOutMs = (leaving.length > 0 && !_still()) ? (_cssMs('--quickTrans', 200) + 10) : 0;

    if (viewMode === 'map') _tagCloudPassOwnedByStage = true;

    setTimeout(() => {
        if (activeTag !== newTag) return;

        for (let i = 0; i < leaving.length; i++) {
            const article = items[leaving[i]]._article;
            if (!article) continue;
            article.classList.remove('tag-transition-hide');
            article.classList.add('tag-filtered-out');
        }

        if (newTag) {
            _breatheLayout(isNewVisible);
        } else {
            _resetBreathingLayout();
        }

        _resumeTransitions(false);
        triggerAnimation();

        if (viewMode === 'map' && newTag) {
            _fitVisibleBounds(isNewVisible, false);
            tagVis.updateIfKnown();
        } else if (viewMode === 'map') {
            _resetMapCamera();
            tagVis.updateIfKnown();
        } else {
            update();
        }

        if (entering.length > 0) {
            setTimeout(() => {
                if (activeTag !== newTag) return;
                triggerAnimation();
                _revealScattered(entering.map((i) => items[i]), 'tag-filtered-out');
                _scheduleMapLabelDeclutter();
                _scheduleImageHealthSweep();
                setTimeout(() => {
                    if (activeTag !== newTag) return;
                    _scheduleTagCloudUpdate(true);
                }, SLOW_MS + 50);
            }, 500);
        }

        setTimeout(() => {
            if (activeTag !== newTag) return;
            _scheduleTagCloudUpdate(true);
        }, SLOW_MS + 50);
    }, fadeOutMs);
}

function _toggleTagFilter(tag, push = true) {
    const t = (tag || '').trim();
    if (!t) return;

    if (searchQuery || (searchInput && searchInput.value.trim())) _clearSearchState();

    const oldTag = activeTag;

    activeTag = (activeTag === t) ? '' : t;
    const newTag = activeTag;

    if (newTag && (viewMode === 'monad' || viewMode === 'search')) {
        if (viewMode === 'monad') _tagClickFitIntent = true;
        switchToMapView(false);
        _commitFilterChange(push);
        return;
    }

    _resumeTransitions();

    _syncTagToSearchBox();

    if (viewMode === 'grid') {
        _applyTagFilterToMap();
        _gridFilterChanged(push);
        return;
    }

    if (viewMode === 'list') {
        _applyTagFilterToMap();
        _animateListFilterDeselecting();
        _commitFilterChange(push);
        return;
    }

    if (viewMode === 'monad') {
        _savedMapCamera = null;
        setupMonadClasses();
        update();
        _commitFilterChange(push);
        return;
    }

    _runStagedTagTransition(oldTag, newTag);

    _commitFilterChange(push);
}

let searchQuery = '';
let searchScores = {};
let _searchBreathingKey = '';
let _suppressSearchFitOnce = false;

function _viewTransitionActive() {
    return document.body.classList.contains('animated')
        || document.body.classList.contains('zoom-animating');
}

let _stubLastBelow = null;
let _stubReconcilePending = false;
function _stubReconcileFromViewport() {
    const below = zoom > STUB_REVEAL_ZOOM;
    if (below === _stubLastBelow) return;
    _stubLastBelow = below;
    if (below) {
        if (_viewTransitionActive()) {
            _scheduleStubReconcileAfterTransition();
            return;
        }
        if (_stubReconcilePending) return;
        _stubReconcilePending = true;
        requestAnimationFrame(() => {
            _stubReconcilePending = false;
            if (_stubLastBelow) _stubRevealVisible();
            else _stubRestoreAll();
        });
        return;
    }
    _stubRestoreAll();
}

function _scheduleStubReconcileAfterTransition() {
    _afterSettled('stub.reconcile', () => {
        if (_stubLastBelow) _stubRevealVisible();
        else _stubRestoreAll();
    }, { keep: true });
}

function _forEachStubImage(fn, includeHovered) {
    for (let i = 0, len = items.length; i < len; i++) {
        const it = items[i];
        const article = it && it._article;
        if (!article || (!includeHovered && article === _stubHoveredArticle)) continue;
        const img = _articleImg(article);
        if (!img || _imgTier(img) !== 's') continue;
        fn(it, article, img);
    }
}

function _stubRevealVisible() {
    if (viewMode === 'list' || viewMode === 'grid') return;
    _forEachStubImage((it, article, img) => {
        if (it._mapOffscreen || _hasRealSrc(img)) return;
        _setSmallSrc(img, it.id, { forceReal: true });
    }, true);
}

function _stubMapBehindPanel() {
    if (!isMobile) return;
    _after('panel.stubMap', function () {
        if (viewMode !== 'list' && viewMode !== 'grid') return;
        _stubRestoreAll();
    }, 400);
}

function _stubRestoreAll() {
    const _selId = selectedMonadId
        || (viewMode === 'list' ? listSelectedId : viewMode === 'grid' ? gridSelectedId : null);
    _forEachStubImage((it, article, img) => {
        if ((_selId && it.id === _selId) || _hasStubSrc(img)) return;
        _setSmallSrc(img, it.id);
    });
}

function _scheduleMonadStubReconcile() {
    _afterSettled('stub.monadReconcile', () => { if (viewMode === 'monad') update(); }, { keep: true });
}

function _stubReconcileMonad() {
    if (_viewTransitionActive()) { _scheduleMonadStubReconcile(); return; }

    _forEachStubImage((it, article, img) => {
        const cls = article.classList;
        if (cls.contains('monad-center')) return;
        if (cls.contains('monad-low') || cls.contains('monad-zero')) return;
        if (!_hasRealSrc(img)) _setSmallSrc(img, it.id, { forceReal: true });
    });
}

function _stubHoverReveal(id) {
    const article = _articleById(id);
    if (!article) return;
    _stubHoveredArticle = article;
    const img = _articleImg(article);
    if (!img) return;
    const tier = _imgTier(img);
    if (tier !== 's') return;
    if (_hasRealSrc(img)) return;
    _setSmallSrc(img, id, { forceReal: true });
}
function _stubHoverRelease(id) {
    const article = _articleById(id);
    if (_stubHoveredArticle && _stubHoveredArticle.id === ('i_' + id)) {
        _stubHoveredArticle = null;
    }
    if (!article) return;
    const img = _articleImg(article);
    if (!img) return;
    const tier = _imgTier(img);
    if (tier !== 's') return;
    if (_hasStubSrc(img)) return;

    if (viewMode !== 'monad' && !_stubLastBelow) {
        _setSmallSrc(img, id);
    }
}

const originalTitle = document.title;
const titleBase = originalTitle.split(':')[0].trim();

function _promoteLayers() {
    _cancel('render.layerDemote', 'render.layerDemoteFrame');
    if (isTouchFirst) return;
    for (let i = 0, len = items.length; i < len; i++) {
        const a = items[i]._article;
        if (a) a.classList.add('lyr');
    }
}
function _scheduleLayerDemotion() {
    _cancel('render.layerDemote');
    _after('render.layerDemote', function() {
        if (document.body.classList.contains('animated')) return;
        const promoted = [];
        if (Array.isArray(items)) {
            for (let i = 0, len = items.length; i < len; i++) {
                const a = items[i]._article;
                if (a && a.classList.contains('lyr')) promoted.push(a);
            }
        }
        let di = 0;
        const CHUNK = 40;
        const demoteChunk = function() {
            if (document.body.classList.contains('animated')) return;
            const end = Math.min(di + CHUNK, promoted.length);
            for (; di < end; di++) promoted[di].classList.remove('lyr');
            if (di < promoted.length) _onFrame('render.layerDemoteFrame', demoteChunk);
        };
        demoteChunk();
    }, 400);
}

const IMG_OWN_CAP = 64;
document.documentElement.classList.toggle('img-budget', isTouchFirst);
const _IMG_OWN_HIDDEN = ['tag-filtered-out', 'tag-transition-hide', 'monad-stagger-hide', 'monad-low', 'monad-zero', 'search-hidden'];

function _markOwnImages() {
    if (!isTouchFirst || !Array.isArray(items)) return;
    const vw = window.innerWidth || 0, vh = window.innerHeight || 0;
    const fresh = [];
    let held = 0;
    for (let i = 0, len = items.length; i < len; i++) {
        const a = items[i]._article;
        if (!a) continue;
        const cls = a.classList;
        if (cls.contains('img-own')) { held++; continue; }
        if (!(a._tx > -80 && a._tx < vw + 80 && a._ty > 0 && a._ty < vh + 160)) continue;
        if (_IMG_OWN_HIDDEN.some((c) => cls.contains(c))) continue;
        fresh.push(a);
    }
    if (held + fresh.length <= IMG_OWN_CAP) for (let i = 0; i < fresh.length; i++) fresh[i].classList.add('img-own');
    if (!held && !fresh.length) return;
    _after('render.imgOwn', () => _afterSettled('render.imgOwn', () => {
        for (let i = 0, len = items.length; i < len; i++) if (items[i]._article) items[i]._article.classList.remove('img-own');
    }), SLOW_MS + TRANS_TAIL_MS);
}

const TRANS_TAIL_MS = 60;
let _transitionEndsAt = 0;

function _transitionRemainingMs(extra = 0) {
    const end = _pending('render.transitionAnchor')
        ? (performance.now() + SLOW_MS)
        : _transitionEndsAt;
    return Math.max(0, end - performance.now()) + extra;
}

function _armTransitionClock() {
    _cancel('render.animatedClass', 'render.transitionAnchor');
    const commit = function() {
        _transitionEndsAt = performance.now() + SLOW_MS;
        _after('render.animatedClass', function() {
            document.body.classList.remove('animated', 'stagger-reveal');
            _scheduleLayerDemotion();
        }, SLOW_MS + TRANS_TAIL_MS);
    };
    if (document.hidden) commit();
    else _onFrame('render.transitionAnchor', commit);
}

function triggerAnimation() {
    _suppressHoverForTransition();
    _promoteLayers();
    _markOwnImages();
    document.body.classList.remove('stagger-reveal');
    document.body.classList.add('animated');
    _netMarkInteraction(SLOW_MS + 180);
    if (viewMode === 'monad' && !isMobile) _netRequestDraw(SLOW_MS + 120);
    _armTransitionClock();
}

function _yieldToBrowser() {
    return new Promise(resolve => {
        if (document.hidden) {
            setTimeout(resolve, 0);
        } else {
            requestAnimationFrame(() => resolve());
        }
    });
}

let _knownTagSet = null;
let _knownTagSetN = 0;

function _tagExists(tag) {
    if (!tag) return false;
    if (!_knownTagSet || _knownTagSetN !== items.length) {
        _knownTagSet = new Set();
        for (let i = 0, len = items.length; i < len; i++) {
            const it = items[i];
            if (!it || !it.tags) continue;
            for (let j = 0; j < it.tags.length; j++) {
                const t = it.tags[j];
                if (t) _knownTagSet.add(t);
            }
        }
        _knownTagSetN = items.length;
    }
    return _knownTagSet.has(tag);
}

function _resolveTagName(input) {
    const t = (input || '').trim();
    if (!t) return null;
    if (_tagExists(t)) return t;
    const lc = t.toLowerCase();
    if (_knownTagSet) {
        for (const k of _knownTagSet) {
            if (k.toLowerCase() === lc) return k;
        }
    }
    return null;
}

const _IMAGE_SUFFIX = '/image';
let _imageHashBase = null;
let _imageHashPushed = false;
let _shownBase = null;
let _lbFromAddress = false;

function _selectedImageForLightbox() {
    if (viewMode === 'monad') {
        const a = _centerArticle();
        return a ? a.querySelector('img') : null;
    }
    if (viewMode === 'list' && listSelectedId) {
        const el = _getListItemEl(listSelectedId);
        return el ? el.querySelector('img.list-thumb') : null;
    }
    if (viewMode === 'grid' && gridSelectedId) {
        const card = _gridCardById[gridSelectedId];
        return card ? card.querySelector('img.grid-thumb') : null;
    }
    return null;
}

function _openLightboxForAddress(wait) {
    const run = () => {
        if (lightboxOpen) return;
        if (!_parseAddress().image) return;
        const img = _selectedImageForLightbox();
        const id = img && ((img.dataset && img.dataset.id) || _inferImgId(img));
        const item = id && _getTagItemById()[id];
        if (!img || !item || item._isPlaceholderImg) {
            history.replaceState(null, '', window.location.hash.slice(0, -_IMAGE_SUFFIX.length));
            _imageHashBase = null;
            return;
        }
        _lbFromAddress = true;
        try { openLightboxUnified(img, id); } finally { _lbFromAddress = false; }
    };
    if (!wait) { run(); return; }
    _after('lightbox.fromHash', () => _afterSettled('lightbox.fromHash', run), 800);
}

function _pushImageAddress(srcImg) {
    if (_lbFromAddress) return;
    const cur = _parseAddress();
    if (cur.image) return;
    const id = ((srcImg && srcImg.dataset && srcImg.dataset.id) || _inferImgId(srcImg) || '').trim();
    if (!id) return;
    const named = cur.i === id;
    const rawBase = named ? window.location.hash : _viewAddress(_isPanelView() ? viewMode : 'map', { i: id });
    history.pushState(null, '', rawBase + _IMAGE_SUFFIX);
    _imageHashBase = _shownBase = _formatAddress(_parseAddress(rawBase));
    _imageHashPushed = true;
}

function _dropImageAddress(userClose) {
    if (_imageHashBase === null) return;
    const pushed = _imageHashPushed;
    _imageHashPushed = false;
    if (!_parseAddress().image) { _imageHashBase = null; return; }
    if (userClose && pushed) {
        history.back();
        return;
    }
    history.replaceState(null, '', window.location.hash.slice(0, -_IMAGE_SUFFIX.length));
    _imageHashBase = null;
}

function _bridgeForHashView(a) {
    if (isMobile || a.about) return null;
    const from = _currentViewSeg();
    if (a.view === from) return null;
    if (a.view === 'grid' || from === 'grid') return _gridRectSwitch;
    const cur = (from === 'list') ? listSelectedId : selectedMonadId;
    if (cur && cur === a.i) return (doSwitch) => _modeBridgeSelected(cur, doSwitch);
    return _stubRectSwitch;
}
let _hashBridgeInner = false;

function handleHashChange(isInitialLoad) {
    _cancel('map.hashChangeZoom');
    const _addr = _parseAddress();
    if (_addr.q && !_addr.i && typeof _searchKeyMatch === 'function') {
        const keyId = _searchKeyMatch(_addr.q, true);
        if (keyId) { _addr.i = keyId; _addr.q = ''; }
    }
    if (items && items.length) {
        if (_addr.t && !_tagExists(_addr.t)) _addr.t = '';
        if (_addr.i && !_getTagItemById()[_addr.i]) { _addr.i = ''; _addr.image = false; }
    }
    const _canon = _formatAddress(_addr);
    if (items && items.length && (window.location.hash || '') !== _canon) {
        history.replaceState(null, '', _canon || (window.location.pathname + window.location.search));
    }

    if (typeof _trailRoute === 'function' && _trailRoute(_addr, isInitialLoad)) return;

    const wantsImage = _addr.image;
    const base = _formatAddress({ ..._addr, image: false });
    if (!_hashBridgeInner) {
        if (!wantsImage && _imageHashBase !== null && base === _imageHashBase) {
            _imageHashBase = null;
            _imageHashPushed = false;
            if (lightboxOpen) closeLightbox();
            _shownBase = base;
            return;
        }
        if (wantsImage && !isInitialLoad && base === _shownBase) {
            _imageHashBase = base;
            if (!lightboxOpen) _openLightboxForAddress(false);
            return;
        }
    }
    if (_imageHashBase !== null) {
        _imageHashBase = null;
        _imageHashPushed = false;
    }
    if (lightboxOpen) closeLightbox(true);
    if (wantsImage) {
        const full = window.location.hash;
        history.replaceState(null, '', full.slice(0, -_IMAGE_SUFFIX.length));
        handleHashChange(isInitialLoad);
        history.replaceState(null, '', full);
        _imageHashBase = _shownBase = base;
        _openLightboxForAddress(true);
        return;
    }
    _shownBase = base;

    if (!isInitialLoad && !_hashBridgeInner) {
        const bridge = _bridgeForHashView(_addr);
        if (bridge) {
            bridge(() => {
                _hashBridgeInner = true;
                try { handleHashChange(false); } finally { _hashBridgeInner = false; }
            });
            return;
        }
    }

    if (_addr.about) {
        const _target = _formatAddress({ ..._addr, about: false });
        if (_target) {
            if (window.location.hash !== _target) {
                history.replaceState(null, '', _target);
                handleHashChange(isInitialLoad);
                history.replaceState(null, '', _canon);
            }
        }
        openInfo(false);
        update();
        return;
    } else if (infoIsOpen()) {
        closeInfo(false);
    }

    const __clearAll = () => {
        _clearSearchState();
        _clearTagFilterState();
        listSelectedId = null;
    };

    if (_addr.view === 'map' && !_addr.t && !_addr.q && !_addr.i) {
        if (viewMode === 'map' && activeTag) {
            _clearTagFilterKeepView(false);
        } else {
            if (_savedMapCamera && ((_savedMapCamera.activeTag || '') || (_savedMapCamera.searchQuery || ''))) _savedMapCamera = null;
            __clearAll();
            if (viewMode === 'list') {
                document.body.classList.remove('list-view');
                switchToMapView(false);
            } else if (viewMode === 'monad' || viewMode === 'search' || viewMode === 'grid') {
                switchToMapView(false);
            } else if (viewMode === 'map') {
                triggerAnimation();
                _resetMapCamera();
            }
        }
        _updateDocTitle();
        _scheduleTagCloudUpdate(true);
        return;
    }

    if (items.length === 0) return;

    if (_addr.view === 'grid') {
        const sel = _addr.i;

        if (isMobile && viewMode === 'monad' && sel && _getTagItemById()[sel]) {
            if (sel !== selectedMonadId) _enterMobileItemDetail(sel, !isInitialLoad);
            _updateCancelButton();
            _scheduleTagCloudUpdate(true);
            return;
        }

        if (viewMode !== 'grid') switchToGridView(false, true, false);
        const anim = !isInitialLoad;
        const hadSel = gridSelectedId;
        const filterChanged = _setPanelFilterFromAddress(_addr);
        listSelectedId = null;
        const selItem = sel ? _getTagItemById()[sel] : null;
        const selOk = !!(selItem && _listItemPassesFilters(selItem));
        const want = selOk ? sel : null;

        if (isMobile && want) {
            _gridSetSelected(want);
            renderGrid(false);
            _enterMobileItemDetail(want, !isInitialLoad);
            _updateCancelButton();
            _scheduleTagCloudUpdate(true);
            return;
        }

        if (filterChanged) {
            const resized = (anim && !isMobile) ? _gridCaptureResized([hadSel, want]) : [];
            _gridSetSelected(want);
            renderGrid(anim, resized);
            if (want) { _gridScrollToCard(want); _gridHoldCardInView(want); }
            else _gridScrollToTop();
        } else if (want !== gridSelectedId) {
            _gridSelect(want, { animate: anim, scroll: want ? 'center' : false, updateHash: false });
            if (want) _gridHoldCardInView(want);
        } else if (want) {
            _gridScrollToCard(want);
            _gridHoldCardInView(want);
        }
        if ((sel && !selOk) || (_addr.t && !activeTag)) _setHashForCurrentState(false);
        _updateDocTitle();
        _updateCancelButton();
        _scheduleTagCloudUpdate(true);
        return;
    }

    if (_addr.view === 'list') {
        const sel = _addr.i, year = _addr.y;

        if (isMobile && viewMode === 'monad' && sel && _getTagItemById()[sel]) {
            if (sel !== selectedMonadId) {
                listSelectedId = sel;
                _enterMobileItemDetail(sel, !isInitialLoad);
            }
            _updateCancelButton();
            _scheduleTagCloudUpdate(true);
            return;
        }

        const cameFromOtherMode = (viewMode !== 'list');

        if (cameFromOtherMode) {
            switchToListView(false, true, false);
        } else {
            document.body.classList.add('list-view');
            _syncViewSwitcher();
        }

        const filterChanged = _setPanelFilterFromAddress(_addr);
        const selItem = sel ? items.find(i => i.id === sel) : null;
        const selOk = !!(selItem && _listItemPassesFilters(selItem));

        if (!selOk) {
            listSelectedId = null;
            renderList();
            if (year) {
                const first = isInitialLoad || cameFromOtherMode;
                requestAnimationFrame(() => requestAnimationFrame(() => _scrollListToYear(year, !first, first)));
            } else if (!_addr.t && !_addr.q) {
                _scrollListToTop(isInitialLoad ? 0 : 330);
            } else if (_addr.q) {
                const _s = document.body.classList.contains('list-view') ? window : listView;
                if (_s) _s.scrollTo({ top: 0, behavior: SCROLL_BEHAVIOR });
            }
            if ((sel && !selOk) || (_addr.t && !activeTag)) _setHashForCurrentState(false);
            _updateDocTitle();
            _scheduleTagCloudUpdate(true);
            return;
        }

        if (filterChanged) renderList();
        if (isMobile) {
            listSelectedId = sel;
            _enterMobileItemDetail(sel, !isInitialLoad);
            _updateCancelButton();
            _scheduleTagCloudUpdate(true);
            return;
        }
        if (listSelectedId !== sel) {
            const animateNav = !isInitialLoad && !cameFromOtherMode;
            requestAnimationFrame(() => {
                setListSelection(sel, true, animateNav, false, false, animateNav ? 'center' : 'auto');
                if (isInitialLoad || cameFromOtherMode) {
                    requestAnimationFrame(() => requestAnimationFrame(() => _pinInitialListSelection(sel, 1200)));
                }
            });
        } else {
            const el = _getListItemEl(sel);
            if (el) _scrollListEl(el, 'ensure-top10');
            _updateDocTitle();
        }
        _updateCancelButton();
        _scheduleTagCloudUpdate(true);
        return;
    }

    if (_addr.q && !_addr.i) {
        const q = _addr.q;
        const hidden = _hiddenOnMap();
        _clearTagFilterState();
        listSelectedId = null;

        searchInput.value = q;
        document.body.classList.toggle('search-has-query', !!q);
        searchBox.classList.add('open');
        document.body.classList.add('search-open');

        if (viewMode === 'list') document.body.classList.remove('list-view');

        if (q.length >= 2) {
            if (viewMode !== 'search' || searchQuery !== q) {
                let _cam = null;
                if (viewMode === 'monad' && _savedMapCamera
                    && _savedMapCamera.viewMode === 'search'
                    && (_savedMapCamera.searchQuery || '') === q) {
                    _cam = _takeSavedCamera();
                }
                switchToSearchView(q, false, _cam, hidden);
            }
        } else if (viewMode !== 'map') switchToMapView(false);

        _scheduleTagCloudUpdate(true);
        return;
    }

    if (_addr.i) {
        const sel = _addr.i;
        const filterChanged = _setPanelFilterFromAddress(_addr);
        listSelectedId = null;
        if (viewMode === 'list') document.body.classList.remove('list-view');
        if (viewMode === 'monad' && selectedMonadId === sel) {
            if (filterChanged) {
                _savedMapCamera = null;
                setupMonadClasses();
                update();
            }
        } else {
            switchToMonadView(sel, false, !isInitialLoad);
            if (isInitialLoad) {
                update();
                requestAnimationFrame(() => requestAnimationFrame(() =>
                    _monadReconcileLayout(sel)));
            }
        }
        _scheduleTagCloudUpdate(true);
        _updateCancelButton();
        _updateDocTitle();
        return;
    }

    const tag = _addr.t;
    _clearSearchState();
    const oldTag = activeTag;
    activeTag = tag;
    _syncTagToSearchBox();

    document.body.classList.remove('notransition');
    _cancel('render.notransitionClass');
    isInteracting = false;

    if (viewMode === 'list') {
        document.body.classList.remove('list-view');
        switchToMapView(false);
    } else if (viewMode === 'search' || viewMode === 'monad' || viewMode === 'grid') {
        switchToMapView(false);
    } else {
        _runStagedTagTransition(oldTag, activeTag);

        _scheduleTagCloudUpdate(true);
        _updateCancelButton();
        _updateDocTitle();
        return;
    }

    if (viewMode === 'map' && activeTag) {
        const __t = activeTag;
        _fitVisibleBounds(function(it) { return it.tags && it.tags.includes(__t); }, !isInitialLoad);
    } else if (viewMode === 'map') {
        update();
    }

    _updateDocTitle();
    _scheduleTagCloudUpdate(true);
}

const porterStem = (() => {
    const step2list = {
        ational: 'ate', tional: 'tion', enci: 'ence', anci: 'ance',
        izer: 'ize', bli: 'ble', alli: 'al', entli: 'ent', eli: 'e',
        ousli: 'ous', ization: 'ize', ation: 'ate', ator: 'ate',
        alism: 'al', iveness: 'ive', fulness: 'ful', ousness: 'ous',
        aliti: 'al', iviti: 'ive', biliti: 'ble', logi: 'log'
    };
    const step3list = {
        icate: 'ic', ative: '', alize: 'al', iciti: 'ic',
        ical: 'ic', ful: '', ness: ''
    };
    const c  = '[^aeiou]';
    const v  = '[aeiouy]';
    const C  = c + '[^aeiouy]*';
    const V  = v + '[aeiou]*';
    const mgr0 = new RegExp('^(' + C + ')?' + V + C);
    const meq1 = new RegExp('^(' + C + ')?' + V + C + '(' + V + ')?$');
    const mgr1 = new RegExp('^(' + C + ')?' + V + C + V + C);
    const s_v  = new RegExp('^(' + C + ')?' + v);

    return function stem(w) {
        if (w.length < 3) return w;

        let stem, suffix, re, re2, re3, re4;
        const firstch = w.charAt(0);
        if (firstch === 'y') w = firstch.toUpperCase() + w.slice(1);

        re = /^(.+?)(ss|i)es$/;
        re2 = /^(.+?)([^s])s$/;
        if (re.test(w)) w = w.replace(re, '$1$2');
        else if (re2.test(w)) w = w.replace(re2, '$1$2');

        re = /^(.+?)eed$/;
        re2 = /^(.+?)(ed|ing)$/;
        if (re.test(w)) {
            const fp = re.exec(w);
            if (mgr0.test(fp[1])) w = w.slice(0, -1);
        } else if (re2.test(w)) {
            const fp = re2.exec(w);
            stem = fp[1];
            if (s_v.test(stem)) {
                w = stem;
                re2 = /(at|bl|iz)$/;
                re3 = /([^aeiouylsz])\1$/;
                re4 = new RegExp('^' + C + v + '[^aeiouwxy]$');
                if (re2.test(w)) w += 'e';
                else if (re3.test(w)) w = w.slice(0, -1);
                else if (re4.test(w)) w += 'e';
            }
        }

        re = /^(.+?)y$/;
        if (re.test(w)) {
            const fp = re.exec(w);
            stem = fp[1];
            if (s_v.test(stem)) w = stem + 'i';
        }

        re = /^(.+?)(ational|tional|enci|anci|izer|bli|alli|entli|eli|ousli|ization|ation|ator|alism|iveness|fulness|ousness|aliti|iviti|biliti|logi)$/;
        if (re.test(w)) {
            const fp = re.exec(w);
            stem = fp[1]; suffix = fp[2];
            if (mgr0.test(stem)) w = stem + step2list[suffix];
        }

        re = /^(.+?)(icate|ative|alize|iciti|ical|ful|ness)$/;
        if (re.test(w)) {
            const fp = re.exec(w);
            stem = fp[1]; suffix = fp[2];
            if (mgr0.test(stem)) w = stem + step3list[suffix];
        }

        re = /^(.+?)(al|ance|ence|er|ic|able|ible|ant|ement|ment|ent|ou|ism|ate|iti|ous|ive|ize)$/;
        re2 = /^(.+?)(s|t)(ion)$/;
        if (re.test(w)) {
            const fp = re.exec(w);
            stem = fp[1];
            if (mgr1.test(stem)) w = stem;
        } else if (re2.test(w)) {
            const fp = re2.exec(w);
            stem = fp[1] + fp[2];
            if (mgr1.test(stem)) w = stem;
        }

        re = /^(.+?)e$/;
        if (re.test(w)) {
            const fp = re.exec(w);
            stem = fp[1];
            re2 = new RegExp('^' + C + v + '[^aeiouwxy]$');
            if (mgr1.test(stem) || (meq1.test(stem) && !re2.test(stem))) w = stem;
        }
        re = /ll$/;
        if (re.test(w) && mgr1.test(w)) w = w.slice(0, -1);

        if (firstch === 'y') w = firstch.toLowerCase() + w.slice(1);
        return w;
    };
})();

const _FOLD_LETTERS = { 'ß': 'ss', 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i' };
function foldText(text) {
    const s = String(text || '').toLowerCase();
    if (!/[^\x00-\x7f]/.test(s)) return s;
    return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[ßøæœłđðþı]/g, (c) => _FOLD_LETTERS[c]);
}

function tokenize(text) {
    return foldText(text).match(/[a-z0-9]+/g) || [];
}

function stemTokens(tokens) {
    return tokens.map(porterStem);
}

function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseSearchTerms(query) {
    const terms = [];
    const re = /(["'])(.*?)\1|[^\s]+/g;
    let match;

    while ((match = re.exec(query)) !== null) {
        if (match[2] !== undefined) {
            const phrase = foldText(match[2].trim());
            if (phrase) terms.push({ type: 'phrase', value: phrase });
        } else {
            const token = match[0].trim();
            if (!token) continue;
            for (const part of tokenize(token)) {
                if (!part) continue;
                terms.push({ type: 'token', value: part, stem: porterStem(part) });
            }
        }
    }

    return terms;
}

function computeSearchScores(query) {
    const scores = {};

    if (!query) {
        for (const item of items) scores[item.id] = 0;
        return scores;
    }

    const terms = parseSearchTerms(query);
    if (!terms.length) {
        for (const item of items) scores[item.id] = 0;
        return scores;
    }

    for (const item of items) {
        const rawFields = [
            item.id,
            item.title,
            item.authors,
            item.source,
            item.tags.join(' '),
            item.text,
            (item.url || '').replace(/\/\/www\./g, '//')
        ];
        const haystack = foldText(rawFields.join(' '));
        const stemHaystack = item.stems || '';

        let matchesAllTerms = true;

        for (const term of terms) {
            let found = false;

            if (term.type === 'phrase') {
                found = haystack.indexOf(term.value) !== -1;
            } else {
                const rawRe = new RegExp('(?<![a-z0-9])' + escapeRegex(term.value) + '(?![a-z0-9])', '');
                const stemRe = new RegExp('(?<![a-z0-9])' + escapeRegex(term.stem) + '(?![a-z0-9])', '');
                const prefixRe = new RegExp('(?<![a-z0-9])' + escapeRegex(term.value), '');
                const stemPrefixRe = new RegExp('(?<![a-z0-9])' + escapeRegex(term.stem), '');
                found = rawRe.test(haystack) || stemRe.test(stemHaystack)
                    || prefixRe.test(haystack) || stemPrefixRe.test(stemHaystack);
            }

            if (!found) {
                matchesAllTerms = false;
                break;
            }
        }

        scores[item.id] = matchesAllTerms ? 1 : 0;
    }

    return scores;
}

const TITLE_SEPARATORS = [
    { sep: ': ', include: false },
    { sep: ' - ', include: false },
    { sep: '? ', include: true },
    { sep: '! ', include: true },
];

function splitTitle(full) {
    const line = String(full || '').trim();
    for (const { sep, include } of TITLE_SEPARATORS) {
        const idx = line.indexOf(sep);
        if (idx === -1) continue;
        return {
            shorttitle: line.slice(0, idx + (include ? 1 : 0)),
            subtitle: line.slice(idx + sep.length),
        };
    }
    return { shorttitle: line, subtitle: '' };
}

function hydrate(data) {
    const raw = Array.isArray(data)
        ? data
        : (data && Array.isArray(data.items) ? data.items : []);

    const items = raw
        .filter(src => src && typeof src === 'object' && src.id && src.id !== 'cite-key')
        .map((src, index) => {
            const full = src.title || '';
            const { shorttitle, subtitle } = splitTitle(full);
            const item = {
                id: String(src.id),
                url: (typeof src.url === 'string') ? src.url : '',
                title: full,
                shorttitle,
                subtitle,
                authors: src.authors || '',
                source: src.source || '',
                date: src.date ? String(src.date) : '',
                added: src.added ? String(src.added) : '',
                text: src.text || '',
                tags: Array.isArray(src.tags) ? src.tags.slice() : [],
                links: [],
                image: (src.image && typeof src.image === 'object') ? src.image : null,
                mastodon: (src.mastodon && src.mastodon.url) ? src.mastodon : null,
                umap_x: +src.umap_x,
                umap_y: +src.umap_y,
                _relatedKeys: Array.isArray(src.links) ? src.links.slice() : [],
                similar: Array.isArray(src.similar) ? src.similar.slice() : [],
                _parseIndex: index
            };
            item.tags.sort((a, b) => a.localeCompare(b));
            item.textLines = item.text.split('\n');
            return item;
        });

    const itemById = Object.create(null);
    for (const it of items) {
        if (it && it.id) itemById[it.id] = it;
    }
    for (const item of items) {
        for (const key of item._relatedKeys) {
            if (itemById[key] && !item.links.includes(key)) {
                item.links.push(key);
            }
            if (itemById[key] && !itemById[key].links.includes(item.id)) {
                itemById[key].links.push(item.id);
            }
        }
        delete item._relatedKeys;
    }

    _netInvalidateLinkCache();

    for (const item of items) {
        const fields = [item.title, item.authors, item.tags.join(' '), item.source, item.text];
        item.stems = stemTokens(tokenize(fields.join(' '))).join(' ');
    }

    return items;
}

function _monadYearNum(item) {
    if (!item || !item.date) return NaN;
    const y = parseInt(String(item.date).slice(0, 4), 10);
    return Number.isFinite(y) ? y : NaN;
}

function _compareItemsByYearAndSource(a, b) {
    const ay = _monadYearNum(a);
    const by = _monadYearNum(b);

    if (Number.isFinite(ay) && Number.isFinite(by) && ay !== by) {
        return by - ay;
    }
    if (Number.isFinite(ay) !== Number.isFinite(by)) {
        return Number.isFinite(by) - Number.isFinite(ay);
    }

    const aa = (a && a.added) || '';
    const ba = (b && b.added) || '';
    if (aa !== ba) {
        if (!aa || !ba) return aa ? -1 : 1;
        return ba < aa ? -1 : 1;
    }

    const ai = Number.isFinite(a && a._parseIndex) ? a._parseIndex : 0;
    const bi = Number.isFinite(b && b._parseIndex) ? b._parseIndex : 0;
    if (ai !== bi) return ai - bi;

    return (a.id || '').localeCompare(b.id || '');
}

const imageMeta = {};

const IMG_TIER_MAX = { s: 128 };

function _imgUrl(id) {
    return `images/${id}.webp`;
}

function _inferImgId(img) {
    if (!img) return '';
    if (img.dataset && img.dataset.id) return img.dataset.id;
    const src = (img.currentSrc || img.src || '');
    const m = src.match(/\/([^\/\?#]+)\.webp(?:[\?#].*)?$/);
    return m ? m[1] : '';
}

function _dimsForMax(nw, nh, maxSide) {
    nw = Math.max(1, nw || 1);
    nh = Math.max(1, nh || 1);
    if (nw >= nh) {
        return { w: maxSide, h: Math.max(1, Math.round(maxSide * (nh / nw))) };
    }
    return { w: Math.max(1, Math.round(maxSide * (nw / nh))), h: maxSide };
}

function _setImageMeta(id, w, h) {
    const s = _dimsForMax(w, h, IMG_TIER_MAX.s);
    imageMeta[id] = { nw: w, nh: h, sw: s.w, sh: s.h, lw: w, lh: h };
    return imageMeta[id];
}

const __imgPreload = new Map();
function _preloadImage(url) {
    if (!url) return Promise.resolve();
    if (__imgPreload.has(url)) return __imgPreload.get(url);
    const p = new Promise((resolve, reject) => {
        const im = new Image();
        im.decoding = 'async';
        im.onload = () => resolve(true);
        im.onerror = () => reject(new Error('preload failed'));
        im.src = url;
        if (im.decode) {
            im.decode().then(() => resolve(true)).catch(() => {});
        }
    });
    __imgPreload.set(url, p);
    p.catch(() => { if (__imgPreload.get(url) === p) __imgPreload.delete(url); });

    if (isMobile && __imgPreload.size > 35) {
        while (__imgPreload.size > 30) {
            const k = __imgPreload.keys().next().value;
            if (!k) break;
            __imgPreload.delete(k);
        }
    }
    return p;
}
function _hasNoImage(id) {
    if (!id) return false;
    return !_imgBundle[id];
}

function _preloadTier(id, tier) {
    if (_hasNoImage(id)) return Promise.resolve();
    return _preloadImage(_imgUrl(id));
}

function _applyImgIntrinsic(img, id, tier) {
    if (!img) return;
    id = id || _inferImgId(img);
    if (!id) return;

    const meta = imageMeta[id];
    if (!meta) return;
    const w = (tier === 'l') ? meta.lw : meta.sw;
    const h = (tier === 'l') ? meta.lh : meta.sh;

    if (w && h) {
        img.style.aspectRatio = `${w} / ${h}`;
        img.setAttribute('width', w);
        img.setAttribute('height', h);
        if (img.dataset) { img.dataset.nw = String(w); img.dataset.nh = String(h); }
    }
}

function _tierRank(t) { return (t === 'l') ? 1 : 0; }
function _isSrcTier(img, tier) {
    if (!img) return false;
    const src = (img.currentSrc || img.getAttribute('src') || img.src) || '';
    if (!src) return false;
    return src.indexOf('data:') !== 0;
}
function _setImgSrc(img, url) {
    try {
        if (img.getAttribute('src') === url && !img.getAttribute('srcset')) return;
    } catch (e) {  }
    try {
        img.removeAttribute('srcset');
        img.removeAttribute('sizes');
    } catch (e) {  }
    img.src = url;
}

function _smallSrcFor(id) {
    const b = _imgBundle[id];
    return (b && b.src) ? b.src : _STUB_SRC;
}

function _resolveSmallSrc(id, opts) {
    const forceReal = !!(opts && opts.forceReal);
    const b = _imgBundle[id];
    if (!b || !forceReal || !b.src) return _STUB_SRC;
    return b.src;
}

function _setSmallSrc(img, id, opts) {
    if (img && img.classList && img.classList.contains('list-thumb')) {
        _setImgSrc(img, _smallSrcFor(id));
        return;
    }
    const url = _resolveSmallSrc(id, opts);
    const isStub = url === _STUB_SRC;
    try {
        const b = _imgBundle[id];
        if (isStub && opts && opts.forceReal && b && !b.src) img.dataset._awaitSmall = '1';
        else delete img.dataset._awaitSmall;
    } catch (e) {  }
    try {
        if (isStub) delete img.dataset._wantReal;
        else img.dataset._wantReal = '1';
    } catch (e) {  }
    const token = (img._smallSrcToken || 0) + 1;
    img._smallSrcToken = token;
    const applyClass = () => {
        if (!isStub) return;
        const a = img.closest && img.closest('article');
        if (a && !a.classList.contains('loaded')) a.classList.add('loaded');
    };
    const present = () => {
        if (!img.isConnected || img._smallSrcToken !== token) return;
        if (isStub) img.style.backgroundColor = _stubFillForId(id);
        try { img.decoding = 'sync'; } catch (e) {  }
        _setImgSrc(img, url);
        const restoreDecoding = () => { try { img.decoding = 'auto'; } catch (e) {  } };
        try {
            if (img.decode) img.decode().then(restoreDecoding, restoreDecoding);
            else requestAnimationFrame(restoreDecoding);
        } catch (e) { restoreDecoding(); }
        if (img.isConnected) applyClass();
        requestAnimationFrame(applyClass);
    };
    if (!isStub) {
        if (url.indexOf('data:') === 0) { present(); return; }
        try {
            _preloadImage(url).then(present).catch(present);
        } catch (e) {
            present();
        }
        return;
    }
    present();
}

function setImgTier(img, tier) {
    if (!img) return;
    const id = _inferImgId(img);
    if (!id) return;

    if (tier === 'l' && isMobile && !(viewMode === 'monad' && img.closest('article.monad-center'))) tier = 's';

    if (tier !== 's' && _hasNoImage(id)) tier = 's';

    const _hiddenArticle = (tier === 's' && isMobile && !img.classList.contains('list-thumb')) ? img.closest('article') : null;
    if (_hiddenArticle && _isSuppressedHidden(_hiddenArticle)) {
        if (img.dataset) img.dataset.tier = 's';
        img.loading = 'lazy';
        img.fetchPriority = 'low';
        if (img.getAttribute('src')) {
            try {
                img.removeAttribute('srcset');
                img.removeAttribute('sizes');
                img.removeAttribute('src');
            } catch (e) {  }
        }
        return;
    }

    const prev = (img.dataset && img.dataset.tier) ? img.dataset.tier : '';
    if (img.dataset) img.dataset.tier = tier;

    if (prev === tier) {
        if (tier === 's') {
            _applyImgIntrinsic(img, id, 's');
            const curSrc = img.currentSrc || img.getAttribute('src') || '';
            if (!curSrc) {
                _setSmallSrc(img, id);
            }
            return;
        } else {
            _applyImgIntrinsic(img, id, tier);
        }
        if (img._tierPendingTier === tier) return;
        if (_isSrcTier(img, tier)) return;
    }

    img._tierToken = (img._tierToken || 0) + 1;
    const token = img._tierToken;
    img._tierPendingTier = '';

    if (tier === 's') {
        img.loading = 'lazy';
        img.fetchPriority = 'low';
    } else {
        img.loading = 'eager';
        img.fetchPriority = 'high';
    }

    if (tier === 's') {
        _applyImgIntrinsic(img, id, 's');
        if (prev === 'l'
            && (_stubLastBelow === true || viewMode === 'monad')) {
            _setSmallSrc(img, id, { forceReal: true });
        } else {
            _setSmallSrc(img, id);
        }
        return;
    }

    _applyImgIntrinsic(img, id, tier);

    const targetUrl = _imgUrl(id);
    if (_isSrcTier(img, tier)) {
        _setImgSrc(img, targetUrl);
        return;
    }

    img._tierPendingTier = tier;
    _preloadTier(id, tier).then(() => {
        if (!img.isConnected) return;
        if (img._tierToken !== token) return;
        if (img.dataset && img.dataset.tier !== tier) return;
        img._tierPendingTier = '';
        _setImgSrc(img, targetUrl);
    }).catch(() => {
        if (!img.isConnected) return;
        if (img._tierToken !== token) return;
        if (img.dataset && img.dataset.tier !== tier) return;
        img._tierPendingTier = '';
        _setImgSrc(img, targetUrl);
    });
}

function ensureImgTier(img, minTier) {
    if (!img) return;
    if (_tierRank(_imgTier(img)) >= _tierRank(minTier)) return;
    setImgTier(img, minTier);
}

function purgeHighResImages() {
    if (lightboxOpen) return;

    try {
        const mainImgs = document.querySelectorAll('main article img');
        for (const img of mainImgs) {
            const art = img.closest && img.closest('article');
            const id = art && art.id ? art.id.replace(/^i_/, '') : _inferImgId(img);
            if (_monadTierHold && id && (id === _monadTierHold.from || id === _monadTierHold.to)) continue;
            if (viewMode === 'monad' && id && selectedMonadId && id === selectedMonadId) {
                setImgTier(img, 'l');
            } else {
                setImgTier(img, 's');
            }
        }

        for (const img of listView.querySelectorAll('img.list-thumb')) {
            const itemEl = img.closest && img.closest('.list-item');
            const id = itemEl ? itemEl.getAttribute('data-id') : null;
            if (viewMode === 'list' && id && listSelectedId && id === listSelectedId) {
                ensureImgTier(img, 'l');
            } else {
                setImgTier(img, 's');
            }
        }
    } catch (err) {  }
}

let _monadTierHold = null;
function _monadSwapTiersWhenSettled(fromId, toId) {
    _monadTierHold = { from: fromId || null, to: toId };
    if (toId && !_hasNoImage(toId)) _preloadTier(toId, 'l').catch(() => {});
    _afterSettled('monad.tierSwap', () => {
        _monadTierHold = null;
        requestAnimationFrame(() => {
            updateMonadCenterTiering();
            purgeHighResImages();
        });
    }, { busy: () => _viewTransitionActive() || _zoomAnimating, stepMs: 60, capMs: 3000 });
}
function _monadReleaseTierHold() {
    _cancel('monad.tierSwap');
    _monadTierHold = null;
}

function updateMonadCenterTiering() {
    if (viewMode !== 'monad' || !selectedMonadId) return;
    if (_monadTierHold) return;
    const ca = _articleById(selectedMonadId);
    const ci = ca ? ca.querySelector('img') : null;
    if (ci) setImgTier(ci, 'l');
}

const _stubColor = Object.create(null);
const _imgBundle = Object.create(null);
const _NO_IMAGE_DIM = 1000;

function _ingestItemImages(list) {
    if (!Array.isArray(list)) return 0;
    let n = 0;
    for (const it of list) {
        const im = it && it.image;
        if (!im) continue;
        const ch = (v) => (Number.isFinite(+v) ? +v : 128);
        _imgBundle[it.id] = {
            nw: (+im.w) || 0,
            nh: (+im.h) || 0,
            rgb: [ch(im.r), ch(im.g), ch(im.b)],
            src: im.src || '',
        };
        n++;
    }
    return n;
}

function _applySmallBundle(buf) {
    const bytes = new Uint8Array(buf);
    if (bytes.length < 8 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'DIDS') return 0;
    const headLen = new DataView(buf).getUint32(4, true);
    const start = 8 + headLen;
    let index;
    try { index = JSON.parse(new TextDecoder().decode(bytes.subarray(8, start))); } catch (e) { return 0; }
    let n = 0;
    for (const [id, offset, length] of index) {
        const b = _imgBundle[id];
        if (!b || start + offset + length > bytes.length) continue;
        b.src = 'data:image/webp;base64,' + _base64(bytes.subarray(start + offset, start + offset + length));
        n++;
    }
    if (n) _refreshSmallImages();
    return n;
}

function _base64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
}

function _refreshSmallImages() {
    for (const it of items) {
        const img = it._article && it._article.querySelector('img');
        if (img && img.dataset._awaitSmall === '1') _setSmallSrc(img, it.id, { forceReal: true });
    }
    const swap = (img, id) => {
        const b = id && _imgBundle[id];
        if (!b || !b.src || img.getAttribute('src') !== _STUB_SRC) return;
        const state = typeof _gridImageSourceState !== 'undefined' ? _gridImageSourceState.get(img) : null;
        if (state) {
            state.smallSrc = b.src;
            if (state.highRes) return;
        }
        _setImgSrc(img, b.src);
    };
    document.querySelectorAll('img.list-thumb, img.grid-thumb').forEach((img) => swap(img, img.dataset.id));
    document.querySelectorAll('img.trail-thumb').forEach((img) => {
        const tile = img.closest('[data-id]');
        swap(img, tile && tile.getAttribute('data-id'));
    });
}

function _applyImageBundle(list) {
    if (!Array.isArray(list)) return 0;
    let seeded = 0;
    for (const it of list) {
        const b = _imgBundle[it.id];
        if (!b) {
            it._isPlaceholderImg = true;
            _setImageMeta(it.id, _NO_IMAGE_DIM, _NO_IMAGE_DIM);
            continue;
        }
        if (b.nw > 0 && b.nh > 0) _setImageMeta(it.id, b.nw, b.nh);
        _stubColor[it.id] = b.rgb.slice();
        seeded++;
    }
    return seeded;
}

let _stubHoveredArticle = null;

const _STUB_SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAEElEQVR4AQEFAPr/AAAAAAAABQABZHiVOAAAAABJRU5ErkJggg==';

function _articleWVmin(nw, nh) {
    return nw * Math.sqrt(250000 / (nw * nh)) * 0.08;
}

function _applyArticleSizingFromDims(article, img, nw, nh) {
    if (!article || !nw || !nh) return;
    if (img && img.dataset && img.dataset._wDone) return;
    const meta = imageMeta[_inferImgId(img) || article.id.slice(2)];
    const natW = (meta && meta.nw) || nw;
    const natH = (meta && meta.nh) || nh;
    article.style.setProperty('--w', _articleWVmin(nw, nh) + 'vmin');
    article.style.setProperty('--nat-w', natW);
    article.style.setProperty('--nat-h', natH);
    if (viewMode === 'monad' && selectedMonadId) {
        _onFrame('monad.lateDims', () => _monadReconcileLayout(selectedMonadId));
    }
    if (img) {
        img.style.aspectRatio = nw + ' / ' + nh;
        img.setAttribute('width', nw);
        img.setAttribute('height', nh);
        if (img.dataset) {
            img.dataset.nw = String(nw);
            img.dataset.nh = String(nh);
            img.dataset._wDone = '1';
        }
    }
}

function _applySizingFromLoadedImg(img, id) {
    if (!img || !id || !img.naturalWidth || !img.naturalHeight) return;
    const article = _articleById(id);
    if (!article) return;
    _applyArticleSizingFromDims(article, _articleImg(article), img.naturalWidth | 0, img.naturalHeight | 0);
}

function _setArticleTranslate(article, x, y, offscreen) {
    if (!article) return;
    let rx, ry;
    if (offscreen) {
        rx = Math.round(x / 8) * 8;
        ry = Math.round(y / 8) * 8;
    } else {
        rx = Math.round(x);
        ry = Math.round(y);
    }
    if (article._tx !== rx) {
        article._tx = rx;
        article.style.setProperty('--art-tx', rx + 'px');
    }
    if (article._ty !== ry) {
        article._ty = ry;
        article.style.setProperty('--art-ty', ry + 'px');
    }
    if (!article._txInitialized) {
        article.style.transform = 'translate(var(--art-tx, 0px), var(--art-ty, 0px)) translateY(-100%)';
        article._txInitialized = true;
    }
}

function getOrCreateArticle(item) {
    if (item._article) return item._article;

    let article = _articleById(item.id);

    if (!article) {
        const main = document.querySelector('main');
        article = document.createElement('article');
        article.id = 'i_' + item.id;

        article.style.transform = 'translate(var(--art-tx, 0px), var(--art-ty, 0px)) translateY(-100%)';
        article._tx = 0;
        article._ty = 0;
        article._txInitialized = true;

        const img = document.createElement('img');
        img.dataset.id = item.id;
        if (!item._isPlaceholderImg) img.style.backgroundColor = _stubFillForId(item.id);
        img.decoding = 'auto';
        img.loading = 'lazy';
        img.fetchPriority = 'low';
        img.draggable = false;
        img.alt = item.title;
        img.width = 4;
        img.height = 3;
        img.style.aspectRatio = '4 / 3';
        img.onload = function() {
            const cur = this.currentSrc || this.src || '';
            if (cur === _STUB_SRC) return;

            const nw = this.naturalWidth || 0;
            const nh = this.naturalHeight || 0;
            if (!nw || !nh) return;

            this.style.aspectRatio = nw + ' / ' + nh;
            this.setAttribute('width', nw);
            this.setAttribute('height', nh);
            if (this.dataset) {
                this.dataset.nw = String(nw);
                this.dataset.nh = String(nh);
            }

            const _meta = imageMeta[item.id] || { nw, nh };

            if (!(this.dataset && this.dataset._wDone)) {
                article.style.setProperty('--w', _articleWVmin(nw, nh) + 'vmin');
                if (this.dataset) this.dataset._wDone = '1';
            }

            article.style.setProperty('--nat-w', _meta.nw || nw);
            article.style.setProperty('--nat-h', _meta.nh || nh);
            imageMeta[item.id] = _meta;

            article.classList.add('loaded');

            if (viewMode === 'monad' && selectedMonadId) {
                _onFrame('monad.lateDims', () => _monadReconcileLayout(selectedMonadId));
            }

            _netRequestDraw(0);
            _netBumpOffsetEpoch();

            _detectAndMarkPlaceholder(this, article);

            if (viewMode === 'monad' && article.classList.contains('monad-center')) {
                if (_zoomAnimating) {
                    _monadGeomAfterZoom = item.id;
                } else {
                    _measureMonadTextGeometry(article);
                    update();
                }
            }

            delete this.dataset._wantReal;

            if (this.dataset) {
                this.dataset._loadedOnce = '1';
                if (this.dataset._loadFailed) delete this.dataset._loadFailed;
                if (this.dataset._failedSrc) delete this.dataset._failedSrc;
                if (this.dataset._retryCount) delete this.dataset._retryCount;
            }
        };
        img.onerror = function() {
            this.dataset._loadFailed = '1';
            const _failedSrc = this.currentSrc || this.getAttribute('src') || '';
            if (_failedSrc) this.dataset._failedSrc = _failedSrc;
            _scheduleImageHealthSweep();
        };

        if (item._isPlaceholderImg) {
            article.classList.add('placeholder-img');
        }

        const _meta = imageMeta[item.id];
        if (_meta && _meta.nw > 0 && _meta.nh > 0) {
            article.style.setProperty('--w', _articleWVmin(_meta.nw, _meta.nh) + 'vmin');
            article.style.setProperty('--nat-w', _meta.nw);
            article.style.setProperty('--nat-h', _meta.nh);
            img.setAttribute('width', _meta.nw);
            img.setAttribute('height', _meta.nh);
            img.style.aspectRatio = _meta.nw + ' / ' + _meta.nh;
        }

        article.appendChild(img);

        const title = document.createElement('h2');
        _fillTitle(title, item, item.shorttitle);
        article.appendChild(title);

        if (item.subtitle) article.classList.add('has-sub');

        const __t = (activeTag || '').trim();
        if (__t && !(item.tags && item.tags.includes(__t))) {
            article.classList.add('tag-filtered-out');
        }

        main.appendChild(article);

        setImgTier(img, 's');
    }

    item._article = article;
    return article;
}

function _fillTitle(el, item, text) {
    const words = document.createElement('span');
    words.className = 'title-text';
    words.textContent = text;
    if (!item.url) { el.appendChild(words); return; }
    const a = document.createElement('a');
    a.className = 'title-link';
    a.href = item.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.appendChild(words);
    el.appendChild(a);
}

function _ensureLabelStack(item) {
    if (!item) return;
    const article = item._article || _articleById(item.id);
    if (!article) return;
    if (item._labelStackBuilt && article.querySelector('.detail-fields')) return;
    item._labelStackBuilt = true;

    const frag = document.createDocumentFragment();

    if (item.subtitle) {
        const sub = document.createElement('h3');
        _fillTitle(sub, item, item.subtitle);
        frag.appendChild(sub);
    }

    const detailFields = document.createElement('div');
    detailFields.className = 'detail-fields';

    if (item.authors) {
        const authors = document.createElement('p');
        authors.className = 'authors';
        authors.textContent = item.authors;
        detailFields.appendChild(authors);
    }

    if (item.source || item.date) {
        const source = document.createElement('p');
        source.className = 'source';
        const parts = [];
        if (item.source) parts.push(item.source);
        if (item.date) parts.push(item.date.slice(0, 4));
        source.textContent = parts.join(', ');
        detailFields.appendChild(source);
    }

    frag.appendChild(detailFields);
    article.appendChild(frag);

    if (_viewTransitionActive()) {
        const h3El = article.querySelector('h3');
        if (h3El) _armLabelStackFade(h3El);
        _armLabelStackFade(detailFields.querySelector('.authors'));
        _armLabelStackFade(detailFields.querySelector('.source'));
    }
}

const _labelStackFadeIn = [];
function _armLabelStackFade(el) {
    if (!el) return;
    el.style.opacity = '0';
    _labelStackFadeIn.push(el);
    if (_pending('render.labelStackFade')) return;
    _onFrame('render.labelStackFade', () => {
        for (let i = 0; i < _labelStackFadeIn.length; i++) {
            _labelStackFadeIn[i].style.removeProperty('opacity');
        }
        _labelStackFadeIn.length = 0;
    });
}

function _releaseLabelStack(item) {
    if (!item || !item._labelStackBuilt || item._detailBuilt) return;
    const article = item._article || _articleById(item.id);
    if (article) {
        const kids = Array.prototype.slice.call(article.children);
        for (let i = 0; i < kids.length; i++) {
            const k = kids[i];
            if (k.tagName === 'H3' || k.classList.contains('detail-fields')) k.remove();
        }
    }
    item._labelStackBuilt = false;
}

function _sweepLabelStacks() {
    if (_viewTransitionActive() || _zoomAnimating) {
        _after('render.labelStackSweep', _sweepLabelStacks, 200);
        return;
    }
    if (viewMode !== 'map' && viewMode !== 'search') return;
    const wantStack = zoom > _labelStackZoom();
    for (let i = 0, len = items.length; i < len; i++) {
        const it = items[i];
        if (!it || !it._labelStackBuilt) continue;
        if (!wantStack || it._labelsCulled || it._mapOffscreen
            || (isMobile && it._article && it._article.classList.contains('tag-filtered-out'))) _releaseLabelStack(it);
    }
}

function _ensureDetailContent(item) {
    if (!item) return;
    const article = getOrCreateArticle(item);
    if (!article) return;
    _ensureLabelStack(item);
    const detailFields = article.querySelector('.detail-fields');
    if (!detailFields) return;
    if (item._detailBuilt && detailFields.dataset.built === '1') return;
    detailFields.dataset.built = '1';
    item._detailBuilt = true;

    const frag = document.createDocumentFragment();

    if (item.tags.length > 0) {
        const tags = document.createElement('div');
        tags.className = 'tags';
        for (const tag of item.tags) {
            const a = document.createElement('a');
            a.href = _formatAddress({ t: tag });
            a.textContent = tag;
            tags.appendChild(a);
        }
        frag.appendChild(tags);
    }

    if (item.text) {
        const text = document.createElement('p');
        text.className = 'text';
        text.innerHTML = _paragraphsHtml(item.textLines);
        if (!isMobile) {
            text.addEventListener('click', function(e) {
                if (!document.body.classList.contains('monad-zoomed-in')) return;
                if (_endsTextSelection()) return;
                _toggleMonadDetails(article);
                e.stopPropagation();
            });
        }
        frag.appendChild(text);
    }

    {
        const itemById = _getTagItemById();
        const linked = [...new Set(item.links || [])]
            .map(x => (x || '').toString().trim())
            .filter(id => id && id !== item.id && itemById && itemById[id]);
        const taken = new Set(linked);
        const similar = (item.similar || [])
            .map(e => (e && e.id) ? String(e.id) : '')
            .filter(id => id && id !== item.id && itemById && itemById[id] && !taken.has(id));
        if (linked.length || similar.length) {
            const see = document.createElement('div');
            see.className = 'seealso';
            const add = (id, isSimilar) => {
                const a = document.createElement('a');
                a.className = isSimilar ? 'seealso-link seealso-similar' : 'seealso-link';
                a.href = _formatAddress({ i: id });
                a.setAttribute('data-id', id);
                const words = document.createElement('span');
                words.className = 'title-text';
                words.textContent = (itemById[id] && (itemById[id].title || itemById[id].shorttitle)) || id;
                a.appendChild(words);
                see.appendChild(a);
            };
            for (let i = 0; i < linked.length; i++) add(linked[i], false);
            for (let i = 0; i < similar.length; i++) add(similar[i], true);
            frag.appendChild(see);
        }
    }

    detailFields.appendChild(frag);
    _noteDetailBuilt(item.id);
}

const _DETAIL_KEEP = 5;
const _detailBuiltIds = [];

function _noteDetailBuilt(id) {
    const at = _detailBuiltIds.indexOf(id);
    if (at >= 0) _detailBuiltIds.splice(at, 1);
    _detailBuiltIds.push(id);
    while (_detailBuiltIds.length > _DETAIL_KEEP && _detailBuiltIds[0] !== selectedMonadId) {
        _releaseDetailContent(_detailBuiltIds.shift());
    }
}

function _releaseDetailContent(id) {
    const item = id ? _getTagItemById()[id] : null;
    if (!item || !item._detailBuilt) return;
    const article = item._article || _articleById(id);
    const detailFields = article ? article.querySelector('.detail-fields') : null;
    if (detailFields) {
        const textEl = detailFields.querySelector('.text');
        if (textEl && textEl._collapseFailsafeTimer) {
            clearTimeout(textEl._collapseFailsafeTimer);
            textEl._collapseFailsafeTimer = null;
        }
        const kids = Array.prototype.slice.call(detailFields.children);
        for (let i = 0; i < kids.length; i++) {
            const cls = kids[i].classList;
            if (cls.contains('tags') || cls.contains('text') || cls.contains('seealso')) {
                kids[i].remove();
            }
        }
        delete detailFields.dataset.built;
    }
    item._detailBuilt = false;
}
const _infoOverlayRef = document.getElementById('info-overlay');

const _MONAD_TEXT_CLAMP_SLACK_LINES = 2;

function _monadClampLines(textEl) {
    return parseFloat(getComputedStyle(textEl).getPropertyValue('--text-fit-lines')) || 8;
}

function _closeOverlaysForViewChange() {
    _cancel('zoom.animation');
    if (lightboxOpen) closeLightbox(true);
    if (infoIsOpen()) closeInfo(false);
}

const listView = document.getElementById('list-view');

const _bodyScrollHtml = document.documentElement;
let _overscrollY = 0;
let _overscrollRAF = 0;
function _measureOverscroll() {
    const el = document.scrollingElement;
    let over = 0;
    if (el && isTouchFirst && _isPanelView()) {
        const y = window.scrollY || el.scrollTop || 0;
        const max = Math.max(0, el.scrollHeight - window.innerHeight);
        over = y < 0 ? y : (y > max ? y - max : 0);
    }
    if (over === _overscrollY) return over;
    _overscrollY = over;
    document.documentElement.style.setProperty('--overscroll-y', over + 'px');
    return over;
}
const _OVERSCROLL_SETTLE_FRAMES = 3;
function _trackOverscroll() {
    if (_measureOverscroll() === 0 || _overscrollRAF) return;
    let settled = 0;
    const tick = () => {
        settled = (_measureOverscroll() === 0) ? settled + 1 : 0;
        if (settled >= _OVERSCROLL_SETTLE_FRAMES) { _overscrollRAF = 0; return; }
        _overscrollRAF = requestAnimationFrame(tick);
    };
    _overscrollRAF = requestAnimationFrame(tick);
}
window.addEventListener('scroll', _trackOverscroll, { passive: true });

function _applyBodyScroller() {
    _bodyScrollHtml.style.position = 'static';
    _bodyScrollHtml.style.overflowX = 'clip';
    _bodyScrollHtml.style.overflowY = 'auto';
    _bodyScrollHtml.style.overscrollBehaviorX = 'none';
    _bodyScrollHtml.style.overscrollBehaviorY = 'auto';
    _bodyScrollHtml.style.height = 'auto';
    _bodyScrollHtml.style.width = '100%';
    _bodyScrollHtml.style.maxWidth = '100vw';
}
function _clearBodyScroller() {
    _bodyScrollHtml.style.position = '';
    _bodyScrollHtml.style.overflowX = '';
    _bodyScrollHtml.style.overflowY = '';
    _bodyScrollHtml.style.overscrollBehaviorX = '';
    _bodyScrollHtml.style.overscrollBehaviorY = '';
    _bodyScrollHtml.style.height = '';
    _bodyScrollHtml.style.width = '';
    _bodyScrollHtml.style.maxWidth = '';
}

function _pinGridForExit() {
    const sy = (document.scrollingElement && document.scrollingElement.scrollTop) || 0;
    if (sy <= 0) return;
    if (_bodyScrollHtml.style.getPropertyValue('--xfade-scroll-y')) return;
    _bodyScrollHtml.style.setProperty('--xfade-scroll-y', sy + 'px');
    document.body.classList.add('grid-exiting');
    setTimeout(() => {
        document.body.classList.remove('grid-exiting');
        _bodyScrollHtml.style.removeProperty('--xfade-scroll-y');
    }, GRID_FADE_MS + 40);
}

function _installBodyScrollProxy(el, viewClass) {
    if (!el) return;
    const isScroller = () => document.body.classList.contains(viewClass);

    const _origScrollTopGet = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop').get;
    const _origScrollTopSet = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop').set;
    Object.defineProperty(el, 'scrollTop', {
        get() { return isScroller() ? document.scrollingElement.scrollTop : _origScrollTopGet.call(this); },
        set(v) {
            if (isScroller()) {
                document.scrollingElement.scrollTop = v;
                if (el === listView) tagVis.drawLinksNow();
            } else _origScrollTopSet.call(this, v);
        },
        configurable: true
    });

    const _origClientH = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight').get;
    Object.defineProperty(el, 'clientHeight', {
        get() { return isScroller() ? window.innerHeight : _origClientH.call(this); },
        configurable: true
    });

    const _origScrollTo = el.scrollTo.bind(el);
    el.scrollTo = function() { (isScroller() ? window : { scrollTo: _origScrollTo }).scrollTo(...arguments); };

    const _origBCR = el.getBoundingClientRect.bind(el);
    el.getBoundingClientRect = function() {
        if (isScroller()) return new DOMRect(0, 0, window.innerWidth, window.innerHeight);
        return _origBCR();
    };

    el._applyBodyScroller = _applyBodyScroller;
    el._clearBodyScroller = _clearBodyScroller;
}

(function _installBodyScrollProxies() {
    _installBodyScrollProxy(listView, 'list-view');
    _installBodyScrollProxy(document.getElementById('grid-view'), 'grid-view');

    const _inBodyScrollView = () => document.body.classList.contains('list-view')
        || document.body.classList.contains('grid-view');
    let _wasBodyScroll = _inBodyScrollView();
    let _wasGrid = document.body.classList.contains('grid-view');
    if (_wasBodyScroll) _applyBodyScroller();

    new MutationObserver(() => {
        const now = _inBodyScrollView();
        const wasGrid = _wasGrid;
        _wasGrid = document.body.classList.contains('grid-view');
        if (now === _wasBodyScroll) return;
        _wasBodyScroll = now;
        if (now) {
            _applyBodyScroller();
        } else {
            if (wasGrid) _pinGridForExit();
            _clearBodyScroller();
            document.scrollingElement.scrollTop = 0;
        }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();

const DOC_TITLE_SEP = ' · ';

function _docTitleView() {
    if (viewMode === 'grid') return 'Grid';
    if (viewMode === 'list') return 'List';
    return 'Map';
}

function _composeDocTitle() {
    if (typeof _welcomeOpen === 'function' && _welcomeOpen()) return originalTitle;
    const onTrail = document.body.classList.contains('trail-open');
    const selId = onTrail ? null
        : (viewMode === 'list') ? listSelectedId
        : (viewMode === 'grid') ? gridSelectedId
        : selectedMonadId;
    const it = selId ? _getTagItemById()[selId] : null;
    const q = onTrail ? '' : (searchQuery || '').trim();
    const t = onTrail ? '' : (activeTag || '').trim();
    const parts = [];
    if (document.body.classList.contains('info-open')) parts.push('About');
    if (onTrail) parts.push('Trail');
    if (it && (it.shorttitle || it.title)) parts.push(it.shorttitle || it.title);
    if (q.length >= 2) parts.push(q);
    else if (t) parts.push('#' + t);
    if (!onTrail) parts.push(_docTitleView());
    parts.push(titleBase);
    return parts.join(DOC_TITLE_SEP);
}

function _updateDocTitle() {
    document.title = _composeDocTitle();
    if (typeof _trailNote === 'function') _trailNote();
}

const _panelScrollY = { list: 0, grid: 0 };

function _dropSelectionOutOfView() {
    if (viewMode === 'grid' && gridSelectedId) {
        if (!_gridVisibleIds().includes(gridSelectedId)) {
            _gridSelect(null, { animate: false, updateHash: false, scroll: false });
        }
        return;
    }
    if (viewMode === 'list' && listSelectedId && listView) {
        const row = listView.querySelector('.list-item[data-id="' + CSS.escape(listSelectedId) + '"]');
        const r = row ? row.getBoundingClientRect() : null;
        if (!r || r.bottom <= 0 || r.top >= window.innerHeight) {
            setListSelection(listSelectedId, false, false, false, false);
            listSelectedId = null;
        }
    }
}

function _currentViewSeg() {
    return (viewMode === 'list' || viewMode === 'grid') ? viewMode : 'map';
}

function _setViewMode(mode) {
    viewMode = mode;
    _syncViewSwitcher();
    _measureOverscroll();
}

let _modeBridgeInFlight = false;

function _imageRectFor(id) {
    if (!id) return null;
    if (viewMode === 'list') {
        const img = listView ? listView.querySelector('img.list-thumb[data-id="' + CSS.escape(id) + '"]') : null;
        if (!img) return null;
        const r = img.getBoundingClientRect();
        if (!(r && r.width > 0 && r.height > 0)) return null;
        return { rect: r, src: img.currentSrc || img.src };
    }
    const article = _articleById(id);
    const img = article ? article.querySelector('img') : null;
    if (!img) return null;
    const r = img.getBoundingClientRect();
    if (!(r && r.width > 0 && r.height > 0)) return null;
    return { rect: r, src: img.currentSrc || img.src };
}

function _settleMonadCentre() {
    if (viewMode !== 'monad' || !_selectedMonadItem) return;
    const a = getOrCreateArticle(_selectedMonadItem);
    if (!a) return;
    void a.offsetHeight;
    _measureMonadTextGeometry(a);
    update();
    void a.offsetHeight;
}

function _modeBridgeSelected(id, doSwitch) {
    const bridge = document.getElementById('mode-bridge');
    if (!bridge || !id) { doSwitch(); return; }
    if (_modeBridgeInFlight) { _stubBridgeCancel(); doSwitch(); return; }
    if (_still()) { doSwitch(); return; }

    const STAGE_MS = MID_MS;
    const MOVE_MS = SLOW_MS;
    const BRIDGE_DUR_MS = 2 * STAGE_MS + MOVE_MS;

    const source = _imageRectFor(id);

    _modeBridgeInFlight = true;
    const startWasList = (viewMode === 'list');
    const directionClass = startWasList ? 'to-main' : 'to-list';

    if (startWasList) {
        const sy = (document.scrollingElement && document.scrollingElement.scrollTop) || 0;
        document.documentElement.style.setProperty('--xfade-scroll-y', sy + 'px');
    }

    document.body.classList.add('mode-bridging', 'mode-xfade', 'mode-xfade-staged', directionClass);
    void document.body.offsetHeight;
    try {
        doSwitch();
    } catch (err) {
        document.body.classList.remove('mode-bridging', 'mode-xfade', 'mode-xfade-staged', 'mode-xfade-out', 'mode-xfade-in', 'to-main', 'to-list');
        document.documentElement.style.removeProperty('--xfade-scroll-y');
        _stubBridgeCancel();
        _modeBridgeInFlight = false;
        throw err;
    }
    if (startWasList) {
        requestAnimationFrame(() => {
            document.body.classList.add('mode-xfade-out');
        });
    } else {
        setTimeout(() => {
            if (document.body.classList.contains('mode-xfade-staged')) {
                document.body.classList.add('mode-xfade-in');
            }
        }, STAGE_MS + MOVE_MS);
    }

    const mainEl = document.querySelector('main');
    if (mainEl) void mainEl.offsetHeight;
    if (listView) void listView.offsetHeight;
    _settleMonadCentre();

    const cleanup = () => {
        bridge.innerHTML = '';
        _stubBridgeCancel();
        document.body.classList.add('mode-bridge-settling');
        document.body.classList.remove('mode-bridging', 'mode-xfade', 'mode-xfade-staged', 'mode-xfade-out', 'mode-xfade-in', 'to-main', 'to-list');
        document.documentElement.style.removeProperty('--xfade-scroll-y');
        requestAnimationFrame(() => requestAnimationFrame(() => {
            document.body.classList.remove('mode-bridge-settling');
            _modeBridgeInFlight = false;
            _netRequestDraw(0);
            _netScheduleFinalDraw();
        }));
    };

    if (!startWasList) _stubSizeVisibleListThumbs();
    const target = _imageRectFor(id);

    if (!source || !target) {
        setTimeout(cleanup, BRIDGE_DUR_MS + 30);
        return;
    }

    const intrinsicW = Math.max(32, Math.min(1024, Math.ceil(Math.max(source.rect.width, target.rect.width))));
    const intrinsicH = Math.max(32, Math.min(1024, Math.ceil(Math.max(source.rect.height, target.rect.height))));
    const setRect = (img, rect) => {
        img.style.transform =
            'translate3d(' + rect.left + 'px, ' + rect.top + 'px, 0)' +
            ' scale(' + (rect.width / intrinsicW) + ', ' + (rect.height / intrinsicH) + ')';
    };

    bridge.innerHTML = '';
    const img = document.createElement('img');
    img.className = 'bridge-img';
    const _bridgedItem = items.find(it => it.id === id);
    if (_bridgedItem && _bridgedItem._isPlaceholderImg) {
        img.classList.add('bridge-img-placeholder');
    }
    img.decoding = 'async';
    img.draggable = false;
    img.alt = '';
    img.src = source.src || target.src || '';
    if (!(_bridgedItem && _bridgedItem._isPlaceholderImg)) img.style.backgroundColor = _stubFillForId(id);
    img.style.width = intrinsicW + 'px';
    img.style.height = intrinsicH + 'px';
    setRect(img, source.rect);
    bridge.appendChild(img);

    void bridge.offsetHeight;
    requestAnimationFrame(() => {
        img.style.transition = 'transform ' + MOVE_MS + 'ms var(--uiEase, ease-in-out) ' + STAGE_MS + 'ms';
        void bridge.offsetHeight;
        requestAnimationFrame(() => {
            setRect(img, target.rect);
        });
    });

    setTimeout(cleanup, BRIDGE_DUR_MS + 30);
}

const _SB_STAGE_MS = MID_MS;
const _SB_MOVE_MS = 2 * SLOW_MS;
const _SB_GATHER_MS = Math.round(_SB_MOVE_MS * 0.4);
const _SB_DISPERSE_MS = _SB_MOVE_MS - _SB_GATHER_MS;
const _SB_RESOLVE_CAP_MS = 900;
const _SB_EDGE_MARGIN = 140;
let _stubBridgeActive = false;
let _stubBridgeResolveTargets = null;
let _stubSwitchPendingMid = null;
let _stubThumbSizingDeferred = false;

function _stubBridgeCancel() {
    _stubBridgeResolveTargets = null;
    _cancel('stub.bridgeFrame');
    const c = document.getElementById('stub-bridge');
    if (c) {
        const ctx = c.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, c.width, c.height);
    }
    document.body.classList.remove('stub-bridging');
    _stubBridgeActive = false;
}

function _stubFillForId(id) {
    const byId = _getTagItemById();
    const item = byId && byId[id];
    if (!item || item._isPlaceholderImg) return 'rgb(128,128,128)';
    const rgb = _stubColor[id];
    return rgb ? ('rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')') : 'rgb(128,128,128)';
}

function _stubCaptureRects() {
    const out = Object.create(null);

    if (viewMode === 'grid') {
        if (!_gridInner) return out;
        const imgs = _gridInner.querySelectorAll('.grid-card:not(.grid-out) img.grid-thumb');
        for (let i = 0; i < imgs.length; i++) {
            const r = imgs[i].getBoundingClientRect();
            if (r.width > 0.5 && r.height > 0.5) out[imgs[i].getAttribute('data-id')] = { x: r.left, y: r.top, w: r.width, h: r.height };
        }
        return out;
    }

    if (viewMode === 'list') {
        if (!listView) return out;
        const rows = listView.querySelectorAll('.list-item[data-id]');
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            if (row.classList.contains('list-out')) continue;
            const id = row.getAttribute('data-id');
            if (!id) continue;
            const img = row.querySelector('img.list-thumb');
            const r = img ? img.getBoundingClientRect() : null;
            if (r && r.width > 0.5 && r.height > 0.5) {
                out[id] = { x: r.left, y: r.top, w: r.width, h: r.height };
                continue;
            }
            const rr = row.getBoundingClientRect();
            if (!(rr.width > 0.5 && rr.height > 0.5)) continue;
            const s = 44;
            out[id] = { x: rr.left + rr.width / 3 - s - 14, y: rr.top + (rr.height - s) / 2, w: s, h: s };
        }
        return out;
    }

    for (let i = 0, len = items.length; i < len; i++) {
        const item = items[i];
        const article = item._article || _articleById(item.id);
        if (!article) continue;
        const cl = article.classList;
        if (_isSuppressedHidden(article)) continue;
        const img = article.querySelector('img');
        const r = img ? img.getBoundingClientRect() : null;
        if (r && r.width > 0.5 && r.height > 0.5) {
            out[item.id] = { x: r.left, y: r.top, w: r.width, h: r.height };
            continue;
        }
        if (!cl.contains('map-offscreen')) continue;
        if (typeof article._tx === 'number' && typeof article._ty === 'number') {
            const s = 20;
            out[item.id] = { x: article._tx, y: article._ty - s, w: s, h: s };
        }
    }
    return out;
}

function _stubSizeVisibleListThumbs() {
    if (!listView || viewMode !== 'list') return;
    const rows = listView.querySelectorAll('.list-item[data-id]');
    if (!rows.length) return;

    let ref = null;
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (row.classList.contains('list-out') || row.classList.contains('selected')) continue;
        ref = row;
        break;
    }
    if (!ref) return;
    const rect = ref.getBoundingClientRect();
    const cs = getComputedStyle(ref);
    const gap = parseFloat(cs.columnGap) || 0;
    const padL = parseFloat(cs.paddingLeft) || 0;
    let colW = rect.width;
    const refMain = ref.querySelector('.list-main');
    if (refMain) {
        const mr = refMain.getBoundingClientRect();
        colW = Math.max(0, mr.left - rect.left - padL - gap);
    } else {
        colW = Math.max(0, (rect.width - gap) / 3);
    }
    const imgArea = _listThumbArea(false, true);
    const phArea = _listThumbArea(false) / 30;

    const maxRows = Math.min(rows.length, Math.ceil(window.innerHeight / 48) + 12);
    let done = 0;
    for (let i = 0; i < rows.length && done < maxRows; i++) {
        const row = rows[i];
        if (row.classList.contains('list-out')) continue;
        done++;
        if (row.classList.contains('selected')) {
            _applyListThumbSizeOnce(row);
            continue;
        }
        const img = row.querySelector('img.list-thumb');
        if (!img) continue;
        const nw = parseFloat(img.dataset.nw) || 0;
        const nh = parseFloat(img.dataset.nh) || 0;
        if (!(nw > 0 && nh > 0)) continue;
        const isPh = row.classList.contains('placeholder-img');
        const area = isPh ? phArea : imgArea;
        let scale = Math.sqrt(area / (nw * nh));
        if (!isPh) scale = Math.min(scale, Math.sqrt(area * GRID_FILL_RATIO) / nw);
        if (colW > 0 && nw * scale > colW) scale = colW / nw;
        img.style.transition = 'none';
        img.style.width = Math.max(1, Math.round(nw * scale)) + 'px';
        img.style.height = Math.max(1, Math.round(nh * scale)) + 'px';
    }
}

function _stubBridgeAnimate(sources, opts) {
    opts = opts || {};
    const canvas = document.getElementById('stub-bridge');
    const ctx = canvas ? canvas.getContext('2d') : null;
    if (!ctx) return;
    if (_stubBridgeActive) _stubBridgeCancel();

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    canvas.style.width = vw + 'px';
    canvas.style.height = vh + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const M = _SB_EDGE_MARGIN;
    const inView = (r) => {
        const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
        return cx > -M && cx < vw + M && cy > -M && cy < vh + M;
    };
    const clampCX = (v) => Math.max(-M, Math.min(vw + M, v));
    const clampCY = (v) => Math.max(-M, Math.min(vh + M, v));
    const sizeCap = 2 * Math.max(vw, vh);
    const clampRectSize = (w, h) => {
        const k = Math.min(1, sizeCap / Math.max(w, h, 1));
        return [Math.max(2, w * k), Math.max(2, h * k)];
    };

    const listSideIsTarget = (opts.listSide === 'target');
    const direct = !!opts.direct;
    const MOVE_MS = opts.moveMs || _SB_MOVE_MS;

    const sprites = [];
    const byId = Object.create(null);
    for (const id in sources) {
        const src = sources[id];
        const [w0, h0] = clampRectSize(src.w, src.h);
        const srcOn = inView(src);
        const imgRef = (opts.image && opts.image.id === id) ? opts.image : null;
        const _it = _getTagItemById()[id];
        const sp = {
            color: _stubFillForId(id),
            placeholder: !!(_it && _it._isPlaceholderImg),
            imgRef,
            c0x: clampCX(src.x + src.w / 2), c0y: clampCY(src.y + src.h / 2),
            w0, h0,
            c1x: 0, c1y: 0, w1: 0, h1: 0,
            cbx: 0, cby: 0, wb: 0, hb: 0,
            listR: src.x + src.w,
            listY: src.y + src.h / 2,
            listH: src.h,
            aspect: src.w / Math.max(1, src.h),
            enter: !srcOn,
            exit: false,
            fadeOnly: false,
            hasTarget: false
        };
        byId[id] = sp;
        sprites.push(sp);
    }
    const _imgAt = sprites.findIndex(sp => sp.imgRef);
    if (_imgAt >= 0) sprites.push(sprites.splice(_imgAt, 1)[0]);

    if (!sprites.length) { _stubBridgeCancel(); return; }

    document.body.classList.add('stub-bridging');
    _stubBridgeActive = true;

    let curtainColor = '';
    try {
        curtainColor = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    } catch (e) {  }
    if (!curtainColor) {
        try { curtainColor = getComputedStyle(document.body).backgroundColor; } catch (e) {  }
    }
    if (!curtainColor) curtainColor = '#fff';
    let strokeColor = '';
    try {
        strokeColor = getComputedStyle(document.documentElement).getPropertyValue('--midgray').trim();
    } catch (e) {  }
    if (!strokeColor) strokeColor = 'hsl(0,0%,50%)';

    let targetsReady = false;
    let legStart = _SB_STAGE_MS;
    const t0 = performance.now();

    _stubBridgeResolveTargets = (targets) => {
        _stubBridgeResolveTargets = null;
        if (!_stubBridgeActive) return;
        legStart = Math.min(_SB_STAGE_MS + _SB_RESOLVE_CAP_MS,
            Math.max(_SB_STAGE_MS, performance.now() - t0));
        const columnRects = [];
        for (const id in byId) {
            const sp = byId[id];
            const tgt = targets[id];
            if (!tgt) { sp.fadeOnly = true; continue; }
            sp.hasTarget = true;
            sp.exit = !inView(tgt);
            sp.c1x = clampCX(tgt.x + tgt.w / 2);
            sp.c1y = clampCY(tgt.y + tgt.h / 2);
            [sp.w1, sp.h1] = clampRectSize(tgt.w, tgt.h);
            if (listSideIsTarget) {
                sp.listR = tgt.x + tgt.w;
                sp.listY = tgt.y + tgt.h / 2;
                sp.listH = tgt.h;
            } else {
                sp.aspect = tgt.w / Math.max(1, tgt.h);
            }
            columnRects.push(sp);
        }

        if (direct) {
            targetsReady = true;
            return Math.max(0, (legStart + MOVE_MS) - (performance.now() - t0));
        }

        columnRects.sort((a, b) => a.listY - b.listY);
        const COL_PAD = 24;
        const colSpan = Math.max(1, vh - 2 * COL_PAD);
        const colN = columnRects.length;
        let colZoom = 1;
        let colTop = 0;
        let colAnchor = COL_PAD;
        if (colN) {
            const first = columnRects[0];
            const last = columnRects[colN - 1];
            colTop = first.listY - first.listH / 2;
            const extent = Math.max(1, (last.listY + last.listH / 2) - colTop);
            if (extent <= colSpan) {
                colZoom = 1;
                colAnchor = colTop;
                if (colTop < COL_PAD) {
                    colAnchor = COL_PAD;
                } else if (colTop + extent > vh - COL_PAD) {
                    colAnchor = Math.max(COL_PAD, vh - COL_PAD - extent);
                }
            } else {
                colZoom = colSpan / extent;
                colAnchor = COL_PAD;
            }
        }
        for (let i = 0; i < colN; i++) {
            const sp = columnRects[i];
            const hb = Math.max(1, sp.listH * colZoom);
            sp.hb = hb;
            sp.wb = Math.max(1, hb * sp.aspect);
            sp.cbx = clampCX(sp.listR - sp.wb / 2);
            sp.cby = colAnchor + (sp.listY - colTop) * colZoom;
        }
        targetsReady = true;
        return Math.max(0, (legStart + MOVE_MS) - (performance.now() - t0));
    };

    const easeInOut = (p) => (p < 0.5) ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    const easeOut = (p) => 1 - (1 - p) * (1 - p);

    const frame = (now) => {
        const t = now - t0;
        if (!_stubBridgeActive) return;
        const travelEnd = legStart + MOVE_MS;
        if (t >= travelEnd + _SB_STAGE_MS) {
            ctx.clearRect(0, 0, vw, vh);
            return;
        }
        ctx.clearRect(0, 0, vw, vh);

        let curtainA;
        if (t < _SB_STAGE_MS) {
            curtainA = easeOut(t / _SB_STAGE_MS);
        } else if (t < travelEnd) {
            curtainA = 1;
        } else if (t < travelEnd + _SB_STAGE_MS) {
            curtainA = 1 - easeInOut((t - travelEnd) / _SB_STAGE_MS);
        } else {
            curtainA = 0;
        }
        if (curtainA > 0.002) {
            ctx.globalAlpha = curtainA;
            ctx.fillStyle = curtainColor;
            ctx.fillRect(0, 0, vw, vh);
        }

        const pD = (direct && targetsReady) ? Math.min(1, Math.max(0, (t - legStart) / MOVE_MS)) : 0;
        const t1 = direct ? pD : (targetsReady
            ? Math.min(1, Math.max(0, (t - legStart) / _SB_GATHER_MS)) : 0);
        const t2 = direct ? pD : (targetsReady
            ? Math.min(1, Math.max(0, (t - legStart - _SB_GATHER_MS) / _SB_DISPERSE_MS)) : 0);
        const e1 = easeInOut(t1);
        const e2 = easeInOut(t2);
        try {

        for (let i = 0; i < sprites.length; i++) {
            const sp = sprites[i];

            let alpha;
            if (t >= travelEnd) {
                alpha = (sp.exit || sp.fadeOnly) ? 0 : 1;
            } else if (t < _SB_STAGE_MS) {
                alpha = sp.enter ? 0 : easeOut(t / _SB_STAGE_MS);
            } else {
                alpha = 1;
            }
            if (sp.enter) alpha = Math.min(alpha, Math.min(1, t1 / 0.5));
            if (sp.exit) alpha = Math.min(alpha, _clamp01((1 - t2) / 0.4));
            if (sp.fadeOnly) alpha = Math.min(alpha, 1 - e1);

            let cx, cy, w, h;
            if (sp.fadeOnly || !sp.hasTarget) {
                const k = 1 - 0.3 * e1;
                cx = sp.c0x; cy = sp.c0y;
                w = sp.w0 * k; h = sp.h0 * k;
            } else if (direct) {
                cx = sp.c0x + (sp.c1x - sp.c0x) * e1;
                cy = sp.c0y + (sp.c1y - sp.c0y) * e1;
                w = sp.w0 + (sp.w1 - sp.w0) * e1;
                h = sp.h0 + (sp.h1 - sp.h0) * e1;
            } else if (t2 <= 0) {
                cx = sp.c0x + (sp.cbx - sp.c0x) * e1;
                cy = sp.c0y + (sp.cby - sp.c0y) * e1;
                w = sp.w0 + (sp.wb - sp.w0) * e1;
                h = sp.h0 + (sp.hb - sp.h0) * e1;
            } else {
                cx = sp.cbx + (sp.c1x - sp.cbx) * e2;
                cy = sp.cby + (sp.c1y - sp.cby) * e2;
                w = sp.wb + (sp.w1 - sp.wb) * e2;
                h = sp.hb + (sp.h1 - sp.hb) * e2;
            }
            if (alpha <= 0.004 || w < 0.5 || h < 0.5) continue;
            if (cx + w / 2 < 0 || cx - w / 2 > vw || cy + h / 2 < 0 || cy - h / 2 > vh) continue;
            ctx.globalAlpha = alpha;
            const im = sp.imgRef ? sp.imgRef.el : null;
            if (sp.placeholder) {
                ctx.fillStyle = sp.color;
                ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
                continue;
            }
            if (im && im.complete && im.naturalWidth > 0) {
                ctx.drawImage(im, cx - w / 2, cy - h / 2, w, h);
            } else {
                ctx.fillStyle = sp.color;
                ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
            }
            if (w >= 6 && h >= 6) {
                ctx.strokeStyle = strokeColor;
                ctx.lineWidth = 1;
                ctx.strokeRect(cx - w / 2 + 0.5, cy - h / 2 + 0.5, w - 1, h - 1);
            }
        }
        } catch (err) {
            console.error('[stub-bridge] draw failed', err);
            _stubBridgeCancel();
            return;
        }
        _onFrame('stub.bridgeFrame', frame);
    };
    _onFrame('stub.bridgeFrame', frame);
}

function _stubSwitchTeardown() {
    _cancel('stub.switchClass', 'stub.switchXfadeIn', 'stub.switchMid', 'stub.listMeasure');
    if (listView) {
        listView.style.transition = 'none';
        requestAnimationFrame(() => requestAnimationFrame(() => {
            listView.style.removeProperty('transition');
        }));
    }
    document.body.classList.remove('mode-xfade', 'mode-xfade-staged', 'mode-xfade-out', 'mode-xfade-in', 'to-main', 'to-list');
    document.documentElement.style.removeProperty('--xfade-scroll-y');
    _stubBridgeCancel();
    if (_stubSwitchPendingMid) {
        const mid = _stubSwitchPendingMid;
        _stubSwitchPendingMid = null;
        mid();
    }
    if (_stubThumbSizingDeferred) {
        _stubThumbSizingDeferred = false;
        __deferListThumbSizing = false;
        if (viewMode === 'list') _bindListThumbSizing();
    }
}

function _holdRevealsForSwitch() {
    if (!_isPanelView()) _settleReveals(() => true, _SB_STAGE_MS + 100, true);
}

function _stubRectSwitch(doSwitch) {
    const reducedMotion = _prefersReducedMotion();
    if (_still()) { doSwitch(); return; }
    if (reducedMotion || !document.getElementById('stub-bridge')) {
        _crossfadeSwitch(doSwitch);
        return;
    }
    if (_stubBridgeActive || _modeBridgeInFlight) {
        _stubSwitchTeardown();
        doSwitch();
        return;
    }

    const startWasList = (viewMode === 'list');
    const directionClass = startWasList ? 'to-main' : 'to-list';

    const sources = _stubCaptureRects();

    if (startWasList) {
        const sy = (document.scrollingElement && document.scrollingElement.scrollTop) || 0;
        document.documentElement.style.setProperty('--xfade-scroll-y', sy + 'px');
    }

    _holdRevealsForSwitch();
    document.body.classList.add('mode-xfade', 'mode-xfade-staged', directionClass, 'stub-bridging');
    void document.body.offsetHeight;

    _stubBridgeAnimate(sources, { listSide: startWasList ? 'source' : 'target' });

    const mid = () => {
        if (!startWasList) {
            __deferListThumbSizing = true;
            _stubThumbSizingDeferred = true;
        }
        _bridgeSwitchMid(doSwitch, _SB_MOVE_MS, startWasList ? null : _stubSizeVisibleListThumbs, (revealDelay) => {
            if (startWasList) return;
            _after('stub.switchXfadeIn', () => {
                if (document.body.classList.contains('mode-xfade-staged')) {
                    document.body.classList.add('mode-xfade-in');
                }
            }, revealDelay);
        });
    };
    _armBridgeMid(mid, _SB_MOVE_MS);
}

function _bridgeCarriedImage() {
    let id = null;
    let el = null;
    if (viewMode === 'grid' && gridSelectedId && _gridCardById && _gridCardById[gridSelectedId]) {
        id = gridSelectedId;
        el = _gridCardById[id].querySelector('img.grid-thumb');
    } else if (viewMode === 'list' && listSelectedId && listView) {
        id = listSelectedId;
        el = listView.querySelector('.list-item[data-id="' + CSS.escape(id) + '"] .list-thumb');
    } else if (viewMode === 'monad' && selectedMonadId) {
        id = selectedMonadId;
        const art = _articleById(id);
        el = art ? art.querySelector('img') : null;
    }
    if (!id || !el) return null;
    const it = _getTagItemById()[id];
    if (it && it._isPlaceholderImg) return null;
    const ref = { id, el };
    const big = new Image();
    big.decoding = 'async';
    big.src = _imgUrl(id);
    if (big.decode) big.decode().then(() => { ref.el = big; }, () => {});
    return ref;
}

const GRID_BRIDGE_MOVE_MS = SLOW_MS;
function _gridRectSwitch(doSwitch) {
    const reducedMotion = _prefersReducedMotion();
    if (_still() || reducedMotion || !document.getElementById('stub-bridge')) {
        doSwitch();
        return;
    }
    if (_stubBridgeActive || _modeBridgeInFlight) {
        _stubSwitchTeardown();
        doSwitch();
        return;
    }
    const sources = _stubCaptureRects();
    _holdRevealsForSwitch();
    document.body.classList.add('stub-bridging');
    _stubBridgeAnimate(sources, { direct: true, moveMs: GRID_BRIDGE_MOVE_MS, image: _bridgeCarriedImage() });

    const mid = () => _bridgeSwitchMid(doSwitch, GRID_BRIDGE_MOVE_MS, () => {
        if (viewMode === 'list') {
            _stubSizeVisibleListThumbs();
            _updateListYearHeads(true);
            void listView.offsetHeight;
        }
        _settleMonadCentre();
    });
    _armBridgeMid(mid, GRID_BRIDGE_MOVE_MS);
}

function _bridgeSwitchMid(doSwitch, moveMs, prepare, onReveal) {
    _cancel('stub.switchMid');
    _stubSwitchPendingMid = null;
    try {
        doSwitch();
    } catch (err) {
        _stubSwitchTeardown();
        throw err;
    }
    try {
        if (prepare) prepare();
    } catch (err) {
        console.error('[stub-bridge] target preparation failed', err);
    }
    _cancel('render.animatedClass', 'render.transitionAnchor');
    if (document.body.classList.contains('animated')) {
        document.body.classList.remove('animated', 'stagger-reveal');
        _scheduleLayerDemotion();
    }
    const resolve = () => {
        let revealDelay = moveMs;
        try {
            if (_stubBridgeResolveTargets) {
                const r = _stubBridgeResolveTargets(_stubCaptureRects());
                if (typeof r === 'number') revealDelay = r;
            }
        } catch (err) {
            console.error('[stub-bridge] target measurement failed', err);
        }
        _after('stub.switchClass', _stubSwitchTeardown, revealDelay + _SB_STAGE_MS + 30);
        if (onReveal) onReveal(revealDelay);
    };
    if (viewMode === 'list') _onFrame('stub.listMeasure', () => _onFrame('stub.listMeasure', resolve));
    else resolve();
}

function _armBridgeMid(mid, moveMs) {
    _stubSwitchPendingMid = mid;
    _after('stub.switchMid', mid, _SB_STAGE_MS + 40);
    _after('stub.switchClass', _stubSwitchTeardown, _SB_STAGE_MS + _SB_RESOLVE_CAP_MS + moveMs + _SB_STAGE_MS + 90);
}

function _crossfadeSwitch(doSwitch) {
    const startWasList = (viewMode === 'list');
    const directionClass = startWasList ? 'to-main' : 'to-list';

    if (startWasList) {
        const sy = document.scrollingElement.scrollTop || 0;
        document.documentElement.style.setProperty('--xfade-scroll-y', sy + 'px');
    }

    document.body.classList.add('mode-xfade', directionClass);
    void document.body.offsetHeight;

    const cleanup = () => {
        document.body.classList.remove('mode-xfade', 'mode-xfade-seq', 'mode-xfade-out', 'to-main', 'to-list');
        document.documentElement.style.removeProperty('--xfade-scroll-y');
    };

    const runSwitchSafely = () => {
        try {
            doSwitch();
        } catch (err) {
            cleanup();
            throw err;
        }
    };

    if (startWasList) {
        document.body.classList.add('mode-xfade-seq');
        requestAnimationFrame(() => {
            document.body.classList.add('mode-xfade-out');
        });
        setTimeout(() => {
            runSwitchSafely();
        }, MID_MS);
    } else {
        runSwitchSafely();
    }
    const totalMs = startWasList ? 3 * MID_MS : SLOW_MS;
    setTimeout(cleanup, totalMs + 20);
}

function _listToMain() {
    const q = searchInput.value.trim();
    const sel = listSelectedId;

    const doSwitch = () => {
        try {
            document.documentElement.scrollTop = 0;
            document.body.scrollTop = 0;
        } catch (_) {  }

        document.body.classList.remove('list-view');
        _openMapSide(sel, q);

    };

    if (sel) {
        _modeBridgeSelected(sel, doSwitch);
    } else {
        _stubRectSwitch(doSwitch);
    }
}

function _mainToList() {
    if (viewMode === 'monad' && selectedMonadId) {
        _modeBridgeSelected(selectedMonadId, () => switchToListView(true, true));
    } else {
        _stubRectSwitch(() => switchToListView(true, true));
    }
}

function _openMapSide(sel, q) {
    if (sel) {
        switchToMonadView(sel, true, false);
    } else if (q.length >= 2) {
        switchToSearchView(q, false);
        _pushAddress('#q:' + encodeURIComponent(q));
    } else {
        switchToMapView(true);
    }
}

const activeKeys = new Set();

function _heldKey(e) {
    return e.key === '+' ? '=' : e.key;
}

function _stopHeldKeys() {
    if (_keyIntervalId === null) return;
    clearInterval(_keyIntervalId);
    _keyIntervalId = null;
}
let _keyIntervalId = null;

function continuousUpdate() {
    const panSpeed = 5;
    const zoomSpeed = 0.005;
    const centerX = __mainCenterX();
    const centerY = window.innerHeight / 2;

    let moved = false;

    if (viewMode === 'map') {
        if (activeKeys.has('ArrowUp')) {
            panY += panSpeed;
            moved = true;
        }
        if (activeKeys.has('ArrowDown')) {
            panY -= panSpeed;
            moved = true;
        }
        if (activeKeys.has('ArrowLeft')) {
            panX += panSpeed;
            moved = true;
        }
        if (activeKeys.has('ArrowRight')) {
            panX -= panSpeed;
            moved = true;
        }
    }
    if (viewMode === 'map' || viewMode === 'search') {
        const _kbZoomStep = zoomSpeed * _zoomStepGain('keyboard') * 0.5 * _MAP_ZOOM_INPUT_ADJ;
        if (activeKeys.has('=')) {
            updateZoom(_kbZoomStep, centerX, centerY);
            moved = true;
        }
        if (activeKeys.has('-')) {
            updateZoom(-_kbZoomStep, centerX, centerY);
            moved = true;
        }
    }

    if (moved) {
        clampPan();
        update();
    }

    if (activeKeys.size === 0) _stopHeldKeys();
}

function _openSearchShortcut() {
    if (viewMode === 'monad') switchToMapView(true, true);

    if (activeTag) {
        _clearTagFilterState();
        _setHashForCurrentState(false);
        _updateDocTitle();
        _scheduleTagCloudUpdate(true);
        if (searchInput && searchInput.value.trim().startsWith('#')) {
            searchInput.value = '';
            document.body.classList.remove('search-has-query');
        }
        if (viewMode === 'map' || viewMode === 'search') resetView(true);
        _updateCancelButton();
    }

    if (viewMode === 'grid') {
        if (gridSelectedId) _gridSelect(null, { updateHash: false, scroll: false });
        if ((searchQuery || '').trim() || (searchInput && searchInput.value.trim())) _clearSearchState();
        renderGrid(true);
        _gridScrollToTop();
        _setHashForCurrentState(false);
        _updateDocTitle();
        _updateCancelButton();
    }

    if (viewMode === 'list') {
        if (listSelectedId) {
            setListSelection(listSelectedId, false, true, true, true);
            listSelectedId = null;
        }
        _updateCancelButton();
        renderList();
        if (listView) _scrollListToTop(MID_MS);
    }

    openSearch();
}

window.addEventListener('keydown', (e) => {
    if (_booting()) return;

    if (typeof _welcomeOpen === 'function' && _welcomeOpen()) {
        if (e.key === 'Tab' || e.metaKey || e.ctrlKey || e.altKey) return;
        const focused = document.activeElement && document.activeElement.closest
            && document.activeElement.closest('#welcome button');
        const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        let btn = null;
        if ((k === 'Enter' || k === ' ') && focused) btn = focused;
        else if (k === 'Escape' || k === 'Enter' || k === ' ' || k === 'ArrowRight') btn = document.getElementById('welcome-start');
        else if (k === 'ArrowLeft' || k === 'i') btn = document.getElementById('welcome-more');
        if (btn) {
            e.preventDefault();
            _pressFeedback(btn);
            btn.click();
        }
        return;
    }

    if (typeof _walkRunning === 'function' && _walkRunning() && e.key !== 'R'
        && e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'Meta') {
        _walkStop();
    }

    if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        _netMarkInteraction(260);
        e.preventDefault();
        _openSearchShortcut();
        return;
    }

    if (document.activeElement === searchInput) return;

    if (e.altKey && e.code === 'Space') {
        _netMarkInteraction(260);
        e.preventDefault();
        _flashButton('shuffle-btn');
        _doShuffle();
        return;
    }

    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === 'i') {
        _netMarkInteraction(260);
        e.preventDefault();
        toggleInfo(true);
        return;
    }
    if (e.key === '1' || e.key === '2' || e.key === '3') {
        _netMarkInteraction(260);
        e.preventDefault();
        const next = ({ '1': 'map', '2': 'grid', '3': 'list' })[e.key];
        if (next === _currentViewSeg()) return;
        _pressFeedback(modeBtn ? modeBtn.querySelector('.view-seg[data-view="' + next + '"]') : null);
        _switchViewTo(next);
        return;
    }
    if (e.key === 'r') {
        _netMarkInteraction(260);
        e.preventDefault();
        _flashButton('shuffle-btn');
        _doShuffle();
        return;
    }
    if (e.key === 'R') {
        _netMarkInteraction(260);
        e.preventDefault();
        _flashButton('shuffle-btn');
        if (typeof _walkToggle === 'function') _walkToggle();
        return;
    }
    if (e.key === 'f') {
        _netMarkInteraction(260);
        e.preventDefault();
        _openSearchShortcut();
        return;
    }

    if (e.key === ' ') {
        if (lightboxOpen) {
            e.preventDefault();
            closeLightbox();
            return;
        }

        if (_isPanelView()) {
            _panelScrollKey(e);
            return;
        }

        _netMarkInteraction(260);
        e.preventDefault();
        return;
    }

    if (e.key === 'Enter') {
        if (infoIsOpen() || (e.target.closest && e.target.closest('button, a[href]'))) return;
        const openId = _selectedItemId();
        const openItem = openId ? _getTagItemById()[openId] : null;
        if (openItem && openItem.url) {
            window.open(openItem.url, '_blank', 'noopener');
        }
        return;
    }

    if (e.key === 'Escape') {
        _netMarkInteraction(260);
        if (lightboxOpen) { closeLightbox(); return; }
        if (infoIsOpen()) { _flashInfoClose(); closeInfo(); return; }

        const hadSearch = !!(searchInput && searchInput.value && searchInput.value.trim()) || ((searchQuery || '').trim().length >= 2);
        const hadTag = !!(activeTag && activeTag.trim());

        if (viewMode === 'list') {
            _flashCancelButton();
            if (listSelectedId && (hadSearch || hadTag)) {
                if (hadSearch) { _clearSearchState(); if (searchInput) searchInput.blur(); }
                if (hadTag) _clearTagFilterState();
                _animateListFilterDeselecting();
            } else if (hadSearch) {
                closeSearch();
            } else if (hadTag) {
                _clearTagFilterState();
                _animateListFilterDeselecting();
            } else if (listSelectedId) {
                const _selEl = _getListItemEl(listSelectedId);
                if (_selEl) _deselectListItemFromClick(_selEl, listSelectedId);
                else setListSelection(listSelectedId, false, true, true, true);
            } else if (listView) {
                _scrollListToTop(MID_MS);
            }

            _updateCancelButton();
            _writeAddress({ view: 'list' }, false);
            _updateDocTitle();
            _scheduleTagCloudUpdate(true);
            return;
        }

        if (viewMode === 'grid') {
            if (gridSelectedId || hadSearch || hadTag) _flashCancelButton();
            if (!_gridClearSelectionAndFilter(true) && gridView) {
                gridView.scrollTo({ top: 0, behavior: SCROLL_BEHAVIOR });
            }
            _updateCancelButton();
            _scheduleTagCloudUpdate(true);
            return;
        }

        if (viewMode === 'monad') {
            _flashCancelButton();
            _monadCloseSelection();
            _scheduleTagCloudUpdate(true);
            return;
        }

        _flashCancelButton();
        if (hadTag && viewMode === 'map') {
            if (hadSearch) closeSearch();
            _clearTagFilterKeepView(false);
            _setHashForCurrentState(false);
            _updateDocTitle();
            _scheduleTagCloudUpdate(true);
            return;
        }
        if (hadSearch) closeSearch();
        if (hadTag) { _clearTagFilterState(); }

        _setHashForCurrentState(false);
        _updateDocTitle();

        triggerAnimation();
        _resetBreathingLayout();
        zoom = 0;
        panX = 0;
        panY = 0;
        if (viewMode === 'search') {
            switchToMapView(false, false, false);
        } else {
            update();
        }
        _scheduleTagCloudUpdate(true);
        tagVis.updateAfterTransition();
        return;
    }

    if (lightboxOpen && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) {
        e.preventDefault();
        closeLightbox();
        return;
    }

    if (viewMode === 'grid' && gridSelectedId
        && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const ae = document.activeElement;
        const tag = ae ? ae.tagName : '';
        if (!(ae && (tag === 'INPUT' || tag === 'TEXTAREA' || ae.isContentEditable))) {
            e.preventDefault();
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') _gridStepSelection(e.key === 'ArrowRight' ? 1 : -1);
            else _gridStepSelectionVertical(e.key === 'ArrowDown' ? 1 : -1);
            return;
        }
    }

    if (viewMode === 'grid' && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) {
        _panelScrollKey(e);
        return;
    }

    if (viewMode === 'list' && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (!listView) return;

        if (!listSelectedId) {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') _panelScrollKey(e);
            return;
        }

        e.preventDefault();
        _stepListSelectionVisible((e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : -1);
        return;
    }
    if (viewMode === 'list' && ['PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) {
        _panelScrollKey(e);
        return;
    }

    const navKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '=', '-'];
    if (!navKeys.includes(e.key)) return;

    if (_isPanelView()) return;

    if (lightboxOpen) { e.preventDefault(); closeLightbox(); return; }

    _netMarkInteraction(260);
    e.preventDefault();

    const key = _heldKey(e);
    if (!activeKeys.has(key)) {
        activeKeys.add(key);

        if (_keyIntervalId === null) {
            continuousUpdate();
            _keyIntervalId = setInterval(continuousUpdate, 16);
        }
    }
});

window.addEventListener('keyup', (e) => {
    activeKeys.delete(_heldKey(e));
    if (activeKeys.size === 0) _stopHeldKeys();
});

window.addEventListener('blur', () => {
    activeKeys.clear();
    _stopHeldKeys();
});

document.querySelector('main').addEventListener('dblclick', (e) => {
    if (e.target === e.currentTarget) resetView(true);
});

window.addEventListener('contextmenu', () => {
    isDragging = false;
});

let _panelAnchorHold = null;
let _panelAnchorRest = null;

function _panelScroller() {
    if (viewMode === 'grid') return gridView;
    if (viewMode === 'list') return listView;
    return null;
}

function _capturePanelAnchor() {
    if (!_panelScroller()) return null;
    const selId = viewMode === 'list' ? listSelectedId : gridSelectedId;
    const sel = !selId ? null : (viewMode === 'list' ? _getListItemEl(selId) : (_gridCardById && _gridCardById[selId]));
    if (sel && sel.isConnected) {
        const r = sel.getBoundingClientRect();
        if (r.bottom > 0 && r.top < window.innerHeight) return { node: sel, top: r.top };
    }
    const x = Math.round(window.innerWidth / 2);
    const y = Math.round(window.innerHeight / 2);
    const hit = document.elementFromPoint(x, y);
    const node = (hit && hit.closest)
        ? hit.closest('#list-view .list-item[data-id], #grid-view .grid-card[data-id]')
        : null;
    if (!node) return null;
    return { node, top: node.getBoundingClientRect().top };
}

function _restorePanelAnchor(a) {
    if (!a || !a.node || !a.node.isConnected) return false;
    const sc = _panelScroller();
    if (!sc) return false;
    const delta = a.node.getBoundingClientRect().top - a.top;
    if (Math.abs(delta) < 0.5) return false;
    sc.scrollTop = Math.max(0, sc.scrollTop + delta);
    return true;
}

function _holdPanelAnchor(durMs) {
    const sc = _panelScroller();
    const rest = _panelAnchorRest;
    const a = (rest && sc && rest.node.isConnected && sc.contains(rest.node)) ? { node: rest.node, top: rest.top } : _capturePanelAnchor();
    if (!a) return;
    _panelAnchorHold = a;
    const t0 = performance.now();
    let end = t0 + Math.max(0, durMs || 0);
    const tick = () => {
        if (_panelAnchorHold !== a) return;
        if (_readerTouchDown) { _panelAnchorHold = null; return; }
        const now = performance.now();
        if (_restorePanelAnchor(a)) end = Math.max(end, now + 150);
        if (now < Math.min(end, t0 + 2000)) { requestAnimationFrame(tick); return; }
        _panelAnchorHold = null;
        _scheduleTagCloudUpdate(true);
    };
    requestAnimationFrame(tick);
}

function _notePanelRest() {
    if (_panelAnchorHold || !_panelScroller()) return;
    _onFrame('panel.rest', () => { if (!_panelAnchorHold) _panelAnchorRest = _capturePanelAnchor(); });
}
window.addEventListener('scroll', _notePanelRest, { passive: true });
document.addEventListener('transitionend', (e) => {
    if (e.target && e.target.closest && e.target.closest('#list-view, #grid-view')) _notePanelRest();
}, { passive: true, capture: true });

['wheel', 'touchstart', 'keydown'].forEach((evt) => {
    window.addEventListener(evt, () => { _panelAnchorHold = null; }, { passive: true, capture: true });
});

function _coreResetForModeSwitch() {
    viewMode = 'map';
    selectedMonadId = null;
    _selectedMonadItem = null;
    _monadLinkedSet = new Set();
    activeTag = '';
    searchQuery = '';
    searchScores = {};
    _searchBreathingKey = '';
    _suppressSearchFitOnce = false;
    _tagPeekIds = null;
    _tagCloudPassOwnedByStage = false;
    _deferredTagHideToken++;
    _historyReserved = false;
    _stubLastBelow = null;
    _stubReconcilePending = false;
    _transitionEndsAt = 0;
    _imageHashBase = null;
    _imageHashPushed = false;
    _shownBase = null;
    _lbFromAddress = false;
    _hashBridgeInner = false;
    _stubHoveredArticle = null;
    _modeBridgeInFlight = false;
    _stubBridgeActive = false;
    _stubBridgeResolveTargets = null;
    _stubSwitchPendingMid = null;
    _stubThumbSizingDeferred = false;
    _panelAnchorHold = null;
    _panelAnchorRest = null;
    _imgSweepDeferrals = 0;
    if (_keyIntervalId !== null) { clearInterval(_keyIntervalId); _keyIntervalId = null; }
    if (_overscrollRAF) { cancelAnimationFrame(_overscrollRAF); _overscrollRAF = 0; }
    _overscrollY = 0;
    __imgPreload.clear();
    _labelStackFadeIn.length = 0;
    _detailBuiltIds.length = 0;
    activeKeys.clear();
    _rootRemPxVal = 0;
    _rootFontLastW = -1;
}

// ---- src/app/components.js ----
const TIP_DELAY_MS = 250;
const TIP_GAP_REM = 0.5;

let _tipEl = null;
let _tipFor = null;

function _tipNode() {
    if (!_tipEl) {
        _tipEl = document.createElement('div');
        _tipEl.id = 'ui-tip';
        _tipEl.setAttribute('aria-hidden', 'true');
        document.body.appendChild(_tipEl);
    }
    return _tipEl;
}

function _tipText(el) {
    if (!el) return '';
    if (el.id === 'search-box' && el.classList.contains('open')
        && !document.body.classList.contains('monad-view')) return '';
    return el.getAttribute('data-tip') || '';
}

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
    if (!_tipFor && !(_tipEl && _tipEl.classList.contains('visible'))) return;
    _cancel('tip.show', 'tip.ride');
    _tipFor = null;
    if (_tipEl) _tipEl.classList.remove('visible');
}

function _tipShow(el) {
    const text = _tipText(el);
    if (!text) { _tipHide(); return; }
    const node = _tipNode();
    node.textContent = text;
    _tipPlace(el);
    node.classList.add('visible');
}

function _tipRefresh(el) {
    if (!el || _tipFor !== el || !_tipEl || !_tipEl.classList.contains('visible')) return;
    _tipShow(el);
}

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
    if (wasUp) _tipShow(el);
    else _after('tip.show', () => { if (_tipFor === el) _tipShow(el); }, TIP_DELAY_MS);
}

document.addEventListener('pointerover', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (el) _tipEnter(el);
    else if (_tipFor) _tipHide();
});
document.addEventListener('pointerout', (e) => {
    if (!_tipFor) return;
    const to = e.relatedTarget;
    if (to && to.closest && to.closest('[data-tip]') === _tipFor) return;
    _tipHide();
});
document.addEventListener('pointerdown', _tipHide, true);
window.addEventListener('resize', _tipHide);
window.addEventListener('blur', _tipHide);
window.addEventListener('scroll', _tipHide, { passive: true, capture: true });

const infoOverlay = _infoOverlayRef;
const infoCloseBtn = document.getElementById('info-overlay-close');
const _infoPrefetch = (window._infoRequest || fetch('info.md', { cache: 'no-cache' }))
    .then(r => r.text())
    .then(md => {
        const lines = md.split('\n');
        let html = '';
        let inList = false;

        for (const line of lines) {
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
_infoPrefetch.then(html => {
    infoOverlay.innerHTML = html;
}).catch(() => {
    infoOverlay.innerHTML = '<p>Could not load info.</p>';
});

const INFO_TIP = 'About this webpage (I)';
const INFO_TIP_OPEN = 'Close about panel (I)';
function _syncInfoBtnLabel(open) {
    const el = document.getElementById('info-btn');
    if (!el) return;
    el.setAttribute('data-tip', open ? INFO_TIP_OPEN : INFO_TIP);
    el.setAttribute('aria-label', open ? 'Close about panel' : 'About this webpage');
    _tipRefresh(el);
    _tipRide(el, _cssMs('--midTrans', 400) + 60);
}

function _setInfoOpen(open) {
    if (document.body.classList.contains('info-open') === open) return;
    document.body.classList.toggle('info-open', open);
    _syncInfoBtnLabel(open);
    _updateDocTitle();
    document.body.classList.add('info-moving');
    _after('info.moving', () => document.body.classList.remove('info-moving'), _cssMs('--midTrans', 400) + 70);
    _invalidateMapOcc();
    _after('info.occ', _invalidateMapOcc, SLOW_MS + 50);
    if (typeof _peekReachInvalidate === 'function') _after('peek.reach', _peekReachInvalidate, _cssMs('--midTrans', 400) + 80);
}

function infoIsOpen() {
    return infoOverlay.classList.contains('visible');
}

function openInfo(updateHash) {
    _hideWelcome();
    _setInfoOpen(true);
    void infoOverlay.offsetWidth;
    infoOverlay.classList.add('visible');
    infoCloseBtn.classList.add('visible');

    if (updateHash !== false && !(window.location.hash || '').startsWith('#about')) {
        const _under = (window.location.hash || '').slice(1);
        history.pushState(null, '', _under ? ('#about/' + _under) : '#about');
    }
}

function closeInfo(updateHash) {
    _setInfoOpen(false);
    infoOverlay.classList.remove('visible');
    infoCloseBtn.classList.remove('visible');
    if (updateHash !== false && (window.location.hash || '').startsWith('#about')) {
        const _under = (window.location.hash || '').slice(1).replace(/^about\/?/, '');
        history.pushState(null, '', _under
            ? ('#' + _under)
            : (window.location.pathname + window.location.search));
    }
}

function toggleInfo(flash) {
    if (infoIsOpen()) {
        if (flash) _flashInfoClose();
        closeInfo();
    } else {
        if (flash) _flashButton('info-btn');
        openInfo();
    }
}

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
    window.addEventListener('pointerdown', release, true);
    timer = setTimeout(release, 1500);
}

['mousedown','touchstart'].forEach(evt => {
    document.addEventListener(evt, (e) => {
        if (!infoIsOpen()) return;
        if (e.target.closest && (e.target.closest('#info-overlay') || e.target.closest('#info-overlay-close') || e.target.closest('#info-btn'))) return;
        if (e.target.closest && e.target.closest('#mode-btn')) return;
        _closeInfoFromOutsidePress();
    }, { passive: true });
});
document.getElementById('info-btn').addEventListener('click', () => toggleInfo(false));

infoCloseBtn.addEventListener('click', () => closeInfo());

infoOverlay.addEventListener('wheel', (e) => e.stopPropagation(), { passive: false });
infoOverlay.addEventListener('mousedown', (e) => e.stopPropagation());
infoOverlay.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

{
    window.addEventListener('wheel', (e) => {
        if (isMobile || !document.body.classList.contains('info-open')) return;
        const t = e.target;
        if (t && t.closest && t.closest('#info-overlay')) return;
        closeInfo(true);
    }, { passive: true });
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

const _welcomeEl = document.getElementById('welcome');

function _welcomeOpen() {
    return !!_welcomeEl && !_welcomeEl.hidden;
}

function _hideWelcome() {
    if (!_welcomeOpen() || _booting()) return;
    _welcomeEl.classList.remove('visible');
    if (typeof window._noteVisit === 'function') window._noteVisit(true);
    const done = () => {
        if (!_welcomeEl) return;
        _welcomeEl.hidden = true;
        _updateDocTitle();
    };
    if (_prefersReducedMotion()) done();
    else _after('welcome.hide', done, _cssMs('--midTrans', 400) + 40);
}

if (_welcomeEl) {
    const more = document.getElementById('welcome-more');
    const start = document.getElementById('welcome-start');
    if (more) more.addEventListener('click', () => { if (!_booting()) openInfo(); });
    if (start) start.addEventListener('click', _hideWelcome);
    _welcomeEl.addEventListener('click', (e) => {
        if (e.target !== _welcomeEl || _booting()) return;
        if (start) _pressFeedback(start);
        _hideWelcome();
    });
    _welcomeEl.addEventListener('wheel', (e) => e.stopPropagation(), { passive: false });
    _welcomeEl.addEventListener('mousedown', (e) => e.stopPropagation());
    _welcomeEl.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
}

function _syncTagToSearchBox() {
    if (!_tagsInSearchBox()) {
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
        if (!searchInput.value.trim()) document.body.classList.remove('search-has-query');
        if (viewMode !== 'search' && !searchInput.value.trim()) {
            searchBox.classList.remove('open');
            document.body.classList.remove('search-open');
        }
    }
}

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

const mastodonBtn = document.getElementById('mastodon-btn');

function _mastodonUrl() {
    const id = viewMode === 'monad' ? selectedMonadId
        : viewMode === 'list' ? listSelectedId
        : viewMode === 'grid' ? gridSelectedId
        : null;
    if (!id) return '';
    const it = _getTagItemById()[id];
    return (it && it.mastodon && it.mastodon.url) ? it.mastodon.url : '';
}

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

function _updateMastodonButton() {
    if (!mastodonBtn) return;
    const has = !!_mastodonUrl();
    document.body.classList.toggle('has-mastodon-target', has);
    mastodonBtn.classList.toggle('mastodon-off-screen', has && !_mastodonItemInView());
}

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
        window.open(url, '_blank', 'noopener');
    });
}

const searchInput = document.getElementById('search-input');
const searchBox = document.getElementById('search-box');
const searchIcon = document.getElementById('search-icon');

function openSearch() {
    if (infoIsOpen()) closeInfo(true);
    _pressFeedback(document.getElementById('search-cancel-btn'));
    searchBox.classList.add('open');
    document.body.classList.add('search-open');
    searchInput.focus();
    setTimeout(() => searchInput.focus(), 120);
}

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
    const cross = document.getElementById('search-cancel-btn').offsetWidth || parseFloat(cs.paddingRight);
    const need = searchIcon.offsetWidth + _searchFitCtx.measureText(q).width
        + parseFloat(cs.paddingLeft) + cross + 12;
    const info = document.getElementById('info-btn').getBoundingClientRect();
    const edge = _cssLengthPx(document.documentElement, '--edge');
    const room = searchBox.getBoundingClientRect().right - (info.width ? info.right : 0) - edge;
    document.documentElement.style.setProperty('--search-fit-w', Math.ceil(Math.min(need, room)) + 'px');
    if (!searchBox.classList.contains('search-fit')) searchBox.classList.add('search-fit');
    const cap = parseFloat(getComputedStyle(searchBox).maxWidth);
    document.body.classList.toggle('search-overflow', need > Math.min(room, isFinite(cap) ? cap : Infinity) + 1);
    _onFrame('search.scrolled', _markSearchScrolled);
}
function _scheduleSearchFit() { _onFrame('search.fit', _fitSearchBox); }
function _markSearchScrolled() {
    document.body.classList.toggle('search-scrolled', searchBox.classList.contains('open') && searchInput.scrollLeft > 1);
}
['scroll', 'input', 'keyup', 'click', 'focus', 'blur', 'select'].forEach((type) =>
    searchInput.addEventListener(type, () => _onFrame('search.scrolled', _markSearchScrolled)));
searchInput.addEventListener('input', _scheduleSearchFit);
window.addEventListener('resize', _scheduleSearchFit);
if (document.fonts) document.fonts.ready.then(_scheduleSearchFit);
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

function _blurSearchIfFocused() {
    if (document.activeElement === searchInput) {
        searchInput.blur();
    }
}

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
        _updateListHash(true, !!(listSelectedId || activeTag));
        _updateDocTitle();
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
        _writeAddress(activeTag ? { t: activeTag } : {}, false);
        _updateDocTitle();
        _scheduleTagCloudUpdate(true);
        return;
    }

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
        searchInput.focus();
        return;
    }
    openSearch();
});

searchBox.addEventListener('click', (e) => {
    e.stopPropagation();
    if (viewMode === 'monad') return;
    if (e.target.closest('#search-icon')) return;
    if (!searchBox.classList.contains('open')) {
        openSearch();
    }
});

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

function _selectSearchedKey(id) {
    if (!id || (searchInput.value || '').trim().toLowerCase() !== id.toLowerCase()) return;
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
        if (isMobile && typeof _itemBridge === 'function' && _itemBridge(id, () => switchToMonadView(id, true, false), true)) return;
        switchToMonadView(id);
    }
}

function _queueSearchedKey(id, delay) {
    _cancel('search.keySelect');
    if (!id) return;
    _after('search.keySelect', () => _selectSearchedKey(id), delay || 0);
}

searchInput.addEventListener('input', (e) => {
    const raw = (e.target.value || '');
    const query = raw.trim();

    if (_tagsInSearchBox() && query.startsWith('#')) {
        const tag = query.slice(1).trim();

        _cancel('search.input');
        searchQuery = '';
        searchScores = {};
        listSelectedId = null;

        activeTag = tag;
        _applyTagFilterToMap();

        document.body.classList.toggle('search-has-query', !!query && query !== '#');
        searchBox.classList.add('open');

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
            if (zoom > 0.02 || Math.abs(panX) > 0.5 || Math.abs(panY) > 0.5) resetView(true);
            else {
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

    const inputFocused = document.activeElement === searchInput;
    document.body.classList.toggle('search-has-query', query.length > 0 || inputFocused);
    if (query.length > 0 || inputFocused) {
        searchBox.classList.add('open');
    }

    _after('search.input', () => _runSearchInput(false), 500);
});

function _runSearchInput(enter) {
    const currentQuery = (searchInput.value || '').trim();
    const isEffectiveSearch = currentQuery.length >= 2;
    const keyId = _searchKeyMatch(currentQuery, enter);

    const hidden = _hiddenOnMap();

    if (activeTag) {
        activeTag = '';
        _applyTagFilterToMap();
        _syncTagToSearchBox();
    }

    if (viewMode === 'list') {
        searchQuery = isEffectiveSearch ? currentQuery : '';
        searchScores = isEffectiveSearch ? computeSearchScores(currentQuery) : {};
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
        _queueSearchedKey(keyId, SLOW_MS);
        return;
    }

    if (viewMode === 'grid') {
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
        _queueSearchedKey(keyId, SLOW_MS + 100);
    } else {
        searchQuery = '';
        searchScores = {};
        _scheduleTagCloudUpdate(false);
    }
}

searchInput.addEventListener('focus', () => {
    if (infoIsOpen()) closeInfo(true);
    if (!searchBox.classList.contains('open')) {
        openSearch();
    }
    if (searchInput.value) {
        searchInput.select();
    }
});

searchInput.addEventListener('blur', () => {
    setTimeout(() => {
        const q = (searchInput.value || '').trim();
        if (!q) {
            document.body.classList.remove('search-has-query');
            if (document.activeElement !== searchInput && searchBox.classList.contains('open')) {
                searchBox.classList.remove('open');
                document.body.classList.remove('search-open');
            }
        }
        _updateCancelButton();
    }, 100);
});

searchInput.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    e.stopPropagation();
    const q = (searchInput.value || '').trim();

    if (e.key === 'Escape') {
        e.preventDefault();
        _flashCancelButton();
        closeSearch();
        return;
    }

    if (e.key === 'Enter' && q.charAt(0) === '#') {
        const match = _resolveTagName(q.slice(1));
        if (match) {
            e.preventDefault();
            _cancel('search.input');
            searchInput.blur();
            if (activeTag === match) {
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
        searchInput.blur();
    }
});

searchBox.addEventListener('mousedown', (e) => {
    e.stopPropagation();
});

const searchCancelBtn = document.getElementById('search-cancel-btn');
function _runSearchCancel(e) {
    e.stopPropagation();

    if (infoIsOpen()) closeInfo(false);

    if (isMobile && viewMode === 'monad' && _detailPanelPrefix()) {
        _onFrame('monad.leaveFromCancel', () => {
            if (viewMode === 'monad') _monadLeaveToOrigin();
        });
        return;
    }

    const _gridHadSel = (viewMode === 'grid' && !!gridSelectedId);
    if (_gridHadSel) _gridSelect(null, { updateHash: false, scroll: false });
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

    const _hadQuery = !!(searchInput.value.trim() || (searchQuery || '').trim());

    if (searchInput.value.trim() || searchQuery || searchBox.classList.contains('open')) {
        searchInput.blur();
        closeSearch();
    }
    document.body.classList.remove('search-open');

    const hadTag = !!activeTag;
    if (activeTag) {
        _clearTagFilterKeepView(true);
    }

    if (viewMode === 'list' && listSelectedId) {
        setListSelection(listSelectedId, false, true, true, true);
    }

    if (viewMode === 'list' && hadTag) {
        _animateListFilter();
        _updateListHash(true, true);
        _updateDocTitle();
    }
    if (_gridHadSel && viewMode === 'grid' && !activeTag && !(searchQuery || '').trim()) _setHashForCurrentState(true);

    if (viewMode === 'monad') {
        if (_hadQuery || hadTag) {
            const a = _parseAddress();
            if (a.i) _writeAddress({ view: a.view, i: a.i }, false);
        }
        _monadLeaveToOrigin();
    }

    if (viewMode === 'search') {
        switchToMapView();
    }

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
        if (settled >= 2 || performance.now() - t0 > 2500) { done(); _openMobileItemDetail(id, panel); return; }
        _after('shuffle.panelScroll', check, 50);
    };
    _after('shuffle.panelScroll', check, 100);
}

function _doShuffle() {
    if (infoIsOpen()) closeInfo(false);

    const hadFilter = !!activeTag || !!searchInput.value.trim() || !!(searchQuery || '').trim();
    if (activeTag) _clearTagFilterState();
    if (searchInput.value.trim() || (searchQuery || '').trim()) {
        _clearSearchState();
        searchInput.blur();
    }

    if (viewMode === 'grid') {
        if (hadFilter) renderGrid();
        const pool = _gridPlaced.map(p => p.id).filter(id => id !== gridSelectedId);
        const randomId = pool[Math.floor(Math.random() * pool.length)];
        if (!randomId) return;
        if (isMobile) { _shuffleOpenInPanel(randomId, 'grid'); return; }
        _gridSelect(randomId, { scroll: 'center', animate: !isMobile });
        return;
    }

    if (viewMode === 'list') {
        listSelectedId = null;

        const _travel = isMobile && !_still() && !_prefersReducedMotion();
        if (isMobile && !_travel) {
            window.scrollTo(0, 0);
            document.body.classList.add('list-instant');
        }

        if (!_travel || hadFilter) renderList();

        const pool = (listOrderIds && listOrderIds.length) ? listOrderIds : items.map(i => i.id);
        const randomId = pool[Math.floor(Math.random() * pool.length)];
        if (isMobile && randomId) { _shuffleOpenInPanel(randomId, 'list'); return; }
        if (randomId) setListSelection(randomId, true, true, true, true, 'center');
        return;
    }

    const candidates = selectedMonadId
        ? items.filter(i => i.id !== selectedMonadId)
        : items;
    const randomItem = candidates[Math.floor(Math.random() * candidates.length)];
    if (!randomItem) return;
    const _panel = _detailPanelPrefix();
    if (isMobile && (_panel === 'grid' || _panel === 'list')) {
        const hash = _viewAddress(_panel, { i: randomItem.id });
        if (window.location.hash !== hash) history.pushState(null, '', hash);
        _enterMobileItemDetail(randomItem.id, true);
        return;
    }
    switchToMonadView(randomItem.id, true, true, true);
}

const SHUFFLE_WALK_STEP_MS = 10000;
const SHUFFLE_TITLE = 'Random item (R)';
const SHUFFLE_WALK_TITLE = 'Random item walk (⇧ R)';
let _walkOn = false;

function _walkRunning() { return _walkOn; }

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
    document.documentElement.style.setProperty('--walk-step', (SHUFFLE_WALK_STEP_MS / 1000) + 's');
    document.body.classList.add('walk-running');
    _walkStep();
}

function _walkStop() {
    if (!_walkOn) return;
    _walkOn = false;
    _cancel('walk.step');
    document.body.classList.remove('walk-running');
}

function _walkToggle() { if (_walkOn) _walkStop(); else _walkStart(); }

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

function _syncViewSwitcher() {
    const btn = document.getElementById('mode-btn');
    if (!btn) return;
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

function _switchViewTo(target) {
    const cur = _currentViewSeg();
    if (!target || target === cur) return;
    if (infoIsOpen()) closeInfo(false);
    _reserveHistoryEntry();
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

const lightboxEl = document.getElementById('lightbox');
let lightboxOpen = false;
let _lightboxClone = null;
let _lightboxSourceImg = null;

let _lbPanning = false;
let _lbPanStartX = 0, _lbPanStartY = 0;
let _lbOffsetX = 0, _lbOffsetY = 0;
let _lbStartOffsetX = 0, _lbStartOffsetY = 0;
let _lbMaxPanX = 0, _lbMaxPanY = 0;
let _lbDidPan = false;
let _lbImageFits = false;
let _lbZoom = 1, _lbMinZoom = 1, _lbMaxZoom = 1.5;
let _lbNatW = 0, _lbNatH = 0;
let _lbCx = 0, _lbCy = 0;

let _lbDragDismiss = false;
let _lbDDStartX = 0, _lbDDStartY = 0;
let _lbDDFingerY = 0;
let _lbDDCloseDistance = 0;

let _lbSuppressNextClick = false;

let _lbPinching = false;
let _lbPinchStartDist = 0;
let _lbPinchStartZoom = 1;
let _lbPinchMidX = 0, _lbPinchMidY = 0;
let _lbPinchStartOffsetX = 0, _lbPinchStartOffsetY = 0;

const _LB_UNDER_MIN_FACTOR = 0.6;
const _LB_CLOSE_THRESHOLD = 0.75;

function _lbMaybeDismissOnRelease(clone) {
    if (!lightboxOpen) return;
    if (!_lightboxClone || clone !== _lightboxClone) return;

    const closeBelow = _lbMinZoom * _LB_CLOSE_THRESHOLD;

    if (_lbZoom < closeBelow) {
        closeLightbox();
        return;
    }

    if (_lbZoom < _lbMinZoom) {
        _lbZoomToward(_lbCx, _lbCy, _lbMinZoom, clone);
    }
}

function _lbUpdateBounds() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    _lbMaxPanX = Math.abs((_lbNatW * _lbZoom - vw) / 2);
    _lbMaxPanY = Math.abs((_lbNatH * _lbZoom - vh) / 2);
    _lbImageFits = (_lbNatW * _lbZoom <= vw && _lbNatH * _lbZoom <= vh);
}

function _lbClampOffset() {
    if (_lbImageFits) {
        _lbOffsetX = 0;
        _lbOffsetY = 0;
        return;
    }
    _lbOffsetX = Math.max(-_lbMaxPanX, Math.min(_lbMaxPanX, _lbOffsetX));
    _lbOffsetY = Math.max(-_lbMaxPanY, Math.min(_lbMaxPanY, _lbOffsetY));
}

function _lbExitCueT() {
    if (!_lbMinZoom) return 0;
    const closeBelow = _lbMinZoom * _LB_CLOSE_THRESHOLD;

    if (_lbZoom >= _lbMinZoom) return 0;
    const denom = Math.max(1e-6, _lbMinZoom - closeBelow);
    return _clamp01((_lbMinZoom - _lbZoom) / denom);
}

const _LB_CUE_IDS = ['info-btn','shuffle-btn','mode-btn','search-box','search-cancel-btn','mastodon-btn', 'trail-btn'];

function _lbClearExitCueTargets() {
    for (const id of _LB_CUE_IDS) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.classList.remove('lb-exit-cue-target');
        el.classList.remove('lb-exit-hide');
    }
}

function _lbIsElementVisuallyActive(el) {
    if (!el) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (cs.pointerEvents === 'none') return false;
    const op = parseFloat(cs.opacity || '1');
    if (!Number.isFinite(op) || op < 0.05) return false;
    if ((el.offsetWidth || 0) < 2 || (el.offsetHeight || 0) < 2) return false;
    return true;
}

function _lbSetExitCueTargets() {
    _lbClearExitCueTargets();

    const body = document.body;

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

    if (mastodonBtn) mastodonBtn.classList.add('lb-exit-hide');

    for (const id of ['info-btn','trail-btn','shuffle-btn','mode-btn']) {
        const el = document.getElementById(id);
        if (_lbIsElementVisuallyActive(el)) el.classList.add('lb-exit-cue-target');
    }
}

function _lbUpdateExitCue(t) {
    document.body.style.setProperty('--lb-exit', (Number.isFinite(t) ? t : 0).toFixed(3));
}

function _lbApplyTransform(clone) {
    const t = _lbExitCueT();

    clone.style.transform = `translate(${_lbOffsetX}px, ${_lbOffsetY}px) scale(${_lbZoom})`;

    if (lightboxOpen) _lbUpdateExitCue(t);
}
function _lbUpdateCursor(clone) {
    clone.classList.toggle('fits', _lbImageFits);
}

function _lbBeginPan(x, y, clone) {
    _lbPanning = true;
    _lbPanStartX = x;
    _lbPanStartY = y;
    _lbStartOffsetX = _lbOffsetX;
    _lbStartOffsetY = _lbOffsetY;
    clone.classList.add('panning');
}

function _lbPanTo(x, y, clone) {
    const dx = x - _lbPanStartX;
    const dy = y - _lbPanStartY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) _lbDidPan = true;
    _lbOffsetX = _lbStartOffsetX + dx;
    _lbOffsetY = _lbStartOffsetY + dy;
    _lbClampOffset();
    _lbApplyTransform(clone);
}

function _lbCommitZoom(newZoom, clone) {
    _lbZoom = newZoom;
    _lbUpdateBounds();
    _lbClampOffset();
    _lbApplyTransform(clone);
    _lbUpdateCursor(clone);
}

function _lbZoomToward(px, py, newZoom, clone) {
    const oldZoom = _lbZoom;
    const hardMin = _lbMinZoom * _LB_UNDER_MIN_FACTOR;
    newZoom = Math.max(hardMin, Math.min(_lbMaxZoom, newZoom));
    if (newZoom === oldZoom) return;
    const ratio = newZoom / oldZoom;
    _lbOffsetX = (px - _lbCx) * (1 - ratio) + _lbOffsetX * ratio;
    _lbOffsetY = (py - _lbCy) * (1 - ratio) + _lbOffsetY * ratio;
    _lbCommitZoom(newZoom, clone);
    if (clone) {
    }
}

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
    return 0.5;
}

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

function openLightboxFromImage(srcImg, natW, natH) {
    if (!srcImg) return;

    natW = natW || srcImg.naturalWidth;
    natH = natH || srcImg.naturalHeight;
    if (!natW || !natH) return;

    if (_lightboxClone && !lightboxOpen) {
        _cancel('lightbox.close');
        _lbFinishClose(_lightboxClone, _lightboxSourceImg, false);
    }

    const rect = _getFittedImgRect(srcImg, natW, natH);

    const vw = window.innerWidth;
    const vh = window.innerHeight;

    _lbNatW = natW;
    _lbNatH = natH;

    const targetLeft = (vw - natW) / 2;
    const targetTop = (vh - natH) / 2;
    _lbCx = targetLeft + natW / 2;
    _lbCy = targetTop + natH / 2;

    _lbMinZoom = Math.min(1, Math.min(vw / natW, vh / natH));
    _lbMaxZoom = 1.5;
    _lbZoom = _lbMinZoom;
    _lbOffsetX = 0;
    _lbOffsetY = 0;
    _lbDidPan = false;
    _lbPinching = false;
    _lbUpdateBounds();

    const clone = document.createElement('img');
    clone.id = 'lightbox-img';
    const _lbId = _inferImgId(srcImg);
    clone.src = srcImg.currentSrc || srcImg.src;
    clone.removeAttribute('srcset');
    clone.removeAttribute('sizes');
    if (_lbId) {
        clone.dataset.id = _lbId;
        clone.dataset.tier = _imgTier(srcImg);
        const largeSrc = _imgUrl(_lbId);
        const preload = new Image();
        preload.onload = () => {
            if (lightboxOpen && _lightboxClone === clone) {
                clone.src = largeSrc;
                clone.dataset.tier = 'l';

                const realW = preload.naturalWidth;
                const realH = preload.naturalHeight;
                if (realW > 0 && realH > 0 && _lbNatW > 0 && _lbNatH > 0) {
                    const naturalFrac = Math.min(realW / _lbNatW, realH / _lbNatH);
                    if (naturalFrac < 0.999) {
                        const vw = window.innerWidth;
                        const vh = window.innerHeight;
                        const prevMin = _lbMinZoom;
                        const fitFrac = Math.min(vw / _lbNatW, vh / _lbNatH);
                        _lbMinZoom = Math.min(naturalFrac, fitFrac);
                        _lbMaxZoom = Math.max(_lbMinZoom, naturalFrac * 1.5);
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

    const initialScale = rect.width / natW;
    const srcCx = rect.left + rect.width / 2;
    const srcCy = rect.top + rect.height / 2;
    clone.style.transform = `translate(${srcCx - _lbCx}px, ${srcCy - _lbCy}px) scale(${initialScale})`;

    document.body.appendChild(clone);
    _lightboxClone = clone;

    _lightboxSourceImg = srcImg;
    if (srcImg && srcImg.dataset) {
        if (srcImg.dataset._lbPrevOpacity === undefined) srcImg.dataset._lbPrevOpacity = (srcImg.style.opacity || '');
        srcImg.style.opacity = '0';
    }

    document.body.classList.add('lightbox-active');
    document.body.classList.remove('lightbox-closing');
    document.body.style.setProperty('--lb-exit', '0');
    _lbSetExitCueTargets();
    lightboxEl.classList.add('visible');
    lightboxOpen = true;
    _cancel('lightbox.close');
    _pushImageAddress(srcImg);

    _reflow(clone);

    setTimeout(() => {
        clone.style.transform = `translate(0, 0) scale(${_lbZoom})`;
    }, 0);

    clone.addEventListener('mousedown', (e) => {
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

    const onWheel = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const delta = -e.deltaY * 0.001;
        const factor = 1 + delta * (1 + _lbZoom * 2);
        clone.classList.add('panning');
        if (delta > 0) {
            clone.classList.add('lb-zoom-in-cursor');
            clone.classList.remove('lb-zoom-out-cursor');
        } else {
            clone.classList.add('lb-zoom-out-cursor');
            clone.classList.remove('lb-zoom-in-cursor');
        }
        _lbZoomToward(e.clientX, e.clientY, _lbZoom * factor, clone);
        clearTimeout(clone._lbWheelTimer);
        clone._lbWheelTimer = setTimeout(() => {
            if (!_lbPanning) clone.classList.remove('panning');
            clone.classList.remove('lb-zoom-in-cursor', 'lb-zoom-out-cursor');
            _lbMaybeDismissOnRelease(clone);
        }, 45);
};

    clone._lbWheel = onWheel;
    clone.addEventListener('wheel', onWheel, { passive: false });

    clone.addEventListener('click', (e) => {
        if (_lbSuppressNextClick) {
            _lbSuppressNextClick = false;
            e.stopPropagation();
            return;
        }
        if (_lbDidPan) {
            _lbDidPan = false;
            return;
        }
        e.stopPropagation();
        if (_lbZoom > _lbMinZoom * 1.05) {
            _lbZoomToward(_lbCx, _lbCy, _lbMinZoom, clone);
        } else {
            closeLightbox();
        }
    });

    clone.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
            _lbPanning = false;
            _lbPinching = true;
            _lbDragDismiss = false;
            _lbDidPan = true;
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
                _lbDidPan = false;
                _lbBeginPan(e.touches[0].clientX, e.touches[0].clientY, clone);
            } else {
                _lbDragDismiss = true;
                _lbDidPan = false;
                _lbDDStartX = e.touches[0].clientX;
                _lbDDStartY = e.touches[0].clientY;
                _lbDDFingerY = 0;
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

            const ratio = newZoom / _lbPinchStartZoom;
            _lbOffsetX = (_lbPinchMidX - _lbCx) * (1 - ratio) + _lbPinchStartOffsetX * ratio;
            _lbOffsetY = (_lbPinchMidY - _lbCy) * (1 - ratio) + _lbPinchStartOffsetY * ratio;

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
            const dx = e.touches[0].clientX - _lbDDStartX;
            const dy = e.touches[0].clientY - _lbDDStartY;
            const DEAD_ZONE = 3;
            const absDy = Math.abs(dy);
            if (Math.abs(dx) < DEAD_ZONE && absDy < DEAD_ZONE) return;
            if (!_lbDidPan) {
                _lbDidPan = true;
                clone.classList.add('panning');
            }
            _lbDDFingerY = absDy;
            const _t = Math.min(1, absDy / _lbDDCloseDistance);
            const FOLLOW_RATE = 0.6;
            _lbOffsetX = dx * FOLLOW_RATE;
            _lbOffsetY = dy * FOLLOW_RATE;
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
                if (e.touches.length === 1 && !_lbImageFits) {
                    _lbBeginPan(e.touches[0].clientX, e.touches[0].clientY, clone);
                }
            }
            if (e.touches.length === 0) _lbMaybeDismissOnRelease(clone);
            e.stopPropagation();
            return;
        }
        if (_lbPanning) {
            _lbPanning = false;
            clone.classList.remove('panning');
        }
        if (_lbDragDismiss && _lbDidPan) {
            const droppedFar = (_lbDDFingerY >= _lbDDCloseDistance);
            _lbDragDismiss = false;
            clone.classList.remove('panning');
            _lbSuppressNextClick = true;
            if (droppedFar) {
                closeLightbox();
            } else {
                _lbSnapBack(clone);
            }
            _lbDidPan = false;
            e.stopPropagation();
            return;
        }
        _lbDragDismiss = false;
        if (!_lbDidPan && e.changedTouches.length) {
            if (_lbOffsetX !== 0 || _lbOffsetY !== 0) {
                _lbOffsetX = 0;
                _lbOffsetY = 0;
            }
            if (_lbZoom > _lbMinZoom * 1.05) {
                _lbZoomToward(_lbCx, _lbCy, _lbMinZoom, clone);
            } else {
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
        clone.classList.remove('panning');
        if (_lbDragDismiss) {
            _lbDragDismiss = false;
            _lbSnapBack(clone);
        }
        if (e && e.touches && e.touches.length === 0) _lbMaybeDismissOnRelease(clone);
    });
}

function _lbSnapBack(clone) {
    _lbOffsetX = 0;
    _lbOffsetY = 0;
    _lbZoom = _lbMinZoom;
    _lbUpdateBounds();
    _lbApplyTransform(clone);
    _lbUpdateExitCue(0);
}

function openLightboxUnified(srcImg, idHint) {
    if (!srcImg) return;

    const id = ((idHint || (srcImg.dataset && srcImg.dataset.id) || _inferImgId(srcImg) || '') + '').trim();

    const item = id && _getTagItemById()[id];
    if (item && item._isPlaceholderImg) return;

    let natW = 0;
    let natH = 0;
    const art = (srcImg.closest) ? srcImg.closest('article') : null;
    if (art) {
        natW = parseInt(art.style.getPropertyValue('--nat-w')) || 0;
        natH = parseInt(art.style.getPropertyValue('--nat-h')) || 0;
    }

    if ((!natW || !natH) && id && imageMeta[id]) {
        natW = imageMeta[id].nw;
        natH = imageMeta[id].nh;
    }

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

function openLightbox(article) {
    if (!article) return;
    if (article.classList.contains('placeholder-img')) return;
    const srcImg = article.querySelector('img');
    openLightboxUnified(srcImg);
}

function _lbFinishClose(clone, srcImg, purge = true) {
    document.body.classList.remove('lightbox-active', 'lightbox-closing');
    _lbClearExitCueTargets();
    if (srcImg) {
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

function closeLightbox(immediate) {
    if (!lightboxOpen) return;
    lightboxOpen = false;
    _dropImageAddress(!immediate);
    _lbPanning = false;
    _lbPinching = false;

    const clone = _lightboxClone;
    const centerArticle = _centerArticle();
    const srcImg = _lightboxSourceImg || (centerArticle ? centerArticle.querySelector('img') : null);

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
        clone.classList.remove('panning');
        clone.style.transform = `translate(${srcCx - cloneCx}px, ${srcCy - cloneCy}px) scale(${returnScale})`;
    }

    lightboxEl.classList.remove('visible');
    document.body.classList.add('lightbox-closing');

    _after('lightbox.close', () => _lbFinishClose(clone, srcImg), SLOW_MS + 30);
}

lightboxEl.addEventListener('click', () => closeLightbox());
lightboxEl.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
lightboxEl.addEventListener('mousedown', (e) => e.stopPropagation());
lightboxEl.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
lightboxEl.addEventListener('touchmove', (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false });

document.querySelectorAll('.ui-btn').forEach(el => {
    el.addEventListener('mousedown', (e) => e.stopPropagation());
});

const _RECENT_PRESS_MS = SLOW_MS;
const _recentPressTargets =
    '.ui-btn, .view-seg, .welcome-btn';
function _pressFeedback(el) {
    if (!el) return;
    el.classList.add('recent-press');
    if (el._recentPressTimer) clearTimeout(el._recentPressTimer);
    el._recentPressTimer = setTimeout(() => {
        el._recentPressTimer = null;
        el.classList.remove('recent-press');
    }, _recentPressMs(el));
}
function _recentPressMs(el) {
    if (el.id !== 'info-btn' || document.body.classList.contains('info-open')) return _RECENT_PRESS_MS;
    return Math.max(0, _cssMs('--midTrans', 400) - _cssMs('--quickTrans', 200));
}
function _flashInfoClose() {
    const x = document.getElementById('info-overlay-close');
    const shown = x && getComputedStyle(x).display !== 'none';
    _flashButton(shown ? 'info-overlay-close' : 'info-btn');
}

function _flashButton(id) {
    _pressFeedback(document.getElementById(id));
}
function _flashCancelButton() {
    const el = document.getElementById('search-cancel-btn');
    if (!el) return;
    if (parseFloat(getComputedStyle(el).opacity) < 0.1) return;
    _pressFeedback(el);
}
function _attachHeldActive(el) {
    if (!el || el._recentPressBound) return;
    el._recentPressBound = true;
    el.addEventListener('pointerdown', () => _pressFeedback(el), { passive: true });
}
document.querySelectorAll(_recentPressTargets).forEach(_attachHeldActive);

document.addEventListener('mousedown', (e) => {
    if (isMobile) return;
    const ctrl = e.target.closest(
        '.ui-btn, #mode-btn, .view-seg, #search-icon, #search-box, #tag-sidebar');
    if (ctrl && !e.target.closest('#search-input')) e.preventDefault();
});

function _componentsResetForModeSwitch() {
    _tipHide();
    _walkStop();
    searchInput.value = '';
    searchBox.classList.remove('open', 'search-fit');
    document.documentElement.style.removeProperty('--search-fit-w');
    _searchFitKey = '';
}

// ---- src/app/map.js ----
function _netScheduleGraceRedraw(until) {
    if (_pending('net.graceRedraw')) return;
    const delay = Math.max(16, until - performance.now() + 30);
    _after('net.graceRedraw', () => {
        _netRequestDraw(0);
    }, delay);
}

const _netCanvas = document.getElementById('netvis');
const _netCtx2d = _netCanvas ? _netCanvas.getContext('2d') : null;
let _netCtx = _netCtx2d;

let _netKeepUntil = 0;
let _netNeedsDraw = true;
let _netW = 0, _netH = 0, _netDpr = 1;
let _netInteractionUntil = 0;

let _netOffsetEpoch = 1;
function _netBumpOffsetEpoch() { _netOffsetEpoch++; }

const _NET_MOTION_PROPS = /^(--art-tx|--art-ty|--zoom|--item-scale|--scale|--enter-offset|--img-x-shift|--taghide|transform)$/;
const _netMotions = new Map();
let _netMotionSince = 0;
function _netMotionTarget(e) {
    const t = e.target;
    if (!t || !_NET_MOTION_PROPS.test(e.propertyName)) return null;
    if (t === document.documentElement || (t.closest && t.closest('main'))) return t;
    return null;
}
document.addEventListener('transitionrun', (e) => {
    const t = _netMotionTarget(e);
    if (!t) return;
    if (!_netMotions.size) _netMotionSince = performance.now();
    let set = _netMotions.get(t);
    if (!set) _netMotions.set(t, (set = new Set()));
    set.add(e.propertyName);
    _netRequestDraw(0);
}, true);
const _netMotionDone = (e) => {
    const t = _netMotionTarget(e);
    if (!t) return;
    const set = _netMotions.get(t);
    if (!set) return;
    set.delete(e.propertyName);
    if (!set.size) _netMotions.delete(t);
    if (!_netMotions.size) {
        _netMotionSince = 0;
        if (_netPhoneMoveHeld) _netUpdateSuspendedClass();
    }
};
document.addEventListener('transitionend', _netMotionDone, true);
document.addEventListener('transitioncancel', _netMotionDone, true);
function _netMotionRunning() {
    if (!_netMotions.size) return false;
    if (performance.now() - _netMotionSince > 3000) { _netMotions.clear(); _netMotionSince = 0; return false; }
    return true;
}
let _netWasMoving = false;

let _netHoverId = null;
let _netHoverT = 0;
let _netHoverTarget = 0;
let _netHoverLastTs = 0;

let _netRootCSCache = null;
function _netInvalidateRootCSCache() { _netRootCSCache = null; }
function _netGetRootCSCache() {
    if (_netRootCSCache) return _netRootCSCache;
    const rootCS = getComputedStyle(document.documentElement);
    const fontSize = parseFloat(rootCS.fontSize) || 16;
    _netRootCSCache = {
        bg: (rootCS.getPropertyValue('--bg') || '').trim() || '#fff',
        fg: (rootCS.getPropertyValue('--fg') || '').trim() || 'black',
        fg2: (rootCS.getPropertyValue('--fg2') || '').trim() || '',
        gray: (rootCS.getPropertyValue('--gray') || '').trim() || 'gray',
        midgray: (rootCS.getPropertyValue('--midgray') || '').trim() || '',
        line: (rootCS.getPropertyValue('--line') || '').trim() || (rootCS.getPropertyValue('--gray') || '').trim() || 'gray',
        lineWidth: Math.max(0.5, fontSize * 0.1),
    };
    return _netRootCSCache;
}

let _netLinkedItems = null;
let _netEdgeList = null;

function _netInvalidateLinkCache() {
    _netLinkedItems = null;
    _netEdgeList = null;
}

function _netBuildLinkCache() {
    const linked = [];
    const edges = [];
    const seen = new Set();
    for (let i = 0, len = items.length; i < len; i++) {
        const it = items[i];
        if (!it || !it.links || !Array.isArray(it.links) || it.links.length === 0) continue;
        linked.push(it);
        for (let j = 0, ln = it.links.length; j < ln; j++) {
            const tid = it.links[j];
            if (!tid || tid === it.id) continue;
            const k = (it.id < tid) ? (it.id + '\u0000' + tid) : (tid + '\u0000' + it.id);
            if (seen.has(k)) continue;
            seen.add(k);
            edges.push([it.id, tid]);
        }
    }
    _netLinkedItems = linked;
    _netEdgeList = edges;
}

function _netUpdateHover(now) {
    if (_netHoverLastTs === 0) _netHoverLastTs = now;
    const dt = Math.max(0, Math.min(50, now - _netHoverLastTs));
    _netHoverLastTs = now;

    if (_netHoverId) {
        const durationMs = QUICK_MS || 100;

        const step = dt / durationMs;
        if (_netHoverTarget > _netHoverT) _netHoverT = Math.min(_netHoverTarget, _netHoverT + step);
        else if (_netHoverTarget < _netHoverT) _netHoverT = Math.max(_netHoverTarget, _netHoverT - step);

        if (_netHoverTarget === 0 && _netHoverT <= 0.001) {
            _netHoverT = 0;
            _netHoverId = null;
        }
    } else {
        _netHoverT = 0;
    }
}

function _netExtractIdFromTarget(t) {
    if (!t || !t.closest) return null;
    const art = t.closest('article');
    if (art && typeof art.id === 'string' && art.id.startsWith('i_')) return art.id.slice(2);
    const img = t.closest('img[data-id]');
    if (img) return img.getAttribute('data-id') || null;
    return null;
}

let _linkLitIds = null;

function _clearLinkLit() {
    if (!_linkLitIds) return;
    const byId = _getTagItemById();
    for (let i = 0; i < _linkLitIds.length; i++) {
        const it = byId[_linkLitIds[i]];
        if (it && it._article) it._article.classList.remove('link-lit');
    }
    _linkLitIds = null;
}

function _setLinkLit(id) {
    _clearLinkLit();
    if (!id || (viewMode === 'monad' && selectedMonadId)) return;
    const edges = _netEdgeList || [];
    const byId = _getTagItemById();
    const lit = [];
    for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const other = (e[0] === id) ? e[1] : (e[1] === id ? e[0] : null);
        if (!other) continue;
        const it = byId[other];
        if (it && it._article) {
            it._article.classList.add('link-lit');
            lit.push(other);
        }
    }
    _linkLitIds = lit.length ? lit : null;
}

function _netSetHover(id, on) {
    if (!id) return;
    if (on) {
        if (_netHoverId !== id) {
            _netHoverId = id;
            _netHoverT = 0;
        }
        _netHoverTarget = 1;
        _setLinkLit(id);
    } else if (_netHoverId === id) {
        _netHoverTarget = 0;
        _clearLinkLit();
    }
    _netHoverLastTs = performance.now();
    _netRequestDraw(0);
}

function _labelReachesPane(article) {
    if (!document.body.classList.contains('has-tag-sidebar')) return false;
    const sb = document.getElementById('tag-sidebar');
    if (!sb) return false;
    const wash = parseFloat(getComputedStyle(sb, '::before').width) || 0;
    const reach = sb.getBoundingClientRect().left + Math.max(wash, typeof _tagSidebarW === 'number' ? _tagSidebarW : 0);
    const labels = article.querySelectorAll('h2, h3, .detail-fields');
    for (let i = 0; i < labels.length; i++) {
        const r = labels[i].getBoundingClientRect();
        if (r.width > 0 && r.left - r.width * 0.5 < reach) return true;
    }
    return false;
}

function _setHoveredArticle(article) {
    if (!article) return;
    document.body.classList.toggle('item-over-pane', _labelReachesPane(article));
    document.body.classList.toggle('ghost-hovering', article.classList.contains('monad-ghost'));
    const h2 = article.querySelector('h2');
    if (!h2) return;
    _onFrame('hover.labelH', function () {
        if (!article.isConnected) return;
        const pb = parseFloat(getComputedStyle(h2).paddingBottom) || 0;
        const h = h2.scrollHeight - pb;
        if (h > 0) article.style.setProperty('--h2-stack-h', h.toFixed(1) + 'px');
    });
}

function _clearHoveredArticle(article) {
    document.body.classList.remove('ghost-hovering', 'item-over-pane');
    if (article) article.style.removeProperty('--h2-stack-h');
}

(function _netInitHoverDelegation() {
    if (!_netCtx) return;
    const main = document.querySelector('main');
    if (!main) return;

    main.addEventListener('pointerover', (e) => {
        const id = _netExtractIdFromTarget(e.target);
        if (!id) return;
        const rel = _netExtractIdFromTarget(e.relatedTarget);
        if (id !== rel) {
            _netSetHover(id, true);
            _stubHoverReveal(id);
            _setHoveredArticle(e.target.closest('article'));
            if (typeof _setItemPeek === 'function') _setItemPeek(id);
        }
    }, true);

    main.addEventListener('pointerout', (e) => {
        const id = _netExtractIdFromTarget(e.target);
        if (!id) return;
        const rel = _netExtractIdFromTarget(e.relatedTarget);
        if (id !== rel) {
            _netSetHover(id, false);
            _stubHoverRelease(id);
            _clearHoveredArticle(e.target.closest('article'));
            if (typeof _setItemPeek === 'function') _setItemPeek('');
        }
    }, true);
})();

function _netHasRecentInteraction() {
    return performance.now() < _netInteractionUntil;
}

function _netMarkInteraction(ms = 220) {
    if (!_netCtx) return;
    const until = performance.now() + Math.max(0, ms || 0);
    if (until > _netInteractionUntil) _netInteractionUntil = until;
    _cancel('net.interaction');
    _after('net.interaction', () => {
        _netUpdateSuspendedClass();
        _netRequestDraw(0);
    }, Math.max(0, Math.ceil(_netInteractionUntil - performance.now())) + 16);
    _netUpdateSuspendedClass();
    _netRequestDraw(0);
}

function _netResizeIfNeeded() {
    if (!_netCanvas || !_netCtx) return;

    const de = document.documentElement;
    const w = Math.round((de && de.clientWidth) ? de.clientWidth : (window.innerWidth || 0));
    const h = Math.round((de && de.clientHeight) ? de.clientHeight : (window.innerHeight || 0));

    let dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    if (isMobile) dpr = Math.min(dpr, 2);

    const tolW = 1;
    const tolH = isMobile ? 20 : 0;
    if (Math.abs(w - _netW) <= tolW && Math.abs(h - _netH) <= tolH && dpr === _netDpr) return;

    _netW = w;
    _netH = h;
    _netDpr = dpr;

    _netCanvas.width = Math.max(1, Math.round(w * dpr));
    _netCanvas.height = Math.max(1, Math.round(h * dpr));
    _netCanvas.style.width = w + 'px';
    _netCanvas.style.height = h + 'px';

    _netCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const _NET_NO_IDS = new Set();

let _netPhoneMoveHeld = false;
function _netPhoneMoveSuspended() {
    if (!isMobile || (viewMode !== 'map' && viewMode !== 'search')) return (_netPhoneMoveHeld = false);
    const b = document.body.classList;
    if (b.contains('zoom-animating') || b.contains('animated')) return (_netPhoneMoveHeld = true);
    if (_netPhoneMoveHeld && _netMotionRunning()) return true;
    return (_netPhoneMoveHeld = false);
}

function _netIsHardSuspended() {
    const b = document.body;
    if (isMobile && b.classList.contains('monad-view')) return true;
    if (_netPhoneMoveSuspended()) return true;
    if (b.classList.contains('list-view')) return true;
    if (b.classList.contains('grid-view')) return true;
    if (b.classList.contains('lightbox-active')) return true;
    if (b.classList.contains('mode-bridging')) return true;
    if (b.classList.contains('mode-xfade') && b.classList.contains('to-list')) return true;
    return false;
}

function _netIsInteracting() {
    const b = document.body;
    if (viewMode === 'monad' && !isMobile) {
        return false;
    }
    return (
        _netHasRecentInteraction() ||
        b.classList.contains('zoom-animating') ||
        b.classList.contains('dragging') ||
        b.classList.contains('notransition') ||
        b.classList.contains('animated')
    );
}

function _netShouldDraw() {
    if (!_netCtx) return false;
    return !_netIsHardSuspended();
}

function _netRequestDraw(keepMs) {
    if (!_netCtx) return;

    _netNeedsDraw = true;

    if (keepMs && keepMs > 0) {
        const until = performance.now() + keepMs;
        if (until > _netKeepUntil) _netKeepUntil = until;
    }

    if (!_netShouldDraw()) return;

    if (!_pending('net.draw')) _onFrame('net.draw', _netDrawFrame);
}

function _netDrawNow() {
    if (!_netCtx) return;
    _netNeedsDraw = true;
    _cancel('net.draw');
    _netDrawFrame();
}

let _netPrevTransitioning = null;
function _netScheduleFinalDraw() {
    if (!_netCtx) return;
    _cancel('net.finalDrawTail', 'net.finalDraw1', 'net.finalDraw2');
    _after('net.finalDrawTail', () => {
        _onFrame('net.finalDraw1', () => {
            _onFrame('net.finalDraw2', () => {
                _netRequestDraw(0);
            });
        });
    }, 150);
}

function _netUpdateSuspendedClass() {
    if (!_netCtx) return;
    const t = _netIsHardSuspended();
    if (t && _netPhoneMoveHeld) _after('net.moveTail', _netUpdateSuspendedClass, 120);
    if (_netPrevTransitioning === t) {
        if (!t && _netIsInteracting()) _netRequestDraw(0);
        return;
    }
    _netPrevTransitioning = t;
    document.body.classList.toggle('netvis-suspended', t);
    if (!t) {
        _netRequestDraw(0);
        _netScheduleFinalDraw();
    }
}

(function _netInitSuspensionObserver() {
    if (!_netCtx || !document.body) return;
    _netUpdateSuspendedClass();
    const _geomClasses = [
        'zoom-animating', 'animated', 'monad-view', 'monad-zoomed-in',
        'monad-detail-visible', 'list-view', 'labels-hidden',
        'monad-related-hidden'
    ];
    let _prevGeom = 0;
    for (let i = 0; i < _geomClasses.length; i++) {
        if (document.body.classList.contains(_geomClasses[i])) _prevGeom |= (1 << i);
    }
    const obs = new MutationObserver(() => {
        _netUpdateSuspendedClass();
        let nextGeom = 0;
        for (let i = 0; i < _geomClasses.length; i++) {
            if (document.body.classList.contains(_geomClasses[i])) nextGeom |= (1 << i);
        }
        if (nextGeom !== _prevGeom) {
            _prevGeom = nextGeom;
            _netBumpOffsetEpoch();
        }
    });
    obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();

(function _netInitColorSchemeListener() {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = () => {
        _netInvalidateRootCSCache();
        _netRequestDraw(0);
        tagVis.linksSettle(250);
    };
    mq.addEventListener('change', onChange);
})();

function _netDrawFrame() {

    const now = performance.now();
    const keep = now < _netKeepUntil;

    if (!_netNeedsDraw && !keep) return;

    _netNeedsDraw = false;

    _netResizeIfNeeded();
    if (!_netW || !_netH || !_netCtx) return;

    if (!_netShouldDraw()) {
        if (!_netPhoneMoveSuspended()) _netCtx.clearRect(0, 0, _netW, _netH);
        _netKeepUntil = 0;
        return;
    }

    _netCtx.clearRect(0, 0, _netW, _netH);
    const rcs = _netGetRootCSCache();
    _netCtx.lineWidth = rcs.lineWidth;

    const lineCol = rcs.line;
    const hoverLineCol = rcs.midgray || lineCol;

    _netCtx.strokeStyle = lineCol;
    _netCtx.lineCap = 'butt';
    _netCtx.lineJoin = 'miter';

    _netUpdateHover(now);
    const hoverId = _netHoverId;
    const hoverAlpha = hoverId ? _clamp01(_netHoverT || 0) : 0;

    const positions = Object.create(null);

    if (!_netLinkedItems) _netBuildLinkCache();
    const linkedItems = _netLinkedItems;

    let _useRectFallback = false;
    const _bcl = document.body.classList;
    const _moving = _netMotionRunning();
    if (_bcl.contains('animated') || _moving) {
        _useRectFallback = true;
    } else if (_bcl.contains('zoom-animating')) {
        _useRectFallback = !(viewMode === 'monad' && !isMobile);
    }
    if (_netWasMoving && !_useRectFallback) {
        _netBumpOffsetEpoch();
        _after('net.restReseed', () => { _netBumpOffsetEpoch(); _netRequestDraw(0); }, 120);
    }
    _netWasMoving = _useRectFallback;
    if (_useRectFallback) {
        _netNeedsDraw = true;
        _onFrame('net.draw', _netDrawFrame);
    }

    let neededIds = null;
    if (viewMode === 'monad' && selectedMonadId) {
        const _selIt = (_selectedMonadItem && _selectedMonadItem.id === selectedMonadId)
            ? _selectedMonadItem
            : _getTagItemById()[selectedMonadId];
        neededIds = new Set();
        neededIds.add(selectedMonadId);
        if (_selIt && Array.isArray(_selIt.links)) {
            for (let j = 0; j < _selIt.links.length; j++) {
                if (_selIt.links[j]) neededIds.add(_selIt.links[j]);
            }
        }
        if (neededIds.size < 2) neededIds = _NET_NO_IDS;
    }

    for (let i = 0, len = linkedItems.length; i < len; i++) {
        const it = linkedItems[i];
        if (neededIds && !neededIds.has(it && it.id)) continue;
        const article = it ? (it._article || null) : null;
        if (!article) continue;

        const cls = article.classList;
        if (_isSuppressedHidden(article)) continue;

        if (!cls.contains('loaded')) continue;

        if (it._edgeGraceUntil) {
            if (performance.now() < it._edgeGraceUntil) {
                _netScheduleGraceRedraw(it._edgeGraceUntil);
                continue;
            }
            it._edgeGraceUntil = 0;
        }

        const isHoverScaled = hoverId && it.id === hoverId;
        let cx, cy;
        if (_useRectFallback) {
            if (!_measureImgCenter(article)) continue;
            cx = _imgCenterOut.cx;
            cy = _imgCenterOut.cy;
            const tx = article._tx, ty = article._ty;
            if (tx != null && ty != null && !cls.contains('map-offscreen')) {
                article._netDx = cx - tx;
                article._netDy = cy - ty;
                article._netOffEpoch = _netOffsetEpoch;
            }
        } else if (isHoverScaled) {
            if (!_measureImgCenter(article)) continue;
            cx = _imgCenterOut.cx;
            cy = _imgCenterOut.cy;
        } else {
            const tx = article._tx;
            const ty = article._ty;
            if (tx == null || ty == null) continue;

            let dx, dy;
            const culled = cls.contains('map-offscreen');
            if (article._netOffEpoch === _netOffsetEpoch && !culled
                && article._netDx != null && article._netDy != null) {
                dx = article._netDx;
                dy = article._netDy;
            } else {
                if (!_measureImgCenter(article)) continue;
                dx = _imgCenterOut.cx - tx;
                dy = _imgCenterOut.cy - ty;
                if (!culled) {
                    article._netDx = dx;
                    article._netDy = dy;
                    article._netOffEpoch = _netOffsetEpoch;
                }
            }
            cx = tx + dx;
            cy = ty + dy;
        }

        positions[it.id] = { cx, cy };
    }

    const monadSelId = (viewMode === 'monad' && selectedMonadId) ? selectedMonadId : null;

    const hoverSegs = (hoverAlpha > 0 && hoverId) ? [] : null;
    const _nvW = _netW, _nvH = _netH;
    function _edgeVisible(ax, ay, bx, by) {
        const aIn = ax >= 0 && ax <= _nvW && ay >= 0 && ay <= _nvH;
        const bIn = bx >= 0 && bx <= _nvW && by >= 0 && by <= _nvH;
        return aIn || bIn;
    }
    _netCtx.beginPath();

    if (monadSelId) {
        const a = positions[monadSelId];
        const sel = (_selectedMonadItem && _selectedMonadItem.id === monadSelId) ? _selectedMonadItem : _getTagItemById()[monadSelId];
        if (a && sel && Array.isArray(sel.links)) {
            for (let j = 0; j < sel.links.length; j++) {
                const tid = sel.links[j];
                if (!tid || tid === monadSelId) continue;
                const b = positions[tid];
                if (!b) continue;
                if (_tagPeekIds && !(_tagPeekIds.has(monadSelId) && _tagPeekIds.has(tid))) continue;
                if (!_edgeVisible(a.cx, a.cy, b.cx, b.cy)) continue;

                _netCtx.moveTo(a.cx, a.cy);
                _netCtx.lineTo(b.cx, b.cy);

                if (hoverSegs && tid === hoverId) {
                    hoverSegs.push([a.cx, a.cy, b.cx, b.cy]);
                }
            }
        }
    } else {
        const edges = _netEdgeList || [];
        for (let i = 0, len = edges.length; i < len; i++) {
            const e = edges[i];
            const idA = e[0], idB = e[1];
            const a = positions[idA];
            if (!a) continue;
            const b = positions[idB];
            if (!b) continue;
            if (_tagPeekIds && !(_tagPeekIds.has(idA) && _tagPeekIds.has(idB))) continue;
            if (!_edgeVisible(a.cx, a.cy, b.cx, b.cy)) continue;

            _netCtx.moveTo(a.cx, a.cy);
            _netCtx.lineTo(b.cx, b.cy);

            if (hoverSegs && (idA === hoverId || idB === hoverId)) {
                hoverSegs.push([a.cx, a.cy, b.cx, b.cy]);
            }
        }
    }

    _netCtx.stroke();

    if (hoverSegs && hoverSegs.length) {
        _netCtx.save();
        _netCtx.globalAlpha = hoverAlpha;
        _netCtx.strokeStyle = hoverLineCol;
        _netCtx.beginPath();
        for (let i = 0; i < hoverSegs.length; i++) {
            const s = hoverSegs[i];
            _netCtx.moveTo(s[0], s[1]);
            _netCtx.lineTo(s[2], s[3]);
        }
        _netCtx.stroke();
        _netCtx.restore();
        _netCtx.strokeStyle = lineCol;
    }

    const _netHoverAnimating = (_netHoverId && Math.abs((_netHoverTarget || 0) - (_netHoverT || 0)) > 0.001);

    if (_netIsInteracting()) {
        _netNeedsDraw = true;
        if (!_pending('net.draw')) _onFrame('net.draw', _netDrawFrame);
        return;
    }

    if (keep || _netHoverAnimating) _netRequestDraw(0);
}

const MONAD_VISIBLE_CAP = 12;

const MONAD_ANGULAR_SPREAD = 0.95;

const MONAD_SWAP_REVEAL_FROM = 0;

const MONAD_TEXT_REVEAL_DELAY_MS = MID_MS;
const MONAD_TEXT_REVEAL_MS = MID_MS;

const MONAD_NOIMG_LIFT_REM = 5;

const MONAD_CENTER_IMG_AREA_VH = 0.25;
const MONAD_CENTER_IMG_MAX_H_VH = 0.25;
const MONAD_CENTER_IMG_MAX_W_VW = 0.25;

function _monadCenterImgScale(article) {
    if (!article) return 1;
    const natW = parseInt(article.style.getPropertyValue('--nat-w')) || 4;
    const natH = parseInt(article.style.getPropertyValue('--nat-h')) || 3;
    const box = _monadCenterImgBox(natW, natH, article.classList.contains('placeholder-img'));
    const layoutW = (parseFloat(article.style.getPropertyValue('--w')) || 16) * (Math.min(window.innerWidth, window.innerHeight) / 100);
    return layoutW > 0 ? (box.w / layoutW) : 1;
}

function _monadCenterImgBox(natW, natH, isPlaceholder) {
    if (isPlaceholder) {
        if (isMobile) return { w: 0, h: 0 };
        const e = _uiBtnWpx() * 0.7;
        return { w: e, h: e };
    }
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const aspect = (natW > 0 && natH > 0) ? (natW / natH) : (4 / 3);
    if (isMobile) {
        const side = Math.min(vw, vh) - 2 * (_cssLengthPx(document.documentElement, '--edge') || 1.3 * _rootRemPx());
        let mh = Math.sqrt((side * side) / aspect);
        let mw = mh * aspect;
        if (mw > side) { mw = side; mh = mw / aspect; }
        if (mh > side) { mh = side; mw = mh * aspect; }
        return { w: mw, h: mh };
    }
    const area = (MONAD_CENTER_IMG_AREA_VH * vh) * (MONAD_CENTER_IMG_AREA_VH * vh);
    let h = Math.sqrt(area / aspect);
    let w = h * aspect;
    const maxH = MONAD_CENTER_IMG_MAX_H_VH * vh;
    if (h > maxH) { h = maxH; w = h * aspect; }
    const maxW = MONAD_CENTER_IMG_MAX_W_VW * vw;
    if (w > maxW) { w = maxW; h = w / aspect; }
    return { w, h };
}

const MONAD_RING_EDGE = 0.045;
const MONAD_RING_EDGE_H_REM = 10.6;
const MONAD_RING_MAX_TALL = 1.3;
const MONAD_RING_MAX_WIDE = 1.6;
const MONAD_RING_IMG_BOOST = 1.6875;
const MONAD_LINKED_LABEL_SCALE = 0.55;
const MONAD_RING_LABEL_REM = 3.4 * MONAD_LINKED_LABEL_SCALE;
document.documentElement.style.setProperty('--monadLabelScaleLinked', String(MONAD_LINKED_LABEL_SCALE));

const _ARC_STEPS = 256;
let _arcTab = null;
let _arcTabKey = '';
function _ellipseArc(rx, ry) {
    const key = (rx / ry).toFixed(4);
    if (_arcTab && _arcTabKey === key) return _arcTab;
    const cum = new Float64Array(_ARC_STEPS + 1);
    const dt = (Math.PI * 2) / _ARC_STEPS;
    let s = 0;
    for (let i = 0; i < _ARC_STEPS; i++) {
        const t = (i + 0.5) * dt;
        s += Math.hypot(Math.sin(t), (ry / rx) * Math.cos(t)) * dt;
        cum[i + 1] = s;
    }
    _arcTabKey = key;
    _arcTab = { cum: cum, total: s, dt: dt };
    return _arcTab;
}
function _arcFractionAt(tab, t) {
    const a = ((t % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const x = a / tab.dt;
    const i = Math.min(_ARC_STEPS - 1, Math.floor(x));
    return (tab.cum[i] + (tab.cum[i + 1] - tab.cum[i]) * (x - i)) / tab.total;
}
function _angleAtArcFraction(tab, f) {
    const target = (((f % 1) + 1) % 1) * tab.total;
    let lo = 0, hi = _ARC_STEPS;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (tab.cum[mid] < target) lo = mid + 1; else hi = mid; }
    const i = Math.max(1, lo);
    const a = tab.cum[i - 1], b = tab.cum[i];
    return (i - 1 + (b > a ? (target - a) / (b - a) : 0)) * tab.dt;
}

let _ringAnglesKey = '';
function _invalidateRingAngles() { _ringAnglesKey = ''; }

function _breatheRingAngles(centerId, rx, ry) {
    const tab = _ellipseArc(rx, ry);
    const cosRow = _pairCos[centerId], sinRow = _pairSin[centerId];
    if (!cosRow) return;
    const vis = [];
    for (let i = 0, len = items.length; i < len; i++) {
        const it = items[i];
        if (it.id === centerId) continue;
        const c = cosRow[it.id];
        if (c === undefined) continue;
        const t = Math.atan2(sinRow[it.id], c);
        if (it._monadLow) { it._monadCos = c; it._monadSin = sinRow[it.id]; continue; }
        vis.push({ it: it, f: _arcFractionAt(tab, t) });
    }
    const N = vis.length;
    if (!N) return;
    if (N === 1) {
        const t = _angleAtArcFraction(tab, vis[0].f);
        vis[0].it._monadCos = Math.cos(t);
        vis[0].it._monadSin = Math.sin(t);
        return;
    }
    vis.sort((a, b) => (a.f - b.f) || (a.it.id < b.it.id ? -1 : 1));
    const step = 1 / N;
    let sx = 0, sy = 0;
    for (let i = 0; i < N; i++) {
        const off = (vis[i].f - i * step) * Math.PI * 2;
        sx += Math.cos(off);
        sy += Math.sin(off);
    }
    const f0 = Math.atan2(sy, sx) / (Math.PI * 2);
    for (let i = 0; i < N; i++) {
        let d = (f0 + i * step) - vis[i].f;
        d -= Math.round(d);
        const t = _angleAtArcFraction(tab, vis[i].f + MONAD_ANGULAR_SPREAD * d);
        vis[i].it._monadCos = Math.cos(t);
        vis[i].it._monadSin = Math.sin(t);
    }
}

function __monadRingGeom(vw, vh) {
    const u = Math.min(vw, vh);
    const edge = u * MONAD_RING_EDGE;
    const cx = __mainCenterX();
    const cy = (vh - MONAD_RING_LABEL_REM * _rootRemPx()) / 2;
    const visLeft = __mapTagOcclusionPx();
    let rx = Math.max(40, Math.min(cx - visLeft, vw - cx) - MONAD_RING_EDGE_H_REM * _rootRemPx());
    let ry = Math.max(40, cy - edge);
    if (ry > rx * MONAD_RING_MAX_TALL) ry = rx * MONAD_RING_MAX_TALL;
    else if (rx > ry * MONAD_RING_MAX_WIDE) rx = ry * MONAD_RING_MAX_WIDE;
    return { cx, cy, rx, ry };
}

function _cancelMapExitCleanup() {
    _cancel('map.exitCleanup', 'map.exitCleanupFrame');
}

function _scheduleMapExitCleanup(oldCenterId) {
    _cancelMapExitCleanup();
    const _run = () => {
        if (viewMode !== 'map') return;

        const _downgradeTierPinned = (img) => {
            const _arBefore = getComputedStyle(img).aspectRatio;
            setImgTier(img, 's');
            if (_arBefore && _arBefore !== 'auto') {
                img.style.aspectRatio = _arBefore;
            }
        };

        for (let i = 0, len = items.length; i < len; i++) {
            const it = items[i];
            if (!it) continue;
            const _lArt = it._article;
            if (_lArt) _lArt.classList.remove('monad-leaving');
        }

        for (let i = 0, len = items.length; i < len; i++) {
            const it = items[i];
            if (!it || (oldCenterId && it.id === oldCenterId)) continue;
            const art = it._article;
            const im = art ? art.querySelector('img') : null;
            if (!im || !im.dataset || im.dataset.tier !== 'l') continue;
            _downgradeTierPinned(im);
        }

        if (oldCenterId) {
            const a = _articleById(oldCenterId);
            const img = a ? a.querySelector('img') : null;
            if (img) {
                img.style.removeProperty('width');
                img.style.removeProperty('height');
                img.style.removeProperty('--scale');
                _downgradeTierPinned(img);
            }
        }
        for (let i = 0, len = items.length; i < len; i++) {
            const art = items[i]._article;
            if (art) art.style.removeProperty('--attraction');
        }
        purgeHighResImages();
        _sweepImageHealth();
    };
    const _arm = () => {
        _after('map.exitCleanup', _run, _transitionRemainingMs(TRANS_TAIL_MS + 40));
    };
    if (document.hidden) _arm();
    else _onFrame('map.exitCleanupFrame', _arm);
}

let _pairCos = null;
let _pairSin = null;

let _mapOccVal = -1;
let _mapOccKeyW = -1;
let _mapOccKeyTagW = -1;
function _invalidateMapOcc() { _mapOccVal = -1; }
function __mapTagOcclusionPx() {
    if (!_tagSidebarEnabled()) return 0;
    if (!document.body.classList.contains('has-tag-sidebar')) return 0;
    const el = _tagSidebarEl;
    if (!el) return 0;

    const vw = window.innerWidth || 0;
    if (_mapOccVal >= 0 && _mapOccKeyW === vw && _mapOccKeyTagW === _tagSidebarW) {
        return _mapOccVal;
    }

    let val = 0;
    const cs = getComputedStyle(el);
    if (!(cs.display === 'none' || cs.visibility === 'hidden')) {
        const w = el.offsetWidth || 0;
        const left = parseFloat(cs.left);
        if (w >= 8) val = Math.max(0, (isFinite(left) ? left : 0) + w);
    }
    _mapOccVal = val;
    _mapOccKeyW = vw;
    _mapOccKeyTagW = _tagSidebarW;
    return val;
}

function _applyTagFilterToMap() {
    _clearDeferredTagHideState();
    const t = (activeTag || '').trim();
    const _restoreSrcIds = (isMobile && viewMode !== 'monad') ? [] : null;
    for (let i = 0, len = items.length; i < len; i++) {
        const it = items[i];
        const article = getOrCreateArticle(it);
        if (!article) continue;
        article.classList.remove('tag-transition-hide');
        const wasHidden = article.classList.contains('tag-filtered-out');
        if (!t) {
            article.classList.remove('tag-filtered-out');
            if (_restoreSrcIds && wasHidden) _restoreSrcIds.push(it.id);
        } else {
            const has = (it.tags && it.tags.includes(t));
            article.classList.toggle('tag-filtered-out', !has);
            if (_restoreSrcIds && wasHidden && has) _restoreSrcIds.push(it.id);
        }
    }
    if (t) {
        _breatheLayout(function(it) { return it.tags && it.tags.includes(t); });
    } else {
        _resetBreathingLayout();
    }
    if (_restoreSrcIds && _restoreSrcIds.length > 0) {
        for (let i = 0; i < _restoreSrcIds.length; i++) {
            const a = _articleById(_restoreSrcIds[i]);
            const img = a ? a.querySelector('img') : null;
            if (img && !img.getAttribute('src')) setImgTier(img, 's');
        }
    }
}

const BREATHE_GAP_FREE = 1.5;
const BREATHE_GAP_KEEP = 0.2;
const _BREATHE_DEBUG = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('breathe')) || '';

function _breatheFoldAxis(vals, n, free, keep) {
    const idx = new Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    idx.sort((a, b) => vals[a] - vals[b]);
    let prevOld = vals[idx[0]];
    let prevNew = prevOld;
    for (let k = 1; k < n; k++) {
        const i = idx[k];
        const old = vals[i];
        const gap = old - prevOld;
        prevNew += gap > free ? free + (gap - free) * keep : gap;
        prevOld = old;
        vals[i] = prevNew;
    }
}

function _breatheFold(xs, ys, n, free, keep) {
    _breatheFoldAxis(xs, n, free, keep);
    _breatheFoldAxis(ys, n, free, keep);
    const k = Math.SQRT1_2;
    const u = new Float32Array(n);
    const v = new Float32Array(n);
    for (let i = 0; i < n; i++) { u[i] = (xs[i] + ys[i]) * k; v[i] = (ys[i] - xs[i]) * k; }
    _breatheFoldAxis(u, n, free, keep);
    _breatheFoldAxis(v, n, free, keep);
    for (let i = 0; i < n; i++) { xs[i] = (u[i] - v[i]) * k; ys[i] = (u[i] + v[i]) * k; }
}

function _breatheFitUnit(xs, ys, n, shrinkOnly) {
    let minX = xs[0], maxX = xs[0], minY = ys[0], maxY = ys[0];
    for (let i = 1; i < n; i++) {
        if (xs[i] < minX) minX = xs[i];
        if (xs[i] > maxX) maxX = xs[i];
        if (ys[i] < minY) minY = ys[i];
        if (ys[i] > maxY) maxY = ys[i];
    }
    const ext = Math.max(maxX - minX, maxY - minY, 1e-6);
    const sc = shrinkOnly ? Math.min(1, 1 / ext) : 1 / ext;
    const mx = (minX + maxX) / 2;
    const my = (minY + maxY) / 2;
    for (let i = 0; i < n; i++) {
        xs[i] = 0.5 + (xs[i] - mx) * sc;
        ys[i] = 0.5 + (ys[i] - my) * sc;
    }
}

function _breatheLayout(isVisible) {
    const visible = [];
    for (let i = 0; i < items.length; i++) {
        if (isVisible(items[i])) visible.push(i);
    }

    if (visible.length === items.length || visible.length < 2) {
        _subsetStretch = 1;
        for (let i = 0; i < items.length; i++) {
            items[i]._dx = items[i].umap_x;
            items[i]._dy = items[i].umap_y;
        }
        return;
    }

    if (_BREATHE_DEBUG === 'off') { _resetBreathingLayout(); return; }

    const n = visible.length;

    const origX = new Float32Array(n);
    const origY = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        origX[i] = items[visible[i]].umap_x;
        origY[i] = items[visible[i]].umap_y;
    }

    let minX = origX[0], maxX = origX[0], minY = origY[0], maxY = origY[0];
    for (let i = 1; i < n; i++) {
        if (origX[i] < minX) minX = origX[i];
        if (origX[i] > maxX) maxX = origX[i];
        if (origY[i] < minY) minY = origY[i];
        if (origY[i] > maxY) maxY = origY[i];
    }
    const rangeX = maxX - minX || 1e-6;
    const rangeY = maxY - minY || 1e-6;
    const range = Math.max(rangeX, rangeY);
    const padX = (range - rangeX) / 2;
    const padY = (range - rangeY) / 2;

    const _bVw = __mainVW();
    const _bVh = window.innerHeight || 1;

    const spacingRatio = Math.sqrt(items.length / n);
    const spreadNeed = _clamp01((spacingRatio - 1.15) / 0.85);

    const ax = new Float32Array(n);
    const ay = new Float32Array(n);
    const px = new Float32Array(n);
    const py = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        ax[i] = (origX[i] - minX + padX) / range;
        ay[i] = (origY[i] - minY + padY) / range;
    }
    const _foldKeep = 1 - (1 - BREATHE_GAP_KEEP) * spreadNeed;
    if (_foldKeep < 0.999 && _BREATHE_DEBUG !== 'nofold') {
        _breatheFold(ax, ay, n, BREATHE_GAP_FREE * Math.sqrt(1 / n), _foldKeep);
        _breatheFitUnit(ax, ay, n, false);
    }
    px.set(ax);
    py.set(ay);

    const iterations = _BREATHE_DEBUG === 'fold' ? 0 : (isMobile ? 24 : 12);
    const anchorStrength = 0.10;
    const centroidPull = 0.3;
    const repulsionStrength = 0.5;
    const zStar = _subsetTargetZoom(n);
    const _resStar = _fitEdgeReservesPx(zStar, isVisible);
    const _oFoot = _fitVisualOverhangs(zStar, isVisible);
    const _pxPerSimUnit = Math.max(1, Math.min(
        _fitSpanFor(n, _bVh, _resStar.y),
        _fitSpanFor(n, _bVw, _resStar.x)));
    const spread = 2;
    const packShare = 0.6;
    let rx = spread * 2 * _oFoot.imgHalfW / _pxPerSimUnit;
    let ry = spread * _oFoot.imgH / _pxPerSimUnit;
    const _packFit = Math.min(1, Math.sqrt(packShare / (n * Math.PI * rx * ry / 4)));
    rx = Math.max(0.02, Math.min(0.6, Math.max(1.25 * 2 * _oFoot.imgHalfW / _pxPerSimUnit, rx * _packFit)));
    ry = Math.max(0.02, Math.min(0.6, Math.max(1.25 * _oFoot.imgH / _pxPerSimUnit, ry * _packFit)));
    const irx = 1 / rx, iry = 1 / ry;
    const repulsionDist = Math.max(rx, ry);
    const inv = 1 / repulsionDist;

    const gN = Math.ceil(1 / repulsionDist) + 1;
    const gCells = gN * gN;
    const cellStart = new Int32Array(gCells + 1);
    const cellCursor = new Int32Array(gCells);
    const cellOf = new Int32Array(n);
    const cellItems = new Int32Array(n);
    const dxs = new Float32Array(n);
    const dys = new Float32Array(n);

    for (let iter = 0; iter < iterations; iter++) {
        const decay = 1 - iter / iterations;

        let cx = 0, cy = 0;
        for (let i = 0; i < n; i++) { cx += px[i]; cy += py[i]; }
        cx /= n; cy /= n;
        const _shiftX = (0.5 - cx) * centroidPull;
        const _shiftY = (0.5 - cy) * centroidPull;

        cellStart.fill(0);
        for (let i = 0; i < n; i++) {
            const gx = Math.min(gN - 1, Math.max(0, Math.floor(px[i] * inv)));
            const gy = Math.min(gN - 1, Math.max(0, Math.floor(py[i] * inv)));
            const c = gy * gN + gx;
            cellOf[i] = c;
            cellStart[c + 1]++;
        }
        for (let c = 0; c < gCells; c++) cellStart[c + 1] += cellStart[c];
        cellCursor.set(cellStart.subarray(0, gCells));
        for (let i = 0; i < n; i++) cellItems[cellCursor[cellOf[i]]++] = i;

        dxs.fill(0);
        dys.fill(0);

        for (let i = 0; i < n; i++) {
            dxs[i] += _shiftX;
            dys[i] += _shiftY;

            dxs[i] += (ax[i] - px[i]) * anchorStrength;
            dys[i] += (ay[i] - py[i]) * anchorStrength;

            const gx = cellOf[i] % gN;
            const gy = (cellOf[i] - gx) / gN;
            for (let ox = -1; ox <= 1; ox++) {
                const nx = gx + ox;
                if (nx < 0 || nx >= gN) continue;
                for (let oy = -1; oy <= 1; oy++) {
                    const ny = gy + oy;
                    if (ny < 0 || ny >= gN) continue;
                    const cell = ny * gN + nx;
                    for (let k = cellStart[cell], kEnd = cellStart[cell + 1]; k < kEnd; k++) {
                        const j = cellItems[k];
                        if (j <= i) continue;
                        let dx = px[j] - px[i];
                        let dy = py[j] - py[i];
                        let d2 = dx * dx + dy * dy;
                        if (d2 === 0) {
                            const jit = _coincidentJitter(i, j);
                            dx = jit.dx; dy = jit.dy; d2 = jit.d2;
                        }
                        const ex = dx * irx, ey = dy * iry;
                        const e2 = ex * ex + ey * ey;
                        if (e2 < 1) {
                            const e = Math.sqrt(e2);
                            const push = ((1 - e) / (e || 1e-6)) * 0.5 * repulsionStrength;
                            dxs[i] -= dx * push;
                            dys[i] -= dy * push;
                            dxs[j] += dx * push;
                            dys[j] += dy * push;
                        }
                    }
                }
            }
        }

        for (let i = 0; i < n; i++) {
            px[i] += dxs[i] * decay;
            py[i] += dys[i] * decay;
        }
        _breatheFitUnit(px, py, n, true);
    }

    const baseSqFit = getBaseSquareSize();
    const sqStar = baseSqFit * (1 + zStar * _MAP_ZOOM_RANGE);
    const bScaleFit = 1 - 2 * 0.04;
    const unit = Math.min(1,
        _fitSpanFor(n, _bVw, _resStar.x) / (sqStar * bScaleFit),
        _fitSpanFor(n, _bVh, _resStar.y) / (sqStar * bScaleFit));
    let _gcU = 0, _gcV = 0;
    for (let i = 0; i < n; i++) { _gcU += origX[i]; _gcV += origY[i]; }
    _gcU /= n; _gcV /= n;
    const _halfU = Math.min(0.5, unit / 2);
    const _halfV = Math.min(0.5, unit / 2);
    const _bufPx = 0.04 * sqStar;
    const _edgeU = (window.innerWidth / 2 - _bufPx) / (bScaleFit * sqStar);
    const _edgeV = (window.innerHeight / 2 - _bufPx) / (bScaleFit * sqStar);
    const _loU = Math.max(_halfU, _edgeU), _hiU = Math.min(1 - _halfU, 1 - _edgeU);
    const _loV = Math.max(_halfV, _edgeV), _hiV = Math.min(1 - _halfV, 1 - _edgeV);
    _gcU = (_loU <= _hiU) ? Math.max(_loU, Math.min(_hiU, _gcU)) : 0.5;
    _gcV = (_loV <= _hiV) ? Math.max(_loV, Math.min(_hiV, _gcV)) : 0.5;
    const _BREATHE_CONTRACT_SLACK = 0.08;
    const kOut = Math.min(1,
        (1 + (unit - 1) * spreadNeed) * (1 + _BREATHE_CONTRACT_SLACK));
    const cxOut = 0.5 + (_gcU - 0.5) * spreadNeed;
    const cyOut = 0.5 + (_gcV - 0.5) * spreadNeed;

    for (let i = 0; i < n; i++) {
        if (!Number.isFinite(px[i]) || !Number.isFinite(py[i])) {
            _resetBreathingLayout();
            return;
        }
    }
    if (!Number.isFinite(kOut) || !Number.isFinite(cxOut) || !Number.isFinite(cyOut)) {
        _resetBreathingLayout();
        return;
    }

    for (let i = 0; i < n; i++) {
        const fx = cxOut + (px[i] - 0.5) * kOut;
        const fy = cyOut + (py[i] - 0.5) * kOut;
        items[visible[i]]._dx = Math.round(fx * 10000) / 10000;
        items[visible[i]]._dy = Math.round(fy * 10000) / 10000;
    }
    _subsetStretch = _subsetMaxZoomStretch(visible, isVisible);
    for (let i = 0; i < items.length; i++) {
        if (!isVisible(items[i])) {
            items[i]._dx = items[i].umap_x;
            items[i]._dy = items[i].umap_y;
        }
    }
}

function _resetBreathingLayout() {
    _subsetStretch = 1;
    for (let i = 0; i < items.length; i++) {
        items[i]._dx = items[i].umap_x;
        items[i]._dy = items[i].umap_y;
    }
}

let _MAP_ZOOM_RANGE;
_onModeChange(() => { _MAP_ZOOM_RANGE = isMobile ? 50 : 24; });

let _MAX_S_MUL;
_onModeChange(() => { _MAX_S_MUL = isMobile ? 10.125 : 4.5; });

let _MIN_S, _MAX_S;
_onModeChange(() => { _MIN_S = isMobile ? 0.03 : 0.040; _MAX_S = 0.03 * _MAX_S_MUL; });
let _LABEL_BOOST_SLOPE;
_onModeChange(() => { _LABEL_BOOST_SLOPE = isMobile ? 1.2 : 1.7; });
let _DEEP_SCALE_RATE;
_onModeChange(() => { _DEEP_SCALE_RATE = isMobile ? 0.8 : 0.9; });
const _DEEP_BOOST_RATE = 0.3;

function _computeItemScale(z = zoom) {
    const minS = _MIN_S;
    const maxS = _MAX_S;

    z = _clamp01(z);
    if (z <= 0.5) return minS + (maxS - minS) * z * 2;
    return maxS + (maxS - minS) * (z - 0.5) * 2 * _DEEP_SCALE_RATE;
}

function _computeLabelBoost(itemScale) {
    const minS = _MIN_S;
    const maxS = _MAX_S;
    const t = (itemScale - minS) / (maxS - minS);
    if (t <= 1) return 1 + _LABEL_BOOST_SLOPE * t;
    return 1 + _LABEL_BOOST_SLOPE + _LABEL_BOOST_SLOPE * (t - 1) * _DEEP_BOOST_RATE;
}

const STUB_REVEAL_ZOOM = 0.1;
const LABEL_REVEAL_S = 0.07;
const LABEL_REVEAL_S_OPEN = 0.06;
let _LABEL_REVEAL_ZOOM_BASE, _LABEL_REVEAL_ZOOM_OPEN;
_onModeChange(() => {
    _LABEL_REVEAL_ZOOM_BASE = isMobile
        ? (LABEL_REVEAL_S - 0.040) / ((0.03 * 4.5 - 0.040) * 2)
        : (LABEL_REVEAL_S - _MIN_S) / ((_MAX_S - _MIN_S) * 2);
    _LABEL_REVEAL_ZOOM_OPEN = (LABEL_REVEAL_S_OPEN - 0.040) / ((0.03 * 4.5 - 0.040) * 2);
});
function _labelRevealZoom() {
    return (activeTag || (searchQuery || '').trim()) ? _LABEL_REVEAL_ZOOM_BASE : _LABEL_REVEAL_ZOOM_OPEN;
}
function _labelStackZoomDesktop() {
    return _labelRevealZoom() - 0.02;
}
function _labelStackZoom() {
    return isMobile ? _labelRung(LABEL_SUB_REVEAL_ZOOM) - 0.02 : _labelStackZoomDesktop();
}

let _mapLabelHold = false;
function _holdMapLabelsThroughMove() {
    _mapLabelHold = true;
    const moving = () => _viewTransitionActive() || _pending('monad.staggerReveal') || _pending('monad.staggerRevealFrame');
    _after('render.mapLabelHold', () => _afterSettled('render.mapLabelHold', _releaseMapLabelHold, { busy: moving }), SLOW_MS);
}
function _releaseMapLabelHold() {
    _mapLabelHold = false;
    _scheduleUpdate();
}
function _mapLabelsRevealed() {
    return zoom > _labelRevealZoom() && !_mapLabelHold;
}
const LABEL_SUB_REVEAL_ZOOM = 0.45;
const LABEL_AUTHORS_REVEAL_ZOOM = 0.6;
const LABEL_SOURCE_REVEAL_ZOOM = 0.75;

function _labelRung(base) {
    if (viewMode !== 'map' && viewMode !== 'search') return base;
    return base + getMinZoom() * (1 - base);
}

let _labelRungsKey = '';
function _syncLabelRungs() {
    const sub = _labelRung(LABEL_SUB_REVEAL_ZOOM);
    const authors = _labelRung(LABEL_AUTHORS_REVEAL_ZOOM);
    const source = _labelRung(LABEL_SOURCE_REVEAL_ZOOM);
    const shifted = sub !== LABEL_SUB_REVEAL_ZOOM;
    const key = shifted ? sub.toFixed(3) + ',' + authors.toFixed(3) + ',' + source.toFixed(3) : '';
    if (key === _labelRungsKey) return;
    _labelRungsKey = key;
    const de = document.documentElement.style;
    if (shifted) {
        de.setProperty('--map-rung-sub', sub.toFixed(3));
        de.setProperty('--map-rung-authors', authors.toFixed(3));
        de.setProperty('--map-rung-source', source.toFixed(3));
    } else {
        de.removeProperty('--map-rung-sub');
        de.removeProperty('--map-rung-authors');
        de.removeProperty('--map-rung-source');
    }
}

const MAP_TITLE_MIN_CH = 15;
const MAP_TITLE_MAX_CH = 40;
function _mapTitleMaxCh(z) {
    const from = _labelRevealZoom();
    const to = _labelRung(LABEL_SUB_REVEAL_ZOOM) - 0.05;
    const t = _clamp01((z - from) / Math.max(0.01, to - from));
    return Math.round(MAP_TITLE_MIN_CH + (MAP_TITLE_MAX_CH - MAP_TITLE_MIN_CH) * t);
}

function _fitMarginForCount(count) {
    if (count <= 5) return 0.70;
    if (count >= 20) return 0.90;
    return 0.70 + 0.20 * (count - 5) / 15;
}

const _FIT_EDGE_RESERVE_X = 150;
const _FIT_EDGE_RESERVE_Y = 90;
const _FIT_EDGE_RESERVE_SHARE = 0.1;
const _FIT_EDGE_RESERVE_MAX_FRAC = 0.25;
const _FIT_EDGE_RESERVE_MAX_FRAC_MOBILE = 0.15;
function _fitEdgeReserveMaxFrac() {
    return isMobile ? _FIT_EDGE_RESERVE_MAX_FRAC_MOBILE : _FIT_EDGE_RESERVE_MAX_FRAC;
}
function _fitSpanFor(count, extentPx, reservePx) {
    const res = Math.min(reservePx, extentPx * _fitEdgeReserveMaxFrac());
    return Math.max(extentPx * 0.3,
        Math.min(_fitMarginForCount(count) * extentPx, extentPx - 2 * res));
}

function _fitVisualOverhangs(z, isVisible) {
    const minS = _MIN_S, maxS = _MAX_S;
    const zc = _clamp01(z);
    const s = zc <= 0.5
        ? minS + (maxS - minS) * zc * 2
        : maxS + (maxS - minS) * (zc - 0.5) * 2 * _DEEP_SCALE_RATE;
    const vminPx = Math.min(window.innerWidth, window.innerHeight) / 100;
    let maxHVmin = 0, maxWVmin = 0;
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (!isVisible(it)) continue;
        const meta = imageMeta[it.id];
        let hVmin, wVmin;
        if (meta && meta.nw > 0 && meta.nh > 0) {
            wVmin = 40 * Math.sqrt(meta.nw / meta.nh);
            hVmin = 40 * Math.sqrt(meta.nh / meta.nw);
        } else {
            wVmin = 40 * Math.sqrt(4 / 3);
            hVmin = 40 * Math.sqrt(3 / 4);
        }
        if (it._isPlaceholderImg) { hVmin *= 0.35; wVmin *= 0.35; }
        if (hVmin > maxHVmin) maxHVmin = hVmin;
        if (wVmin > maxWVmin) maxWVmin = wVmin;
    }
    const imgH = maxHVmin * vminPx * s;
    const imgHalfW = maxWVmin * vminPx * s / 2;
    let labelH = 0, titleHalfW = 0;
    if (z > _labelRevealZoom()) {
        const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
        const h2Scale = 0.25 * _computeLabelBoost(s);
        let stackRem = 3.3;
        if (zc > _labelRung(LABEL_SUB_REVEAL_ZOOM)) stackRem += 2.9;
        if (zc > _labelRung(LABEL_AUTHORS_REVEAL_ZOOM)) stackRem += 2.1;
        if (zc > _labelRung(LABEL_SOURCE_REVEAL_ZOOM)) stackRem += 2.0;
        labelH = stackRem * remPx * h2Scale;
        titleHalfW = _mapTitleMaxCh(zc) * 1.1 * remPx * h2Scale / 2;
    }
    return { imgH: imgH, labelH: labelH, imgHalfW: imgHalfW, titleHalfW: titleHalfW };
}

const _MAP_LABEL_STACK_REM = 10.4;
const _MAP_LABEL_WIDEST_CH = 45;
let _mapLabelExtCache = null;
let _mapLabelExtKey = '';
function _mapLabelExtentsPx() {
    const boost = (_lastLabelBoostNum > 0) ? _lastLabelBoostNum : 1;
    const scale = 0.25 * boost;
    const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const key = scale.toFixed(3) + '|' + remPx.toFixed(2);
    if (_mapLabelExtCache && _mapLabelExtKey === key) return _mapLabelExtCache;
    _mapLabelExtKey = key;
    _mapLabelExtCache = {
        down: _MAP_LABEL_STACK_REM * remPx * scale,
        half: _MAP_LABEL_WIDEST_CH * 1.1 * remPx * scale / 2
    };
    return _mapLabelExtCache;
}

function _fitEdgeReservesPx(zHint, isVisible) {
    const o = _fitVisualOverhangs(zHint, isVisible);
    return {
        x: Math.min(_FIT_EDGE_RESERVE_X, __mainVW() * _FIT_EDGE_RESERVE_SHARE) + Math.max(o.imgHalfW, o.titleHalfW),
        y: Math.min(_FIT_EDGE_RESERVE_Y, window.innerHeight * _FIT_EDGE_RESERVE_SHARE) + (o.imgH + o.labelH) / 2
    };
}

function _fitVerticalBiasPx(z, isVisible, realizedSpanYPx, vh) {
    const o = _fitVisualOverhangs(z, isVisible);
    const freeHalf = Math.max(0, (vh - realizedSpanYPx) / 2);
    const bias = (o.imgH - o.labelH) / 2;
    const biasMax = freeHalf - o.labelH - 8;
    const biasMin = o.imgH - freeHalf + 8;
    return Math.max(biasMin, Math.min(biasMax, bias));
}

function _subsetTargetZoom(n) {
    if (isMobile) {
        const vw = __mainVW(), vh = window.innerHeight;
        const zWindow = _subsetTargetZoomFor(n, vw * vh);
        const zSquare = _subsetTargetZoomFor(n, Math.min(vw, vh) ** 2);
        return Math.max(zSquare, Math.min(zWindow, STUB_REVEAL_ZOOM + 0.01));
    }
    return _subsetTargetZoomFor(n, __mainVW() * window.innerHeight);
}
function _subsetTargetZoomFor(n, areaPx) {
    const vminPx = Math.min(window.innerWidth, window.innerHeight) / 100;
    const minS = _MIN_S, maxS = _MAX_S;
    const FILL = isMobile ? 0.03 : 0.015;
    const ITEM_W = 40;
    const targetS = Math.sqrt(FILL * areaPx / Math.max(1, n)) / (ITEM_W * vminPx);
    const s = Math.min(maxS * 2, Math.max(minS, targetS));
    const z = (s - minS) / ((maxS - minS) * 2);
    return Math.max(0.05, Math.min(0.5, z));
}

function _fitVisibleBounds(isVisible, animate) {
    if (viewMode !== 'map') return;

    const buffer = 0.04;
    const bScale = 1 - 2 * buffer;
    const vw = __mainVW();
    const vh = window.innerHeight;
    const baseSq = getBaseSquareSize();

    let minDx = Infinity, maxDx = -Infinity, minDy = Infinity, maxDy = -Infinity;
    let count = 0;
    for (let i = 0; i < items.length; i++) {
        if (!isVisible(items[i])) continue;
        const dx = items[i]._dx;
        const dy = items[i]._dy;
        if (dx < minDx) minDx = dx;
        if (dx > maxDx) maxDx = dx;
        if (dy < minDy) minDy = dy;
        if (dy > maxDy) maxDy = dy;
        count++;
    }
    if (count < 1) return;

    if (count === 1 || (maxDx - minDx < 0.001 && maxDy - minDy < 0.001)) {
        const cx = (minDx + maxDx) / 2;
        const cy = (minDy + maxDy) / 2;
        if (animate) triggerAnimation();
        zoom = _subsetTargetZoom(count);
        _subsetFitZoom = zoom;
        const sqOne = baseSq * (1 + zoom * _MAP_ZOOM_RANGE);
        panX = sqOne * (0.5 - buffer - cx * bScale);
        panY = sqOne * (0.5 - buffer - cy * bScale)
            + _fitVerticalBiasPx(zoom, isVisible, 0, vh);
        clampPan();
        update();
        return;
    }

    const dxRange = maxDx - minDx;
    const dyRange = maxDy - minDy;
    const _res = _fitEdgeReservesPx(_subsetTargetZoom(count), isVisible);
    const targetSqX = (dxRange > 0) ? _fitSpanFor(count, vw, _res.x) / (dxRange * bScale) : baseSq;
    const targetSqY = (dyRange > 0) ? _fitSpanFor(count, vh, _res.y) / (dyRange * bScale) : baseSq;
    const targetSq = Math.min(targetSqX, targetSqY);

    const targetZoom = Math.max(0, Math.min(1.5, (targetSq / baseSq - 1) / _MAP_ZOOM_RANGE));
    _subsetFitZoom = targetZoom;
    const sq = baseSq * (1 + targetZoom * _MAP_ZOOM_RANGE);

    const cx = (minDx + maxDx) / 2;
    const cy = (minDy + maxDy) / 2;

    if (animate) triggerAnimation();
    zoom = targetZoom;
    panX = sq * (0.5 - buffer - cx * bScale);
    panY = sq * (0.5 - buffer - cy * bScale)
        + _fitVerticalBiasPx(targetZoom, isVisible, dyRange * bScale * sq, vh);
    clampPan();
    update();
}

let _lastItemScaleStr = '';
let _lastItemScaleNum = -1;
let _lastLabelBoostStr = '';
let _lastLabelBoostNum = -1;
let _lastLabelOpacityStr = '';
let _lastLabelOpacityNum = -1;
let _lastTitleChStr = '';
const _ITEM_SCALE_STEP = 0.001;
const _LABEL_BOOST_STEP = 0.01;
const _LABEL_OPACITY_STEP = 0.03;

function _setViewportScale() {
    const s = _computeItemScale();
    const lb = _computeLabelBoost(s);
    const lo = _mapLabelsRevealed() ? 0.7 : 0;

    const de = document.documentElement.style;
    const interacting = isInteracting;

    const sStr = s.toFixed(4);
    if (sStr !== _lastItemScaleStr
        && (!interacting || _lastItemScaleNum < 0 || Math.abs(s - _lastItemScaleNum) >= _ITEM_SCALE_STEP)) {
        const _prevStr = _lastItemScaleStr;
        const _meaningfulDrop = _lastItemScaleNum > 0 && s < _lastItemScaleNum * 0.92;
        const _inViewTransition = document.body.classList.contains('animated')
            && !document.body.classList.contains('zoom-animating');
        if (!interacting && _meaningfulDrop && _inViewTransition && _prevStr) {
            de.setProperty('--item-scale-border', _prevStr);
            _cancel('render.borderLag');
            _after('render.borderLag', function() {
                document.documentElement.style.removeProperty('--item-scale-border');
            }, SLOW_MS);
        } else if (interacting || (_lastItemScaleNum > 0 && s > _lastItemScaleNum * 1.02)) {
            _cancel('render.borderLag');
            document.documentElement.style.removeProperty('--item-scale-border');
        }

        de.setProperty('--item-scale', sStr);
        _netBumpOffsetEpoch();
        _lastItemScaleStr = sStr;
        _lastItemScaleNum = s;
    }

    const lbStr = lb.toFixed(3);
    if (lbStr !== _lastLabelBoostStr
        && (!interacting || _lastLabelBoostNum < 0 || Math.abs(lb - _lastLabelBoostNum) >= _LABEL_BOOST_STEP)) {
        de.setProperty('--subset-label-boost', lbStr);
        _lastLabelBoostStr = lbStr;
        _lastLabelBoostNum = lb;
    }

    const loStr = lo.toFixed(2);
    if (loStr !== _lastLabelOpacityStr
        && (!interacting || _lastLabelOpacityNum < 0 || Math.abs(lo - _lastLabelOpacityNum) >= _LABEL_OPACITY_STEP)) {
        de.setProperty('--label-opacity', loStr);
        _lastLabelOpacityStr = loStr;
        _lastLabelOpacityNum = lo;
    }

    const tchStr = String(_mapTitleMaxCh(zoom));
    if (tchStr !== _lastTitleChStr) {
        de.setProperty('--map-title-ch', tchStr);
        _lastTitleChStr = tchStr;
    }

    _stubReconcileFromViewport();
}

function getRelativeAngle(item, selectedItem) {
    const dx = item.umap_x - selectedItem.umap_x;
    const dy = item.umap_y - selectedItem.umap_y;
    return Math.atan2(dy, dx);
}

let isInteracting = false;

let _suppressBeginInteractionOnce = false;

function beginInteraction() {
    if (_suppressBeginInteractionOnce) {
        _suppressBeginInteractionOnce = false;
        return;
    }
    if (document.body.classList.contains('animated')) return;
    if (_zoomAnimating) return;
    if (!isInteracting) {
        isInteracting = true;
        document.body.classList.add('notransition');
    }
    _cancel('render.notransitionClass');
    _after('render.notransitionClass', function(){
        isInteracting = false;
        document.body.classList.remove('notransition');
        if (viewMode === 'map') {
            for (let i = 0, len = items.length; i < len; i++) {
                const img = items[i]._article && items[i]._article.firstElementChild;
                if (img && img.tagName === 'IMG') img.style.removeProperty('--scale');
            }
        }
        if (viewMode === 'map' || viewMode === 'search') {
            _setViewportScale();
            _sweepLabelStacks();
        }
    }, 200);
}

function _scheduleUpdate() {
    if (_pending('render.update')) return;
    _onFrame('render.update', () => {
        update();
    });
}

function _isMonadZoomedIn() {
    if (viewMode !== 'monad') return false;
    if (isMobile) return true;
    return (_zoomAnimating && typeof _zoomAnimatingTarget === 'number')
        ? (_zoomAnimatingTarget >= 0.99)
        : (zoom >= 0.99);
}

function _syncMonadDetailVisible() {
    const detailVisible = viewMode === 'monad' && zoom >= 0.3;
    if (detailVisible === document.body.classList.contains('monad-detail-visible')) return;
    document.body.classList.toggle('monad-detail-visible', detailVisible);
}

function _stopPageMomentum() {
    const b = document.body;
    if (!(b.scrollTop > 0)) return;
    b.style.overflowY = 'hidden';
    void b.offsetHeight;
    b.style.removeProperty('overflow-y');
}

function _resetAllScrollTops() {
    try {
        window.scrollTo(0, 0);
        if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
    } catch (e) {  }
}

let _prevLabelsHidden = false;
let _prevZoomVal = -1;

function _syncMonadHash() {
    if (viewMode !== 'monad' || !selectedMonadId) return;
    const a = _parseAddress();
    if (a.i === selectedMonadId) return;
    const q = (searchQuery || '').trim(), t = (activeTag || '').trim();
    const desired = _formatAddress({ view: 'map', ...((q.length >= 2) ? { q } : (t ? { t } : {})), i: selectedMonadId, image: a.image });
    if (window.location.hash !== desired) history.replaceState(null, '', desired);
}

function _reflow(el = document.body) {
    return el.offsetHeight;
}

const LABEL_DECLUTTER_GAP_MS = 100;
const LABEL_KEEP_NEW_MS = 1000;
const _LABEL_DEBUG = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('labels')) || '';
let _declutterRaf = 0, _declutterTimer = 0, _declutterLast = 0;
const _declutterCleared = new Set();
document.documentElement.classList.toggle('label-vetting', isTouchFirst && _LABEL_DEBUG !== 'off');
function _scheduleMapLabelDeclutter() {
    if (!isTouchFirst || _LABEL_DEBUG === 'off' || _declutterRaf) return;
    _declutterRaf = requestAnimationFrame(_declutterFrame);
}
function _declutterFrame() {
    _declutterRaf = 0;
    if (viewMode !== 'map' && viewMode !== 'search') return;
    if (_viewTransitionActive()) {
        _declutterRaf = requestAnimationFrame(_declutterFrame);
        return;
    }
    const wait = LABEL_DECLUTTER_GAP_MS - (performance.now() - _declutterLast);
    if (wait > 0) {
        if (!_declutterTimer) _declutterTimer = setTimeout(() => { _declutterTimer = 0; _scheduleMapLabelDeclutter(); }, wait);
        return;
    }
    _declutterLast = performance.now();
    _declutterMapLabels();
}
function _declutterMapLabels() {
    if (viewMode !== 'map' && viewMode !== 'search') return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const cx = vw / 2;
    const cands = [];
    const now = performance.now();
    if (_mapLabelsRevealed()) {
        const rs = getComputedStyle(document.documentElement);
        const z = parseFloat(rs.getPropertyValue('--zoom'));
        const rungs = ['--map-rung-sub', '--map-rung-authors', '--map-rung-source'].map((p) => z > parseFloat(rs.getPropertyValue(p)));
        for (let i = 0, len = items.length; i < len; i++) {
            const item = items[i];
            const a = item._article;
            if (!a || item._mapOffscreen) continue;
            const cl = a.classList;
            if (cl.contains('tag-filtered-out') || cl.contains('search-hidden') || cl.contains('tag-transition-hide')) continue;
            const h2 = a.querySelector('h2');
            const img = a.querySelector('img');
            if (!h2 || !img) continue;
            const hr = h2.getBoundingClientRect();
            const ir = img.getBoundingClientRect();
            if (hr.width < 1 || hr.bottom < 0 || hr.top > vh || hr.right < 0 || hr.left > vw) continue;
            const sc = h2.offsetHeight > 0 ? hr.height / h2.offsetHeight : 1;
            const padTop = _h2PadTopPx(h2) * sc;
            const dcx = (ir.left + ir.right) / 2 - cx, dcy = (ir.top + ir.bottom) / 2 - vh / 2;
            const shown = cl.contains('label-cleared');
            const d2 = dcx * dcx + dcy * dcy;
            const pri = cl.contains('idle-hover') ? -2e12
                : (shown && now - (a._clearedAt || 0) < LABEL_KEEP_NEW_MS) ? -1e12 + d2
                : d2 * (shown ? 0.7 : 1);
            const c = { a, l: hr.left - 2, r: hr.right + 2, t: hr.top + padTop, b: hr.bottom, pri };
            if (rungs[0] && item._labelStackBuilt) {
                const sub = cl.contains('has-sub');
                const lines = [sub && rungs[0] && a.querySelector('h3'), rungs[sub ? 1 : 0] && a.querySelector('.detail-fields .authors'), rungs[sub ? 2 : 1] && a.querySelector('.detail-fields .source')];
                for (const n of lines) {
                    if (!n) continue;
                    const nr = n.getBoundingClientRect();
                    if (nr.width < 1 || nr.height < 1) continue;
                    if (nr.left - 2 < c.l) c.l = nr.left - 2;
                    if (nr.right + 2 > c.r) c.r = nr.right + 2;
                    if (nr.bottom > c.b) c.b = nr.bottom;
                }
            }
            cands.push(c);
        }
        cands.sort((x, y) => x.pri - y.pri);
        const kept = [];
        for (let i = 0; i < cands.length; i++) {
            const c = cands[i];
            let ok = true;
            for (let k = 0; ok && k < kept.length; k++) {
                const o = kept[k];
                if (c.l < o.r && c.r > o.l && c.t < o.b && c.b > o.t) ok = false;
            }
            c.keep = ok;
            if (ok) kept.push(c);
        }
    }
    const seen = new Set();
    for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        seen.add(c.a);
        if (c.keep !== c.a.classList.contains('label-cleared')) {
            c.a.classList.toggle('label-cleared', c.keep);
            if (c.keep) c.a._clearedAt = now;
        }
        if (c.keep) _declutterCleared.add(c.a); else _declutterCleared.delete(c.a);
    }
    for (const a of _declutterCleared) {
        if (!seen.has(a)) { a.classList.remove('label-cleared'); _declutterCleared.delete(a); }
    }
}
let _h2PadTopCache = 0;
function _h2PadTopPx(h2) {
    if (!_h2PadTopCache) _h2PadTopCache = parseFloat(getComputedStyle(h2).paddingTop) || 0;
    return _h2PadTopCache;
}

function update() {
    if (isMobile && viewMode === 'monad' && !_zoomAnimating && zoom !== 1) zoom = 1;
    beginInteraction();

    if (infoIsOpen() && !(window.location.hash || '').startsWith('#about')) closeInfo(false);

    _updateActiveView();

    if (viewMode === 'monad') {
        _stubReconcileMonad();
    }

    if (!_zoomAnimating && zoom !== _prevZoomVal) {
        if (!isInteracting || Math.abs(zoom - _lastCSSZoom) >= _ZOOM_CSS_STEP || zoom === 0 || zoom === 1) {
            document.documentElement.style.setProperty('--zoom', zoom);
            _lastCSSZoom = zoom;
        }
        _prevZoomVal = zoom;
    } else if (_zoomAnimating) {
        _prevZoomVal = zoom;
    }

    _syncLabelRungs();

    _syncMonadDetailVisible();

    const zoomedIn = _isMonadZoomedIn();
    const _wasZoomedIn = document.body.classList.contains('monad-zoomed-in');
    if (zoomedIn !== _wasZoomedIn) {
        if (!zoomedIn && _wasZoomedIn && !_isPanelView()) {
            _resetAllScrollTops();
            if (selectedMonadId) {
                const _ca = _articleById(selectedMonadId);
                const _tx = _ca && _ca.querySelector('.detail-fields .text');
                if (_tx) {
                    _tx.style.removeProperty('transition');
                    _tx.style.removeProperty('max-height');
                    if (_tx._expandEndHandler) {
                        _tx.removeEventListener('transitionend', _tx._expandEndHandler);
                        _tx._expandEndHandler = null;
                    }
                    if (_tx._collapseEndHandler) {
                        _tx.removeEventListener('transitionend', _tx._collapseEndHandler);
                        _tx._collapseEndHandler = null;
                    }
                    if (_tx._collapseFailsafeTimer) {
                        clearTimeout(_tx._collapseFailsafeTimer);
                        _tx._collapseFailsafeTimer = null;
                    }
                    _tx._savedScrollY = null;
                }
            }
        }
        document.body.classList.toggle('monad-zoomed-in', zoomedIn);
        document.documentElement.classList.toggle('monad-zoomed-in', zoomedIn);

        _syncMonadHash();

        if (zoomedIn && selectedMonadId) _syncMonadNativeSize();
    }

    if (viewMode === 'map' || viewMode === 'search') {
        const labelsHidden = !_mapLabelsRevealed();
        if (labelsHidden !== _prevLabelsHidden) {
            document.body.classList.toggle('labels-hidden', labelsHidden);
            _prevLabelsHidden = labelsHidden;
        }
    } else if (_prevLabelsHidden) {
        document.body.classList.remove('labels-hidden');
        _prevLabelsHidden = false;
    }

    updateMonadCenterTiering();

    if (isMobile && !_zoomAnimating) updateMobileItemDetailScrollSpace();

    if (!document.body.classList.contains('animated')) {
        const _interacting = isInteracting && (viewMode === 'map' || viewMode === 'search');
        if (_interacting) {
            tagVis.requestSettle();
        } else {
            _scheduleTagCloudUpdate(false);
        }
    }
    _updateCancelButton();
    _netDrawNow();
}

function _measureMonadTextGeometry(article) {
    if (!article) return false;
    const h2El = article.querySelector('h2');
    const metaEl = article.querySelector('h3');
    if (!h2El) {
        article.classList.remove('monad-text-geom-ready');
        return false;
    }

    const h2Height = h2El.scrollHeight;
    const metaHeight = metaEl ? metaEl.scrollHeight : 0;

    if (!Number.isFinite(h2Height) || h2Height <= 0) {
        article.classList.remove('monad-text-geom-ready');
        return false;
    }

    article.style.setProperty('--h2-offset-height', h2Height + 'px');
    article.style.setProperty('--meta-offset-height', metaHeight + 'px');
    {
        const df = article.querySelector('.detail-fields');
        const au = df ? df.querySelector('.authors') : null;
        const _lift = [];
        const _liftEls = [metaEl, au, df ? df.querySelector('.source') : null];
        for (let i = 0; i < _liftEls.length; i++) {
            const el = _liftEls[i];
            if (!el) continue;
            _lift.push([el, el.style.maxHeight, el.style.transition]);
            el.style.transition = 'none';
            el.style.maxHeight = 'none';
        }
        if (_lift.length) void article.offsetHeight;

        if (au) article._authorsMidPx = au.offsetTop + au.offsetHeight / 2;
        const so = df ? df.querySelector('.source') : null;
        const last = so || au;
        if (last) article._metaEndPx = last.offsetTop + last.offsetHeight;
        const tx = df ? df.querySelector('.text') : null;
        if (tx) article._textTopPx = tx.offsetTop;

        for (let i = 0; i < _lift.length; i++) {
            const el = _lift[i][0];
            if (_lift[i][1]) el.style.maxHeight = _lift[i][1]; else el.style.removeProperty('max-height');
            if (_lift[i][2]) el.style.transition = _lift[i][2]; else el.style.removeProperty('transition');
        }
        if (_lift.length) void article.offsetHeight;
    }
    article.classList.add('monad-text-geom-ready');
    if (viewMode === 'monad' && _selectedMonadItem && _selectedMonadItem._article === article) updateMonadView();
    if (isMobile) requestAnimationFrame(() => updateMobileItemDetailScrollSpace());
    _measureMonadTextOverflow(article);
    return true;
}

function _measureMonadTextOverflow(article) {
    if (!article) return;
    if (isMobile) return;
    const textEl = article.querySelector('.detail-fields .text');
    if (!textEl) return;

    const prevMaxHeight = textEl.style.maxHeight;
    const prevOverflow = textEl.style.overflow;
    const prevMask = textEl.style.maskImage;
    const prevWebkitMask = textEl.style.webkitMaskImage;

    textEl.style.maxHeight = 'none';
    textEl.style.overflow = 'visible';
    textEl.style.maskImage = 'none';
    textEl.style.webkitMaskImage = 'none';
    void textEl.offsetWidth;

    const naturalHeight = textEl.offsetHeight;
    const cs = getComputedStyle(textEl);
    let lineHeightPx = parseFloat(cs.lineHeight);
    if (!Number.isFinite(lineHeightPx)) {
        const fontSizePx = parseFloat(cs.fontSize) || 16;
        lineHeightPx = fontSizePx * 1.3;
    }
    const clampLines = _monadClampLines(textEl);
    const overflowThresholdPx = (clampLines - 1) * lineHeightPx;
    const isOverflowing = naturalHeight > overflowThresholdPx + 2;

    if (prevMaxHeight) textEl.style.maxHeight = prevMaxHeight;
    else textEl.style.removeProperty('max-height');
    if (prevOverflow) textEl.style.overflow = prevOverflow;
    else textEl.style.removeProperty('overflow');
    if (prevMask) textEl.style.maskImage = prevMask;
    else textEl.style.removeProperty('mask-image');
    if (prevWebkitMask) textEl.style.webkitMaskImage = prevWebkitMask;
    else textEl.style.removeProperty('-webkit-mask-image');

    textEl.classList.toggle('text-overflowing', isOverflowing);

    const slack = parseFloat(cs.getPropertyValue('--text-fit-slack'));
    const wholePx = (clampLines + (Number.isFinite(slack) ? slack : _MONAD_TEXT_CLAMP_SLACK_LINES)) * lineHeightPx + 2;
    const fitsAll = naturalHeight <= wholePx;
    const needsRaisedCap = fitsAll && naturalHeight > clampLines * lineHeightPx + 2;
    if (needsRaisedCap) {
        const capPx = Math.ceil(naturalHeight + 2);
        textEl.style.setProperty('--text-fit-max', capPx + 'px');
        textEl.style.setProperty('--text-fit-slope', Math.ceil(capPx / 0.65) + 'px');
    } else {
        textEl.style.removeProperty('--text-fit-max');
        textEl.style.removeProperty('--text-fit-slope');
    }
    textEl.classList.toggle('text-fits-all', fitsAll);
}

let _monadCenterFront = false;
let _monadFrontArticle = null;

function _monadFrontRelease() {
    _setMonadCenterFront(false);
}

function _setMonadCenterFront(front) {
    front = !!front;
    if (_monadFrontArticle) {
        _monadFrontArticle.classList.remove('center-front');
        _monadFrontArticle.removeEventListener('pointerleave', _monadFrontRelease);
        _monadFrontArticle = null;
    }
    _monadCenterFront = front;
    if (!front) return;
    const art = _centerArticle();
    if (art) {
        art.classList.add('center-front');
        art.addEventListener('pointerleave', _monadFrontRelease);
        _monadFrontArticle = art;
    }
}

function _toggleMonadDetails(article) {
    if (!article) return;
    _setMonadCenterFront(!_monadCenterFront);
}

let _revealSweepPending = false;
function _noteItemRevealed() {
    _revealSweepPending = true;
    _cancel('img.revealSweep');
    _after('img.revealSweep', function _runRevealSweep() {
        if (!_revealSweepPending) return;
        if (_viewTransitionActive()) {
            _after('img.revealSweep', _runRevealSweep, 90);
            return;
        }
        _revealSweepPending = false;
        if (viewMode !== 'map') return;
        const _below = zoom > STUB_REVEAL_ZOOM;
        if (_below) {
            _stubRevealVisible();
        }
        _sweepImageHealth();
    }, 180);
}

function updateMapView() {
    const sq = getSquareSize();
    const buffer = 0.04;
    const vw = __mainVW();
    const vh = window.innerHeight;

    const margin = 300;

    if (isMobile) {
        const bScale = 1 - 2 * buffer;
        const offX = (vw - sq) / 2;
        const offY = (vh - sq) / 2;
        const _wantLabelStack = zoom > _labelStackZoom() && !_mapLabelHold;
        const _b = document.body.classList;
        const _revealFrom = !_still() && !_b.contains('notransition')
            && (_b.contains('animated') || _b.contains('zoom-animating'));
        let _revealing = null;
        for (let i = 0, len = items.length; i < len; i++) {
            const item = items[i];
            const x = (buffer + item._dx * bScale) * sq + panX + offX;
            const y = (buffer + item._dy * bScale) * sq + panY + offY;
            const article = getOrCreateArticle(item);
            const offscreen = x < -margin || x > vw + margin || y < -margin * 2 || y > vh + margin;
            if (_revealFrom && !offscreen && item._mapOffscreen && article._txInitialized
                && !article.classList.contains('tag-filtered-out') && !article.classList.contains('tag-transition-hide')) {
                (_revealing || (_revealing = [])).push(article, x, y);
            } else {
                _setArticleTranslate(article, x, y, offscreen);
            }
            if (offscreen !== !!item._mapOffscreen) {
                item._mapOffscreen = offscreen;
                article.classList.toggle('map-offscreen', offscreen);
                if (!offscreen) _noteItemRevealed();
            }
            if (_wantLabelStack && !offscreen && !item._labelStackBuilt
                && !article.classList.contains('tag-filtered-out') && !article.classList.contains('tag-transition-hide')) _ensureLabelStack(item);
        }
        if (_revealing) {
            void getComputedStyle(_revealing[0]).transform;
            for (let k = 0; k < _revealing.length; k += 3) {
                _setArticleTranslate(_revealing[k], _revealing[k + 1], _revealing[k + 2], false);
            }
        }
        _setViewportScale();
        _scheduleMapLabelDeclutter();
        return;
    }

    const bScale = 1 - 2 * buffer;
    const baseOffX = panX + __mainCenterX() - sq / 2;
    const baseOffY = panY + (vh - sq) / 2;
    const _lblExt = _mapLabelExtentsPx();
    const _lblDown = _lblExt.down;
    const _lblHalf = _lblExt.half;
    const _wantLabelStack = zoom > _labelStackZoomDesktop();
    for (let i = 0, len = items.length; i < len; i++) {
        const item = items[i];
        const posX = (buffer + item._dx * bScale) * sq + baseOffX;
        const posY = (buffer + item._dy * bScale) * sq + baseOffY;
        const article = getOrCreateArticle(item);
        const offscreen = posX < -margin || posX > vw + margin || posY < -margin * 2 || posY > vh + margin;
        _setArticleTranslate(article, posX, posY, offscreen);
        if (offscreen !== !!item._mapOffscreen) {
            item._mapOffscreen = offscreen;
            article.classList.toggle('map-offscreen', offscreen);
            if (!offscreen) _noteItemRevealed();
        }
        const labelsOff = offscreen
            || posX + _lblHalf < 0 || posX - _lblHalf > vw
            || posY + _lblDown < 0 || posY > vh;
        const labelsCullNow = (labelsOff && !item._labelsCulled && _viewTransitionActive())
            ? false
            : labelsOff;
        if (labelsCullNow !== !!item._labelsCulled) {
            item._labelsCulled = labelsCullNow;
            article.classList.toggle('labels-culled', labelsCullNow);
        }
        if (_wantLabelStack && !labelsCullNow && !item._labelStackBuilt) _ensureLabelStack(item);
    }
    _setViewportScale();
    _scheduleMapLabelDeclutter();
}

const _monadCardLargeMQ = window.matchMedia('(min-width: 768px) and (min-height: 501px)');
function updateMonadView() {
    if (!selectedMonadId || !_selectedMonadItem) return;

    const selectedItem = _selectedMonadItem;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const centerX = __mainCenterX();
    const centerY = vh / 2;
    const vminPx = Math.min(vw, vh) / 100;

    const centerArticle = getOrCreateArticle(selectedItem);
    const natW = parseInt(centerArticle.style.getPropertyValue('--nat-w')) || 4;
    const natH = parseInt(centerArticle.style.getPropertyValue('--nat-h')) || 3;
    const imgBox = _monadCenterImgBox(natW, natH, centerArticle.classList.contains('placeholder-img'));

    const centerImg = centerArticle.querySelector('img');
    if (centerImg) {
        const _sStr = String(_monadCenterImgScale(centerArticle));
        if (centerImg.style.getPropertyValue('--scale') !== _sStr) centerImg.style.setProperty('--scale', _sStr);
    }

    const monadScale = (!isMobile && _monadCardLargeMQ.matches) ? 1.15 : 1.0;
    const h2H = parseFloat(centerArticle.style.getPropertyValue('--h2-offset-height')) || (3 * _rootRemPx());
    const titleMidBelowAnchor = (h2H / 2) * monadScale;

    if (isMobile && viewMode === 'monad') {
        const _edgePx = _cssLengthPx(document.documentElement, '--edge') || 1.3 * _rootRemPx();
        centerArticle.style.setProperty('--img-x-shift', (_edgePx + imgBox.w / 2 - centerX) + 'px');
        _imgXShiftArticle = centerArticle;
    } else if (centerArticle.style.getPropertyValue('--img-x-shift')) {
        centerArticle.style.removeProperty('--img-x-shift');
        if (_imgXShiftArticle === centerArticle) _imgXShiftArticle = null;
    }

    let centerYPos;
    if (isMobile) {
        centerYPos = _mobileSelectionTopPx() + imgBox.h;
    } else {
        const noImg = centerArticle.classList.contains('placeholder-img');
        const metaH = parseFloat(centerArticle.style.getPropertyValue('--meta-offset-height')) || 0;
        const within = noImg
            ? (centerArticle._textTopPx
                || centerArticle._metaEndPx || 0)
            : (centerArticle._authorsMidPx || 0);
        const anchorToMiddle = (within > 0
            ? ((h2H + metaH) * monadScale + 0.3 * _rootRemPx() + within)
            : titleMidBelowAnchor)
            + (noImg ? MONAD_NOIMG_LIFT_REM * _rootRemPx() : 0);
        centerYPos = centerY - anchorToMiddle;
    }
    _setArticleTranslate(centerArticle, centerX, centerYPos);

    if (isMobile) return;

    const ring = __monadRingGeom(vw, vh);

    const _rk = selectedMonadId + '|' + (ring.rx / ring.ry).toFixed(4);
    if (_rk !== _ringAnglesKey) {
        _breatheRingAngles(selectedMonadId, ring.rx, ring.ry);
        _ringAnglesKey = _rk;
    }

    for (let i = 0, len = items.length; i < len; i++) {
        const item = items[i];
        if (item.id === selectedMonadId) continue;

        const article = getOrCreateArticle(item);
        if (!item._monadLow && !item._labelStackBuilt) _ensureLabelStack(item);
        _setArticleTranslate(article, ring.cx + item._monadCos * ring.rx,
            ring.cy + item._monadSin * ring.ry + (item._monadImgHalfVmin || 0) * vminPx);
    }
}

function _monadRingMembers(centerId) {
    const centre = _getTagItemById()[centerId];
    const linkedSet = _preLinkedSet[centerId] || new Set();
    const ring = new Set(linkedSet);
    const ranked = (centre && centre.similar) || [];
    for (const entry of ranked) {
        if (ring.size >= MONAD_VISIBLE_CAP) break;
        const id = entry && entry.id;
        if (!id || id === centerId || linkedSet.has(id)) continue;
        ring.add(id);
    }
    return ring;
}

function setupMonadClasses() {
    if (!selectedMonadId) return;

    _monadLinkedSet = _preLinkedSet[selectedMonadId] || new Set();

    const _ghostTag = isMobile ? '' : (activeTag || '').trim();

    let _centreArticle = null;
    for (const item of items) {
        const article = getOrCreateArticle(item);
        let cn = article.className
            .replace(/\b(search-hidden|monad-show-label|monad-center|monad-native-size|monad-zero|monad-low|monad-ghost|monad-linked|monad-stagger-hide|center-front|tag-filtered-out|monad-text-geom-ready|map-offscreen|labels-culled)\b/g, '')
            .replace(/  +/g, ' ').trim();
        item._mapOffscreen = false;
        item._labelsCulled = false;

        if (item.id === selectedMonadId) {
            cn += ' monad-center monad-show-label';
            article.className = cn;
            article.style.setProperty('--attraction', 1);
            article.style.removeProperty('--monad-h2-scale');
            item._monadLow = false;
            const img = article.querySelector('img');
            if (img) img.style.setProperty('--scale', String(_monadCenterImgScale(article)));

            _centreArticle = article;
            requestAnimationFrame(() => {
                if (viewMode === 'monad' && selectedMonadId === item.id) {
                    _measureMonadTextGeometry(article);
                }
            });
        } else if (isMobile) {
            if (_imgXShiftArticle === article) _imgXShiftArticle = null;
            article.style.removeProperty('--img-x-shift');
            cn += ' monad-low';
            article.className = cn;
            article.style.setProperty('--attraction', 0);
            article.style.removeProperty('--monad-h2-scale');
            item._monadLow = true;
            const img = article.querySelector('img');
            if (img) img.style.removeProperty('--scale');
            item._monadImgHalfVmin = 0;
        } else {
            const mc = item._mc[selectedMonadId];
            cn += mc.cls;
            if (_ghostTag && !mc.isLow && !(item.tags && item.tags.includes(_ghostTag))) cn += ' monad-ghost';
            article.className = cn;
            article.style.setProperty('--attraction', mc.att);
            const isLinked = _monadLinkedSet.has(item.id);
            if (isLinked) article.style.setProperty('--monad-h2-scale', MONAD_LINKED_LABEL_SCALE);
            else article.style.removeProperty('--monad-h2-scale');
            item._monadLow = mc.isLow;

            item._monadCos = _pairCos[selectedMonadId][item.id];
            item._monadSin = _pairSin[selectedMonadId][item.id];

            const img = article.querySelector('img');
            const _ringScale = isLinked
                ? (mc.imgScale * MONAD_RING_IMG_BOOST)
                : ((0.015 + mc.att * 0.03) * 1.2 * MONAD_RING_IMG_BOOST);
            if (img) {
                if (isLinked) img.style.setProperty('--scale', _ringScale);
                else img.style.removeProperty('--scale');
            }

            item._monadRingScale = _ringScale;
            _monadRefreshImgHalf(item);

        }
    }

    if (_centreArticle) _measureMonadTextGeometry(_centreArticle);

    _scheduleMonadTierRetarget();
    _invalidateRingAngles();
}

let _imgXShiftArticle = null;

function _clearImgXShift() {
    if (_imgXShiftArticle) {
        _imgXShiftArticle.style.removeProperty('--img-x-shift');
        _imgXShiftArticle = null;
    }
}

function _monadRefreshImgHalf(item) {
    if (!item) return;
    const article = item._article;
    if (!article) { item._monadImgHalfVmin = 0; return; }

    const _meta = (imageMeta) ? imageMeta[item.id] : null;
    let _nw = (_meta && _meta.nw) || 0;
    let _nh = (_meta && _meta.nh) || 0;
    if (!(_nw > 0 && _nh > 0)) {
        _nw = parseInt(article.style.getPropertyValue('--nat-w')) || 4;
        _nh = parseInt(article.style.getPropertyValue('--nat-h')) || 3;
    }
    if (_nw === 1 && _nh === 1) { _nw = 4; _nh = 3; }

    const _wv = parseFloat(article.style.getPropertyValue('--w')) || 16;
    const _ph = article.classList.contains('placeholder-img') ? 0.315 : 1;
    item._monadImgHalfVmin = (_wv * (_nh / _nw)) * (item._monadRingScale || 0) * _ph / 2;
}

function _monadReconcileLayout(forId) {
    if (viewMode !== 'monad' || selectedMonadId !== forId) return;
    const a = _articleById(forId);
    if (a) _measureMonadTextGeometry(a);
    _syncMonadTextMask();
    if (items) {
        for (let i = 0; i < items.length; i++) {
            if (items[i].id !== forId) _monadRefreshImgHalf(items[i]);
        }
    }
    const _wasAnim = _zoomAnimating;
    _zoomAnimating = false;
    update();
    _zoomAnimating = _wasAnim;
}

function _scheduleMonadTierRetarget() {
    _cancel('monad.tierRetarget');
    const forId = selectedMonadId;
    if (!forId) return;
    _afterSettled('monad.tierRetarget', () => {
        if (viewMode !== 'monad' || selectedMonadId !== forId) return;
        for (let i = 0, len = items.length; i < len; i++) {
            const item = items[i];
            if (!item || item.id === forId) continue;
            const article = item._article;
            if (!article) continue;
            const img = _articleImg(article);
            if (!img) continue;
            const tier = _imgTier(img);
            if (lightboxOpen && img === _lightboxSourceImg) continue;
            if (tier !== 's') setImgTier(img, 's');
        }
    });
}

function updateSearchView() {
    {
        const matchIds = [];
        for (let i = 0; i < items.length; i++) {
            if ((searchScores[items[i].id] || 0) > 0) matchIds.push(items[i].id);
        }
        const key = matchIds.join(',');
        if (key !== _searchBreathingKey) {
            _searchBreathingKey = key;
            if (matchIds.length > 0 && matchIds.length < items.length) {
                const matchSet = new Set(matchIds);
                _breatheLayout(function(it) { return matchSet.has(it.id); });

                const buffer = 0.04;
                const bScale = 1 - 2 * buffer;
                const vwFit = __mainVW();
                const vhFit = window.innerHeight;
                const baseSq = getBaseSquareSize();
                let minDx = Infinity, maxDx = -Infinity, minDy = Infinity, maxDy = -Infinity;
                for (let i = 0; i < items.length; i++) {
                    if (!matchSet.has(items[i].id)) continue;
                    const dx = items[i]._dx, dy = items[i]._dy;
                    if (dx < minDx) minDx = dx;
                    if (dx > maxDx) maxDx = dx;
                    if (dy < minDy) minDy = dy;
                    if (dy > maxDy) maxDy = dy;
                }
                const dxRange = maxDx - minDx;
                const dyRange = maxDy - minDy;
                const matchCount = matchIds.length;
                const _resS = _fitEdgeReservesPx(_subsetTargetZoom(matchCount),
                    function(it) { return matchSet.has(it.id); });
                const targetSqX = (dxRange > 0) ? _fitSpanFor(matchCount, vwFit, _resS.x) / (dxRange * bScale) : baseSq;
                const targetSqY = (dyRange > 0) ? _fitSpanFor(matchCount, vhFit, _resS.y) / (dyRange * bScale) : baseSq;
                const targetSq = Math.min(targetSqX, targetSqY);
                if (_suppressSearchFitOnce) {
                    _suppressSearchFitOnce = false;
                } else {
                    const targetZoom = (dxRange < 0.001 && dyRange < 0.001)
                        ? _subsetTargetZoom(matchCount)
                        : Math.max(0, Math.min(1.5, (targetSq / baseSq - 1) / _MAP_ZOOM_RANGE));
                    _subsetFitZoom = targetZoom;
                    const sq = baseSq * (1 + targetZoom * _MAP_ZOOM_RANGE);
                    const cx = (minDx + maxDx) / 2;
                    const cy = (minDy + maxDy) / 2;
                    zoom = targetZoom;
                    panX = sq * (0.5 - buffer - cx * bScale);
                    panY = sq * (0.5 - buffer - cy * bScale)
                        + _fitVerticalBiasPx(targetZoom,
                            function(it) { return matchSet.has(it.id); },
                            dyRange * bScale * sq, vhFit);
                    clampPan();
                }
            } else {
                _resetBreathingLayout();
                if (_suppressSearchFitOnce) {
                    _suppressSearchFitOnce = false;
                } else {
                    zoom = 0;
                    panX = 0;
                    panY = 0;
                }
            }
        }
    }

    const vw = __mainVW();
    const vh = window.innerHeight;
    const sq = getSquareSize();
    const buffer = 0.04;

    const margin = 300;
    const bScale = 1 - 2 * buffer;
    const baseOffX = panX + __mainCenterX() - sq / 2;
    const baseOffY = panY + (vh - sq) / 2;
    const _lblExtS = _mapLabelExtentsPx();
    const _lblDownS = _lblExtS.down;
    const _lblHalfS = _lblExtS.half;
    const _wantLabelStack = zoom > _labelStackZoom();
    for (const item of items) {
        const article = getOrCreateArticle(item);
        const match = (searchScores[item.id] || 0) > 0;
        const posX = (buffer + item._dx * bScale) * sq + baseOffX;
        const posY = (buffer + item._dy * bScale) * sq + baseOffY;
        const offscreen = !match
            || posX < -margin || posX > vw + margin
            || posY < -margin * 2 || posY > vh + margin;
        _setArticleTranslate(article, posX, posY, offscreen);

        const wasSearchHidden = article.classList.contains('search-hidden');
        article.classList.toggle('search-hidden', !match);
        article.classList.remove('monad-center');

        const labelsOffS = offscreen
            || posX + _lblHalfS < 0 || posX - _lblHalfS > vw
            || posY + _lblDownS < 0 || posY > vh;
        const labelsCullNowS = (labelsOffS && !item._labelsCulled && _viewTransitionActive())
            ? false
            : labelsOffS;
        if (labelsCullNowS !== !!item._labelsCulled) {
            item._labelsCulled = labelsCullNowS;
            article.classList.toggle('labels-culled', labelsCullNowS);
        }
        if (_wantLabelStack && !labelsCullNowS && !item._labelStackBuilt) _ensureLabelStack(item);

        if (isMobile && wasSearchHidden && match) {
            const img = article.querySelector('img');
            if (img && !img.getAttribute('src')) setImgTier(img, 's');
        }

    }
    _setViewportScale();
    _scheduleMapLabelDeclutter();
}

function _restoreMapCamera(previousMode, preserveCamera, fitTagSubset) {
    if (preserveCamera) return;
    if (previousMode === 'monad' && _savedMapCamera && !fitTagSubset) {
        zoom = _savedMapCamera.zoom;
        panX = _savedMapCamera.panX;
        panY = _savedMapCamera.panY;
    } else {
        zoom = 0;
        panX = 0;
        panY = 0;
    }
}

function _replayFromOldPositions(oldPositions) {
    for (const it of items) {
        const article = getOrCreateArticle(it);
        const old = oldPositions[it.id];
        if (!old) continue;
        article.style.transition = 'none';
        _setArticleTranslate(article, old.x, old.y);
    }
    _reflow();
    for (const it of items) {
        getOrCreateArticle(it).style.transition = '';
    }
}

function switchToMapView(updateHash = true, keepSearchOpen = false, keepCamera = false, forPanel = false) {
    _monadPendingId = null;
    if (viewMode === 'grid') _exitGridView();
    _setMonadCenterFront(false);
    _releaseLingerLabel();
    const __oldCenterId = selectedMonadId;
    if (viewMode === 'monad' && __oldCenterId) {
        _lockHoverForMorph();
        _holdLabelThroughExit(__oldCenterId);
        const _leaving = _articleById(__oldCenterId);
        if (_leaving && _leaving.matches(':hover')) _leaving.classList.add('exit-hover-hold');
    } else {
        _releaseSelectLabelHold();
    }

    if (isMobile && viewMode === 'monad') {
        _resetAllScrollTops();
        _holdMapLabelsThroughMove();
    }

    _stopZoomSync();
    _cancel('zoom.transition');
    if (_zoomAnimating) {
        document.documentElement.style.transition = '';
        _zoomAnimClassesOff();
        _zoomAnimating = false;
        _zoomAnimatingTarget = null;
    }
    _monadGeomAfterZoom = null;

    _cancel('monad.relatedReveal', 'monad.staggerReveal', 'monad.staggerRevealFrame', 'monad.openSettle', 'monad.closeAfterCollapse');
    document.body.classList.remove('monad-related-hidden');

    _closeOverlaysForViewChange();

    const previousMode = viewMode;
    const previousMonadId = selectedMonadId;

    let _restoringPreMonadCamera = false;
    if (previousMode === 'monad' && _savedMapCamera) {
        if (_savedMapCamera.viewMode === 'search' && _savedMapCamera.searchQuery && !activeTag) {
            const q = _savedMapCamera.searchQuery;
            const cam = _takeSavedCamera();
            searchInput.value = q;
            searchBox.classList.add('open');
            document.body.classList.add('search-open');
            document.body.classList.add('search-has-query');
            switchToSearchView(q, updateHash, cam);
            return;
        }
        if (_savedMapCamera.activeTag && !activeTag) {
            activeTag = _savedMapCamera.activeTag;
        }
        _restoringPreMonadCamera = true;
    }

    const _fitTagSubset = _tagClickFitIntent;
    _tagClickFitIntent = false;
    if (_fitTagSubset) _restoringPreMonadCamera = false;

    const oldPositions = {};
    const fromSearch = previousMode === 'search';
    const preserveCamera = !!(keepCamera && fromSearch);
    const targetTag = (activeTag || '').trim();
    const deferredTagHideIds = [];
    const _wasHidden = new Set();
    let _centerImgSnap = null;
    if (previousMode === 'monad' || previousMode === 'search') {
        if (previousMode === 'monad' && previousMonadId) {
            const centerArt = _articleById(previousMonadId);
            const centerImg = centerArt ? centerArt.querySelector('img') : null;
            const isPlaceholder = centerArt && centerArt.classList.contains('placeholder-img');
            if (centerImg && !isPlaceholder) {
                const cs = getComputedStyle(centerImg);
                _centerImgSnap = {
                    img: centerImg,
                    w: cs.width,
                    h: cs.height,
                    borderWidth: cs.borderWidth,
                    visualH: centerImg.getBoundingClientRect().height
                };
            }
        }

        _setViewportScale();

        for (let i = 0, len = items.length; i < len; i++) {
            const it = items[i];
            const article = getOrCreateArticle(it);

            let _hidden = false;
            if (previousMode === 'monad' && previousMonadId && it.id !== previousMonadId) {
                if (article.classList.contains('monad-low')
                    || article.classList.contains('monad-zero')
                    || (it._mc && it._mc[previousMonadId] && it._mc[previousMonadId].isLow)) {
                    _hidden = true;
                }
            }
            if (previousMode === 'search' && (article.classList.contains('search-hidden') || article.classList.contains('monad-stagger-hide'))) {
                _hidden = true;
            }
            if (_hidden) _wasHidden.add(it.id);

            if (typeof article._tx === 'number' && typeof article._ty === 'number') {
                oldPositions[it.id] = { x: article._tx, y: article._ty };
            }

            if (targetTag) {
                const hasTargetTag = !!(it.tags && it.tags.includes(targetTag));
                const isAlreadyHidden = article.classList.contains('monad-low')
                    || article.classList.contains('monad-zero')
                    || article.classList.contains('search-hidden');
                if (!hasTargetTag && (isAlreadyHidden || _restoringPreMonadCamera || _fitTagSubset)) {
                    article.classList.add('tag-filtered-out');
                    article.classList.remove('tag-transition-hide');
                } else if (!hasTargetTag) {
                    article.classList.remove('tag-filtered-out');
                    article.classList.remove('tag-transition-hide');
                    deferredTagHideIds.push(it.id);
                } else {
                    article.classList.remove('tag-filtered-out');
                    article.classList.remove('tag-transition-hide');
                }
            }

            article.className = article.className
                .replace(/\b(monad-center|monad-show-label|monad-native-size|monad-zero|monad-low|monad-ghost|monad-linked|monad-stagger-hide|monad-text-geom-ready|search-hidden|map-offscreen|labels-culled)\b/g, '')
                .replace(/  +/g, ' ').trim()
                + (_hidden ? ' monad-stagger-hide' : '');
            it._mapOffscreen = false;
        it._labelsCulled = false;
            article.style.setProperty('--attraction', '0');
            const img = article.querySelector('img');
            if (img) {
                if (previousMonadId && it.id === previousMonadId) {
                    article.classList.add('monad-leaving');
                    const isPlaceholderItem = article.classList.contains('placeholder-img');
                    const target = isPlaceholderItem
                        ? 'min(var(--item-scale), 0.11)'
                        : 'var(--item-scale)';
                    img.style.setProperty('--scale', target);
                } else if (_hidden) {
                    img.style.setProperty('--scale', '0');
                } else {
                    img.style.removeProperty('--scale');
                }
            }
        }
    }

    if (_centerImgSnap) {
        const _ci = _centerImgSnap.img;
        if (isMobile) {
            _ci.style.width = _centerImgSnap.w;
            _ci.style.height = _centerImgSnap.h;
        } else {
            const uncappedH = _ci.offsetHeight;
            if (uncappedH > 0 && _centerImgSnap.visualH > 0) {
                const startScale = _centerImgSnap.visualH / uncappedH;
                _ci.style.transition = 'none';
                _ci.style.setProperty('--scale', String(startScale));
                if (_centerImgSnap.borderWidth) {
                    _ci.style.borderWidth = _centerImgSnap.borderWidth;
                }
                void _ci.offsetHeight;
                _ci.style.transition =
                    'transform var(--slowTrans) var(--uiEase), ' +
                    'opacity var(--slowTrans) var(--uiEase), ' +
                    'border-color var(--slowTrans) var(--uiEase)';
                _ci.style.setProperty('--scale', 'var(--item-scale)');
                clearTimeout(_ci._mapExitBorderTimer);
                if (_ci._mapExitBorderRAF) cancelAnimationFrame(_ci._mapExitBorderRAF);
                const _release = function() {
                    _ci.style.removeProperty('border-width');
                    _ci.style.transition = '';
                    _ci._mapExitBorderTimer = null;
                };
                const _armRelease = function() {
                    _ci._mapExitBorderRAF = 0;
                    _ci._mapExitBorderTimer = setTimeout(
                        _release, _transitionRemainingMs(TRANS_TAIL_MS + 20));
                };
                if (document.hidden) _armRelease();
                else _ci._mapExitBorderRAF = requestAnimationFrame(_armRelease);
            }
        }
    }

    _setViewMode('map');
    _mobileMapDropFiles();
    _clearImgXShift();
    selectedMonadId = null;
    _selectedMonadItem = null;
    searchQuery = '';
    searchScores = {};
    _searchBreathingKey = '';
    if (!fromSearch) {
        document.body.classList.remove('search-view');
    }
    const __preserveMobileTag = _tagsInSearchBox() && (activeTag || '').trim();

    if (!keepSearchOpen && !__preserveMobileTag) {
        searchInput.value = '';
        searchInput.blur();
        document.body.classList.remove('search-has-query', 'search-open');
        searchBox.classList.remove('open');
    }

    document.body.classList.remove('notransition');
    _cancel('render.notransitionClass');
    isInteracting = false;

    if (!forPanel) triggerAnimation();

    if (forPanel) {
        document.documentElement.style.setProperty('--zoom', zoom);
        document.body.classList.remove('monad-view', 'monad-zoomed-in', 'monad-detail-visible');
        document.documentElement.classList.remove('monad-view-active', 'monad-zoomed-in');
        if (_centerImgSnap) _centerImgSnap.img.style.removeProperty('--scale');
    } else if ((previousMode === 'monad' || previousMode === 'search') && Object.keys(oldPositions).length > 0) {
        _restoreMapCamera(previousMode, preserveCamera, _fitTagSubset);
        _replayFromOldPositions(oldPositions);

        document.documentElement.style.setProperty('--zoom', zoom);

        document.body.classList.remove('monad-view', 'monad-zoomed-in', 'monad-detail-visible');
        document.documentElement.classList.remove('monad-view-active', 'monad-zoomed-in');

        if (_centerImgSnap) {
            _centerImgSnap.img.style.removeProperty('--scale');
        }
    } else {
        document.body.classList.remove('monad-view', 'monad-zoomed-in', 'monad-detail-visible');
        document.documentElement.classList.remove('monad-view-active', 'monad-zoomed-in');
        _restoreMapCamera(previousMode, preserveCamera, _fitTagSubset);
        if (previousMode === 'list' || previousMode === 'grid') {
            _cancel('monad.staggerReveal', 'monad.staggerRevealFrame');
            for (let i = 0, len = items.length; i < len; i++) {
                const it = items[i];
                const art = it._article;
                if (!art) continue;
                art.classList.remove(
                    'monad-stagger-hide', 'monad-zero', 'monad-low',
                    'monad-linked', 'monad-center', 'monad-show-label',
                    'monad-leaving',
                    'monad-native-size', 'monad-text-geom-ready',
                    'search-hidden', 'tag-transition-hide',
                    'map-offscreen', 'labels-culled'
                );
                it._mapOffscreen = false;
                it._labelsCulled = false;
                const img = art.querySelector('img');
                if (img && img.style.getPropertyValue('--scale') === '0') img.style.removeProperty('--scale');
            }
            _stubLastBelow = null;
            _noteItemRevealed();
            requestAnimationFrame(() => { if (viewMode === 'map') update(); });
        }
    }

    _updateDocTitle();

    if (updateHash) {
        _setHashForCurrentState(true);
    }

    if (fromSearch) {
        document.body.classList.remove('search-view');
    }

    if (targetTag && (previousMode === 'monad' || previousMode === 'search')) {
        _breatheLayout(function(it) { return it.tags && it.tags.includes(targetTag); });

        for (let i = 0, len = items.length; i < len; i++) {
            const it = items[i];
            const article = getOrCreateArticle(it);
            if (!article) continue;
            if (deferredTagHideIds.includes(it.id)) continue;
            const has = !!(it.tags && it.tags.includes(targetTag));
            article.classList.remove('tag-transition-hide');
            article.classList.toggle('tag-filtered-out', !has);
        }
        _scheduleDeferredTagHide(deferredTagHideIds, targetTag);
    } else {
        _applyTagFilterToMap();
    }

    if (!forPanel && activeTag && !preserveCamera && (_fitTagSubset || !_restoringPreMonadCamera || (_savedMapCamera && _savedMapCamera.activeTag !== activeTag))) {
        const __t = activeTag;
        _fitVisibleBounds(function(it) { return it.tags && it.tags.includes(__t); }, false);
    }

    _syncTagToSearchBox();
    if (!forPanel) {
        update();
    }

    if (!forPanel) {
        const _shouldReveal = () => {
            return viewMode === 'map' && zoom > STUB_REVEAL_ZOOM;
        };
        if (_viewTransitionActive()) {
            _scheduleStubReconcileAfterTransition();
        } else {
            if (_shouldReveal()) _stubRevealVisible();
            requestAnimationFrame(() => { if (_shouldReveal()) _stubRevealVisible(); });
        }
    }

    if (!forPanel && (previousMode === 'monad' || previousMode === 'search') && _wasHidden.size > 0) {
        _cancel('monad.staggerReveal', 'monad.staggerRevealFrame');
        const _revealPhase = function() {
            if (viewMode !== 'map') return;
            const _reveal = [];
            for (const it of items) {
                if (!_wasHidden.has(it.id)) continue;
                const _a = getOrCreateArticle(it);
                if (!_a.classList.contains('tag-filtered-out')) { _reveal.push(it); continue; }
                _a.classList.remove('monad-stagger-hide');
                const _img = _articleImg(_a);
                if (_img) _img.style.removeProperty('--scale');
            }
            triggerAnimation();
            document.body.classList.add('stagger-reveal');
            if (!isMobile) for (const it of _reveal) {
                const _img = _articleImg(it._article);
                if (_img && _img.decode && _img.getAttribute('src')) _img.decode().catch(() => {});
            }
            _revealScattered(_reveal, 'monad-stagger-hide');
            _sweepImageHealth();
        };
        const _armReveal = function() {
            _after('monad.staggerReveal',
                _revealPhase, _transitionRemainingMs(TRANS_TAIL_MS + 60));
        };
        if (document.hidden) _armReveal();
        else _onFrame('monad.staggerRevealFrame', _armReveal);
    }

    tagVis.updateIfKnown();

    tagVis.updateAfterTransition();
    _scheduleMapExitCleanup(__oldCenterId);

    requestAnimationFrame(() => {
        _scheduleImageHealthSweep(_transitionRemainingMs(TRANS_TAIL_MS + 120));
    });
}

let _monadLeaveImg = null;

let _selHoldArticle = null;
function _lockHoverForMorph() {
    document.body.classList.add('item-morphing');
    _after('morph.hoverLock', () => document.body.classList.remove('item-morphing'), SLOW_MS + 40);
}

function _releaseSelectLabelHold() {
    _cancel('monad.selectLabelHold');
    if (_selHoldArticle) _selHoldArticle.classList.remove('select-label-hold', 'select-hover-hold', 'exit-hover-hold');
    _selHoldArticle = null;
}

function _releaseLingerLabel() {
    _cancel('monad.lingerLabel');
    if (_selLingerArticle) _selLingerArticle.classList.remove('label-linger');
    _selLingerArticle = null;
}

const MAP_RETURN_LABEL_HOLD_MS = 600;
const MONAD_SWAP_LABEL_HOLD_MS = 150;

let _selLingerArticle = null;

function _lingerLabelOnLeaving(article, ms) {
    if (!article) return;
    if (_selLingerArticle && _selLingerArticle !== article) {
        _selLingerArticle.classList.remove('label-linger');
    }
    _selLingerArticle = article;
    article.classList.add('label-linger');
    _cancel('monad.lingerLabel');
    _after('monad.lingerLabel', () => {
        if (_selLingerArticle) _selLingerArticle.classList.remove('label-linger');
        _selLingerArticle = null;
    }, SLOW_MS + (ms || 0));
}

function _holdLabelThroughExit(id) {
    const art = id ? _articleById(id) : null;
    if (!art) { _releaseSelectLabelHold(); return; }
    if (_selHoldArticle && _selHoldArticle !== art) {
        _selHoldArticle.classList.remove('select-label-hold', 'select-hover-hold', 'exit-hover-hold');
    }
    _selHoldArticle = art;
    art.classList.add('select-label-hold');
    art.classList.remove('select-hover-hold');
    _cancel('monad.selectLabelHold');
    _after('monad.selectLabelHold', () => {
        if (_selHoldArticle) {
            _selHoldArticle.classList.remove('select-label-hold', 'select-hover-hold', 'exit-hover-hold');
        }
        _selHoldArticle = null;
    }, SLOW_MS + MAP_RETURN_LABEL_HOLD_MS);
}

let _monadPendingId = null;

function switchToMonadView(itemId, updateHash = true, animate = true, _isShuffle = false) {
    _monadPendingId = itemId;
    if (viewMode === 'grid') { _exitGridView(); animate = false; }
    const item = _getTagItemById()[itemId];
    _cancel('monad.relatedReveal', 'monad.staggerReveal', 'monad.staggerRevealFrame', 'monad.openSettle', 'monad.closeAfterCollapse');
    _cancelMapExitCleanup();
    {
        const prevCenterArt = _centerArticle();
        const prevCenterImg = prevCenterArt ? prevCenterArt.querySelector('img') : null;
        if (prevCenterImg) {
            prevCenterImg.style.removeProperty('width');
            prevCenterImg.style.removeProperty('height');
            prevCenterImg.style.removeProperty('transition');
            prevCenterImg.style.removeProperty('--scale');
        }
    }
    if (!item) return;

    _ensureDetailContent(item);

    const _selArt = getOrCreateArticle(item);
    if (_selHoldArticle && _selHoldArticle !== _selArt) {
        _selHoldArticle.classList.remove('select-label-hold', 'select-hover-hold', 'exit-hover-hold');
    }
    _selHoldArticle = _selArt;
    _selArt.classList.add('select-label-hold');
    if (_selArt.matches(':hover')) {
        _selArt.classList.add('select-hover-hold');
    }
    _cancel('monad.selectLabelHold');
    _after('monad.selectLabelHold', function() {
        if (_selHoldArticle) _selHoldArticle.classList.remove('select-label-hold', 'select-hover-hold', 'exit-hover-hold');
        _selHoldArticle = null;
    }, SLOW_MS + 350);

    if (_isShuffle) {
        _savedMapCamera = null;
    } else if (_isPanelView()) {
        _savedMapCamera = null;
    } else if (viewMode !== 'monad') {
        _savedMapCamera = {
            zoom: zoom, panX: panX, panY: panY,
            activeTag: (activeTag || '').trim(),
            searchQuery: (searchQuery || '').trim(),
            viewMode: viewMode,
            subsetFitZoom: _subsetFitZoom
        };
    } else if (_savedMapCamera) {
        _savedMapCamera = null;
    }
    _clearDeferredTagHideState();

    _closeOverlaysForViewChange();

    const previousMode = viewMode;

    if (previousMode === 'list' && animate) {
        const preArticle = getOrCreateArticle(item);
        const preImg = preArticle ? preArticle.querySelector('img') : null;
        const meta = imageMeta[itemId];
        const hasStableMeta = !!(meta && meta.nw && meta.nh);
        const hasDecodedImg = !!(preImg && preImg.complete && preImg.naturalWidth > 0 && preImg.naturalHeight > 0);
        if ((!hasStableMeta || !hasDecodedImg) && !item._monadPreloading) {
            item._monadPreloading = true;
            if (preArticle) preArticle.classList.add('monad-pending');
            Promise.allSettled([
                _preloadTier(itemId, 'l')
            ]).then(() => {
                item._monadPreloading = false;
                if (preArticle) preArticle.classList.remove('monad-pending');
                const imgNow = preArticle ? preArticle.querySelector('img') : null;
                if (imgNow) setImgTier(imgNow, 'l');
                if (_monadPendingId === itemId) {
                    switchToMonadView(itemId, updateHash, animate);
                }
            });
            return;
        }
    }
    if (previousMode === 'list') document.body.classList.remove('list-view');
    const oldSq = getSquareSize();
    const buffer = 0.04;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const oldPositions = {};

    if (animate) {
        if (previousMode === 'map') {
            for (const it of items) {
                const raw = itemRawPos(it, oldSq, buffer);
                const pos = wrapToViewport(raw.x + panX, raw.y + panY, oldSq, vw, vh);
                oldPositions[it.id] = pos;
            }
        } else if (previousMode === 'monad' || previousMode === 'search') {
            for (const it of items) {
                const article = getOrCreateArticle(it);
                if (typeof article._tx === 'number' && typeof article._ty === 'number') {
                    oldPositions[it.id] = { x: article._tx, y: article._ty };
                }
            }
        }
    }

    const previousMonadId = selectedMonadId;

    if (_monadLeaveImg) {
        clearTimeout(_monadLeaveImg._monadLeaveTimer);
        _monadLeaveImg._monadLeaveTimer = null;
        _monadLeaveImg.style.removeProperty('transition');
        _monadLeaveImg.style.removeProperty('transform');
        _monadLeaveImg.style.removeProperty('opacity');
        _monadLeaveImg = null;
    }
    for (let i = 0, len = items.length; i < len; i++) {
        getOrCreateArticle(items[i]).classList.remove('monad-leaving');
    }

    if (animate && previousMode === 'monad' && previousMonadId && previousMonadId !== itemId) {
        for (let i = 0, len = items.length; i < len; i++) {
            const it = items[i];
            if (!it._mc || it.id === itemId || it.id === previousMonadId) continue;
            const was = it._mc[previousMonadId];
            const will = it._mc[itemId];
            if (was && will && !was.isLow && will.isLow) {
                getOrCreateArticle(it).classList.add('monad-leaving');
            }
        }
    }

    if (animate && previousMode === 'monad' && previousMonadId && previousMonadId !== itemId) {
        const _leavingArt = _articleById(previousMonadId);
        if (_leavingArt) {
            _leavingArt.classList.add('monad-leaving');
            _lingerLabelOnLeaving(_leavingArt, MONAD_SWAP_LABEL_HOLD_MS);
        }
        _cancel('monad.leaveClear');
        _after('monad.leaveClear', () => {
            for (let i = 0, len = items.length; i < len; i++) {
                const a = items[i] && items[i]._article;
                if (a) a.classList.remove('monad-leaving');
            }
        }, SLOW_MS + TRANS_TAIL_MS);
    }

    _setViewMode('monad');
    selectedMonadId = itemId;
    _selectedMonadItem = item;

    searchInput.value = '';
    document.body.classList.remove('search-has-query', 'search-open');
    searchBox.classList.remove('open');

    _setMonadCenterFront(false);

    const _enterMorph = animate && previousMode !== 'monad';
    const _revealFrom = (_enterMorph && (previousMode === 'map' || previousMode === 'search'))
        ? _clamp01(_cssZoomNow())
        : MONAD_SWAP_REVEAL_FROM;
    zoom = 1;
    panX = 0;
    panY = 0;
    if (isMobile) {
        _stopPageMomentum();
        _resetAllScrollTops();
    }

    const _precomputedLow = new Set();
    if (animate) {
        for (let i = 0, len = items.length; i < len; i++) {
            const it = items[i];
            if (it.id === selectedMonadId) continue;
            if (it._mc && it._mc[selectedMonadId] && it._mc[selectedMonadId].isLow) {
                _precomputedLow.add(it.id);
            }
        }
    }
    if (animate && Object.keys(oldPositions).length > 0) {
        for (const it of items) {
            const old = oldPositions[it.id];
            if (!old) continue;

            const startX = old.x;
            const startY = old.y;

            const article = getOrCreateArticle(it);

            article.style.transition = 'none';
            _setArticleTranslate(article, startX, startY);
        }
        _reflow();

        for (const it of items) {
            if (_precomputedLow.has(it.id) && it.id !== previousMonadId) continue;
            getOrCreateArticle(it).style.transition = '';
        }
    }

    document.body.classList.add('monad-view');
    document.body.classList.remove('search-view');
    if (isMobile) {
        document.documentElement.classList.add('monad-view-active');
    }

    if (previousMode === 'list' && animate) {
        document.body.classList.add('monad-related-hidden');
        _cancel('monad.relatedReveal');
        const myToken = ++_monadRelatedRevealToken;
        _after('monad.relatedReveal', () => {
            if (_monadRelatedRevealToken !== myToken) return;
            if (viewMode === 'monad' && selectedMonadId === itemId) {
                document.body.classList.remove('monad-related-hidden');
            }
        }, 600);
    } else {
        document.body.classList.remove('monad-related-hidden');
    }

    const newCenterArticle = getOrCreateArticle(item);
    const newCenterImg = newCenterArticle.querySelector('img');
    {
        const _newTextEl = newCenterArticle.querySelector('.detail-fields .text');
        if (_newTextEl) {
            _newTextEl.classList.remove('text-fits-all');
            _newTextEl.style.removeProperty('transition');
            _newTextEl.style.removeProperty('max-height');
            _newTextEl.style.removeProperty('--text-fit-max');
            _newTextEl.style.removeProperty('--text-fit-slope');
            if (_newTextEl._expandEndHandler) {
                _newTextEl.removeEventListener('transitionend', _newTextEl._expandEndHandler);
                _newTextEl._expandEndHandler = null;
            }
            if (_newTextEl._collapseEndHandler) {
                _newTextEl.removeEventListener('transitionend', _newTextEl._collapseEndHandler);
                _newTextEl._collapseEndHandler = null;
            }
            if (_newTextEl._collapseFailsafeTimer) {
                clearTimeout(_newTextEl._collapseFailsafeTimer);
                _newTextEl._collapseFailsafeTimer = null;
            }
            _newTextEl._savedScrollY = null;
        }
    }
    let oldCenterImg = null;
    let newImgSnap = null, oldImgSnap = null;
    let oldBorderWidthSnap = null, oldBorderColorSnap = null;
    if (animate) {
        if (previousMode !== 'map' && previousMode !== 'list'
            && newCenterImg && newCenterImg.complete && newCenterImg.naturalWidth > 0 && newCenterImg.naturalHeight > 0) {
            newImgSnap = getComputedStyle(newCenterImg).transform;
        }
        if (previousMode === 'monad' && previousMonadId) {
            const oldCenterArticle = getOrCreateArticle(items.find(i => i.id === previousMonadId));
            oldCenterImg = oldCenterArticle ? oldCenterArticle.querySelector('img') : null;
            if (oldCenterImg) {
                const oldCenterStyle = getComputedStyle(oldCenterImg);
                oldImgSnap = oldCenterStyle.transform;
                oldBorderWidthSnap = oldCenterStyle.borderWidth;
                oldBorderColorSnap = oldCenterStyle.borderColor;
            }
        }
    }

    document.body.classList.remove('notransition');
    _cancel('render.notransitionClass');
    isInteracting = false;

    if (animate) triggerAnimation();
    setupMonadClasses();

    try {
        const fromId = (previousMonadId && previousMonadId !== itemId) ? previousMonadId : null;
        if (animate && !isMobile) {
            _monadSwapTiersWhenSettled(fromId, itemId);
        } else {
            _monadReleaseTierHold();
            if (fromId) {
                const oldA = _articleById(fromId);
                const oldImg = oldA ? oldA.querySelector('img') : null;
                if (oldImg) setImgTier(oldImg, 's');
            }
            const centerA = _articleById(itemId);
            const centerImg = centerA ? centerA.querySelector('img') : null;
            if (centerImg) setImgTier(centerImg, 'l');
        }
    } catch (err) {  }

    purgeHighResImages();

    _cancel('zoom.transition');
    if (_zoomAnimating) {
        document.documentElement.style.transition = '';
        _zoomAnimating = false;
        _zoomAnimatingTarget = null;
    }

    if (animate) _lockHoverForMorph();

    const _swapReveal = animate && previousMode === 'monad' && !isMobile;
    const _armZoomEase = (_enterMorph || _swapReveal) && !isMobile;
    {
        const _centerA = _articleById(itemId);
        if (_centerA) {
            void _centerA.offsetHeight;
            _measureMonadTextGeometry(_centerA);
        }
    }

    if (_armZoomEase) {
        {
            const _from = _revealFrom;
            const _de = document.documentElement;
            _de.style.transition = 'none';
            _de.style.setProperty('--zoom', _from);
            void _de.offsetHeight;
            _lastCSSZoom = _from;
            _prevZoomVal = _from;
        }
        document.documentElement.style.transition =
            `--zoom ${MONAD_TEXT_REVEAL_MS}ms ease-in-out ${MONAD_TEXT_REVEAL_DELAY_MS}ms`;
        document.body.classList.add('monad-direct-enter');
        setTimeout(() => document.body.classList.remove('monad-direct-enter'), MONAD_TEXT_REVEAL_DELAY_MS + MONAD_TEXT_REVEAL_MS + 100);
    }

    if (updateHash) {
        const _newHash = _viewAddress('map', { i: itemId });
        if (window.location.hash !== _newHash) {
            if (typeof _walkRunning === 'function' && _walkRunning()) history.replaceState(null, '', _newHash);
            else _pushAddress(_newHash);
        }
    }

    update();

    if (_armZoomEase) {
        _zoomAnimating = true;
        _zoomAnimatingTarget = 1;
        _after('zoom.transition', () => {
            document.documentElement.style.transition = '';
            _zoomAnimating = false;
            _zoomAnimatingTarget = null;
            update();
        }, MONAD_TEXT_REVEAL_DELAY_MS + MONAD_TEXT_REVEAL_MS + 30);
    }

    if (_enterMorph) {
        requestAnimationFrame(() => requestAnimationFrame(() =>
            _monadReconcileLayout(itemId)));
    }

    if (!isMobile) _netRequestDraw(SLOW_MS + 120);

    if (animate && previousMode !== 'map' && previousMode !== 'list' && newImgSnap) {
        if (newCenterImg) {
            newCenterImg.style.transition = 'none';
            newCenterImg.style.transform = newImgSnap;
        }
        if (oldCenterImg && oldImgSnap) {
            oldCenterImg.style.transition = 'none';
            oldCenterImg.style.transform = oldImgSnap;
            if (oldBorderWidthSnap) oldCenterImg.style.borderWidth = oldBorderWidthSnap;
            if (oldBorderColorSnap) oldCenterImg.style.borderColor = oldBorderColorSnap;
        }
        _reflow();
        if (newCenterImg) {
            newCenterImg.style.transition = '';
            newCenterImg.style.transform = '';
        }
        if (oldCenterImg) {
            oldCenterImg.style.transition = '';
            oldCenterImg.style.transform = '';
            clearTimeout(oldCenterImg._borderReleaseTimer);
            oldCenterImg._borderReleaseTimer = setTimeout(() => {
                oldCenterImg.style.removeProperty('border-width');
                oldCenterImg.style.removeProperty('border-color');
            }, SLOW_MS + 30);
        }
    }

    if (animate && !isMobile && previousMonadId && previousMonadId !== itemId && oldImgSnap && oldImgSnap !== 'none') {
        const _leaveArt = _articleById(previousMonadId);
        const _leaveImg = _leaveArt ? _leaveArt.querySelector('img') : null;
        if (_leaveArt && _leaveImg &&
            (_leaveArt.classList.contains('monad-low') || _leaveArt.classList.contains('monad-zero'))) {
            _leaveImg.style.setProperty('transition', 'none', 'important');
            _leaveImg.style.setProperty('transform', oldImgSnap, 'important');
            _leaveImg.style.setProperty('opacity', '1', 'important');
            void _leaveImg.offsetHeight;
            _leaveImg.style.setProperty('transition', 'transform var(--slowTrans) var(--uiEase)', 'important');
            _leaveImg.style.setProperty('transform', oldImgSnap + ' scale(0.4)', 'important');
            _monadLeaveImg = _leaveImg;
            clearTimeout(_leaveImg._monadLeaveTimer);
            _leaveImg._monadLeaveTimer = setTimeout(function () {
                _leaveImg._monadLeaveTimer = null;
                _leaveImg.style.removeProperty('transition');
                _leaveImg.style.removeProperty('transform');
                _leaveImg.style.removeProperty('opacity');
                if (_monadLeaveImg === _leaveImg) _monadLeaveImg = null;
            }, SLOW_MS + 50);
        }
    }

    _updateDocTitle();

    if (isMobile) {
        setTimeout(() => {
            window.scrollTo(0, 0);
            document.body.scrollTop = 0;
            document.documentElement.scrollTop = 0;
        }, 50);
    }

    _cancel('monad.textMask');
    _after('monad.textMask', () => {
        if (viewMode === 'monad') _syncMonadTextMask();
    }, MONAD_TEXT_REVEAL_DELAY_MS + MONAD_TEXT_REVEAL_MS + 80);

    tagVis.setSelectionOnly();

    _scheduleTagCloudUpdate(true);

    if (animate) {
        if (isMobile) _earlyMobileItemDetailScrollSpace();
        setTimeout(() => {
            if (viewMode === 'monad' && selectedMonadId === itemId) {
                _scheduleTagCloudUpdate(true);
                if (isMobile) requestAnimationFrame(() => updateMobileItemDetailScrollSpace());
            }
        }, SLOW_MS + 50);
    } else {
        _scheduleTagCloudUpdate(true);
        if (isMobile) requestAnimationFrame(() => updateMobileItemDetailScrollSpace());
    }

}

function _hiddenOnMap() {
    if (_isPanelView()) return null;
    const ids = new Set();
    for (const it of items) {
        const a = it._article;
        if (a && (_isSuppressedHidden(a) || (a._tagRevealTransTimer && +getComputedStyle(a).opacity < 0.5))) ids.add(it.id);
    }
    return ids;
}

const SEARCH_REVEAL_WAIT_MS = 500;

function _scatterIntoSearch(hidden) {
    if (!hidden || viewMode !== 'search' || !_revealsScatter()) return;
    const coming = [];
    for (const it of items) {
        const a = it._article;
        if (!a) continue;
        const comes = (searchScores[it.id] || 0) > 0 && hidden.has(it.id);
        a.classList.toggle('monad-stagger-hide', comes);
        if (comes) { _endTagReveal(a); coming.push(it); }
    }
    _cancel('search.reveal');
    if (!coming.length) return;
    _after('search.reveal', () => {
        if (viewMode !== 'search') return;
        triggerAnimation();
        document.body.classList.add('stagger-reveal');
        _revealScattered(coming, 'monad-stagger-hide');
        _scheduleMapLabelDeclutter();
    }, SEARCH_REVEAL_WAIT_MS);
}

function switchToSearchView(query, updateHash = true, restoreCamera = null, hidden = _hiddenOnMap()) {
    if (!_revealsScatter()) hidden = null;
    if (viewMode === 'grid') _exitGridView();
    const previousMode = viewMode;
    const vh = window.innerHeight;
    if (previousMode === 'list' || previousMode === 'grid') _stubLastBelow = null;

    const oldPositions = {};
    if (previousMode === 'map') {
        const sq = getSquareSize();
        const buffer = 0.04;
        const centerX = __mainCenterX();
        for (const it of items) {
            const raw = itemRawPos(it, sq, buffer);
            const x = raw.x + panX + centerX - sq / 2;
            const y = raw.y + panY + (vh - sq) / 2;
            oldPositions[it.id] = { x, y };
        }
    } else if (previousMode === 'search' || previousMode === 'monad') {
        for (const it of items) {
            const article = getOrCreateArticle(it);
            if (typeof article._tx === 'number' && typeof article._ty === 'number') {
                oldPositions[it.id] = { x: article._tx, y: article._ty };
            }
        }
    }

    _setViewMode('search');
    _mobileMapDropFiles();
    selectedMonadId = null;
    _selectedMonadItem = null;
    searchQuery = query;
    searchScores = query.length >= 2 ? computeSearchScores(query) : {};

    if (previousMode !== 'search') _searchBreathingKey = '';

    if (restoreCamera) {
        zoom = restoreCamera.zoom || 0;
        panX = restoreCamera.panX || 0;
        panY = restoreCamera.panY || 0;
        _subsetFitZoom = restoreCamera.subsetFitZoom || 0;
    } else {
        zoom = 0;
        panX = 0;
        panY = 0;
    }
    _suppressSearchFitOnce = !!restoreCamera;

    document.body.classList.remove('monad-view', 'monad-zoomed-in', 'monad-detail-visible');
    document.body.classList.add('search-view');
    document.documentElement.classList.remove('monad-view-active', 'monad-zoomed-in');

    for (const it of items) {
        const article = getOrCreateArticle(it);
        article.className = article.className
            .replace(/\b(monad-center|monad-show-label|monad-native-size|monad-zero|monad-low|monad-ghost|monad-linked|monad-stagger-hide|monad-text-geom-ready|tag-filtered-out|map-offscreen|labels-culled)\b/g, '')
            .replace(/  +/g, ' ').trim()
            + (hidden && hidden.has(it.id) ? ' monad-stagger-hide' : '');
        it._mapOffscreen = false;
        it._labelsCulled = false;
        article.style.removeProperty('--attraction');
        const img = article.querySelector('img');
        if (img) {
            img.style.removeProperty('--scale');
            img.style.removeProperty('width');
            img.style.removeProperty('height');
            img.style.removeProperty('transition');
        }
    }

    if ((previousMode === 'map' || previousMode === 'monad') && Object.keys(oldPositions).length > 0) {
        _replayFromOldPositions(oldPositions);

        triggerAnimation();
        update();
        purgeHighResImages();
    } else {
        _settleReveals((it) => !(searchScores[it.id] > 0), MID_MS + 100);
        triggerAnimation();
        update();
        purgeHighResImages();
    }
    _scatterIntoSearch(hidden);

    if (query.length >= 2) {
        _updateDocTitle();
        if (updateHash) {
            history.replaceState(null, '', '#q:' + encodeURIComponent(query));
        }
    } else {
        _updateDocTitle();
    }

    _scheduleTagCloudUpdate(true);
}

let zoom = 0;
let panX = 0;
let panY = 0;

let _monadRelatedRevealToken = 0;

let _pendingMonadSwitchToken = 0;
const _IMG_READY_MAX_WAIT_MS = 120;
function _whenImgReady(img) {
    if (!img) return Promise.resolve();
    const done = () => {
        if (img.decode) {
            try { return img.decode().catch(() => {}); } catch (e) {  }
        }
        return Promise.resolve();
    };
    const ready = (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0)
        ? done()
        : new Promise((resolve) => {
            const onDone = () => {
                img.removeEventListener('load', onDone);
                img.removeEventListener('error', onDone);
                Promise.resolve(done()).then(resolve);
            };
            img.addEventListener('load', onDone, { once: true });
            img.addEventListener('error', onDone, { once: true });

            if (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) onDone();
        });

    return Promise.race([
        ready,
        new Promise((resolve) => setTimeout(resolve, _IMG_READY_MAX_WAIT_MS))
    ]);
}

let _subsetFitZoom = 0;
function getMinZoom() {
    if ((activeTag || (searchQuery || '').trim()) && _subsetFitZoom > 0) {
        return _subsetFitZoom;
    }
    return 0;
}

let _MAP_ZOOM_INPUT_ADJ;
_onModeChange(() => { _MAP_ZOOM_INPUT_ADJ = 18 / _MAP_ZOOM_RANGE; });

const _ZOOM_GAIN_K = {
    wheel:    10,
    keyboard: 6,
    pinch:    0,
};
_onModeChange(() => { _ZOOM_GAIN_K.pinch = _MAP_ZOOM_RANGE * 0.64; });
function _zoomStepGain(path) {
    return 1 + _ZOOM_GAIN_K[path] * _clamp01(zoom);
}

function _mobileMapDropFiles() {
    if (!isMobile) return;
    for (let i = 0, len = items.length; i < len; i++) {
        const article = items[i]._article;
        const img = article && article.firstElementChild;
        if (img && img.tagName === 'IMG' && img.dataset.tier === 'l') setImgTier(img, 's');
    }
}

function getSquareSize() {
    return getBaseSquareSize() * _zoomGrowth(zoom);
}

let _subsetStretch = 1;
function _zoomGrowth(z) {
    const g = 1 + z * _MAP_ZOOM_RANGE;
    if (_subsetStretch <= 1) return g;
    const zF = getMinZoom();
    if (zF <= 0 || zF >= 0.99) return g;
    return g * (1 + (_subsetStretch - 1) * _clamp01((z - zF) / (1 - zF)));
}

const _SUBSET_STRETCH_MAX = 2.2;
const _SUBSET_STRETCH_OVERLAP = 0.15;
function _subsetMaxZoomStretch(visible, isVisible) {
    const n = visible.length;
    if (n < 2 || n > 150) return 1;
    const o = _fitVisualOverhangs(1, isVisible);
    const chPx = o.titleHalfW * 2 / MAP_TITLE_MAX_CH;
    if (!(chPx > 0)) return 1;
    const sq1 = getBaseSquareSize() * (1 + _MAP_ZOOM_RANGE) * (1 - 2 * 0.04);
    const xs = new Float32Array(n), ys = new Float32Array(n), hw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const it = items[visible[i]];
        const ch = Math.max(12, Math.min(MAP_TITLE_MAX_CH,
            Math.max((it.title || '').length, (it.subtitle || '').length * 0.75)));
        xs[i] = it._dx * sq1;
        ys[i] = it._dy * sq1;
        hw[i] = ch * chPx / 2;
    }
    const h = o.imgH + o.labelH;
    const hit = new Uint8Array(n);
    for (let st = 1; st < _SUBSET_STRETCH_MAX - 0.05; st += 0.1) {
        hit.fill(0);
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                if (Math.abs(xs[i] - xs[j]) * st < hw[i] + hw[j] && Math.abs(ys[i] - ys[j]) * st < h) {
                    hit[i] = 1; hit[j] = 1;
                }
            }
        }
        let c = 0;
        for (let i = 0; i < n; i++) c += hit[i];
        if (c <= n * _SUBSET_STRETCH_OVERLAP) return st;
    }
    return _SUBSET_STRETCH_MAX;
}

function getBaseSquareSize() {
    const vw = __mainVW();
    const vh = window.innerHeight;
    const padLR = vw * 0.04;
    const hInset = padLR * 2 + __mapTagOcclusionPx();
    return Math.min(vw - hInset, vh);
}

function clampPan() {
    if (viewMode !== 'map' && viewMode !== 'search') return;
    const sq = getSquareSize();
    const buffer = 0.04;
    const bScale = 1 - 2 * buffer;
    const vw = __mainVW();
    const vh = window.innerHeight;
    const cx = __mainCenterX();
    const tagOcc = __mapTagOcclusionPx();

    let minDx = Infinity, maxDx = -Infinity, minDy = Infinity, maxDy = -Infinity;
    let any = false;
    for (let i = 0, len = items.length; i < len; i++) {
        const dx = items[i]._dx;
        const dy = items[i]._dy;
        if (dx == null || dy == null) continue;
        if (dx < minDx) minDx = dx;
        if (dx > maxDx) maxDx = dx;
        if (dy < minDy) minDy = dy;
        if (dy > maxDy) maxDy = dy;
        any = true;
    }
    if (!any) {
        const m = sq * 0.5;
        panX = Math.max(-m, Math.min(m, panX));
        panY = Math.max(-m, Math.min(m, panY));
        return;
    }

    const contentLeft0 = (buffer + minDx * bScale) * sq + cx - sq / 2;
    const contentRight0 = (buffer + maxDx * bScale) * sq + cx - sq / 2;
    const contentTop0 = (buffer + minDy * bScale) * sq + (vh - sq) / 2;
    const contentBottom0 = (buffer + maxDy * bScale) * sq + (vh - sq) / 2;

    const keepVisiblePx = 80;
    const visibleLeft = Math.min(tagOcc, Math.max(0, vw - 1));
    const visibleRight = vw;
    const visibleTop = 0;
    const visibleBottom = vh;

    const panXMin = visibleLeft + keepVisiblePx - contentRight0;
    const panXMax = visibleRight - keepVisiblePx - contentLeft0;
    const panYMin = visibleTop + keepVisiblePx - contentBottom0;
    const panYMax = visibleBottom - keepVisiblePx - contentTop0;

    if (panXMin <= panXMax) {
        panX = Math.max(panXMin, Math.min(panXMax, panX));
    } else {
        panX = (panXMin + panXMax) / 2;
    }
    if (panYMin <= panYMax) {
        panY = Math.max(panYMin, Math.min(panYMax, panY));
    } else {
        panY = (panYMin + panYMax) / 2;
    }
}

function itemRawPos(item, sq, buffer) {
    return {
        x: (buffer + item._dx * (1 - 2 * buffer)) * sq,
        y: (buffer + item._dy * (1 - 2 * buffer)) * sq
    };
}

function wrapToViewport(x, y, sq, vw, vh) {
    return { x: x + __mainCenterX() - sq / 2, y: y + (vh - sq) / 2 };
}

function resetView(animate) {
    if (viewMode === 'monad' || viewMode === 'search') {
        switchToMapView();
        return;
    }
    if (animate) triggerAnimation();
    zoom = getMinZoom();
    panX = 0;
    panY = 0;
    update();
    _scheduleTagCloudUpdate(true);
    if (animate) {
        tagVis.updateAfterTransition();
    }
}

let _monadGeomAfterZoom = null;
function _flushDeferredMonadGeom() {
    const id = _monadGeomAfterZoom;
    if (!id) return;
    _monadGeomAfterZoom = null;
    if (viewMode !== 'monad' || selectedMonadId !== id) return;
    const a = _articleById(id);
    if (!a) return;
    _measureMonadTextGeometry(a);
    update();
}

function _cssZoomNow() {
    const cv = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--zoom'));
    return Number.isFinite(cv) ? cv : zoom;
}

function _cancelZoomAnimation() {
    if (!_zoomAnimating) return;
    const de = document.documentElement;
    const visual = _cssZoomNow();
    de.style.transition = 'none';
    de.style.setProperty('--zoom', visual);
    void de.offsetHeight;
    de.style.transition = '';
    _zoomAnimClassesOff();
    _zoomAnimating = false;
    _zoomAnimatingTarget = null;
    _cancel('zoom.transition');
    _stopZoomSync();
    zoom = visual;
    _lastCSSZoom = visual;
    _prevZoomVal = visual;
    _flushDeferredMonadGeom();
}

function _applyZoomDelta(delta, centerX, centerY) {
    _cancel('zoom.animation');
    _cancelZoomAnimation();

    const minZoom = (viewMode === 'monad') ? 0 : getMinZoom();
    const oldZoom = zoom;
    zoom = Math.max(minZoom, Math.min(1, zoom + delta));

    if (viewMode === 'map' || viewMode === 'search') {
        const vw = __mainVW();
        const vh = window.innerHeight;
        const size = getBaseSquareSize();
        const oldSq = size * _zoomGrowth(oldZoom);
        const newSq = size * _zoomGrowth(zoom);
        const cx = __mainCenterX();

        const _ax = Math.max(0, Math.min(vw, centerX));
        const contentX = _ax - cx + oldSq / 2 - panX;
        const contentY = centerY - (vh - oldSq) / 2 - panY;

        const ratio = newSq / oldSq;
        panX = _ax - cx + newSq / 2 - contentX * ratio;
        panY = centerY - (vh - newSq) / 2 - contentY * ratio;
        clampPan();
    }
}

function updateZoom(delta, centerX, centerY) {
    _applyZoomDelta(delta, centerX, centerY);
    update();
}

function updateZoomCoalesced(delta, centerX, centerY) {
    _applyZoomDelta(delta, centerX, centerY);
    _scheduleUpdate();
}

let _zoomAnimating = false;
let _zoomAnimatingTarget = null;
let _lastCSSZoom = -1;
let _ZOOM_CSS_STEP;
_onModeChange(() => { _ZOOM_CSS_STEP = isMobile ? 0.02 : (isAppleWebKit ? 0.015 : 0.01); });

let _savedMapCamera = null;
let _tagClickFitIntent = false;

function _takeSavedCamera() {
    const c = _savedMapCamera || {};
    _savedMapCamera = null;
    return {
        zoom: c.zoom || 0,
        panX: c.panX || 0,
        panY: c.panY || 0,
        subsetFitZoom: c.subsetFitZoom || 0
    };
}

function _stopZoomSync() {
    _cancel('zoom.syncFrame');
}
function _startZoomSync() {
    _stopZoomSync();
    const step = () => {
        if (!_zoomAnimating) { _stopZoomSync(); return; }

        const cssZ = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--zoom'));
        if (Number.isFinite(cssZ)) zoom = cssZ;
        if (viewMode === 'monad') {
            updateMonadView();
            if (!isMobile) _netDrawNow();
        }

        _syncMonadDetailVisible();
        const zoomedIn = _isMonadZoomedIn();
        const _wasZoomedIn = document.body.classList.contains('monad-zoomed-in');
        if (zoomedIn !== _wasZoomedIn) {
            if (!zoomedIn && _wasZoomedIn && !_isPanelView()) {
                _resetAllScrollTops();
            }
            document.body.classList.toggle('monad-zoomed-in', zoomedIn);
            document.documentElement.classList.toggle('monad-zoomed-in', zoomedIn);
                _syncMonadHash();
        }

        updateMonadCenterTiering();
        purgeHighResImages();

        _onFrame('zoom.syncFrame', step);
    };
    _onFrame('zoom.syncFrame', step);
}

function _zoomAnimClassesOff() {
    if (document.body.classList.contains('zoom-img-own')) document.documentElement.style.removeProperty('--item-scale-border');
    document.body.classList.remove('zoom-animating', 'zoom-img-own');
}

function animateZoomTo(target, anchorX, anchorY, easeOverride) {
    const _azMinZoom = (viewMode === 'monad') ? 0 : getMinZoom();
    target = Math.max(_azMinZoom, Math.min(1, target));
    _cancel('zoom.animation', 'monad.scrollAnim', 'monad.scroll', 'zoom.transition');
    _stopZoomSync();

    const duration = SLOW_MS;
    const ease = easeOverride || UI_EASE;

    let visualZoom = zoom;
    if (_zoomAnimating) {
        const cv = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--zoom'));
        if (Number.isFinite(cv)) visualZoom = cv;
        document.documentElement.style.transition = 'none';
        document.documentElement.style.setProperty('--zoom', visualZoom);
        _lastCSSZoom = visualZoom;
        void document.documentElement.offsetHeight;
    }

    if (viewMode === 'map') {
        for (let i = 0, len = items.length; i < len; i++) {
            const img = items[i]._article && items[i]._article.firstElementChild;
            if (img && img.tagName === 'IMG' && img.style.getPropertyValue('--scale')) {
                img.style.removeProperty('--scale');
            }
        }
    }

    let targetPanX = panX;
    let targetPanY = panY;
    if ((viewMode === 'map' || viewMode === 'search') && anchorX !== undefined) {
        const vw = __mainVW();
        const vh = window.innerHeight;
        const size = getBaseSquareSize();
        const oldSq = size * _zoomGrowth(visualZoom);
        const newSq = size * _zoomGrowth(target);
        const cx = __mainCenterX();
        const _ax = Math.max(0, Math.min(vw, anchorX));
        const contentX = _ax - cx + oldSq / 2 - panX;
        const contentY = anchorY - (vh - oldSq) / 2 - panY;
        const ratio = newSq / oldSq;
        targetPanX = anchorX - cx + newSq / 2 - contentX * ratio;
        targetPanY = anchorY - (vh - newSq) / 2 - contentY * ratio;
    }

    _suppressHoverForTransition();
    _markOwnImages();

    document.body.classList.remove('notransition');
    isInteracting = false;
    _cancel('render.notransitionClass');

    if (_still()) {
        document.documentElement.style.transition = '';
    } else {
        const _wkZoomOut = isAppleWebKit && (viewMode === 'map' || viewMode === 'search') && target < visualZoom;
        document.documentElement.style.transition = _wkZoomOut
            ? `--zoom ${duration}ms ${ease}, --subset-label-boost ${duration}ms ${ease}`
            : `--zoom ${duration}ms ${ease}, --item-scale ${duration}ms ${ease}, --subset-label-boost ${duration}ms ${ease}`;
        const _imgOwn = _wkZoomOut && isMobile;
        if (document.body.classList.contains('zoom-img-own')) document.documentElement.style.removeProperty('--item-scale-border');
        document.body.classList.toggle('zoom-img-own', _imgOwn);
        if (_imgOwn && _lastItemScaleStr) {
            _cancel('render.borderLag');
            document.documentElement.style.setProperty('--item-scale-border', _lastItemScaleStr);
        }
    }
    document.body.classList.add('zoom-animating');
    _zoomAnimating = true;
    _zoomAnimatingTarget = target;
    if (isMobile && viewMode === 'monad' && target >= 0.99) _earlyMobileItemDetailScrollSpace();

    if (viewMode === 'monad' && selectedMonadId) {
        const ca = _articleById(selectedMonadId);
        if (ca) {
            const img = ca.querySelector('img');
            if (img) img.style.removeProperty('--scale');
        }
    }

    zoom = target;
    panX = targetPanX;
    panY = targetPanY;
    clampPan();

    document.documentElement.style.setProperty('--zoom', target);
    _lastCSSZoom = target;
    _prevZoomVal = target;

    if (viewMode === 'monad') {
        const cssZ0 = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--zoom'));
        if (Number.isFinite(cssZ0)) zoom = cssZ0;
    }

    _updateActiveView();

    if (viewMode === 'monad') _startZoomSync();

    const labelsHidden = (viewMode === 'map' || viewMode === 'search') && !_mapLabelsRevealed();
    if (labelsHidden !== _prevLabelsHidden) {
        document.body.classList.toggle('labels-hidden', labelsHidden);
        _prevLabelsHidden = labelsHidden;
    }

    _after('zoom.transition', () => {
        document.documentElement.style.transition = '';
        _zoomAnimClassesOff();
        _zoomAnimating = false;
        _zoomAnimatingTarget = null;
        _stopZoomSync();

        zoom = target;
        _updateActiveView();

        const _finalDetailVisible = viewMode === 'monad' && zoom >= 0.3;
        document.body.classList.toggle('monad-detail-visible', _finalDetailVisible);
        const _finalZoomedIn = _isMonadZoomedIn();
        document.body.classList.toggle('monad-zoomed-in', _finalZoomedIn);
        document.documentElement.classList.toggle('monad-zoomed-in', _finalZoomedIn);
        _syncMonadHash();

        if (_finalZoomedIn && selectedMonadId) _syncMonadNativeSize();
        _flushDeferredMonadGeom();
        _scheduleTagCloudUpdate(true);
        _netRequestDraw(0);
        if (isMobile) requestAnimationFrame(() => updateMobileItemDetailScrollSpace());
    }, duration + 50);
}

window.addEventListener('wheel', (e) => {
    const _monadDesktop = (viewMode === 'monad' && !isMobile);
    if (!_monadDesktop) _netMarkInteraction(260);
    _blurSearchIfFocused();
    if (_isPanelView()) return;
    if (viewMode === 'monad' && !isMobile && e.target && e.target.closest
        && e.target.closest('article.monad-center .detail-fields .text')) return;
    e.preventDefault();
    if (lightboxOpen) return;
    const multiplier = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
    const rawDelta = e.deltaY * multiplier;

    if (_monadDesktop) {
        _netRequestDraw(180);
        return;
    }

    const step = rawDelta * _zoomStepGain('wheel') * 0.00025 * _MAP_ZOOM_INPUT_ADJ;
    updateZoomCoalesced(-step, e.clientX, e.clientY);
}, { passive: false });

let lastPinchDist = 0;
let touchMoved = false;
let wasPinching = false;

let _touchOffMap = false;
window.addEventListener('touchstart', (e) => {
    _netMarkInteraction(260);
    if (!e.target.closest('#search-box, #search-cancel-btn')) _blurSearchIfFocused();
    if (lightboxOpen) return;
    if (_isPanelView()) return;
    document.body.classList.add('notransition');
    touchMoved = false;
    _touchOffMap = !!(e.target.closest && e.target.closest('#tag-sidebar, #mode-btn, #search-box, .ui-btn'));
    if (_touchOffMap) { isDragging = false; return; }
    if (e.touches.length === 1) {
        isDragging = true;
        wasPinching = false;
        dragStartX = e.touches[0].clientX;
        dragStartY = e.touches[0].clientY;
        dragStartPanX = panX;
        dragStartPanY = panY;
    }
    else if (e.touches.length === 2) {
        isDragging = false;
        wasPinching = true;
        lastPinchDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
        );
    }
}, { passive: true });

window.addEventListener('touchmove', (e) => {
    _netMarkInteraction(260);
    if (lightboxOpen) return;
    if (_isPanelView()) return;
    if (_touchOffMap) { touchMoved = true; return; }
    if ((viewMode === 'map' || viewMode === 'search') && !document.body.classList.contains('map-moving')
        && (e.touches.length > 1 || Math.hypot(e.touches[0].clientX - dragStartX, e.touches[0].clientY - dragStartY) > 8)) {
        document.body.classList.add('map-moving');
    }
    document.body.classList.toggle('map-pinching', e.touches.length > 1);
    _cancel('ui.mapMoving');
    touchMoved = true;
    if (e.touches.length === 1 && isDragging && (viewMode === 'map' || viewMode === 'search')) {
        if (e.cancelable && !(e.target.closest && e.target.closest('#info-overlay, #search-box, #tag-sidebar, #trail-view, #welcome, input, textarea'))) e.preventDefault();
        panX = dragStartPanX + (e.touches[0].clientX - dragStartX);
        panY = dragStartPanY + (e.touches[0].clientY - dragStartY);
        clampPan();
        _scheduleUpdate();
    }
    else if (e.touches.length === 2) {
        e.preventDefault();
        wasPinching = true;
        const dist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
        );
        const center = {
            x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
            y: (e.touches[0].clientY + e.touches[1].clientY) / 2
        };
        if (lastPinchDist > 0 && viewMode !== 'monad') {
            const _pinchRate = _zoomStepGain('pinch') * 0.001 * _MAP_ZOOM_INPUT_ADJ;
            updateZoomCoalesced((dist - lastPinchDist) * _pinchRate, center.x, center.y);
        }
        lastPinchDist = dist;
    }
}, { passive: false });

function _endMapMoving() {
    _cancel('ui.mapMoving');
    _after('ui.mapMoving', function(){ document.body.classList.remove('map-moving', 'map-pinching'); }, 250);
}
window.addEventListener('touchcancel', _endMapMoving, { passive: true });
window.addEventListener('touchend', () => {
    _netMarkInteraction(240);
    lastPinchDist = 0;
    isDragging = false;
    _endMapMoving();
    _cancel('render.notransitionClass');
    _after('render.notransitionClass', function(){
        isInteracting = false;
        document.body.classList.remove('notransition');
    }, 100);
}, { passive: true });

let isDragging = false;
let dragStartX = 0;
let dragStartY = 0;
let dragStartPanX = 0;
let dragStartPanY = 0;

window.addEventListener('mousedown', (e) => {
    _netMarkInteraction(260);
    if (lightboxOpen) return;
    if (_isPanelView()) return;
    if (!e.target.closest('#search-box')) _blurSearchIfFocused();
    if (viewMode === 'monad' && e.target.closest('.detail-fields .text, .detail-fields .source, .detail-fields .authors')) return;
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragStartPanX = panX;
    dragStartPanY = panY;
    e.preventDefault();
});

window.addEventListener('mousemove', (e) => {
    if (isDragging) _netMarkInteraction(260);
    if (isDragging && (viewMode === 'map' || viewMode === 'search')) {
        if (!document.body.classList.contains('dragging')) {
            const moveDistance = Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY);
            if (moveDistance > 3) document.body.classList.add('dragging');
        }
        panX = dragStartPanX + (e.clientX - dragStartX);
        panY = dragStartPanY + (e.clientY - dragStartY);
        clampPan();
        _scheduleUpdate();
    }
});

window.addEventListener('mouseup', () => {
    _netMarkInteraction(240);
    isDragging = false;
    document.body.classList.remove('dragging');
});

document.querySelector('main').addEventListener('click', (e) => {
    if (touchMoved || wasPinching) {
        touchMoved = false;
        wasPinching = false;
        return;
    }

    const moveDistance = Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY);
    if (moveDistance > 5) return;

    if (e.target.closest('a')) return;

    if (lightboxOpen) {
        closeLightbox();
        return;
    }

    const article = e.target.closest('article');
    if (article) {
        const clickedImg = e.target.closest('img');
        const clickedTitle = e.target.closest('h2');
        const clickedSubtitle = e.target.closest('h3');
        const clickedDetailMeta = e.target.closest('.detail-fields .authors, .detail-fields .source');
        if (clickedDetailMeta && viewMode === 'monad') return;
        if (!clickedImg && !clickedTitle && !clickedSubtitle && !clickedDetailMeta) return;

        const itemId = article.id.replace('i_', '');

        const _enterMonad = () => {
            if (article.classList.contains('monad-ghost')) {
                _clearTagFilterState();
                if (typeof _setTagCloudActiveOnly === 'function') _setTagCloudActiveOnly();
                document.body.classList.remove('ghost-hovering');
            }
            if (isMobile && typeof _itemBridge === 'function' && _itemBridge(itemId, () => switchToMonadView(itemId, true, false), true)) return;
            switchToMonadView(itemId);
        };

        if (viewMode === 'monad' && itemId === selectedMonadId) {
            if (e.target.closest('.title-link')) return;
            if (clickedImg) openLightbox(article);
            else if (clickedTitle || clickedSubtitle) _monadCloseSelection();
            return;
        }

        if (isMobile) {
            const imgEl = article.querySelector('img');
            if (imgEl) {
                _pendingMonadSwitchToken++;
                const tok = _pendingMonadSwitchToken;
                article.classList.add('monad-pending');
                _whenImgReady(imgEl).then(() => {
                    if (tok !== _pendingMonadSwitchToken) return;
                    if (!article.isConnected) return;
                    article.classList.remove('monad-pending');
                    _enterMonad();
                });
                return;
            }
        }

        _enterMonad();
    } else if (e.target === e.currentTarget) {
        if (_viewTransitionActive()) return;
        if (viewMode === 'monad') {
            _netMarkInteraction(260);
            _monadCloseSelection();
        } else {
            _mapBackgroundReset();
        }
    }
});

document.addEventListener('click', (e) => {
    if (viewMode !== 'monad') return;
    if (e.target.closest('.detail-fields .tags a')) {
        _tagClickFitIntent = true;
    }
}, true);

let _tagSidebarDownX = 0, _tagSidebarDownY = 0, _tagSidebarDownT = 0;

function _detailPanelPrefix() {
    const a = _parseAddress();
    return a.i ? a.view : null;
}

function _detailReturnHash() {
    const a = _parseAddress();
    if (!a.i) return null;
    return _formatAddress({ view: a.view, t: a.t, q: a.q }) || (window.location.pathname + window.location.search);
}

function _monadCloseSelection() {
    _monadLeaveToOrigin();
}

function _monadLeaveToOrigin() {
    _monadPendingId = null;
    const id = selectedMonadId;
    if (isMobile && viewMode === 'monad' && id && typeof _itemBridge === 'function' && _itemBridge(id, () => {
        document.body.classList.add('notransition');
        try { _monadLeaveNow(true); if (!_isPanelView()) update(); }
        finally {
            _after('item.bridgeTrans', () => { void document.body.offsetWidth; document.body.classList.remove('notransition', 'animated', 'stagger-reveal'); }, 50);
        }
    }, false)) return;
    _monadLeaveNow(false);
}

function _panelScrollToItem(id, y) {
    const el = document.scrollingElement;
    if (!id || !el || !_isPanelView() || typeof _viewPicture !== 'function') return y;
    const img = _viewPicture(id);
    if (!img) return y;
    const r = img.getBoundingClientRect();
    if (!(r.width > 0.5 && r.height > 0.5)) return y;
    const vh = window.innerHeight || 1;
    if (r.top >= 0 && r.bottom <= vh) return y;
    const max = Math.max(0, el.scrollHeight - vh);
    const want = Math.max(0, Math.min(max, Math.round(y + r.top + r.height / 2 - vh / 2)));
    el.scrollTop = want;
    return want;
}

function _monadLeaveNow(instant) {
    const panel = _detailPanelPrefix();
    const back = _detailReturnHash();
    if (!back) {
        switchToMapView();
        return;
    }
    const id = selectedMonadId;
    let y = _panelScrollY[panel] || 0;
    _panelRestoreY = y;
    try {
        if (window.location.hash !== back) history.pushState(null, '', back);
        handleHashChange(!!instant);
        if (document.scrollingElement) document.scrollingElement.scrollTop = y;
        y = _panelScrollToItem(id, y);
    } finally {
        _panelRestoreY = null;
    }
    _onFrame('panel.restoreScroll', () => {
        const el = document.scrollingElement;
        if (el && Math.abs((el.scrollTop || 0) - y) > 1) el.scrollTop = y;
    });
}

function _mapBackgroundReset() {
    if (viewMode === 'search') {
        switchToMapView(true, false, false);
        return;
    }
    if (viewMode !== 'map') return;
    if (activeTag) {
        _clearTagFilterKeepView(true);
        return;
    }
    document.body.classList.remove('notransition');
    _cancel('render.notransitionClass');
    isInteracting = false;
    const panned = Math.abs(panX) > 0.5 || Math.abs(panY) > 0.5;
    const zoomed = zoom > 0.01;
    if (!panned && !zoomed) return;
    panX = 0;
    panY = 0;
    if (zoomed) {
        animateZoomTo(0);
    } else {
        triggerAnimation();
        update();
    }

    tagVis.updateIfKnown();
    tagVis.updateAfterTransition();
}

const MONAD_TEXT_MASK_TOP_EM = 2.5;
const MONAD_TEXT_MASK_BOT_EM = 3.125;
const MONAD_TEXT_SCROLL_EPS = 6;

const _monadTextRO = (typeof ResizeObserver === 'function')
    ? new ResizeObserver((entries) => {
        for (let i = 0; i < entries.length; i++) {
            const t = entries[i].target;
            if (t.isConnected && t.closest('article.monad-center')) _syncMonadTextMaskSoon(t);
        }
    })
    : null;
let _monadTextObserved = null;

let _monadTextMaskEl = null;
function _syncMonadTextMaskSoon(el) {
    _monadTextMaskEl = el;
    _onFrame('monad.textMask', () => {
        const t = _monadTextMaskEl;
        _monadTextMaskEl = null;
        if (t && t.isConnected) _syncMonadTextMask(t);
    });
}

function _syncMonadTextMask(el) {
    const t = el || (function () {
        const a = _centerArticle();
        return a ? a.querySelector('.detail-fields .text') : null;
    })();
    if (!t) return;
    if (_monadTextRO && t !== _monadTextObserved) {
        if (_monadTextObserved) _monadTextRO.unobserve(_monadTextObserved);
        _monadTextObserved = t;
        _monadTextRO.observe(t);
    }
    const max = t.scrollHeight - t.clientHeight;
    if (max <= MONAD_TEXT_SCROLL_EPS) {
        t.style.setProperty('--text-mask-top', '0px');
        t.style.setProperty('--text-mask-bot', '0px');
        return;
    }
    const half = (parseFloat(getComputedStyle(t).lineHeight) || 16) / 2;
    t.style.setProperty('--text-mask-top', t.scrollTop > half ? MONAD_TEXT_MASK_TOP_EM + 'em' : '0px');
    t.style.setProperty('--text-mask-bot', (max - t.scrollTop) > 1 ? MONAD_TEXT_MASK_BOT_EM + 'em' : '0px');
}

document.addEventListener('scroll', (e) => {
    const t = e.target;
    if (!t || !t.classList || !t.classList.contains('text')) return;
    if (!t.closest || !t.closest('article.monad-center .detail-fields')) return;
    _syncMonadTextMask(t);
}, true);

const IDLE_QUIET_MS = 10000;
const IDLE_STEP_MS = 5000;
let _idleArticle = null;
let _idleWalking = false;
let _idleLastAt = 0;

function _idleEligible() {
    if (isMobile || viewMode !== 'map') return false;
    if (_prefersReducedMotion()) return false;
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return false;
    if (lightboxOpen || document.body.classList.contains('info-open')) return false;
    return true;
}

function _idlePickArticle() {
    const vw = window.innerWidth, vh = window.innerHeight;
    let cover = null;
    if (typeof _welcomeOpen === 'function' && _welcomeOpen()) {
        const card = document.getElementById('welcome-card');
        const cr = card && card.getBoundingClientRect();
        if (cr && cr.width > 0) cover = cr;
    }
    const out = [];
    for (let i = 0; i < items.length; i++) {
        const a = items[i]._article;
        if (!a || a === _idleArticle) continue;
        const cls = a.classList;
        if (cls.contains('tag-filtered-out') || cls.contains('map-offscreen') || cls.contains('search-hidden')) continue;
        const img = _articleImg(a);
        if (!img) continue;
        const r = img.getBoundingClientRect();
        if (r.width <= 0) continue;
        if (r.top < 48 || r.bottom > vh - 140) continue;
        if (r.left < 48 || r.right > vw - 48) continue;
        if (cover && r.left < cover.right && r.right > cover.left
            && r.top < cover.bottom && (r.bottom + 40) > cover.top) continue;
        out.push(a);
    }
    return out.length ? out[(Math.random() * out.length) | 0] : null;
}

function _idlePointerArticleId() {
    const a = document.querySelector('main article:hover');
    return a ? (_netExtractIdFromTarget(a) || '') : '';
}

function _idleRelease() {
    if (!_idleArticle) return;
    const id = _netExtractIdFromTarget(_idleArticle);
    _idleArticle.classList.remove('idle-hover');
    _clearHoveredArticle(_idleArticle);
    _idleArticle = null;
    if (id) {
        _netSetHover(id, false);
        _stubHoverRelease(id);
        if (typeof _setItemPeek === 'function') _setItemPeek(_idlePointerArticleId());
    }
}

function _idleStop() {
    _idleWalking = false;
    _cancel('idle.step');
    _idleRelease();
}

function _idleStep() {
    if (!_idleEligible()) { _idleStop(); return; }
    const next = _idlePickArticle();
    _idleRelease();
    if (next) {
        next.classList.add('idle-hover');
        _setHoveredArticle(next);
        _idleArticle = next;
        const id = _netExtractIdFromTarget(next);
        if (id) {
            _netSetHover(id, true);
            _stubHoverReveal(id);
            if (typeof _setItemPeek === 'function') _setItemPeek(id);
        }
    }
    _after('idle.step', _idleStep, IDLE_STEP_MS);
}

function _idleMaybeStart() {
    const quiet = performance.now() - _idleLastAt;
    if (quiet < IDLE_QUIET_MS - 50) { _after('idle.arm', _idleMaybeStart, IDLE_QUIET_MS - quiet); return; }
    if (!_idleEligible()) { _after('idle.arm', _idleMaybeStart, IDLE_QUIET_MS); return; }
    _idleWalking = true;
    _idleStep();
}

function _idleNoteActivity() {
    _idleLastAt = performance.now();
    if (_idleWalking) _idleStop();
    if (isMobile) return;
    if (!_pending('idle.arm')) _after('idle.arm', _idleMaybeStart, IDLE_QUIET_MS);
}

{
    const _idleOpts = { passive: true, capture: true };
    ['mousemove', 'mousedown', 'wheel', 'keydown', 'pointerdown', 'touchstart', 'scroll']
        .forEach((ev) => window.addEventListener(ev, _idleNoteActivity, _idleOpts));
    window.addEventListener('blur', _idleStop);
    window.addEventListener('focus', _idleNoteActivity);
    document.addEventListener('visibilitychange', _idleNoteActivity);
    _idleNoteActivity();
}

function _mapResetForModeSwitch() {
    _stopZoomSync();
    _zoomAnimating = false;
    _zoomAnimatingTarget = null;
    document.documentElement.style.transition = '';
    zoom = 0;
    panX = 0;
    panY = 0;
    _subsetFitZoom = 0;
    _savedMapCamera = null;
    _tagClickFitIntent = false;
    _monadGeomAfterZoom = null;
    _monadRelatedRevealToken++;
    _pendingMonadSwitchToken++;
    _monadPendingId = null;
    _monadCenterFront = false;
    _monadFrontArticle = null;
    _revealSweepPending = false;
    _imgXShiftArticle = null;
    _monadLeaveImg = null;
    _selHoldArticle = null;
    _selLingerArticle = null;
    _mapLabelHold = false;
    isInteracting = false;
    _suppressBeginInteractionOnce = false;
    isDragging = false;
    touchMoved = false;
    wasPinching = false;
    lastPinchDist = 0;
    _idleStop();
    _idleArticle = null;
    if (_monadTextRO) _monadTextRO.disconnect();
    _monadTextObserved = null;
    _monadTextMaskEl = null;
    if (_declutterRaf) { cancelAnimationFrame(_declutterRaf); _declutterRaf = 0; }
    if (_declutterTimer) { clearTimeout(_declutterTimer); _declutterTimer = 0; }
    _declutterLast = 0;
    _declutterCleared.clear();
    _netKeepUntil = 0;
    _netNeedsDraw = true;
    _netW = _netH = 0;
    _netInteractionUntil = 0;
    _netOffsetEpoch++;
    _netMotionSince = 0;
    _netWasMoving = false;
    _netMotions.clear();
    _netHoverId = null;
    _netHoverT = _netHoverTarget = 0;
    _netRootCSCache = null;
    _netPrevTransitioning = null;
    _linkLitIds = null;
    _arcTab = null;
    _arcTabKey = '';
    _ringAnglesKey = '';
    _mapOccVal = -1;
    _labelRungsKey = '';
    _mapLabelExtCache = null;
    _mapLabelExtKey = '';
    _lastItemScaleStr = _lastLabelBoostStr = _lastLabelOpacityStr = _lastTitleChStr = '';
    _lastItemScaleNum = _lastLabelBoostNum = _lastLabelOpacityNum = -1;
    _lastCSSZoom = -1;
    _prevLabelsHidden = false;
    _prevZoomVal = -1;
    _h2PadTopCache = 0;
    document.querySelectorAll('main > article').forEach((a) => a.remove());
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        it._article = null;
        it._dx = it.umap_x;
        it._dy = it.umap_y;
        for (const k of ['_labelStackBuilt', '_detailBuilt', '_mapOffscreen', '_labelsCulled', '_monadLow', '_monadImgHalfVmin',
            '_monadSin', '_monadCos', '_monadPreloading', '_monadRingScale', '_edgeGraceUntil']) delete it[k];
    }
}

// ---- src/app/list.js ----
let _listItemElsCache = null;

window.addEventListener('resize', () => {
    if (_heightOnlyResizeOnTouch() || _modeSwitchAhead()) return;
    tagVis.invalidateSizes();
    _scheduleTagCloudUpdate(true);
    if (!_isPanelView()) update();
});
let listSelectedId = null;
let listOrderIds = [];
function _getListItemEl(id) {
    if (!listView || !id) return null;
    const els = listView.querySelectorAll('.list-item');
    for (const el of els) {
        if (el.getAttribute('data-id') === id) return el;
    }
    return null;
}

const LIST_REST_AREA = 0.1;

function _listThumbArea(open = false, image = false) {
    const cssEdge = _cssLengthPx(listView, open ? '--listThumbOpen' : '--listThumbRest');
    if (cssEdge > 0) return cssEdge * cssEdge;
    if (!open && image) return LIST_REST_AREA * _gridRestArea();
    const isWide = window.matchMedia('(min-width: 1100px)').matches;
    const edge = open
        ? _clamp(Math.round(window.innerWidth * (isWide ? 0.1475 : 0.119)), 131, (isWide ? 344 : 246))
        : _clamp(Math.round(window.innerWidth * (isWide ? 0.0355 : 0.0395)), 47, 71);
    return edge * edge;
}

function _updateListHash(updateHash = true, push = false) {
    if (!updateHash) return;
    _writeAddress({ view: 'list', ..._filterParts(), i: listSelectedId }, push);
}

const _listHoverPtr = { x: -1, y: -1 };
let _listHoverRow = null;

function _listRowContentBand(row) {
    const wrap = row.querySelector('.list-thumb-wrap');
    const title = row.querySelector('.list-title');
    if (!wrap || !title) return null;
    const wr = wrap.getBoundingClientRect();
    const tr = title.getBoundingClientRect();
    if (!wr.width || !tr.width) return null;
    return { left: Math.min(wr.left, tr.left), right: Math.max(wr.right, tr.right) };
}

function _setListRowHover(row) {
    if (_listHoverRow && !_listHoverRow.isConnected) _listHoverRow = null;
    if (row === _listHoverRow) return;
    if (_listHoverRow) _listHoverRow.classList.remove('row-hover');
    _listHoverRow = row;
    if (row) row.classList.add('row-hover');
    if (typeof _setItemPeek === 'function') _setItemPeek(row ? row.getAttribute('data-id') : '');
}

function _updateListHoverFromPointer() {
    const { x, y } = _listHoverPtr;
    if (x < 0) return;
    const el = document.elementFromPoint(x, y);
    const row = el && el.closest ? el.closest('.list-item') : null;
    if (!row || !listView.contains(row)) { _setListRowHover(null); return; }
    const band = _listRowContentBand(row);
    if (!band || x < band.left || x > band.right) { _setListRowHover(null); return; }
    _setListRowHover(row);
}

function _deselectListItemFromClick(itemEl, id) {
    const hov = !isMobile && itemEl.classList.contains('row-hover');

    const _wrap0 = itemEl.querySelector('.list-thumb-wrap');
    const _img0 = itemEl.querySelector('img.list-thumb');
    const _openW = _img0 ? (parseFloat(_img0.style.width) || 0) : 0;
    const _openH = _img0 ? (parseFloat(_img0.style.height) || 0) : 0;

    setListSelection(id, false, true, true, true);

    if (!hov) {
        if (_wrap0 && _img0 && _openW > 0 && _openH > 0) {
            const restW = parseFloat(_img0.style.width) || _openW;
            const restH = parseFloat(_img0.style.height) || _openH;
            _img0.style.setProperty('transition', 'none', 'important');
            _img0.style.width = _openW + 'px';
            _img0.style.height = _openH + 'px';
            requestAnimationFrame(() => {
                _img0.style.removeProperty('transition');
                _img0.style.width = restW + 'px';
                _img0.style.height = restH + 'px';
            });
        }
        return;
    }
    const wrap = itemEl.querySelector('.list-thumb-wrap');
    const img = itemEl.querySelector('img.list-thumb');
    if (wrap && img) {
        const rw = parseFloat(img.style.width) || 0;
        const rh = parseFloat(img.style.height) || 0;
        if (rw > 0 && rh > 0) {
            const hs = parseFloat(getComputedStyle(listView).getPropertyValue('--listThumbHoverScale')) || 1.5;
            wrap.style.transform = 'translate3d(0, calc(-1 * var(--listHoverLift)), 0)';
            img.style.width = (rw * hs) + 'px';
            img.style.height = (rh * hs) + 'px';
            setTimeout(() => {
                if (!img.isConnected || itemEl.classList.contains('selected')) return;
                const wt = wrap.style.transition, it = img.style.transition;
                wrap.style.setProperty('transition', 'none', 'important');
                img.style.setProperty('transition', 'none', 'important');
                wrap.style.transform = '';
                img.style.width = rw + 'px';
                img.style.height = rh + 'px';
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        wrap.style.removeProperty('transition');
                        img.style.removeProperty('transition');
                        if (wt) wrap.style.transition = wt;
                        if (it) img.style.transition = it;
                    });
                });
            }, _cssMs('--slowTrans') + 20);
        }
    }
}

function _applyListThumbSize(itemEl) {
    if (!itemEl) return;
    const img = itemEl.querySelector('img.list-thumb');
    if (!img) return;

    const meta = imageMeta[itemEl.getAttribute('data-id')];
    const own = !!(meta && meta.nw > 0 && meta.nh > 0);
    const nw = own ? meta.nw : (img.naturalWidth || parseFloat(img.dataset.nw) || 0);
    const nh = own ? meta.nh : (img.naturalHeight || parseFloat(img.dataset.nh) || 0);
    if (!(nw > 0 && nh > 0)) return;

    img.dataset.nw = nw;
    img.dataset.nh = nh;

    const open = itemEl.classList.contains('selected');
    const isPlaceholder = itemEl.classList.contains('placeholder-img');
    const phEdge = (isPlaceholder && open) ? _cssLengthPx(listView, '--listThumbOpenPlaceholder') : 0;
    let area = _listThumbArea(open, !isPlaceholder) * (isPlaceholder ? (open ? 1/190 : 1/30) : 1);

    const rect = itemEl.getBoundingClientRect();
    const cs = getComputedStyle(itemEl);
    const gap = parseFloat(cs.columnGap) || 0;
    const padL = parseFloat(cs.paddingLeft) || 0;

    let colW = rect.width;

    const main = itemEl.querySelector('.list-main');
    if (main) {
        const mr = main.getBoundingClientRect();
        colW = Math.max(0, mr.left - rect.left - padL - gap);
        if (!isMobile && colW > 0) {
            const btn = document.getElementById('info-btn');
            if (btn) {
                const br = btn.getBoundingClientRect();
                const room = (mr.left - gap) - (br.right + br.left);
                if (room > 0) colW = Math.min(colW, room);
            }
        }
        if (mr.width > 0 || mr.height > 0) {
            if (mr.left - rect.left - padL < 1) colW = Math.max(0, rect.width - padL - (parseFloat(cs.paddingRight) || 0));
        } else {
            colW = 0;
        }
    } else {
        const cols = (cs.gridTemplateColumns || '').trim().split(/\s+/).filter(Boolean);
        if (cols.length > 1) {
            const mm = cols[0].match(/^([0-9.]+)px$/);
            colW = mm ? parseFloat(mm[1]) : Math.max(0, (rect.width - gap) * (1/3));
        }
    }

    const allowTrans = itemEl.classList.contains('selected') || itemEl.classList.contains('animating');
    img.style.transition = allowTrans ? '' : 'border-color var(--quickTrans) var(--uiEase)';

    if (open && !isMobile && !isPlaceholder && colW > 0) area = Math.min(area, colW * colW / GRID_FILL_RATIO);
    let scale = Math.sqrt(area / (nw * nh));
    if (!isPlaceholder && !(open && isMobile)) scale = Math.min(scale, Math.sqrt(area * GRID_FILL_RATIO) / nw);
    if (colW > 0 && (nw * scale) > colW) scale = colW / nw;
    if (open) {
        const maxS = _cssLengthPx(listView, '--listThumbOpenMax');
        if (maxS > 0) {
            if ((nw * scale) > maxS) scale = maxS / nw;
            if ((nh * scale) > maxS) scale = maxS / nh;
        }
    }

    const w = phEdge > 0 ? phEdge : Math.max(1, Math.round(nw * scale));
    const h = phEdge > 0 ? phEdge : Math.max(1, Math.round(nh * scale));

    img.style.width = w + 'px';
    img.style.height = h + 'px';
}

let __deferListThumbSizing = false;
function _cancelListThumbSizing() {
    _cancel('list.thumbSizingFrame');
}
function _detectAndMarkPlaceholder(img, itemEl) {
    const id = (img.dataset && img.dataset.id) || (itemEl && itemEl.getAttribute('data-id'));
    if (!id) return;
    const itemById = _getTagItemById();
    const item = itemById[id];
    if (!item) return;

    if (item._isPlaceholderImg) {
        if (itemEl) itemEl.classList.add('placeholder-img');
        const article = _articleById(id);
        if (article) article.classList.add('placeholder-img');
        const _lv = document.getElementById('list-view');
        const li = _lv && _lv.querySelector('.list-item[data-id="' + id + '"]');
        if (li) li.classList.add('placeholder-img');
    }
}

function _applyListThumbSizeOnce(itemEl) {
    if (!itemEl) return;
    const img = itemEl.querySelector('img.list-thumb');
    if (!img) return;
    const hasMeta = !!(img.dataset.nw && img.dataset.nh && parseFloat(img.dataset.nw) > 0 && parseFloat(img.dataset.nh) > 0);
    if (hasMeta || (img.complete && img.naturalWidth)) {
        _detectAndMarkPlaceholder(img, itemEl);
        if (img.naturalWidth) _applySizingFromLoadedImg(img, itemEl.dataset.id);
        _applyListThumbSize(itemEl);
    }
    if (!img.naturalWidth) {
        img.addEventListener('load', function _onListThumbLoad() {
            img.removeEventListener('load', _onListThumbLoad);
            img.dataset.nw = img.naturalWidth;
            img.dataset.nh = img.naturalHeight;
            _detectAndMarkPlaceholder(img, itemEl);
            _applySizingFromLoadedImg(img, itemEl.dataset.id);
            _applyListThumbSize(itemEl);
        });
    }
}
function _bindListThumbSizing(onlyUnsized) {
    if (!listView) return;
    if (__deferListThumbSizing) {
        if (listSelectedId) _applyListThumbSizeOnce(_getListItemEl(listSelectedId));
        return;
    }

    _cancelListThumbSizing();
    let els = Array.from(listView.querySelectorAll('.list-item'));
    if (onlyUnsized) {
        els = els.filter(el => { const img = el.querySelector('img.list-thumb'); return img && !img.style.width; });
        if (!els.length) return;
    }
    let i = 0;
    const CHUNK = isAppleWebKit ? 18 : 40;

    const step = () => {
        const end = Math.min(i + CHUNK, els.length);
        for (; i < end; i++) {
            if (els[i].classList.contains('list-out')) continue;
            _applyListThumbSizeOnce(els[i]);
        }
        if (i < els.length) {
            _onFrame('list.thumbSizingFrame', step);
        }
    };
    _onFrame('list.thumbSizingFrame', step);
}
function _openListExtra(itemEl, instant = false) {
    const extra = _ensureListExtra(itemEl);
    if (!extra) return;
    _cancelMetaFlowEase(itemEl);
    if (itemEl) {
        const _m = itemEl.__metaFlowEl || itemEl.querySelector('.list-source');
        if (_m) _m.style.removeProperty('overflow');
    }

    if (instant) {
        const prev = extra.style.transition;
        extra.style.transition = 'none';
        extra.style.maxHeight = 'none';
        requestAnimationFrame(() => { extra.style.transition = prev; });
        return;
    }

    extra.style.maxHeight = '0px';
    requestAnimationFrame(() => {
        extra.style.maxHeight = extra.scrollHeight + 'px';
    });
    const onEnd = (ev) => {
        if (ev.propertyName !== 'max-height') return;
        extra.removeEventListener('transitionend', onEnd);
        if (itemEl && itemEl.classList.contains('selected')) {
            extra.style.maxHeight = 'none';
        }
    };
    extra.addEventListener('transitionend', onEnd);
}

function _cancelMetaFlowEase(itemEl) {
    if (itemEl && itemEl.__metaFlowAnim) {
        try { itemEl.__metaFlowAnim.cancel(); } catch (e) {  }
        itemEl.__metaFlowAnim = null;
    }
    if (itemEl && itemEl.__metaFlowStartTO) {
        clearTimeout(itemEl.__metaFlowStartTO);
        itemEl.__metaFlowStartTO = null;
    }
    if (itemEl && itemEl.__metaFlowTO) {
        clearTimeout(itemEl.__metaFlowTO);
        itemEl.__metaFlowTO = null;
    }
}

function _easeMetaFlowHeightOut(itemEl) {
    const target = itemEl ? itemEl.querySelector('.list-source') : null;
    if (!target || typeof target.animate !== 'function') return;
    _cancelMetaFlowEase(itemEl);
    itemEl.__metaFlowEl = target;

    const D = _cssMs('--slowTrans');
    const delay = Math.round(D * 0.85);
    const durMs = Math.max(120, Math.round(D * 0.35));

    itemEl.__metaFlowStartTO = setTimeout(() => {
        itemEl.__metaFlowStartTO = null;
        if (!target.isConnected || itemEl.classList.contains('selected')) return;
        const h = target.offsetHeight;
        if (!h) return;
        target.style.overflow = 'visible';
        itemEl.__metaFlowAnim = target.animate(
            [{ height: h + 'px' }, { height: '0px' }],
            { duration: durMs, easing: 'ease-in-out', fill: 'forwards' }
        );
    }, delay);

    const _release = () => {
        itemEl.__metaFlowTO = null;
        _cancelMetaFlowEase(itemEl);
        target.style.removeProperty('overflow');
    };
    let _waited = 0;
    const _poll = () => {
        if (!itemEl.isConnected) { _release(); return; }
        if (!itemEl.classList.contains('animating') || _waited >= 1200) { _release(); return; }
        _waited += 60;
        itemEl.__metaFlowTO = setTimeout(_poll, 60);
    };
    itemEl.__metaFlowTO = setTimeout(_poll, D + 100);
}

function _closeListExtra(itemEl, instant = false) {
    const extra = itemEl ? itemEl.querySelector('.list-extra') : null;
    if (!extra) return;

    if (instant) {
        const prev = extra.style.transition;
        extra.style.transition = 'none';
        extra.style.maxHeight = '0px';
        requestAnimationFrame(() => { extra.style.transition = prev; });
        return;
    }

    extra.style.maxHeight = extra.scrollHeight + 'px';
    requestAnimationFrame(() => {
        extra.style.maxHeight = '0px';
    });
    _easeMetaFlowHeightOut(itemEl);
}

function _scrollListEl(el, align) {
    if (!listView || !el) return;

    const padTop = parseFloat(getComputedStyle(listView).paddingTop) || 0;
    const offset10vh = Math.round(window.innerHeight * 0.08);
    const desiredTop = isMobile ? _mobileSelectionTopPx() : Math.max(offset10vh, padTop + 8);
    const rowPadTop = isMobile ? (parseFloat(getComputedStyle(el).paddingTop) || 0) : 0;

    const r = el.getBoundingClientRect();
    const cr = listView.getBoundingClientRect();

    const needsScroll = (r.top < cr.top + desiredTop) || (r.bottom > cr.bottom - 12);

    if (align === 'ensure-top10' && !needsScroll) return;

    listView.scrollTop = Math.max(0, el.offsetTop + rowPadTop - desiredTop);
}

function _syncListExtra(itemEl) {
    const extra = _ensureListExtra(itemEl);
    if (!extra) return;
    extra.style.maxHeight = 'none';
}

function _settleListRowMetrics(itemEl) {
    if (!itemEl) return;
    const id = itemEl.getAttribute('data-id');
    const type = [itemEl.querySelector('.list-title'), itemEl.querySelector('.list-subtitle')].filter(Boolean);
    const easing = () => type.some((node) => node.getAnimations().length > 0);
    _after('list.metaSettle', () => _afterSettled('list.metaSettle', () => {
        if (!itemEl.isConnected || !itemEl.classList.contains('selected')) return;
        if (id && listSelectedId !== id) return;
        _updateListMetaOffset(itemEl);
    }, { busy: easing }), SLOW_MS);
}

function _setListRowPx(itemEl, prop, px) {
    const cur = parseFloat(itemEl.style.getPropertyValue(prop));
    if (Number.isFinite(cur) && Math.abs(cur - px) < 0.5) return;
    itemEl.style.setProperty(prop, px.toFixed(1) + 'px');
}

function _updateListMetaOffset(itemEl, atRest = false) {
    if (!itemEl) return;

    if (!atRest && !itemEl.classList.contains('selected')) {
        itemEl.style.removeProperty('--metaOffset');
        itemEl.style.removeProperty('--subOffset');
        return;
    }

    const title = itemEl.querySelector('.list-title');
    if (!title) return;
    const subtitle = itemEl.querySelector('.list-subtitle');

    const SCALE = 1.35;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const hasSubForBase = itemEl.querySelector('.list-subtitle');
    const BASE_META_MARGIN = (hasSubForBase ? 1.0 : 0) * rem;
    const DESIRED_GAP = hasSubForBase ? 4 : 0;

    const grow = atRest
        ? parseFloat(getComputedStyle(title.parentElement).fontSize) / parseFloat(getComputedStyle(title).fontSize)
        : 1;
    const heightOf = (node) => (atRest ? Math.round((parseFloat(getComputedStyle(node).height) || 0) * grow) : node.offsetHeight);
    const titleH = heightOf(title);
    const hasSubtitle = subtitle && subtitle.offsetHeight > 0;
    const subtitleH = hasSubtitle ? heightOf(subtitle) : 0;
    const subtitleGap = hasSubtitle
        ? (subtitle.offsetTop - (title.offsetTop + title.offsetHeight)) * grow
        : 0;

    const subTranslateY = titleH * (SCALE - 1);
    _setListRowPx(itemEl, '--subOffset', subTranslateY);

    let overflow;
    if (hasSubtitle) {
        const titleExcess = titleH * (SCALE - 1) - subtitleGap - subtitleH;
        const subExcess  = subtitleH * (SCALE - 1) + subTranslateY;
        overflow = Math.max(titleExcess, subExcess);
    } else {
        overflow = titleH * (SCALE - 1);
    }

    const offset = Math.max(0, overflow - BASE_META_MARGIN + DESIRED_GAP);
    _setListRowPx(itemEl, '--metaOffset', offset);
}

const __listExpandedDelta = Object.create(null);
const __listCollapsedH = Object.create(null);

let __listHoldToken = 0;
let __listAnchorDetach = null;
let __listAnchorUserAborted = false;

function _stopListAnchorScroll() {
    _cancel('list.anchorFrame');
    __listHoldToken++;
    if (__listAnchorDetach) { __listAnchorDetach(); __listAnchorDetach = null; }
}

function _armListAnchorUserAbort(endAfter) {
    const opts = { passive: true, capture: true };
    __listAnchorUserAborted = false;
    const abort = () => {
        __listAnchorUserAborted = true;
        _stopListQuickScroll();
        _stopListAnchorScroll();
    };
    const onKey = (e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'PageUp' ||
            e.key === 'PageDown' || e.key === 'Home' || e.key === 'End' || e.key === ' ') abort();
    };
    window.addEventListener('wheel', abort, opts);
    window.addEventListener('touchstart', abort, opts);
    window.addEventListener('keydown', onKey, opts);

    let expiry = 0;
    const detach = () => {
        clearTimeout(expiry);
        window.removeEventListener('wheel', abort, opts);
        window.removeEventListener('touchstart', abort, opts);
        window.removeEventListener('keydown', onKey, opts);
    };
    expiry = setTimeout(() => {
        if (__listAnchorDetach === detach) __listAnchorDetach = null;
        detach();
    }, (typeof endAfter === 'number' ? endAfter : 650) + 80);

    __listAnchorDetach = detach;
}

let __listQuickScrollToken = 0;
function _stopListQuickScroll() {
    __listQuickScrollToken++;
    _cancel('list.quickScrollFrame', 'list.quickScroll');
}
function _quickScrollListTo(targetTop, durMs = 180, easeFn = null, onDone = null) {
    if (!listView) return;
    _stopListQuickScroll();
    if (isMobile) {
        listView.scrollTop = targetTop;
        if (typeof onDone === 'function') onDone();
        return;
    }
    const token = ++__listQuickScrollToken;
    const startTop = listView.scrollTop;
    const delta = targetTop - startTop;
    if (Math.abs(delta) < 0.5 || durMs <= 0) {
        listView.scrollTop = targetTop;
        return;
    }
    const start = performance.now();
    const linear = (t) => t;
    const ease = (typeof easeFn === 'function') ? easeFn : linear;
    const tick = (now) => {
        if (token !== __listQuickScrollToken) { return; }
        const t = Math.min(1, (now - start) / durMs);
        listView.scrollTop = startTop + delta * ease(t);
        if (t < 1) _onFrame('list.quickScrollFrame', tick);
        else if (typeof onDone === 'function' && token === __listQuickScrollToken) onDone();
    };
    tick(start);
}
let _panelRestoreY = null;

function _scrollListToTop(durMs = MID_MS) {
    if (!listView) return;
    if (_panelRestoreY !== null) return;
    _stopListAnchorScroll();
    _stopListQuickScroll();

    const bodyScrolls = document.body.classList.contains('list-view');

    if (bodyScrolls) {
        const cur = window.scrollY || document.documentElement.scrollTop || 0;
        if (cur <= 1) return;
        if (isMobile || durMs <= 0) {
            window.scrollTo(0, 0);
            return;
        }
        const start = performance.now();
        const tick = (now) => {
            const t = Math.min(1, (now - start) / durMs);
            window.scrollTo(0, cur * (1 - t));
            tagVis.drawLinksNow();
            if (t < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        return;
    }

    const cur = listView.scrollTop;
    if (cur <= 1) return;

    requestAnimationFrame(() => {
        if (!listView) return;
        _quickScrollListTo(0, durMs);
    });

    setTimeout(() => {
        if (!listView) return;
        if (listView.scrollTop > 1) listView.scrollTop = 0;
    }, durMs + 140);
}
function _listCenterTargetTop(r, cr) {
    if (r.height > cr.height * 0.9) return _getListDesiredTop().desiredTop;
    return Math.max(0, (cr.height - r.height) / 2);
}

function _getListDesiredTop() {
    const padTop = parseFloat(getComputedStyle(listView).paddingTop) || 0;
    const offset10vh = Math.round(window.innerHeight * 0.08);
    const desiredTop = Math.max(offset10vh, padTop + 8);
    return { padTop, desiredTop };
}
function _isListItemCutOff(el) {
    if (!listView || !el) return false;
    const { desiredTop } = _getListDesiredTop();
    const r = el.getBoundingClientRect();
    const cr = listView.getBoundingClientRect();
    return (r.top < cr.top + desiredTop) || (r.bottom > cr.bottom - 12);
}

function _getListFocusRect(itemEl) {
    if (!itemEl) return null;
    const parts = [];
    const thumb = itemEl.querySelector('.list-thumb');
    const title = itemEl.querySelector('.list-title');
    const subtitle = itemEl.querySelector('.list-subtitle');
    if (thumb) parts.push(thumb.getBoundingClientRect());
    if (title) parts.push(title.getBoundingClientRect());
    if (subtitle) parts.push(subtitle.getBoundingClientRect());
    if (!parts.length) return itemEl.getBoundingClientRect();

    let top = Infinity, left = Infinity, right = -Infinity, bottom = -Infinity;
    for (const r of parts) {
        top = Math.min(top, r.top);
        left = Math.min(left, r.left);
        right = Math.max(right, r.right);
        bottom = Math.max(bottom, r.bottom);
    }
    const TOP_INSET = 6;
    if (isFinite(top) && isFinite(bottom) && (bottom - top) > TOP_INSET) top += TOP_INSET;
    return { top, left, right, bottom, width: right - left, height: bottom - top };
}

function _getListFocusOffset(itemEl) {
    if (!itemEl) return 0;
    const itemR = itemEl.getBoundingClientRect();
    const focusR = _getListFocusRect(itemEl) || itemR;
    return Math.max(0, focusR.top - itemR.top);
}

function _isListFocusCutOff(itemEl) {
    if (!listView || !itemEl) return false;
    const { desiredTop } = _getListDesiredTop();
    const cr = listView.getBoundingClientRect();
    const fr = _getListFocusRect(itemEl) || itemEl.getBoundingClientRect();
    return (fr.top < cr.top + desiredTop) || (fr.bottom > cr.bottom - 12);
}

function _scrollListElFocusQuick(itemEl, durMs = 160) {
    if (!listView || !itemEl) return;
    const { desiredTop } = _getListDesiredTop();
    const focusOffset = _getListFocusOffset(itemEl);
    const targetItemTop = Math.max(0, desiredTop - focusOffset);
    const top = Math.max(0, itemEl.offsetTop - targetItemTop);
    _quickScrollListTo(top, durMs);
}

function _stepListSelectionVisible(dir) {
    if (!listView || viewMode !== 'list' || lightboxOpen) return;

    const ids = (listOrderIds && listOrderIds.length)
        ? listOrderIds.slice()
        : Array.from(listView.querySelectorAll('.list-item'))
            .map(el => el.getAttribute('data-id'))
            .filter(Boolean);

    if (!ids.length) return;

    let idx = listSelectedId ? ids.indexOf(listSelectedId) : -1;

    if (idx === -1) idx = (dir > 0) ? -1 : ids.length;

    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= ids.length) return;

    const id = ids[nextIdx];
    if (!id) return;

    _setListRowHover(null);

    setListSelection(id, true, true, true, false, 'center');
}
function _startListAnchorScroll(el, targetTop, durMs) {
    _stopListAnchorScroll();
    if (!listView || !el) return;
    _armListAnchorUserAbort(typeof durMs === 'number' ? durMs : 650);

    if (isMobile) {
        const snapDelays = [0, 80, 200, 400, 700, 1100];
        const limit = (typeof durMs === 'number' ? durMs : 650);
        const myToken = __listHoldToken;
        for (const d of snapDelays) {
            if (d > limit) break;
            setTimeout(() => {
                if (myToken !== __listHoldToken) return;
                if (!el.isConnected || !listView) return;
                const cr = listView.getBoundingClientRect();
                const r = el.getBoundingClientRect();
                const delta = (r.top - cr.top) - (typeof targetTop === 'function' ? targetTop(r, cr) : targetTop);
                if (Math.abs(delta) > 0.5) {
                    listView.scrollTop = Math.max(0, listView.scrollTop + delta);
                }
            }, d);
        }
        return;
    }

    const start = performance.now();
    const maxStep = isMobile ? 72 : 96;
    const endAfter = (typeof durMs === 'number' ? durMs : 650);

    const myToken = __listHoldToken;
    const tick = (now) => {
        if (myToken !== __listHoldToken) { return; }
        if (!el.isConnected) { return; }

        const cr = listView.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const curTop = r.top - cr.top;
        const delta = curTop - (typeof targetTop === 'function' ? targetTop(r, cr) : targetTop);

        let step = delta;
        const ad = Math.abs(delta);
        if (ad > 24) step = delta * (isMobile ? 0.55 : 0.45);
        step = Math.max(-maxStep, Math.min(maxStep, step));

        if (ad > 0.5) listView.scrollTop += step;

        const age = now - start;
        if (age < endAfter) {
            _onFrame('list.anchorFrame', tick);
        }
    };

    _onFrame('list.anchorFrame', tick);
}

function _holdListAnchor(el, targetTop, durMs, discrete) {
    _stopListAnchorScroll();
    if (!listView || !el) return;
    const token = ++__listHoldToken;
    const limit = (typeof durMs === 'number' ? durMs : 900);

    const stillValid = () => {
        if (token !== __listHoldToken) return false;
        if (!el.isConnected || el.classList.contains('list-out')) return false;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0 && r.top === 0 && r.left === 0) return false;
        return true;
    };
    const repin = () => {
        if (!stillValid()) return;
        const cr = listView.getBoundingClientRect();
        const delta = (el.getBoundingClientRect().top - cr.top) - targetTop;
        if (Math.abs(delta) > 0.5) listView.scrollTop = Math.max(0, listView.scrollTop + delta);
    };

    let _loadRepinQueued = false;
    const onLoad = () => {
        if (_loadRepinQueued || !stillValid()) return;
        _loadRepinQueued = true;
        requestAnimationFrame(() => { _loadRepinQueued = false; repin(); });
    };
    listView.addEventListener('load', onLoad, true);
    setTimeout(() => listView.removeEventListener('load', onLoad, true), limit + 140);

    if (isMobile || discrete) {
        const snapDelays = [0, 50, 110, 200, 320, 470, 640, 840, 1060, 1300];
        for (const d of snapDelays) {
            if (d > limit) break;
            setTimeout(repin, d);
        }
        return;
    }

    const start = performance.now();
    const tick = (now) => {
        if (!stillValid()) return;
        repin();
        if (now - start < limit) _onFrame('list.anchorFrame', tick);
    };
    _onFrame('list.anchorFrame', tick);
}
function _pinInitialListSelection(id, durMs) {
    if (!listView || !id) return;
    const el = _getListItemEl(id);
    if (!el) return;

    const target = _listCenterTargetTop;

    const cr = listView.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const curTop = r.top - cr.top;
    listView.scrollTop = Math.max(0, listView.scrollTop + (curTop - target(r, cr)));

    _startListAnchorScroll(el, target, durMs);

    const __pinOpts = { passive: true, capture: true };
    const __cancelPin = () => {
        _stopListAnchorScroll();
        if (!listView) return;
        listView.removeEventListener('wheel', __cancelPin, __pinOpts);
        listView.removeEventListener('touchstart', __cancelPin, __pinOpts);
        listView.removeEventListener('touchmove', __cancelPin, __pinOpts);
        listView.removeEventListener('pointerdown', __cancelPin, __pinOpts);
        window.removeEventListener('keydown', __cancelPin, true);
    };
    listView.addEventListener('wheel', __cancelPin, __pinOpts);
    listView.addEventListener('touchstart', __cancelPin, __pinOpts);
    listView.addEventListener('touchmove', __cancelPin, __pinOpts);
    listView.addEventListener('pointerdown', __cancelPin, __pinOpts);
    window.addEventListener('keydown', __cancelPin, true);
    setTimeout(__cancelPin, durMs + 30);

    setTimeout(() => {
        if (listSelectedId !== id) return;
        if (_isListItemCutOff(el)) _scrollListEl(el, 'top10');
    }, durMs + 140);
}

function _parseCssMs(tok) {
    const t = (tok || '').trim();
    if (!t) return 0;
    if (t.endsWith('ms')) return parseFloat(t) || 0;
    if (t.endsWith('s')) return (parseFloat(t) || 0) * 1000;
    const v = parseFloat(t);
    return isFinite(v) ? v : 0;
}

function _upgradeListThumbWhenSettled(el, prevEl, img, id) {
    if (_hasNoImage(id)) return;
    const warm = _preloadTier(id, 'l').catch(() => {});
    const rows = prevEl ? [el, prevEl] : [el];
    const busy = () => _pending('list.anchorFrame')
        || rows.some((row) => row.isConnected && row.getAnimations({ subtree: true }).length > 0);
    _after('list.thumbUpgrade', () => _afterSettled('list.thumbUpgrade', () => {
        warm.then(() => requestAnimationFrame(() => {
            if (listSelectedId === id && img.isConnected) ensureImgTier(img, 'l');
        }));
    }, { busy, stepMs: 60, capMs: 2000 }), SLOW_MS - 100);
}

function _maxHeightTransitionMs(extraEl) {
    if (!extraEl) return 0;
    const cs = getComputedStyle(extraEl);
    const props = (cs.transitionProperty || '').split(',').map(s => s.trim());
    const durs = (cs.transitionDuration || '').split(',').map(_parseCssMs);
    const dels = (cs.transitionDelay || '').split(',').map(_parseCssMs);

    let best = 0;
    const n = Math.max(props.length, durs.length, dels.length, 1);
    for (let i = 0; i < n; i++) {
        const p = props[i] || props[0] || 'all';
        const d = durs[i] != null ? durs[i] : (durs[0] || 0);
        const dl = dels[i] != null ? dels[i] : (dels[0] || 0);
        if (p === 'all' || p === 'max-height') {
            best = Math.max(best, d + dl);
        }
    }
    return best;
}

function _listBackgroundClear() {
    if (listSelectedId) {
        setListSelection(listSelectedId, false, true, true, true);
        return true;
    }
    if (activeTag) {
        _clearTagFilterKeepView(true);
        _animateListFilter();
        _updateListHash(true, true);
        _updateDocTitle();
        return true;
    }
    if (searchInput && searchInput.value && searchInput.value.trim()) {
        _cancel('search.input');
        _clearSearchState();
        searchInput.blur();
        renderList();
        _updateListHash(true, true);
        _updateDocTitle();
        return true;
    }
    return false;
}

function _animateListFilterDeselecting() {
    const prevSel = listSelectedId;
    listSelectedId = null;
    _updateCancelButton();
    _animateListFilter(prevSel
        ? { anchorId: prevSel, deselectId: prevSel, holdMs: SLOW_MS + 320 }
        : undefined);
}

function _collapseListRow(el, instant, dur) {
    if (!instant) el.classList.add('animating');
    _closeListExtra(el, instant);
    el.classList.remove('selected');
    el.style.removeProperty('--metaOffset');
    el.style.removeProperty('--subOffset');
    _applyListThumbSize(el);
    const id = el.getAttribute('data-id');
    if (id) delete __listCollapsedH[id];
    const img = el.querySelector('img.list-thumb');
    if (img) setImgTier(img, 's');
    if (!instant) {
        setTimeout(() => el.classList.remove('animating'), dur + 300);
    } else {
        el.classList.remove('animating');
    }
}

function setListSelection(id, shouldScroll = false, animate = true, updateHash = true, push = false, scrollMode = 'auto') {
    if (isMobile && id && id !== listSelectedId) { _openMobileItemDetail(id, 'list'); return; }
    if (!listView) return;

    if (isMobile) animate = false;

    const dur = SLOW_MS;
    const scrollAnim = !!animate;
    const instant = !animate;

    const wantsCenter = (scrollMode === 'center');
    if (instant) {
        document.body.classList.add('list-instant');
        requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('list-instant')));
    }

    const prevEl = listView.querySelector('.list-item.selected');
    const nextEl = id ? _getListItemEl(id) : null;

    _stopListQuickScroll();

    _stopListAnchorScroll();

    const isSwitch = !!(prevEl && nextEl && prevEl !== nextEl);

    let __collapseCompDelta = 0;
    if (isSwitch && prevEl && nextEl && (prevEl.offsetTop < nextEl.offsetTop)) {
        const prevId = prevEl.getAttribute('data-id');
        const prevCollapsedH = (prevId && (typeof __listCollapsedH[prevId] === 'number')) ? __listCollapsedH[prevId] : null;
        if (prevCollapsedH != null) {
            const curH = prevEl.getBoundingClientRect().height;
            __collapseCompDelta = Math.max(0, curH - prevCollapsedH);
        } else {
            __collapseCompDelta = (prevId && __listExpandedDelta[prevId]) ? __listExpandedDelta[prevId] : 0;
        }
        if (__collapseCompDelta > 0 && instant) {
            listView.scrollTop = Math.max(0, listView.scrollTop - __collapseCompDelta);
        }
    }

    if (prevEl && (!nextEl || prevEl !== nextEl)) {
        _collapseListRow(prevEl, instant, dur);
    }

    if (!id || (listSelectedId === id)) {
        if (prevEl) _collapseListRow(prevEl, instant, dur);
        listSelectedId = null;
        _updateListHash(updateHash, push);
        _updateDocTitle();
        if (instant) {
            _scheduleTagCloudUpdate(true);
        } else {
            const __extra = prevEl ? prevEl.querySelector('.list-extra') : null;
            tagVis.updateAfterListMotion(__extra);
        }
        _updateCancelButton();
        return;
    }

    listSelectedId = id;

    const el = nextEl;
    if (el) {
        let targetTop = null;
        if (!wantsCenter && shouldScroll && !instant) {
            const { desiredTop } = _getListDesiredTop();
            const cr = listView.getBoundingClientRect();

            const focusR0 = _getListFocusRect(el) || el.getBoundingClientRect();
            const focusFullyVisible = (focusR0.top >= cr.top + desiredTop) && (focusR0.bottom <= cr.bottom - 12);

            const needsGuide = !focusFullyVisible;

            if (needsGuide) {
                const focusOffset = _getListFocusOffset(el);
                targetTop = Math.max(0, desiredTop - focusOffset);
            } else {
                targetTop = null;
            }
        }

        const __collapsedH = el.getBoundingClientRect().height;
        __listCollapsedH[id] = __collapsedH;

        if (!instant) {
            _updateListMetaOffset(el, true);
            _settleListRowMetrics(el);
        }

        if (!instant) el.classList.add('animating');
        el.classList.add('selected');

        if (instant) _updateListMetaOffset(el);

        const _selImg = isMobile ? null : el.querySelector('img.list-thumb');
        if (_selImg) {
            if (instant) {
                ensureImgTier(_selImg, 'l');
            } else {
                _upgradeListThumbWhenSettled(el, isSwitch ? prevEl : null, _selImg, id);
            }
        }

        _applyListThumbSize(el);
        _openListExtra(el, instant);

        if (instant) {
            const __expandedH = el.getBoundingClientRect().height;
            __listExpandedDelta[id] = Math.max(0, __expandedH - __collapsedH);
        } else {
            setTimeout(() => {
                if (!el.classList.contains('selected')) return;
                const __expandedH = el.getBoundingClientRect().height;
                __listExpandedDelta[id] = Math.max(0, __expandedH - __collapsedH);
            }, dur + 20);
        }

        _updateListHash(updateHash, push);
        _updateDocTitle();

        if (shouldScroll) {
            if (wantsCenter && scrollAnim) {
                const startKeyboardScroll = () => {
                    requestAnimationFrame(() => {
                        if (listSelectedId !== id) return;

                        const targetItemTop = _listCenterTargetTop;

                        const crJ = listView.getBoundingClientRect();
                        const rJ = el.getBoundingClientRect();
                        const deltaJ = (rJ.top - crJ.top) - (typeof targetItemTop === 'function' ? targetItemTop(rJ, crJ) : targetItemTop);
                        if (Math.abs(deltaJ) > window.innerHeight * 1.5) {
                            listView.scrollTop = Math.max(0, listView.scrollTop + deltaJ);
                        }

                        _startListAnchorScroll(el, targetItemTop, dur + 520);

                        let __userMoved = false;
                        const __moveOpts = { passive: true, capture: true };
                        const __onUserMove = () => { __userMoved = true; };
                        window.addEventListener('wheel', __onUserMove, __moveOpts);
                        window.addEventListener('touchstart', __onUserMove, __moveOpts);
                        setTimeout(() => {
                            window.removeEventListener('wheel', __onUserMove, __moveOpts);
                            window.removeEventListener('touchstart', __onUserMove, __moveOpts);
                            if (__userMoved || __listAnchorUserAborted || listSelectedId !== id) return;
                            _startListAnchorScroll(el, _listCenterTargetTop, 220);
                        }, dur + 540);
                    });
                };

                const kDelay = (__collapseCompDelta > 0 && prevEl && (prevEl.offsetTop < el.offsetTop)) ? 150 : 0;
                if (kDelay > 0) {
                    _after('list.quickScroll', startKeyboardScroll, kDelay);
                } else {
                    startKeyboardScroll();
                }
            } else if (scrollAnim) {
                const _crNow = listView.getBoundingClientRect();
                const _holdTop = el.getBoundingClientRect().top - _crNow.top;
                requestAnimationFrame(() => {
                    if (listSelectedId !== id) return;

                    _startListAnchorScroll(el, targetTop !== null ? targetTop : _holdTop, dur + 380);

                    setTimeout(() => {
                        if (__listAnchorUserAborted) return;
                        if (listSelectedId !== id) return;
                        if (_isListFocusCutOff(el)) {
                            _scrollListElFocusQuick(el, 160);
                        }
                    }, dur + 420);
                });
            } else {
                _scrollListEl(el, 'top10');
            }
        }

        if (!instant) setTimeout(() => el.classList.remove('animating'), dur + 140);
        else el.classList.remove('animating');
    } else {
        _updateListHash(updateHash, push);
        _updateDocTitle();
    }

    if (instant) {
        _scheduleTagCloudUpdate(true);
    } else {
        let __watch = null;
        if (prevEl && nextEl && prevEl !== nextEl) __watch = prevEl.querySelector('.list-extra');
        else if (nextEl) __watch = nextEl.querySelector('.list-extra');
        tagVis.updateAfterListMotion(__watch);
    }
    _updateCancelButton();
}

function _sourceLine(item) {
    const year = item.date ? item.date.slice(0, 4) : '';
    if (item.source && year) return `${item.source}, ${year}`;
    if (item.source) return item.source;
    if (year) return year;
    return '';
}

function _listExtraHtml(it, __byId) {
    const tags = (!_tagSidebarEnabled() && it.tags && it.tags.length)
        ? `<div class="list-tags">${it.tags.map(t => `<a class="list-tag" data-tag="${_esc(t)}" href="${_esc(_formatAddress({ view: 'list', t }))}">${_esc(t)}</a>`).join('')}</div>`
        : '';

    const seeAlso = (() => {
        const linked = [...new Set(it.links || [])]
            .map(x => (x || '').toString().trim())
            .filter(id => id && id !== it.id && __byId[id]);
        const taken = new Set(linked);
        const similar = (it.similar || [])
            .map(e => (e && e.id) ? String(e.id) : '')
            .filter(id => id && id !== it.id && __byId[id] && !taken.has(id));
        if (!linked.length && !similar.length) return '';
        const one = (id, isSimilar) => {
            const t = (__byId[id] && (__byId[id].title || __byId[id].shorttitle)) || id;
            const cls = isSimilar ? 'list-seealso-link list-seealso-similar' : 'list-seealso-link';
            return `<a class="${cls}" href="${_esc(_formatAddress({ view: 'list', i: id }))}" data-id="${_esc(id)}"><span class="title-text">${_esc(t)}</span></a>`;
        };
        const html = linked.map(id => one(id, false)).join('') + similar.map(id => one(id, true)).join('');
        return `<div class="list-seealso">${html}</div>`;
    })();

    const text = (it.textLines && it.textLines.length)
        ? (() => {
            return `<div class="list-text">${_paragraphsHtml(it.textLines)}</div>`;
        })()
        : '';

    return text + tags + seeAlso;
}

const _LIST_EXTRA_KEEP = 5;
const _listExtraBuiltIds = [];

function _ensureListExtra(itemEl) {
    const extra = itemEl ? itemEl.querySelector('.list-extra') : null;
    if (!extra || extra.firstChild) return extra;
    const id = itemEl.getAttribute('data-id');
    const it = id ? _getTagItemById()[id] : null;
    if (!it) return extra;
    extra.innerHTML = _listExtraHtml(it, _getTagItemById());

    const at = _listExtraBuiltIds.indexOf(id);
    if (at >= 0) _listExtraBuiltIds.splice(at, 1);
    _listExtraBuiltIds.push(id);
    while (_listExtraBuiltIds.length > _LIST_EXTRA_KEEP && _listExtraBuiltIds[0] !== listSelectedId) {
        _releaseListExtra(_listExtraBuiltIds.shift());
    }
    return extra;
}

function _releaseListExtra(id) {
    const el = id ? _getListItemEl(id) : null;
    if (!el) return;
    const extra = el.querySelector('.list-extra');
    if (extra) extra.innerHTML = '';
}

function _listItemHtml(it) {
    const title = _esc(it.shorttitle);
    const titleWords = `<span class="title-text">${title}</span>`;
    const titleHtml = it.url
        ? `<a class="title-link" href="${_esc(it.url)}" target="_blank" rel="noopener noreferrer">${titleWords}</a>`
        : titleWords;
    const subtitleInner = it.subtitle
        ? (it.url
            ? `<a class="title-link" href="${_esc(it.url)}" target="_blank" rel="noopener noreferrer">${_esc(it.subtitle)}</a>`
            : _esc(it.subtitle))
        : '';
    const subtitle = it.subtitle ? `<div class="list-subtitle">${subtitleInner}</div>` : '';
    const noSubClass = it.subtitle ? '' : ' list-no-subtitle';
    const authors = it.authors ? `<div class="list-authors" title="">${_esc(it.authors)}</div>` : '';
    const source = _sourceLine(it);
    const sourceLine = source ? `<div class="list-source" title="">${_esc(source)}</div>` : '';

    const _m = imageMeta[it.id];
    const sw = (_m && _m.sw) ? _m.sw : 4;
    const sh = (_m && _m.sh) ? _m.sh : 3;
    const thumbBg = it._isPlaceholderImg ? '' : `;background-color:${_stubFillForId(it.id)}`;

    return `
        <div class="list-item${it._isPlaceholderImg ? ' placeholder-img' : ''}${noSubClass}" data-id="${_esc(it.id)}">
            <div class="list-thumb-wrap">
                <div class="list-thumb-frame">
                <img class="list-thumb" loading="lazy" decoding="async" data-id="${_esc(it.id)}" data-tier="s" data-nw="${(imageMeta[it.id] && imageMeta[it.id].nw) ? imageMeta[it.id].nw : '0'}" data-nh="${(imageMeta[it.id] && imageMeta[it.id].nh) ? imageMeta[it.id].nh : '0'}" src="${_smallSrcFor(it.id)}" width="${sw}" height="${sh}" style="aspect-ratio:${sw} / ${sh}${thumbBg}" alt="${title}">
                </div>
            </div>
            <div class="list-main">
                <div class="list-title">${titleHtml}</div>
                ${subtitle}
                <div class="list-meta">
                    ${authors}
                    ${sourceLine}
                </div>
                <div class="list-extra"></div>
            </div>
        </div>
    `;
}

function _listYearLabel(it) {
    const y = _monadYearNum(it);
    return Number.isFinite(y) ? String(y) : 'n.d.';
}

function _listBodyHtml(ordered) {
    let html = '';
    let prevYear = null;
    for (let i = 0; i < ordered.length; i++) {
        const y = _listYearLabel(ordered[i]);
        if (y !== prevYear) {
            html += `<div class="list-year" data-year="${_esc(y)}" role="heading" aria-level="2"><a class="list-year-link" href="${_esc(_formatAddress({ view: 'list', y }))}">${_esc(y)}</a></div>`;
            prevYear = y;
        }
        html += _listItemHtml(ordered[i]);
    }
    return html;
}

function _updateListYearHeads(reset) {
    if (!listView) return;
    const nodes = listView.children;
    const settle = (h, vis) => {
        if (reset) {
            h.classList.remove('list-folding');
            h.__foldDir = null;
            _clearFoldInline(h);
        }
        h.classList.toggle('list-out', !vis);
    };
    let head = null, any = false;
    for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.classList.contains('list-year')) {
            if (head) settle(head, any);
            head = n;
            any = false;
        } else if (n.classList.contains('list-item') && !n.classList.contains('list-out')) {
            any = true;
        }
    }
    if (head) settle(head, any);
}

function _scrollListToYear(year, animate, settle) {
    if (!listView) return;
    const heads = listView.querySelectorAll('.list-year:not(.list-out)');
    if (!heads.length) return;
    const want = parseInt(year, 10);
    let head = null, best = Infinity;
    for (const h of heads) {
        const y = h.getAttribute('data-year');
        if (y === year) { head = h; break; }
        const d = Math.abs(parseInt(y, 10) - want);
        if (d < best) { best = d; head = h; }
    }
    if (!head) head = heads[heads.length - 1];
    _stopListAnchorScroll();
    _stopListQuickScroll();
    const place = (behavior) => {
        const label = head.firstElementChild || head;
        const top = label.getBoundingClientRect().top + window.scrollY - (parseFloat(getComputedStyle(listView).paddingTop) || 0);
        window.scrollTo({ top: Math.max(0, top), behavior });
    };
    place(animate ? SCROLL_BEHAVIOR : 'instant');
    if (!settle) return;
    let moved = false;
    const opts = { passive: true, capture: true };
    const onMove = () => { moved = true; };
    window.addEventListener('wheel', onMove, opts);
    window.addEventListener('touchstart', onMove, opts);
    const again = () => { if (!moved && viewMode === 'list') place('instant'); };
    _after('list.yearSettle1', again, 450);
    _after('list.yearSettle2', () => {
        again();
        window.removeEventListener('wheel', onMove, opts);
        window.removeEventListener('touchstart', onMove, opts);
    }, 1200);
}

function _listYearHeadPlan(byId) {
    const plan = new Map();
    if (!listView) return plan;
    const nodes = listView.children;
    let head = null, any = false;
    for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.classList.contains('list-year')) {
            if (head) plan.set(head, any);
            head = n;
            any = false;
        } else if (n.classList.contains('list-item')) {
            const it = byId[n.getAttribute('data-id')];
            if (it && _listItemPassesFilters(it)) any = true;
        }
    }
    if (head) plan.set(head, any);
    return plan;
}

function _listYearHeadFolds(head, foldSet) {
    let n = head.nextElementSibling;
    while (n && !n.classList.contains('list-year')) {
        if (foldSet.has(n)) return true;
        n = n.nextElementSibling;
    }
    return false;
}

let _listDomMode = null;

function _listChronoItems() {
    return items.slice().sort((a, b) => _compareItemsByYearAndSource(a, b));
}

function _listItemPassesTag(it) {
    const _t = (activeTag || '').trim();
    if (!_t) return true;
    return !!(it.tags && it.tags.includes(_t));
}

function _listItemPassesFilters(it) {
    if (!it) return false;
    if (!_listItemPassesTag(it)) return false;
    const q = (searchQuery || '').trim();
    if (q.length >= 2) {
        if ((searchScores && searchScores[it.id] ? searchScores[it.id] : 0) <= 0) return false;
    }
    return true;
}

function renderList() {
    if (!listView) return;
    _cancelGroup('list.fold');
    _renderListFull();
}

function _renderListFull() {
    const ordered = _listChronoItems();
    const needsBuild = (_listDomMode !== 'full') || !listView.querySelector('.list-item');

    if (needsBuild) {
        const linksCanvas = document.getElementById('list-links');
        listView.innerHTML = _listBodyHtml(ordered);
        if (linksCanvas) listView.insertBefore(linksCanvas, listView.firstChild);
        _listDomMode = 'full';
        _listItemElsCache = null;
    }

    const visible = [];
    const nodes = listView.querySelectorAll('.list-item');
    for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const id = node.getAttribute('data-id');
        const it = id ? _getTagItemById()[id] : null;
        _clearFoldInline(node);
        node.classList.remove('list-folding');
        if (it && _listItemPassesFilters(it)) {
            node.classList.remove('list-out');
            visible.push(id);
        } else {
            node.classList.add('list-out');
        }
    }
    listOrderIds = visible;

    _updateListYearHeads(true);

    if (!needsBuild) _collapseStaleListSelections();

    if (listSelectedId) {
        const el = _getListItemEl(listSelectedId);
        if (el && !el.classList.contains('list-out')) {
            el.classList.add('selected');
            _syncListExtra(el);
            _updateListMetaOffset(el);
        } else {
            listSelectedId = null;
        }
    }

    _bindListThumbSizing(!needsBuild);
    if (needsBuild) tagVis.bindLinkRows();
    tagVis.linksSettle();
    _updateDocTitle();
    _scheduleTagCloudUpdate(true);
}

function _clearFoldInline(node) {
    if (!node) return;
    const s = node.style;
    s.removeProperty('max-height');
    s.removeProperty('opacity');
    s.removeProperty('margin-top');
    s.removeProperty('margin-bottom');
    s.removeProperty('padding-top');
    s.removeProperty('padding-bottom');
    s.removeProperty('transition');
}

function _collapseStaleListSelections(exceptEl) {
    if (!listView) return;
    const sel = listView.querySelectorAll('.list-item.selected');
    for (let i = 0; i < sel.length; i++) {
        const el = sel[i];
        if (el === exceptEl) continue;
        if (el.getAttribute('data-id') === listSelectedId) continue;
        el.classList.remove('selected');
        el.style.removeProperty('--metaOffset');
        el.style.removeProperty('--subOffset');
        _closeListExtra(el, true);
        _applyListThumbSize(el);
        const pid = el.getAttribute('data-id');
        if (pid) delete __listCollapsedH[pid];
    }
}

function _finalizeListFold() {
    _cancelGroup('list.fold');
    if (!listView) return;
    const pend = listView.querySelectorAll('.list-folding');
    for (let i = 0; i < pend.length; i++) {
        const el = pend[i];
        if (el.__foldDir === 'out') el.classList.add('list-out');
        el.classList.remove('list-folding');
        el.__foldDir = null;
        _clearFoldInline(el);
    }
}

function _animateListFilter(opts) {
    opts = opts || {};
    if (!listView || viewMode !== 'list') { renderList(); return; }

    if (_listDomMode !== 'full' || !listView.querySelector('.list-item')) {
        renderList();
        if (!opts.anchorId) _scrollListToTop(MID_MS);
        return;
    }

    const FOLD_MS = MID_MS;
    const reduce = _prefersReducedMotion();
    const byId = _getTagItemById();
    const nodes = Array.from(listView.querySelectorAll('.list-item'));
    const vh = window.innerHeight || document.documentElement.clientHeight || 800;

    const dEl = opts.deselectId ? _getListItemEl(opts.deselectId) : null;
    const dWillVis = dEl ? _listItemPassesFilters(byId[opts.deselectId]) : false;
    const holdMs = (typeof opts.holdMs === 'number') ? opts.holdMs : (FOLD_MS + 160);

    const leavers = [], enterers = [], stayers = [], afterVisible = [];
    const domIndex = new Map();
    for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        domIndex.set(node, i);
        const id = node.getAttribute('data-id');
        const it = id ? byId[id] : null;
        const wasVis = !node.classList.contains('list-out');
        const willVis = it ? _listItemPassesFilters(it) : wasVis;
        if (willVis) afterVisible.push(node);
        if (wasVis && willVis) stayers.push(node);
        else if (wasVis && !willVis) leavers.push(node);
        else if (!wasVis && willVis) enterers.push(node);
    }

    if (!leavers.length && !enterers.length && !dEl) { renderList(); return; }

    _finalizeListFold();
    _collapseStaleListSelections(dEl);

    const pinTop = !opts.anchorId && listView.scrollTop < 50;

    let anchor = (opts.anchorId) ? _getListItemEl(opts.anchorId) : null;
    if (anchor && anchor.classList.contains('list-out')) anchor = null;
    let anchorTargetTop = null;
    if (!anchor) {
        let bestTop = Infinity;
        for (let i = 0; i < stayers.length; i++) {
            const r = stayers[i].getBoundingClientRect();
            if (r.bottom <= 0 || r.top >= vh) continue;
            if (r.top < bestTop) { bestTop = r.top; anchor = stayers[i]; }
        }
    }
    if (!anchor && dEl) anchor = dEl;

    if (!anchor && !opts.anchorId && afterVisible.length) {
        let topVisDom = -1, topVisY = 0, bestT = Infinity;
        const cur = listView.querySelectorAll('.list-item:not(.list-out)');
        for (let i = 0; i < cur.length; i++) {
            const r = cur[i].getBoundingClientRect();
            if (r.bottom <= 0 || r.top >= vh) continue;
            if (r.top < bestT) { bestT = r.top; topVisY = r.top; topVisDom = domIndex.get(cur[i]); }
        }
        if (topVisDom >= 0) {
            let best = null, bestDist = Infinity;
            for (let i = 0; i < afterVisible.length; i++) {
                const di = domIndex.get(afterVisible[i]);
                const d = Math.abs(di - topVisDom);
                if (d < bestDist) { bestDist = d; best = afterVisible[i]; }
            }
            if (best) { anchor = best; anchorTargetTop = Math.max(0, topVisY); }
        }
    }

    if (!anchor || reduce || _still()) {
        const aId = anchor ? anchor.getAttribute('data-id') : null;
        const t0a = anchor ? anchor.getBoundingClientRect().top : 0;
        if (dEl) {
            dEl.classList.remove('selected');
            dEl.style.removeProperty('--metaOffset');
            dEl.style.removeProperty('--subOffset');
            _closeListExtra(dEl, true);
            _applyListThumbSize(dEl);
            const di = dEl.querySelector('img.list-thumb');
            if (di) setImgTier(di, 's');
        }
        renderList();
        if (pinTop) {
            listView.scrollTop = 0;
        } else if (anchorTargetTop != null && aId) {
            const el = _getListItemEl(aId);
            if (el && !el.classList.contains('list-out')) {
                const c = el.getBoundingClientRect().top - anchorTargetTop;
                if (Math.abs(c) > 0.5) listView.scrollTop = Math.max(0, listView.scrollTop + c);
            }
        } else if (aId) {
            const el = _getListItemEl(aId);
            if (el && !el.classList.contains('list-out')) {
                const c = el.getBoundingClientRect().top - t0a;
                if (Math.abs(c) > 0.5) listView.scrollTop = Math.max(0, listView.scrollTop + c);
            }
        } else if (!opts.anchorId) {
            _scrollListToTop(MID_MS);
        }
        return;
    }

    const t0 = (anchorTargetTop != null) ? anchorTargetTop : anchor.getBoundingClientRect().top;

    const safariSnap = isAppleWebKit;

    if (dEl && dWillVis) {
        dEl.classList.add('animating');
        _closeListExtra(dEl, false);
        dEl.classList.remove('selected');
        dEl.style.removeProperty('--metaOffset');
        dEl.style.removeProperty('--subOffset');
        _applyListThumbSize(dEl);
        const di = dEl.querySelector('img.list-thumb');
        if (di) setImgTier(di, 's');
        setTimeout(() => dEl.classList.remove('animating'), SLOW_MS + 60);
    }

    const aIdx = afterVisible.indexOf(anchor);
    const aRect = anchor.getBoundingClientRect();
    const VIS_MARGIN = Math.round(vh * 0.2);
    const visTop = -VIS_MARGIN, visBot = vh + VIS_MARGIN;

    let _rowSum = 0, _rowN = 0;
    for (let i = 0; i < stayers.length && _rowN < 6; i++) {
        if (stayers[i] === anchor) continue;
        const rr = stayers[i].getBoundingClientRect();
        if (rr.height > 0 && rr.bottom > 0 && rr.top < vh) { _rowSum += rr.height; _rowN++; }
    }
    const ROW = _rowN ? Math.max(48, _rowSum / _rowN) : 96;

    const refBottom = pinTop ? 0 : (anchorTargetTop != null ? anchorTargetTop + ROW : aRect.bottom);
    const refTop = pinTop ? 0 : (anchorTargetTop != null ? anchorTargetTop : aRect.top);
    const belowCount = Math.max(0, Math.ceil((visBot - refBottom) / ROW));
    const aboveCount = (safariSnap && !pinTop) ? 0 : Math.max(0, Math.ceil((refTop - visTop) / ROW));

    const base = pinTop ? 0 : aIdx;
    const foldSet = new Set();
    if (base !== -1) {
        const lo = Math.max(0, base - aboveCount);
        const hi = Math.min(afterVisible.length - 1, base + belowCount);
        for (let i = lo; i <= hi; i++) {
            const n = afterVisible[i];
            if (n.classList.contains('list-out')) foldSet.add(n);
        }
    }

    const foldLeave = [], snapLeave = [];
    for (let i = 0; i < leavers.length; i++) {
        const r = leavers[i].getBoundingClientRect();
        if (r.bottom > visTop && r.top < visBot) foldLeave.push(leavers[i]);
        else snapLeave.push(leavers[i]);
    }
    if (dEl && !dWillVis) {
        const si = snapLeave.indexOf(dEl);
        if (si !== -1) snapLeave.splice(si, 1);
        if (foldLeave.indexOf(dEl) === -1) foldLeave.push(dEl);
    }
    const foldEnter = [], snapEnter = [];
    for (let i = 0; i < enterers.length; i++) {
        if (foldSet.has(enterers[i])) foldEnter.push(enterers[i]);
        else snapEnter.push(enterers[i]);
    }

    const headPlan = _listYearHeadPlan(byId);
    headPlan.forEach((willVis, head) => {
        if (willVis === !head.classList.contains('list-out')) return;
        let firstItem = head.nextElementSibling;
        while (firstItem && !firstItem.classList.contains('list-item')) firstItem = firstItem.nextElementSibling;
        const di = firstItem ? domIndex.get(firstItem) : null;
        if (di != null) domIndex.set(head, di);
        if (willVis) {
            (_listYearHeadFolds(head, foldSet) ? foldEnter : snapEnter).push(head);
        } else {
            const r = head.getBoundingClientRect();
            ((r.bottom > visTop && r.top < visBot) ? foldLeave : snapLeave).push(head);
        }
    });

    if (safariSnap && !pinTop) {
        const aDom = domIndex.get(anchor);
        const demote = (foldArr, snapArr) => {
            for (let i = foldArr.length - 1; i >= 0; i--) {
                const el = foldArr[i];
                if (el === anchor) continue;
                const di = domIndex.get(el);
                if (di != null && di < aDom) { foldArr.splice(i, 1); snapArr.push(el); }
            }
        };
        demote(foldEnter, snapEnter);
        demote(foldLeave, snapLeave);
    }

    for (let i = 0; i < foldEnter.length; i++) {
        const el = foldEnter[i];
        el.classList.remove('list-out');
        el.classList.add('list-folding');
        el.__foldDir = 'in';
        _applyListThumbSizeOnce(el);
        _clearFoldInline(el);
        el.style.transition = 'none';
    }
    for (let i = 0; i < foldLeave.length; i++) {
        const el = foldLeave[i];
        if (el.classList.contains('selected')) {
            el.classList.remove('selected');
            el.style.removeProperty('--metaOffset');
            el.style.removeProperty('--subOffset');
            const li = el.querySelector('img.list-thumb');
            if (li) setImgTier(li, 's');
        }
        el.classList.add('list-folding');
        el.__foldDir = 'out';
        el.style.transition = 'none';
    }
    for (let i = 0; i < snapEnter.length; i++) {
        const el = snapEnter[i];
        el.classList.remove('list-out');
        el.classList.remove('list-folding');
        el.__foldDir = null;
        _clearFoldInline(el);
        _applyListThumbSizeOnce(el);
    }
    for (let i = 0; i < snapLeave.length; i++) {
        const el = snapLeave[i];
        el.classList.add('list-out');
        el.classList.remove('list-folding');
        el.__foldDir = null;
        _clearFoldInline(el);
    }
    if (snapEnter.length) {
        let near = pinTop ? 0 : aIdx;
        if (near === -1) {
            const aDom = domIndex.get(anchor);
            let best = Infinity;
            for (let i = 0; i < afterVisible.length; i++) {
                const d = Math.abs(domIndex.get(afterVisible[i]) - aDom);
                if (d < best) { best = d; near = i; }
            }
        }
        const reach = Math.ceil(vh * 1.5 / 48);
        const nearSet = new Set(afterVisible.slice(Math.max(0, near - reach), near + reach + 1));
        for (let i = 0; i < snapEnter.length; i++) {
            if (nearSet.has(snapEnter[i])) snapEnter[i].style.contentVisibility = 'visible';
        }
    }

    for (let i = 0; i < foldEnter.length; i++) foldEnter[i].style.contentVisibility = 'visible';
    for (let i = 0; i < foldEnter.length; i++) foldEnter[i].__foldTo = foldEnter[i].offsetHeight;
    for (let i = 0; i < foldEnter.length; i++) foldEnter[i].style.removeProperty('content-visibility');
    for (let i = 0; i < foldLeave.length; i++) foldLeave[i].__foldFrom = foldLeave[i].offsetHeight;

    for (let i = 0; i < foldEnter.length; i++) {
        const s = foldEnter[i].style;
        s.maxHeight = '0px'; s.opacity = '0';
        s.marginTop = '0px'; s.marginBottom = '0px';
        s.paddingTop = '0px'; s.paddingBottom = '0px';
    }
    for (let i = 0; i < foldLeave.length; i++) {
        const el = foldLeave[i];
        el.style.maxHeight = el.__foldFrom + 'px';
        el.style.opacity = '1';
    }

    let _pinTopTok = 0;
    if (pinTop) {
        listView.scrollTop = 0;
        _pinTopTok = ++__listHoldToken;
        const o2 = { passive: true, capture: true };
        const cancel = () => {
            __listHoldToken++;
            listView.removeEventListener('wheel', cancel, o2);
            listView.removeEventListener('touchstart', cancel, o2);
            listView.removeEventListener('pointerdown', cancel, o2);
        };
        listView.addEventListener('wheel', cancel, o2);
        listView.addEventListener('touchstart', cancel, o2);
        listView.addEventListener('pointerdown', cancel, o2);
        setTimeout(cancel, 320);
    } else {
        const t1 = anchor.getBoundingClientRect().top;
        const corr = t1 - t0;
        if (Math.abs(corr) > 0.5) listView.scrollTop = Math.max(0, listView.scrollTop + corr);
    }

    const _keepTop = () => { if (_pinTopTok === __listHoldToken && viewMode === 'list' && listView) listView.scrollTop = 0; };

    requestAnimationFrame(() => {
        for (let i = 0; i < foldEnter.length; i++) {
            const el = foldEnter[i], s = el.style;
            s.transition = '';
            s.maxHeight = el.__foldTo + 'px';
            s.opacity = '1';
            s.removeProperty('margin-top'); s.removeProperty('margin-bottom');
            s.removeProperty('padding-top'); s.removeProperty('padding-bottom');
        }
        for (let i = 0; i < foldLeave.length; i++) {
            const s = foldLeave[i].style;
            s.transition = '';
            s.maxHeight = '0px'; s.opacity = '0';
            s.marginTop = '0px'; s.marginBottom = '0px';
            s.paddingTop = '0px'; s.paddingBottom = '0px';
        }
        if (pinTop) _keepTop();
        else _holdListAnchor(anchor, t0, holdMs, safariSnap);
    });

    if (pinTop) {
        setTimeout(_keepTop, 80);
        setTimeout(_keepTop, 240);
    }

    const all = foldEnter.concat(foldLeave);
    const _finishOne = (el) => {
        if (el.__foldDir === 'out') {
            el.classList.add('list-out');
            const ex = el.querySelector('.list-extra');
            if (ex) ex.style.maxHeight = '';
        }
        el.classList.remove('list-folding');
        el.__foldDir = null;
        _clearFoldInline(el);
    };
    for (let i = 0; i < all.length; i++) {
        const el = all[i];
        const onEnd = (ev) => {
            if (ev.target !== el || ev.propertyName !== 'max-height') return;
            el.removeEventListener('transitionend', onEnd);
            _finishOne(el);
        };
        el.addEventListener('transitionend', onEnd);
    }
    _afterIn('list.fold', () => {
        for (let i = 0; i < all.length; i++) _finishOne(all[i]);
        for (let i = 0; i < foldEnter.length; i++) _applyListThumbSizeOnce(foldEnter[i]);
    }, FOLD_MS + 220);

    listOrderIds = afterVisible.map(n => n.getAttribute('data-id'));
    _updateDocTitle();
    _scheduleTagCloudUpdate(true);
    _updateCancelButton();
}

if (listView) {
    const _refreshYearHref = (e) => {
        const a = e.target.closest && e.target.closest('.list-year-link');
        if (a) a.setAttribute('href', _viewAddress('list', { y: a.parentElement.getAttribute('data-year') }));
    };
    listView.addEventListener('pointerover', _refreshYearHref);
    listView.addEventListener('focusin', _refreshYearHref);
    listView.addEventListener('click', (e) => {
        const a = e.target.closest && e.target.closest('.list-year-link');
        if (!a) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const year = a.parentElement.getAttribute('data-year');
        if (listSelectedId) setListSelection(null, false, false, false);
        const h = _viewAddress('list', { y: year });
        if (window.location.hash !== h) history.pushState(null, '', h);
        _scrollListToYear(year, true, false);
    }, true);
    listView.addEventListener('pointerdown', (e) => {
        if (isMobile || e.button !== 0) return;
        const row = e.target.closest('.list-item');
        if (!row || row.classList.contains('selected')) return;
        _ensureListExtra(row);
        const id = row.getAttribute('data-id');
        if (id && !_hasNoImage(id)) _preloadTier(id, 'l').catch(() => {});
    }, { passive: true });

    listView.addEventListener('click', (e) => {
        let itemEl = e.target.closest('.list-item');
        if (itemEl && !isMobile && !itemEl.classList.contains('selected')) {
            const band = _listRowContentBand(itemEl);
            if (band && (e.clientX < band.left || e.clientX > band.right)) itemEl = null;
        }
        if (!itemEl) {
            if (viewMode !== 'list') return;
            _listBackgroundClear();
            return;
        }

        const tagEl = e.target.closest('.list-tags a');
        if (tagEl) {
            e.preventDefault();
            const tag = (tagEl.getAttribute('data-tag') || tagEl.textContent || '').trim();
            if (!tag) return;

            if (searchQuery || searchInput.value.trim()) _clearSearchState();

            activeTag = (activeTag === tag) ? '' : tag;

            const prevSel = listSelectedId;
            listSelectedId = null;
            _applyTagFilterToMap();
            _syncTagToSearchBox();
            _updateCancelButton();

            _animateListFilter(prevSel
                ? { anchorId: prevSel, deselectId: prevSel, holdMs: SLOW_MS + 320 }
                : undefined);

            _writeAddress({ view: 'list', ...(activeTag ? { t: activeTag } : {}) }, true);

            _updateDocTitle();
            return;
        }

        if (e.target.closest('.title-link')) return;

        const id = itemEl.getAttribute('data-id');
        if (!id) return;

        if (itemEl.classList.contains('selected')) {
            const seeA = e.target.closest('.list-seealso a');
            if (seeA) {
                e.preventDefault();
                const to = seeA.getAttribute('data-id');
                const toItem = to ? _getTagItemById()[to] : null;
                if (!toItem) return;
                location.hash = _listItemPassesFilters(toItem) ? _viewAddress('list', { i: to }) : _formatAddress({ view: 'list', i: to });
                return;
            }
            if (e.target.closest('.list-seealso')) return;

            const imgHit = e.target.closest('.list-thumb, .list-thumb-wrap');
            if (imgHit && !itemEl.classList.contains('placeholder-img')) {
                e.preventDefault();
                e.stopPropagation();
                const img = itemEl.querySelector('img.list-thumb');
                if (!img) return;
                openLightboxUnified(img, id);
                return;
            }

            if (e.target.closest('.list-authors, .list-source')) return;
            if (_endsTextSelection()) return;
            const toggleEl = e.target.closest('.list-title');
            if (toggleEl) {
                _deselectListItemFromClick(itemEl, id);
                return;
            }
            if (!e.target.closest('.list-extra')) {
                _deselectListItemFromClick(itemEl, id);
            }
            return;
        }
        if (isMobile) { _openMobileItemDetail(id, 'list'); return; }
        setListSelection(id, true, true, true, true);
    });

    if (!isMobile) {
        listView.addEventListener('mousemove', (e) => {
            _listHoverPtr.x = e.clientX;
            _listHoverPtr.y = e.clientY;
            if (_pending('list.hoverFrame')) return;
            _onFrame('list.hoverFrame', _updateListHoverFromPointer);
        }, { passive: true });
        listView.addEventListener('mouseleave', () => {
            _cancel('list.hoverFrame');
            _setListRowHover(null);
        });
        listView.addEventListener('scroll', () => {
            if (_pending('list.hoverFrame')) return;
            _onFrame('list.hoverFrame', _updateListHoverFromPointer);
        }, { passive: true });
    }
}

window.addEventListener('resize', () => {
    if (viewMode !== 'list' || !listView || _heightOnlyResizeOnTouch() || _modeSwitchAhead()) return;
    const els = listView.querySelectorAll('.list-item');
    for (const el of els) {
        if (el.classList.contains('list-out')) continue;
        _applyListThumbSize(el);
        if (el.classList.contains('selected')) {
            _syncListExtra(el);
            _updateListMetaOffset(el);
        }
    }
}, { passive: true });

function _stepThroughMap(carryId) {
    const carriedQ = (carryId && viewMode === 'monad') ? (searchQuery || '').trim() : '';
    if (viewMode === 'monad' || viewMode === 'search') switchToMapView(false, true, false, isMobile);
    if (carriedQ) _restoreCarriedQuery(carriedQ);
    _cancel('monad.staggerReveal', 'monad.staggerRevealFrame');
}

function switchToListView(updateHash = true, push = true, carry = true) {
    if (infoIsOpen()) closeInfo(false);
    if (viewMode === 'grid') _exitGridView();
    if (lightboxOpen) closeLightbox(true);
    _savedMapCamera = null;
    _cancel('monad.relatedReveal');
    document.body.classList.remove('monad-related-hidden');

    const carryId = !carry ? null
        : (viewMode === 'monad' && selectedMonadId) ? selectedMonadId
        : (viewMode === 'grid' && gridSelectedId) ? gridSelectedId
        : null;

    _stepThroughMap(carryId);

    if (!activeTag && !(searchQuery || '').trim()) {
        zoom = 0;
        panX = 0;
        panY = 0;
    }

    _setViewMode('list');
    document.body.classList.add('list-view');
    if (listView._applyBodyScroller) listView._applyBodyScroller();

    const q = searchInput.value.trim();
    const isTagText = q.startsWith('#');
    document.body.classList.toggle('search-has-query', q.length > 0);
    searchQuery = isTagText ? '' : q;
    searchScores = (!isTagText && q.length >= 2) ? computeSearchScores(q) : {};

    if (carryId) {
        const _ci = _getTagItemById()[carryId];
        if (!(_ci && _listItemPassesFilters(_ci))) {
            _clearSearchState();
            if (activeTag) _clearTagFilterState();
        }
    }
    listSelectedId = null;
    renderList();

    if (carryId) {
        setListSelection(carryId, true, false, updateHash, push);

        _cancelListThumbSizing();
        const _allItems = listView ? listView.querySelectorAll('.list-item') : [];
        for (let i = 0; i < _allItems.length; i++) {
            _applyListThumbSizeOnce(_allItems[i]);
        }

        const _el = _getListItemEl(carryId);
        if (_el && listView) {
            const _extra = _el.querySelector('.list-extra');
            const _grow = _extra ? Math.max(0, _extra.scrollHeight - _extra.offsetHeight) : 0;
            const _finalH = _el.offsetHeight + _grow;

            const _viewH = listView.clientHeight;
            if (_finalH < _viewH * 0.9) {
                listView.scrollTop = Math.max(0, _el.offsetTop - (_viewH - _finalH) / 2);
            } else {
                _scrollListEl(_el, 'top10');
            }

            const _lvTop = listView.getBoundingClientRect().top;
            const _curOffset = _el.getBoundingClientRect().top - _lvTop;
            _holdListAnchor(_el, _curOffset, 900, true);
        }
        purgeHighResImages();
        return;
    }

    if (updateHash) {
        _setHashForCurrentState(push);
    }
    _updateDocTitle();

    if (q.length > 0) searchBox.classList.add('open');
    purgeHighResImages();
    _stubMapBehindPanel();

    _scheduleTagCloudUpdate(true);
}

window.addEventListener('resize', () => {
    if (_heightOnlyResizeOnTouch() || _modeSwitchAhead()) return;
    _holdPanelAnchor(180);
    document.body.classList.add('notransition');
    _cancel('render.notransitionClass');
    isInteracting = true;

    const minZoom = getMinZoom();
    if (zoom < minZoom) zoom = minZoom;

    update();

    if (viewMode === 'monad' && selectedMonadId) {
        const centerArticle = _articleById(selectedMonadId);
        if (centerArticle) {
            centerArticle.classList.remove('monad-text-geom-ready');
            requestAnimationFrame(() => {
                if (viewMode === 'monad' && selectedMonadId) {
                    _measureMonadTextGeometry(centerArticle);
                    update();
                }
            });
        }
    }

    _cancel('render.resize');
    _after('render.resize', () => {
        isInteracting = false;
        document.body.classList.remove('notransition');
    }, 150);
    tagVis.linksSettle(400);
});

function _listResetForModeSwitch() {
    _stopListAnchorScroll();
    __listHoldToken++;
    __listQuickScrollToken++;
    __listAnchorUserAborted = false;
    __deferListThumbSizing = false;
    _panelRestoreY = null;
    _listHoverRow = null;
    listSelectedId = null;
    listOrderIds = [];
    _listDomMode = null;
    _listItemElsCache = null;
    _listExtraBuiltIds.length = 0;
    for (const k in __listExpandedDelta) delete __listExpandedDelta[k];
    for (const k in __listCollapsedH) delete __listCollapsedH[k];
    if (listView) {
        for (const el of [...listView.children]) if (el.id !== 'list-links') el.remove();
        listView.removeAttribute('style');
    }
}

// ---- src/app/grid.js ----
const gridView = document.getElementById('grid-view');
const _gridInner = gridView ? gridView.querySelector('.grid-inner') : null;
const GRID_FADE_MS = MID_MS;
const GRID_COL_BREAKS = [1200, 2100, 3000];
const GRID_MAX_TALL = 1;
const GRID_FILL_RATIO = 3;
const GRID_SEL_AREA = 1 / 3;
let _gridBuilt = false;
let _gridCardById = null;
let _gridCols = 0;
let _gridColW = 0;
let _gridGap = 0;
let _gridRowGap = 0;
let _gridAssign = [];
let _gridPlaced = [];
let _gridLayoutPending = false;
let gridSelectedId = null;
const _gridImageSourceState = new WeakMap();
let _gridImageObserver = null;
const GRID_IMAGE_ROOT_MARGIN = '1000px 0px';

function _gridCardHtml(it) {
    const m = imageMeta[it.id];
    const sw = (m && m.nw) || 4;
    const sh = (m && m.nh) || 3;
    const ph = !!it._isPlaceholderImg;
    const bg = ph ? '' : `;background-color:${_stubFillForId(it.id)}`;
    const ar = sw / sh;
    const tallCap = ar * GRID_MAX_TALL;
    const fRest = ph ? 1 : Math.min(1, Math.sqrt(ar / GRID_FILL_RATIO), tallCap);
    const fSel = ph ? 1 : Math.min(1, Math.sqrt(ar * GRID_SEL_AREA), tallCap);
    const fFill = ph ? 1 : Math.min(1, tallCap);
    const widths = ph ? '' : `;--gridImgRest:${(fRest * 100).toFixed(2)}%;--gridImgSel:${(fSel * 100).toFixed(2)}%;--gridImgFill:${(fFill * 100).toFixed(2)}%`;
    const sub = it.subtitle
        ? `<div class="grid-subtitle">${it.url
            ? `<a class="title-link" href="${_esc(it.url)}" target="_blank" rel="noopener noreferrer">${_esc(it.subtitle)}</a>`
            : _esc(it.subtitle)}</div>`
        : '';
    const authors = it.authors ? `<div class="grid-authors">${_esc(it.authors)}</div>` : '';
    const source = _sourceLine(it);
    const sourceLine = source ? `<div class="grid-source">${_esc(source)}</div>` : '';
    const imgSrc = _smallSrcFor(it.id);
    const fullSrc = ph ? '' : ` data-grid-full-src="${_esc(_imgUrl(it.id))}"`;
    return `<div class="grid-card${ph ? ' placeholder-img' : ''}" data-id="${_esc(it.id)}" tabindex="0">`
        + `<img class="grid-thumb" src="${_esc(imgSrc)}"${fullSrc}${ph ? '' : ' loading="lazy"'} data-id="${_esc(it.id)}" width="${sw}" height="${sh}" style="aspect-ratio:${sw} / ${sh}${bg}${widths}" alt="" decoding="async" draggable="false">`
        + `<div class="grid-text"><div class="grid-title">${it.url ? `<a class="title-link" href="${_esc(it.url)}" target="_blank" rel="noopener noreferrer"><span class="title-text">${_esc(it.shorttitle || it.title || '')}</span></a>` : `<span class="title-text">${_esc(it.shorttitle || it.title || '')}</span>`}</div>${sub}<div class="grid-meta">${authors}${sourceLine}</div></div>`
        + `</div>`;
}

function _gridExtraHtml(it) {
    const byId = _getTagItemById();
    const text = (it.textLines && it.textLines.length)
        ? `<div class="list-text">${_paragraphsHtml(it.textLines)}</div>` : '';
    const tags = (!_tagSidebarEnabled() && it.tags && it.tags.length)
        ? `<div class="list-tags">${it.tags.map(t => `<a data-tag="${_esc(t)}" href="${_esc(_formatAddress({ view: 'grid', t }))}">${_esc(t)}</a>`).join('')}</div>` : '';
    const linked = [...new Set(it.links || [])]
        .map(x => (x || '').toString().trim())
        .filter(id => id && id !== it.id && byId[id]);
    const _taken = new Set(linked);
    const similar = (it.similar || [])
        .map(e => (e && e.id) ? String(e.id) : '')
        .filter(id => id && id !== it.id && byId[id] && !_taken.has(id));
    const _seeOne = (id, isSimilar) =>
        `<a${isSimilar ? ' class="grid-seealso-similar"' : ''} href="${_esc(_formatAddress({ view: 'grid', i: id }))}" data-id="${_esc(id)}"><span class="title-text">${_esc(byId[id].title || byId[id].shorttitle || id)}</span></a>`;
    const seeAlso = (linked.length || similar.length)
        ? `<div class="grid-seealso">${linked.map(id => _seeOne(id, false)).join('')}${similar.map(id => _seeOne(id, true)).join('')}</div>` : '';
    return text + tags + seeAlso;
}

function _gridBuild() {
    if (!_gridInner) return;
    _gridInner.innerHTML = _listChronoItems().map(_gridCardHtml).join('');
    _gridCardById = Object.create(null);
    const els = _gridInner.children;
    for (let i = 0; i < els.length; i++) _gridCardById[els[i].getAttribute('data-id')] = els[i];
    const imgs = _gridInner.querySelectorAll('img.grid-thumb');
    for (let i = 0; i < imgs.length; i++) {
        const img = imgs[i];
        const card = img.closest('.grid-card');
        if (!card || card.classList.contains('placeholder-img')) continue;
        _gridImageSourceState.set(img, {
            smallSrc: img.getAttribute('src') || '',
            fullSrc: img.getAttribute('data-grid-full-src') || '',
            highRes: false,
            failed: false
        });
        img.addEventListener('load', () => {
            const state = _gridImageSourceState.get(img);
            if (state && state.highRes) _gridImageLoaded(img);
        });
        img.addEventListener('error', () => {
            const state = _gridImageSourceState.get(img);
            if (!state || !state.highRes) return;
            state.highRes = false;
            state.failed = true;
            img.loading = 'lazy';
            if (state.smallSrc) img.src = state.smallSrc;
        });
    }
    _gridBuilt = true;
}

function _gridLoadFullImage(img) {
    const state = img && _gridImageSourceState.get(img);
    if (!state || !state.fullSrc || state.highRes || state.failed) return;
    state.highRes = true;
    img.loading = 'eager';
    img.src = state.fullSrc;
}

function _gridUseSmallImage(img) {
    const state = img && _gridImageSourceState.get(img);
    if (!state || !state.highRes) return;
    state.highRes = false;
    img.loading = 'lazy';
    if (state.smallSrc) img.src = state.smallSrc;
}

function _gridStartImageObserver() {
    if (!_gridInner) return;
    const imgs = _gridInner.querySelectorAll('img.grid-thumb');
    if (typeof IntersectionObserver !== 'function') {
        for (let i = 0; i < imgs.length; i++) _gridLoadFullImage(imgs[i]);
        return;
    }
    if (!_gridImageObserver) {
        _gridImageObserver = new IntersectionObserver((entries) => {
            const active = document.body.classList.contains('grid-view');
            for (const entry of entries) {
                const img = entry.target;
                if (!active) {
                    _gridUseSmallImage(img);
                    continue;
                }
                const id = img.getAttribute('data-id');
                if (entry.isIntersecting || id === gridSelectedId) {
                    _gridLoadFullImage(img);
                } else {
                    _gridUseSmallImage(img);
                }
            }
        }, { root: null, rootMargin: GRID_IMAGE_ROOT_MARGIN, threshold: 0 });
    }
    for (let i = 0; i < imgs.length; i++) {
        if (!_gridImageSourceState.has(imgs[i])) continue;
        _gridImageObserver.unobserve(imgs[i]);
        _gridImageObserver.observe(imgs[i]);
    }
}

function _gridStopImageObserver() {
    if (_gridImageObserver) {
        _gridImageObserver.disconnect();
        _gridImageObserver = null;
    }
    if (!_gridInner) return;
    const imgs = _gridInner.querySelectorAll('img.grid-thumb');
    for (let i = 0; i < imgs.length; i++) _gridUseSmallImage(imgs[i]);
}

function _gridDur() {
    const move = _cssMs('--slowTrans', SLOW_MS);
    const fold = _cssMs('--midTrans', 400);
    return { move, fold, enterEnd: Math.max(move, _cssMs('--slowTrans', SLOW_MS)) };
}

function renderGrid(animate, resized) {
    if (!_gridInner) return;
    if (!_gridBuilt) { _gridBuild(); animate = false; }
    if (animate) {
        const reduced = _prefersReducedMotion();
        animate = (viewMode === 'grid') && !reduced && !_still();
    }
    const byId = _getTagItemById();
    const els = _gridInner.children;
    const entering = [];
    for (let i = 0; i < els.length; i++) {
        const el = els[i];
        const it = byId[el.getAttribute('data-id')];
        const pass = !!(it && _listItemPassesFilters(it));
        const wasOut = el.classList.contains('grid-out');
        if (pass) {
            el.classList.remove('grid-leaving', 'grid-out');
            if (wasOut && animate) entering.push(el);
        } else if (!wasOut) {
            if (animate) {
                el.classList.add('grid-leaving');
            } else {
                el.classList.remove('grid-leaving');
                el.classList.add('grid-out');
            }
        }
    }
    if (gridSelectedId) {
        const sel = _gridCardById[gridSelectedId];
        if (!sel || sel.classList.contains('grid-out') || sel.classList.contains('grid-leaving')) _gridSetSelected(null);
    }
    for (let i = 0; i < entering.length; i++) {
        entering[i].classList.remove('grid-entering');
        entering[i].classList.add('grid-entering');
    }
    _gridLayout(animate, animate ? resized : null);
    if (animate) {
        _after('grid.leave', () => {
            const out = _gridInner.querySelectorAll('.grid-card.grid-leaving');
            for (let i = 0; i < out.length; i++) {
                out[i].classList.remove('grid-leaving');
                out[i].classList.add('grid-out');
            }
        }, _gridDur().fold + 20);
        _after('grid.enter', () => {
            const inn = _gridInner.querySelectorAll('.grid-card.grid-entering');
            for (let i = 0; i < inn.length; i++) inn[i].classList.remove('grid-entering');
        }, _gridDur().enterEnd + 40);
    } else {
        _cancel('grid.leave', 'grid.enter');
        const inn = _gridInner.querySelectorAll('.grid-card.grid-entering, .grid-card.grid-leaving');
        for (let i = 0; i < inn.length; i++) inn[i].classList.remove('grid-entering', 'grid-leaving');
    }
    _scheduleTagCloudUpdate(true);
}

function _gridColCount() {
    if (isMobile) return (window.innerWidth > window.innerHeight) ? 3 : 2;
    return 2 + GRID_COL_BREAKS.filter(w => window.innerWidth >= w).length;
}

function _gridRestArea() {
    const W = _gridInner ? _gridInner.clientWidth : 0;
    const gap = _cssLengthPx(gridView, '--gridColGap') || 16;
    const cols = _gridColCount();
    const colW = Math.max(0, (W - gap * (cols - 1)) / cols);
    return colW * colW / GRID_FILL_RATIO;
}

function _gridRestHeight(el) {
    const h = el.offsetHeight;
    if (!el.classList.contains('grid-closing')) return h;
    const extra = el.querySelector('.grid-extra');
    return extra ? h - extra.offsetHeight : h;
}

function _gridLayout(animate, resized) {
    _gridLayoutPending = false;
    if (!_gridInner || !_gridBuilt) return;
    _gridStopMoving();
    const W = _gridInner.clientWidth;
    if (!W) return;
    _gridGap = _cssLengthPx(gridView, '--gridColGap') || 16;
    _gridRowGap = _cssLengthPx(gridView, '--gridRowGap') || 24;
    _gridCols = _gridColCount();
    _gridColW = (W - _gridGap * (_gridCols - 1)) / _gridCols;
    _gridInner.style.setProperty('--gridColW', _gridColW + 'px');
    _gridInner.style.setProperty('--gridSpanW', (2 * _gridColW + _gridGap) + 'px');

    const cards = [];
    const els = _gridInner.children;
    for (let i = 0; i < els.length; i++) {
        if (!els[i].classList.contains('grid-out') && !els[i].classList.contains('grid-leaving')) cards.push(els[i]);
    }
    const selEl = (gridSelectedId && _gridCardById) ? _gridCardById[gridSelectedId] : null;
    if (selEl) selEl.classList.remove('selected');
    const hs = new Array(cards.length);
    for (let i = 0; i < cards.length; i++) hs[i] = _gridRestHeight(cards[i]);
    if (selEl) selEl.classList.add('selected');
    const colH = new Array(_gridCols).fill(0);
    const assign = new Array(cards.length);
    for (let i = 0; i < cards.length; i++) {
        let c = 0;
        for (let k = 1; k < _gridCols; k++) {
            if (colH[k] < colH[c] - 1) c = k;
        }
        assign[i] = { el: cards[i], id: cards[i].getAttribute('data-id'), col: c };
        colH[c] += hs[i] + _gridRowGap;
    }
    _gridAssign = assign;
    _gridPosition(!!animate, resized);
}

function _gridSpanStart(col, colH) {
    if (_gridCols < 2) return 0;
    const cand = [];
    if (col <= _gridCols - 2) cand.push(col);
    if (col >= 1) cand.push(col - 1);
    let best = cand[0];
    for (let i = 1; i < cand.length; i++) {
        const c = cand[i];
        if (Math.max(colH[c], colH[c + 1]) < Math.max(colH[best], colH[best + 1]) - 0.5) best = c;
    }
    return best;
}

function _gridPosition(animate, resized, scoped = false) {
    if (!_gridInner) return;
    _gridStopMoving();
    const n = _gridAssign.length;
    const hs = new Array(n);
    for (let i = 0; i < n; i++) hs[i] = _gridRestHeight(_gridAssign[i].el);
    const scope = (animate && scoped) ? _gridMoveScope(resized) : null;
    if (animate) {
        if (resized) {
            for (let i = 0; i < resized.length; i++) {
                const r = resized[i];
                r.el.style.width = r.fromW + 'px';
                if (r.sq) r.sq.style.width = r.sqW;
                for (const [node, fs, mt] of (r.text || [])) {
                    if (fs) node.style.fontSize = fs;
                    node.style.marginTop = mt;
                }
            }
            void _gridInner.offsetWidth;
        }
        if (scope) {
            _after('grid.moving', _gridStopMoving, _gridDur().move + 40);
        } else {
            _gridInner.classList.add('grid-moving');
            _after('grid.moving', () => _gridInner.classList.remove('grid-moving'), _gridDur().move + 40);
        }
    }
    const colH = new Array(_gridCols).fill(0);
    const placed = new Array(n);
    for (let i = 0; i < n; i++) {
        const a = _gridAssign[i];
        let c = a.col;
        let y;
        if (a.el.classList.contains('selected')) {
            c = _gridSpanStart(a.col, colH);
            y = Math.max(colH[c], colH[c + 1]);
            colH[c] = colH[c + 1] = y + hs[i] + _gridRowGap;
        } else {
            y = colH[c];
            colH[c] = y + hs[i] + _gridRowGap;
        }
        const x = c * (_gridColW + _gridGap);
        const tf = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
        if (scope && (scope.always.has(a.el) || (a.el.style.transform !== tf && scope.near(a.id, y, hs[i])))) {
            a.el.classList.add('grid-move');
            _gridMoveEls.push(a.el);
        }
        a.el.style.transform = tf;
        placed[i] = { id: a.id, el: a.el, y, h: hs[i], col: c, span: a.el.classList.contains('selected') ? 2 : 1 };
    }
    if (animate && resized) {
        for (let i = 0; i < resized.length; i++) {
            const r = resized[i];
            r.el.style.removeProperty('width');
            if (r.sq) r.sq.style.removeProperty('width');
            for (const [node] of (r.text || [])) {
                node.style.removeProperty('font-size');
                node.style.removeProperty('margin-top');
            }
        }
    }
    _gridPlaced = placed;
    _gridInner.style.height = Math.max(0, Math.max(0, ...colH) - _gridRowGap) + 'px';
}

let _gridPositionPending = false;
function _scheduleGridPosition() {
    if (_gridPositionPending || !_gridBuilt) return;
    _gridPositionPending = true;
    requestAnimationFrame(() => {
        _gridPositionPending = false;
        _gridPosition(false);
    });
}

function _scheduleGridLayout() {
    if (_gridLayoutPending || !_gridBuilt) return;
    _gridLayoutPending = true;
    requestAnimationFrame(() => _gridLayout(false));
}

function _gridCardsNear(margin) {
    const out = [];
    if (!gridView || !_gridInner) return out;
    const viewH = gridView.clientHeight;
    const top = gridView.scrollTop - _gridInner.offsetTop - margin * viewH;
    const bottom = top + viewH * (1 + 2 * margin);
    for (let i = 0; i < _gridPlaced.length; i++) {
        const p = _gridPlaced[i];
        if (p.y + p.h >= top && p.y <= bottom) out.push(p);
    }
    return out;
}

function _gridVisibleIds() {
    return _gridCardsNear(0).map(p => p.id);
}

function _gridBusy() {
    return _stubBridgeActive || _modeBridgeInFlight || _viewTransitionActive()
        || _gridIsMoving();
}

function _gridImageLoaded(img) {
    const el = img && img.closest('.grid-card');
    if (!el || el.classList.contains('placeholder-img')) return;

    const applyNatural = () => {
        const nat = img.naturalWidth || 0;
        const natH = img.naturalHeight || 0;
        if (!nat || !natH) return;
        const shown = img.getBoundingClientRect();
        img.style.aspectRatio = nat + ' / ' + natH;
        if (Math.abs(shown.width * natH / nat - shown.height) > 0.5) _scheduleGridPosition();
    };

    if (_gridBusy()) {
        clearTimeout(el._gridNatTimer);
        const retry = () => {
            el._gridNatTimer = null;
            if (_gridBusy()) {
                el._gridNatTimer = setTimeout(retry, 200);
                return;
            }
            applyNatural();
        };
        el._gridNatTimer = setTimeout(retry, _gridDur().move + 60);
    } else {
        applyNatural();
    }
}

function _gridCardScrollTop(id) {
    const p = _gridPlaced.find(q => q.id === id);
    if (!p || !gridView) return null;
    const y = _gridInner.offsetTop + p.y;
    const viewH = gridView.clientHeight;
    const band = isMobile ? _mobileSelectionTopPx() : viewH * 0.1;
    return Math.max(0, (p.h < viewH * 0.9) ? (y + p.h / 2 - viewH / 2) : (y - band));
}

function _gridScrollToCard(id, smooth = false) {
    const top = _gridCardScrollTop(id);
    if (top === null) return false;
    if (smooth) gridView.scrollTo({ top, behavior: SCROLL_BEHAVIOR });
    else gridView.scrollTop = top;
    return true;
}

const GRID_HOLD_MS = 1400;
function _gridHoldCardInView(id) {
    _cancel('grid.holdCard');
    if (!gridView || !id || isMobile) return;
    const until = performance.now() + GRID_HOLD_MS;
    const release = () => {
        _cancel('grid.holdCard');
        window.removeEventListener('wheel', release);
        window.removeEventListener('pointerdown', release);
        window.removeEventListener('keydown', release);
    };
    window.addEventListener('wheel', release, { passive: true });
    window.addEventListener('pointerdown', release, { passive: true });
    window.addEventListener('keydown', release);
    const tick = () => {
        if (viewMode !== 'grid' || gridSelectedId !== id) { release(); return; }
        const want = _gridCardScrollTop(id);
        if (want === null) { release(); return; }
        if (Math.abs(gridView.scrollTop - want) > 2) gridView.scrollTop = want;
        if (performance.now() < until) _after('grid.holdCard', tick, 90);
        else release();
    };
    _after('grid.holdCard', tick, 90);
}

function _gridEnsureCardVisible(id) {
    const p = _gridPlaced.find(q => q.id === id);
    if (!p || !gridView) return;
    const y = _gridInner.offsetTop + p.y;
    const viewH = gridView.clientHeight;
    const band = isMobile ? _mobileSelectionTopPx() : viewH * 0.1;
    const cur = gridView.scrollTop;
    let target = cur;
    if (y < cur + band) target = y - band;
    else if (y + p.h > cur + viewH - band) target = Math.min(y - band, y + p.h - viewH + band);
    if (Math.abs(target - cur) > 2) gridView.scrollTo({ top: Math.max(0, target), behavior: SCROLL_BEHAVIOR });
}

function _gridScrollToTop() {
    if (_panelRestoreY !== null) return;
    if (gridView) gridView.scrollTop = 0;
}

function _panelScrollKey(e) {
    const el = (viewMode === 'grid') ? gridView : listView;
    if (!el) return;
    const ae = document.activeElement;
    const tag = ae ? ae.tagName : '';
    if (ae && (tag === 'INPUT' || tag === 'TEXTAREA' || ae.isContentEditable)) return;
    e.preventDefault();
    const page = Math.max(120, Math.floor(el.clientHeight * 0.9));
    const step = Math.max(80, Math.floor(el.clientHeight * 0.2));
    let top = el.scrollTop;
    switch (e.key) {
        case ' ': top += e.shiftKey ? -page : page; break;
        case 'PageDown': top += page; break;
        case 'PageUp': top -= page; break;
        case 'ArrowDown': top += step; break;
        case 'ArrowUp': top -= step; break;
        case 'Home': top = 0; break;
        case 'End': top = el.scrollHeight; break;
        default: return;
    }
    el.scrollTo({ top: Math.max(0, top), behavior: SCROLL_BEHAVIOR });
    if (viewMode === 'list') _scheduleTagCloudUpdate(false);
}

function _gridSetSelected(id) {
    if (gridSelectedId && _gridCardById && _gridCardById[gridSelectedId]) {
        const _prev = _gridCardById[gridSelectedId];
        const _extra = _prev.querySelector('.grid-extra');
        if (_extra) _prev.style.setProperty('--gridExtraH', _extra.offsetHeight + 'px');
        _prev.classList.remove('selected');
        _prev.classList.add('grid-closing');
        _cancel('grid.closing.' + gridSelectedId);
        const _closingId = gridSelectedId;
        _after('grid.closing.' + _closingId, () => {
            const c = _gridCardById && _gridCardById[_closingId];
            if (c && !c.classList.contains('selected')) {
                c.classList.remove('grid-closing');
                c.style.removeProperty('--gridExtraH');
            }
        }, _cssMs('--slowTrans') + 60);
    }
    gridSelectedId = id || null;
    _updateCancelButton();
    if (!gridSelectedId || !_gridCardById) return;
    const el = _gridCardById[gridSelectedId];
    if (!el) { gridSelectedId = null; return; }
    let extra = el.querySelector('.grid-extra');
    if (!extra) {
        const it = _getTagItemById()[gridSelectedId];
        extra = document.createElement('div');
        extra.className = 'grid-extra';
        extra.innerHTML = it ? _gridExtraHtml(it) : '';
        el.appendChild(extra);
    }
    el.classList.add('selected');
    _gridLoadFullImage(el.querySelector('img.grid-thumb'));
    el.classList.remove('grid-closing');
}

function _gridSelect(id, opts) {
    if (isMobile && id && id !== gridSelectedId) { _openMobileItemDetail(id, 'grid'); return; }
    opts = opts || {};
    const next = (id && id !== gridSelectedId) ? id : null;
    if (next === gridSelectedId) return;
    const animate = opts.animate !== false && !isMobile;
    const resized = animate ? _gridCaptureResized([gridSelectedId, next]) : [];
    _gridSetSelected(next);
    _gridPosition(animate, resized, true);
    if (next) {
        if (opts.scroll === 'center') _gridScrollToCard(next);
        else if (opts.scroll !== false) _gridEnsureCardVisible(next);
    }
    if (opts.updateHash !== false) _setHashForCurrentState(opts.push !== false);
    _updateDocTitle();
    _updateCancelButton();
    tagVis.updateAfterTransition();
}

function _gridCaptureResized(ids) {
    const resized = [];
    if (!_gridCardById) return resized;
    for (const cid of ids) {
        const el = cid ? _gridCardById[cid] : null;
        if (!el || resized.some(r => r.el === el)) continue;
        const text = [];
        el.querySelectorAll('.grid-text, .grid-title, .grid-subtitle, .grid-meta, .grid-source').forEach((node) => {
            const cs = getComputedStyle(node);
            const ownSize = !node.classList.contains('grid-text') && !node.classList.contains('grid-source');
            text.push([node, ownSize ? cs.fontSize : '', cs.marginTop]);
        });
        const sq = el.querySelector('.grid-thumb');
        resized.push({ el, fromW: el.offsetWidth, text, sq, sqW: sq ? getComputedStyle(sq).width : '' });
    }
    return resized;
}

function _gridStopMoving() {
    if (!_gridInner || !_gridIsMoving()) return;
    _cancel('grid.moving');
    _gridInner.classList.remove('grid-moving');
    for (let i = 0; i < _gridMoveEls.length; i++) _gridMoveEls[i].classList.remove('grid-move');
    _gridMoveEls = [];
}

let _gridMoveEls = [];

function _gridIsMoving() {
    return !!(_gridInner && (_gridInner.classList.contains('grid-moving') || _gridMoveEls.length));
}

function _gridMoveScope(resized) {
    const always = new Set((resized || []).map(r => r.el));
    const prevY = Object.create(null);
    for (let i = 0; i < _gridPlaced.length; i++) prevY[_gridPlaced[i].id] = _gridPlaced[i].y;
    const viewH = gridView ? gridView.clientHeight : 0;
    const viewTop = gridView ? gridView.scrollTop - _gridInner.offsetTop : 0;
    const bands = [[viewTop - viewH, viewTop + 2 * viewH]];
    const sel = gridSelectedId ? _gridPlaced.find(p => p.id === gridSelectedId) : null;
    if (sel) bands.push([sel.y - 1.5 * viewH, sel.y + sel.h + 1.5 * viewH]);
    const hits = (y, h) => bands.some(([t, b]) => y + h >= t && y <= b);
    return {
        always,
        near: (id, y, h) => !viewH || hits(y, h) || (id in prevY && hits(prevY[id], h)),
    };
}

function switchToGridView(updateHash = true, push = true, carry = true) {
    if (infoIsOpen()) closeInfo(false);
    if (viewMode === 'grid') return;
    if (lightboxOpen) closeLightbox(true);
    _cancel('monad.relatedReveal');
    document.body.classList.remove('monad-related-hidden');

    const carryId = !carry ? null
        : (viewMode === 'monad' && selectedMonadId) ? selectedMonadId
        : (viewMode === 'list' && listSelectedId) ? listSelectedId
        : null;
    const fromList = (viewMode === 'list');

    _stepThroughMap(carryId);

    _savedMapCamera = null;
    if (!activeTag && !(searchQuery || '').trim()) {
        zoom = 0;
        panX = 0;
        panY = 0;
    }

    _setViewMode('grid');
    _gridWake();
    document.body.classList.add('grid-view');
    if (gridView._applyBodyScroller) gridView._applyBodyScroller();

    if (fromList) {
        listSelectedId = null;
        _after('grid.leaveList', () => {
            if (viewMode === 'grid') document.body.classList.remove('list-view');
        }, GRID_FADE_MS);
    }

    let q = searchInput.value.trim();
    const isTagText = q.startsWith('#');
    document.body.classList.toggle('search-has-query', q.length > 0);
    searchQuery = isTagText ? '' : q;
    searchScores = (!isTagText && q.length >= 2) ? computeSearchScores(q) : {};
    if (carryId) {
        const _ci = _getTagItemById()[carryId];
        if (!(_ci && _listItemPassesFilters(_ci))) {
            _clearSearchState();
            if (activeTag) _clearTagFilterState();
            q = '';
        }
    }

    _gridSetSelected(null);
    renderGrid();
    if (carryId && _gridCardById && _gridCardById[carryId] && !_gridCardById[carryId].classList.contains('grid-out')) {
        _gridSelect(carryId, { animate: false, scroll: 'center', updateHash: false });
    } else {
        _gridScrollToTop();
    }

    if (updateHash) _setHashForCurrentState(push);
    _updateDocTitle();
    _updateCancelButton();
    if (q.length > 0) searchBox.classList.add('open');
    purgeHighResImages();
    _gridStartImageObserver();
    _stubMapBehindPanel();
    tagVis.updateAfterTransition();
}

function _exitGridView() {
    _cancel('grid.leaveList', 'grid.images');
    _gridStopImageObserver();
    document.body.classList.remove('grid-view');
    _after('grid.dormant', _gridGoDormant, GRID_FADE_MS + 60);
}

function _gridGoDormant() {
    if (gridView && !document.body.classList.contains('grid-view')) gridView.classList.add('grid-dormant');
}
function _gridWake() {
    _cancel('grid.dormant');
    if (gridView) gridView.classList.remove('grid-dormant');
}
_gridGoDormant();

function _gridFilterChanged(push) {
    _gridSetSelected(null);
    _gridScrollToTop();
    renderGrid(true);
    _commitFilterChange(push);
}

function _gridSelectFromClick(id) {
    if (isMobile) { _openMobileItemDetail(id, 'grid'); return; }
    _gridSelect(id);
}

function _gridClearSelectionAndFilter(push) {
    if (viewMode !== 'grid') return false;
    const hadSel = !!gridSelectedId;
    const hadSearch = !!(searchQuery || '').trim() || !!(searchInput && searchInput.value.trim());
    const hadTag = !!(activeTag || '').trim();
    if (hadSel && (hadSearch || hadTag)) {
        const resized = isMobile ? [] : _gridCaptureResized([gridSelectedId]);
        if (hadSearch) { _clearSearchState(); if (searchInput) searchInput.blur(); }
        if (hadTag) _clearTagFilterState();
        _gridSetSelected(null);
        renderGrid(true, resized);
        _commitFilterChange(push);
    } else if (hadSel) {
        _gridSelect(null, { push });
    } else if (hadSearch) {
        closeSearch();
    } else if (hadTag) {
        _clearTagFilterKeepView(push);
    } else {
        return false;
    }
    return true;
}

function _gridStepSelection(dir) {
    if (viewMode !== 'grid' || !gridSelectedId || !_gridAssign.length) return;
    const idx = _gridAssign.findIndex(a => a.id === gridSelectedId);
    if (idx === -1) return;
    const next = _gridAssign[idx + dir];
    if (!next) return;
    _gridSelect(next.id, { push: false });
}

function _gridStepSelectionVertical(dir) {
    if (viewMode !== 'grid' || !gridSelectedId || !_gridPlaced.length) return;
    const cur = _gridPlaced.find(p => p.id === gridSelectedId);
    if (!cur) return;
    const a0 = cur.col, a1 = cur.col + cur.span - 1;
    let best = null, bestD = Infinity;
    for (let i = 0; i < _gridPlaced.length; i++) {
        const p = _gridPlaced[i];
        if (p.id === cur.id) continue;
        if ((p.col + p.span - 1) < a0 || p.col > a1) continue;
        const d = (p.y - cur.y) * dir;
        if (d <= 0) continue;
        if (d < bestD) { bestD = d; best = p; }
    }
    if (best) _gridSelect(best.id, { push: false });
}

if (_gridInner) {
    gridView.addEventListener('click', (e) => {
        if (viewMode !== 'grid') return;
        const card = e.target.closest('.grid-card');
        if (!card) {
            _gridClearSelectionAndFilter(true);
            return;
        }
        const id = card.getAttribute('data-id');
        if (!id) return;

        const tagEl = e.target.closest('.list-tags a');
        if (tagEl) {
            e.preventDefault();
            _toggleTagFilter((tagEl.getAttribute('data-tag') || '').trim(), true);
            return;
        }
        const seeEl = e.target.closest('.grid-seealso a');
        if (seeEl) {
            e.preventDefault();
            const to = seeEl.getAttribute('data-id');
            if (!to || !_gridCardById[to]) return;
            if (!_gridCardById[to].classList.contains('grid-out')) {
                _gridSelect(to, { scroll: 'center' });
            } else {
                const resized = isMobile ? [] : _gridCaptureResized([gridSelectedId, to]);
                _clearSearchState();
                _clearTagFilterState();
                _gridSetSelected(to);
                renderGrid(true, resized);
                            _gridScrollToCard(to);
                _setHashForCurrentState(true);
                _updateDocTitle();
                _updateCancelButton();
            }
            return;
        }
        if (e.target.closest('.title-link')) return;

        if (card.classList.contains('selected')) {
            if (e.target.closest('.grid-thumb') && !card.classList.contains('placeholder-img')) {
                openLightboxUnified(card.querySelector('img.grid-thumb'), id);
                return;
            }
            if (_endsTextSelection()) return;
            if (!e.target.closest('.grid-extra, .grid-subtitle, .grid-meta')) _gridSelect(null);
            return;
        }
        _gridSelectFromClick(id);
    });
    if (!isMobile) {
        gridView.addEventListener('pointerover', (e) => {
            if (typeof _setItemPeek !== 'function') return;
            const card = e.target.closest && e.target.closest('.grid-card');
            const from = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('.grid-card') : null;
            if (card === from) return;
            _setItemPeek(card ? card.getAttribute('data-id') : '');
        });
        gridView.addEventListener('pointerout', (e) => {
            if (typeof _setItemPeek !== 'function') return;
            const card = e.target.closest && e.target.closest('.grid-card');
            if (!card) return;
            const to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('.grid-card') : null;
            if (to === card) return;
            if (!to) _setItemPeek('');
        });
    }

    gridView.addEventListener('keydown', (e) => {
        const card = e.target.closest && e.target.closest('.grid-card');
        if (!card || e.target !== card || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        e.stopPropagation();
        _gridSelectFromClick(card.getAttribute('data-id'));
    });
    gridView.addEventListener('mousedown', (e) => {
        const card = e.target.closest('.grid-card');
        if (!card) return;
        if (e.target.closest('.grid-extra, a')) return;
        if (card.classList.contains('selected') && e.target.closest('.grid-meta')) return;
        e.preventDefault();
    });
    const _onGridScroll = () => {
        _scheduleTagCloudUpdate(false);
    };
    gridView.addEventListener('scroll', _onGridScroll, { passive: true });
    document.addEventListener('scroll', () => {
        if (document.body.classList.contains('grid-view')) _onGridScroll();
    }, { passive: true });
    if (typeof ResizeObserver === 'function') {
        let _gridLastW = 0;
        new ResizeObserver(() => {
            const w = _gridInner.clientWidth;
            if (w === _gridLastW) return;
            _gridLastW = w;
            _scheduleGridLayout();
        }).observe(_gridInner);
    }
    window.addEventListener('resize', () => { if (!_heightOnlyResizeOnTouch() && !_modeSwitchAhead()) _scheduleGridLayout(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(_scheduleGridLayout).catch(() => {});
}

function _gridResetForModeSwitch() {
    _gridStopImageObserver();
    if (_gridInner) {
        _gridInner.innerHTML = '';
        _gridInner.removeAttribute('style');
    }
    _gridBuilt = false;
    _gridCardById = null;
    _gridCols = _gridColW = _gridGap = _gridRowGap = 0;
    _gridAssign = [];
    _gridPlaced = [];
    _gridLayoutPending = false;
    _gridPositionPending = false;
    gridSelectedId = null;
}

// ---- src/app/item.js ----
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

    const scrollEl = document.scrollingElement || document.documentElement;
    const scrollTop = (scrollEl && scrollEl.scrollTop) || document.body.scrollTop || document.documentElement.scrollTop || 0;

    const detailsBottom = details.getBoundingClientRect().bottom + scrollTop;

    const _detailCs = getComputedStyle(details);
    let _lineHeightPx = parseFloat(_detailCs.lineHeight);
    if (!Number.isFinite(_lineHeightPx)) _lineHeightPx = (parseFloat(_detailCs.fontSize) || 16) * 1.5;
    const tailPad = Math.max(0, 80 - _lineHeightPx * 1.5);
    const requiredPad = Math.ceil(Math.max(0, detailsBottom - vh + tailPad));
    if (growOnly && requiredPad <= (parseFloat(mainEl.style.paddingBottom) || 0)) return;

    mainEl.style.paddingBottom = requiredPad + 'px';
}

function _earlyMobileItemDetailScrollSpace() {
    requestAnimationFrame(() => requestAnimationFrame(() => updateMobileItemDetailScrollSpace(true)));
}

document.addEventListener('click', (e) => {
    if (!isMobile || viewMode !== 'monad') return;
    const a = e.target.closest && e.target.closest('.detail-fields .tags a, .detail-fields .seealso a');
    if (!a) return;
    const panel = _detailPanelPrefix();
    if (!panel) return;
    if (panel === 'map') {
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

function _openMobileItemDetail(id, panel) {
    const hash = _viewAddress(panel, { i: id });
    if (window.location.hash !== hash) history.pushState(null, '', hash);
    _enterMobileItemDetail(id, true);
}

function _enterMobileItemDetail(id, animate) {
    const enter = (anim) => {
        const fromPanel = (viewMode === 'list' || viewMode === 'grid');
        if (fromPanel) {
            _panelScrollY[viewMode] = (document.scrollingElement && document.scrollingElement.scrollTop) || 0;
        }
        switchToMonadView(id, false, fromPanel ? false : anim);
    };
    if (animate && _itemBridge(id, () => enter(false), true)) return;
    enter(animate);
}

let _itemBridgeBusy = false;

function _viewPicture(id) {
    if (viewMode === 'grid') return document.querySelector('#grid-view img.grid-thumb[data-id="' + CSS.escape(id) + '"]');
    if (viewMode === 'list') return document.querySelector('#list-view img.list-thumb[data-id="' + CSS.escape(id) + '"]');
    const article = _articleById(id);
    return article ? article.querySelector('img') : null;
}

function _itemBridgeRect(img) {
    if (!img) return null;
    const r = img.getBoundingClientRect();
    if (!(r.width > 0.5 && r.height > 0.5)) return null;
    if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return null;
    return r;
}

function _finishMapMotion() {
    const main = document.querySelector('main');
    if (!main || typeof document.getAnimations !== 'function') return;
    const anims = document.getAnimations();
    for (let i = 0; i < anims.length; i++) {
        const a = anims[i];
        const t = a.effect && a.effect.target;
        if (!t || a.transitionProperty === undefined || !main.contains(t)) continue;
        try { a.finish(); } catch (e) {  }
    }
}

function _itemBridge(id, doSwitch, entering) {
    if (!isMobile || _still() || _itemBridgeBusy || !_appBooted || _prefersReducedMotion()) return false;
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
    _after('item.bridge', () => {
        try { doSwitch(); } catch (err) { veil.classList.remove('on'); finish(null); throw err; }
        const t0 = performance.now();
        const arrived = () => !entering || (viewMode === 'monad' && selectedMonadId === id) || performance.now() - t0 > 3000;
        const land = () => {
            if (!arrived()) { _after('item.bridge', land, 50); return; }
            if (entering) _settleMonadCentre();
            else _finishMapMotion();
            const toImg = _viewPicture(id), to = fly ? _itemBridgeRect(toImg) : null;
            if (to) {
                toImg.classList.add('trail-lift');
                if (toImg.complete && toImg.naturalWidth > 1 && (toImg.currentSrc || toImg.src)) fly.src = toImg.currentSrc || toImg.src;
                const box = (r) => ({ left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
                place(to);
                if (fly.animate) fly.animate([box(from), box(to)], { duration: moveMs, easing: 'ease-in-out' });
            } else if (fly) {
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

function _itemResetForModeSwitch() {
    if (_monadScrollRO) _monadScrollRO.disconnect();
    _monadScrollObserved = null;
    const mainEl = document.querySelector('main');
    if (mainEl) mainEl.style.paddingBottom = '';
}

// ---- src/app/tag.js ----
let _tagCloudLast = 0;
let _tagCloudNeeds = false;

let _tagCloudHoldUntil = 0;
function _holdTagCloud(ms) {
    const now = performance.now();
    _tagCloudHoldUntil = Math.max(_tagCloudHoldUntil, now + Math.max(0, ms || 0));
}

function _tagCloudNeedsGeometry() {
    if (viewMode === 'monad') return false;
    if (viewMode === 'map' && !(searchQuery || '').trim() && zoom <= getMinZoom() + 0.001) return false;
    return true;
}

let _tagChangeQuietUntil = 0;
const TAG_CHANGE_QUIET_MS = SLOW_MS + 120;
function _quietTagCloudForFilterChange() {
    _tagChangeQuietUntil = performance.now() + TAG_CHANGE_QUIET_MS;
}

const TAGCLOUD_SETTLE_MS = 140;
function _requestTagCloudSettle() {
    if (!document.body.classList.contains('map-interacting')) {
        document.body.classList.add('map-interacting');
    }
    _cancel('tag.cloudSettle');
    _after('tag.cloudSettle', () => {
        document.body.classList.remove('map-interacting');
        _scheduleTagCloudUpdate(true);
    }, TAGCLOUD_SETTLE_MS);
}

const TAGCLOUD_ANIMATING_MS = SLOW_MS + 90;

function _markTagCloudAnimating() {
    if (!document.body.classList.contains('tagcloud-animating')) {
        document.body.classList.add('tagcloud-animating');
    }
    _cancel('tag.cloudAnimating');
    _after('tag.cloudAnimating', () => {
        document.body.classList.remove('tagcloud-animating');
    }, TAGCLOUD_ANIMATING_MS);
}

function _scheduleTagCloudUpdateAfterTransition() {
    _cancel('tag.cloudAfterTrans');
    const busy = () => document.body.classList.contains('animated')
        || document.body.classList.contains('zoom-animating')
        || _stubBridgeActive || _modeBridgeInFlight
        || _gridIsMoving()
        || (viewMode === 'list' && performance.now() < _tagCloudHoldUntil)
        || performance.now() < _tagChangeQuietUntil;
    _afterSettled('tag.cloudAfterTrans', () => {
    _tagChangeQuietUntil = 0;
    _scheduleTagCloudUpdate(true);
    }, { busy, capMs: 2000, stepMs: 45 });
}

function _updateTagCloudIfKnown() {
    if (_tagCloudNeedsGeometry()) return;
    _scheduleTagCloudUpdate(true);
}

function _setTagCloudActiveOnly() {
    if (!_tagChipByTag || !_tagChipByTag.size) return;
    const t = (activeTag || '').trim();
    _tagChipByTag.forEach((el, tag) => {
        const on = !!t && tag === t;
        el.classList.toggle('active', on);
        if (on) el.classList.remove('dim');
    });
}

function _setTagCloudSelectionOnly() {
    if (!_tagChipByTag || !_tagChipByTag.size) return;
    if (viewMode !== 'monad') return;
    const it = selectedMonadId ? _getTagItemById()[selectedMonadId] : null;
    const selectedTags = (it && it.tags && it.tags.length) ? new Set(it.tags) : null;
    const active = (activeTag || '').trim();
    _tagChipByTag.forEach((el, tag) => {
        if (el.classList.contains('hidden')) return;
        const isActive = !!active && tag === active;
        const isSelItemTag = !!(selectedTags && selectedTags.has(tag));
        el.classList.toggle('focus', !isActive && isSelItemTag);
        el.classList.toggle('dim', !!selectedTags && !isSelItemTag && !isActive);
    });
}

const __TAG_MAX_REM = 2;
const __TAG_LINE_EM = 1.33;
const __TAG_UPDATE_DEBOUNCE_MS = 250;
const _tagGapCoverEl = document.getElementById('tag-gap-cover');
const _tagCloudEl = document.getElementById('tag-cloud');
const _tagMeasureEl = document.getElementById('tag-measure');

function _setTagSidebarW(px) {
    const enabled = _tagSidebarEnabled();
    const w = enabled ? Math.max(TAG_SIDEBAR_MIN_W, Math.min(420, Math.round(px || 0))) : 0;
    if (Math.abs(w - _tagSidebarW) < 6) return;

    const wasOff = _tagSidebarW === 0;

    const commit = () => {
        _tagSidebarW = w;
        document.body.classList.toggle('has-tag-sidebar', enabled && w > 0);
        if (typeof _peekReachInvalidate === 'function') _peekReachInvalidate();
        _syncTagToSearchBox();
        _invalidateMapOcc();
        setTimeout(_invalidateMapOcc, SLOW_MS + 50);
    };

    _cancel('tag.shrink');
    if (w > _tagSidebarW || w === 0) {
        commit();
        if (wasOff && w > 0 && (viewMode === 'map' || viewMode === 'search')) update();
    } else {
        _after('tag.shrink', commit, 350);
    }
}

function _tagCloudUpdate(force = false) {
    if (!_tagSidebarEnabled()) {
        _cancel('tag.cloudDebounce');
        _setTagSidebarW(0);
        if (_tagCloudEl) _tagCloudEl.innerHTML = '';
        _tagAllSorted = null;
        _tagChipByTag = new Map();
        document.body.classList.remove('has-tag-sidebar');
        return;
    }

    _tagCloudNeeds = true;

    const run = () => {
        if (_pending('tag.cloudFrame')) return;
        _onFrame('tag.cloudFrame', () => {
            if (!_tagCloudNeeds) return;
            const now = performance.now();
            if (now < _tagChangeQuietUntil && _tagCloudNeedsGeometry()) return;
            _tagCloudNeeds = false;

            if (viewMode === 'list' && !force && now < _tagCloudHoldUntil) {
                if (!_pending('tag.cloudHold')) {
                    const wait = Math.min(900, Math.max(16, (_tagCloudHoldUntil - now) + 12));
                    _after('tag.cloudHold', () => {
                        _scheduleTagCloudUpdate(true);
                    }, wait);
                }
                return;
            }

            const minDt = 32;
            if (!force && (now - _tagCloudLast) < minDt) {
                _scheduleTagCloudUpdate(false);
                return;
            }
            _tagCloudLast = now;
            _markTagCloudAnimating();
            _updateTagCloud();
        });
    };

    if (force) {
        _cancel('tag.cloudDebounce');
        run();
        return;
    }

    const now = performance.now();
    const elapsed = now - _tagCloudLast;
    if (elapsed >= __TAG_UPDATE_DEBOUNCE_MS && !_pending('tag.cloudDebounce')) {
        run();
    } else if (!_pending('tag.cloudDebounce')) {
        const wait = Math.max(8, __TAG_UPDATE_DEBOUNCE_MS - elapsed);
        _after('tag.cloudDebounce', () => {
            run();
        }, wait);
    }
}

function _getVisibleIdsForTagCloud() {
    const ids = [];
    if (viewMode === 'grid') return _gridVisibleIds();
    if (viewMode === 'list') {
        const _lv = document.getElementById('list-view');
        if (!_lv) return ids;
        const listRect = { top: 0, bottom: window.innerHeight };
        if (!_listItemElsCache) {
            _listItemElsCache = _lv.querySelectorAll('.list-item[data-id]');
        }
        const els = _listItemElsCache;
        for (let i = 0; i < els.length; i++) {
            const el = els[i];
            if (el.classList.contains('list-out')) continue;
            const r = el.getBoundingClientRect();
            if (r.bottom < listRect.top) continue;
            if (r.top > listRect.bottom) break;
            const id = el.getAttribute('data-id');
            if (id) ids.push(id);
        }
        return ids;
    }

    if (viewMode === 'monad' && selectedMonadId && isMobile) return [selectedMonadId];

    if (viewMode === 'monad') {
        for (let i = 0, len = items.length; i < len; i++) {
            const it = items[i];
            const article = it._article;
            if (!article) continue;
            if (article.classList.contains('monad-low') || article.classList.contains('monad-zero')) continue;
            if (activeTag && (article.classList.contains('tag-filtered-out') || article.classList.contains('tag-transition-hide'))) continue;
            ids.push(it.id);
        }
        return ids;
    }

    if (viewMode === 'map' && activeTag && !(searchQuery || '').trim() && zoom <= getMinZoom() + 0.001) {
        for (let i = 0, len = items.length; i < len; i++) {
            const it = items[i];
            if (it.tags && it.tags.indexOf(activeTag) !== -1) ids.push(it.id);
        }
        return ids;
    }

    const __mainEl = document.querySelector('main');
    if (!__mainEl) return ids;
    const mainRect = __mainEl.getBoundingClientRect();
    for (let i = 0, len = items.length; i < len; i++) {
        const item = items[i];
        const article = item._article;
        if (!article) continue;
        if (activeTag && (article.classList.contains('tag-filtered-out') || article.classList.contains('tag-transition-hide'))) continue;
        if (viewMode === 'search' && (searchQuery || '').trim().length >= 2) {
            const sc = (searchScores && searchScores[item.id]) ? (searchScores[item.id] || 0) : 0;
            if (sc <= 0) continue;
            if (article.classList.contains('search-hidden')) continue;
        }
        const r = article.getBoundingClientRect();
        if (r.right < mainRect.left || r.left > mainRect.right || r.bottom < mainRect.top || r.top > mainRect.bottom) continue;
        ids.push(item.id);
    }
    return ids;
}

let _tagAllSorted = null;
let _tagChipByTag = new Map();
const _tagWidthCache = new Map();
let _tagCloudAvailH = 0;
let _tagCloudRemPx = 0;

function _ensureTagCloudInitialized() {
    if (!_tagCloudEl) return;
    if (!items || items.length === 0) return;
    if (_tagAllSorted && _tagAllSorted.length && _tagChipByTag && _tagChipByTag.size) return;

    const set = new Set();
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (!it || !it.tags) continue;
        for (let j = 0; j < it.tags.length; j++) {
            const t = (it.tags[j] || '').trim();
            if (t) set.add(t);
        }
    }
    _tagAllSorted = Array.from(set).sort((a,b)=>a.localeCompare(b));
    _tagChipByTag = new Map();

    _tagCloudEl.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (let i = 0; i < _tagAllSorted.length; i++) {
        const t = _tagAllSorted[i];
        const a = document.createElement('a');
        a.className = 'tag-chip hidden';
        a.setAttribute('data-tag', t);
        a.textContent = t;
        a.href = _formatAddress({ t });
        a.style.setProperty('--ty', '0px');
        a.style.setProperty('--ts', '0.001');
        frag.appendChild(a);
        _tagChipByTag.set(t, a);
    }
    _tagCloudEl.appendChild(frag);
}

let _tagCountsAllCache = null;
function _tagCloudShowsWholeCollection() {
    return viewMode === 'map'
        && !activeTag
        && !(searchQuery || '').trim()
        && zoom <= getMinZoom() + 0.001;
}
function _tagCountsForWholeCollection() {
    if (_tagCountsAllCache) return _tagCountsAllCache;
    const counts = new Map();
    for (let i = 0, len = items.length; i < len; i++) {
        const tags = items[i] && items[i].tags;
        if (!tags) continue;
        for (let j = 0; j < tags.length; j++) {
            const t = (tags[j] || '').trim();
            if (!t) continue;
            counts.set(t, (counts.get(t) || 0) + 1);
        }
    }
    _tagCountsAllCache = counts;
    return counts;
}

function _updateTagCloud() {
    if (!_tagSidebarEnabled() || !_tagCloudEl) return;
    _ensureTagCloudInitialized();
    if (!_tagAllSorted || _tagAllSorted.length === 0) return;

    const itemById = _getTagItemById();

    const _wholeCollection = _tagCloudShowsWholeCollection();
    const visibleIds = _wholeCollection ? null : _getVisibleIdsForTagCloud();

    let selectedTags = null;
    if (viewMode === 'monad' && selectedMonadId) {
        const it = itemById[selectedMonadId];
        selectedTags = (it && it.tags && it.tags.length) ? new Set(it.tags) : null;
    } else if (viewMode === 'grid' && gridSelectedId) {
        const isSelVisible = (visibleIds && visibleIds.indexOf(gridSelectedId) !== -1);
        const it = isSelVisible ? itemById[gridSelectedId] : null;
        selectedTags = it && it.tags ? new Set(it.tags) : null;
    } else if (viewMode === 'list' && listSelectedId) {
        const isSelVisible = (visibleIds && visibleIds.indexOf(listSelectedId) !== -1);
        if (isSelVisible) {
            const it = itemById[listSelectedId];
            selectedTags = it && it.tags ? new Set(it.tags) : null;
        } else {
            selectedTags = null;
        }
    }

    let counts;
    if (_wholeCollection) {
        counts = _tagCountsForWholeCollection();
    } else {
        counts = new Map();
        for (let i = 0; i < visibleIds.length; i++) {
            const it = itemById[visibleIds[i]];
            if (!it || !it.tags) continue;
            for (let j = 0; j < it.tags.length; j++) {
                const t = (it.tags[j] || '').trim();
                if (!t) continue;
                counts.set(t, (counts.get(t) || 0) + 1);
            }
        }
    }

    const present = [];
    let minC = Infinity;
    let maxC = 0;
    counts.forEach((c, t) => {
        if ((c || 0) > 0) {
            present.push(t);
            if (c < minC) minC = c;
            if (c > maxC) maxC = c;
        }
    });

    if (_tagCloudAvailH < 20) {
        let _availRect = _tagCloudEl.getBoundingClientRect();
        if (_availRect.height < 20) {
            _setTagSidebarW(220);
            _availRect = _tagCloudEl.getBoundingClientRect();
        }
        _tagCloudAvailH = _availRect.height || (window.innerHeight * 0.9);
    }

    const availH = _tagCloudAvailH;
    if (!_tagCloudRemPx) {
        _tagCloudRemPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    }
    const remPx = _tagCloudRemPx;
    const baseRem = __TAG_MAX_REM;
    const baseHPx = baseRem * remPx * __TAG_LINE_EM;
    const gapPx = Math.max(0, remPx * 0.02);

    if (!(minC < Infinity) || present.length === 0) {
        for (let i = 0; i < _tagAllSorted.length; i++) {
            const t = _tagAllSorted[i];
            const el = _tagChipByTag.get(t);
            if (!el) continue;
            el.classList.remove('active', 'focus', 'dim');
            el.classList.add('hidden');
            el.style.setProperty('--ts', '0.001');
        }
        _setTagSidebarW(0);
        return;
    }

    const __S_MIN = 0.55;
    const __S_MAX = 1.10;
    const _activeMaxC = activeTag
        ? present.reduce((m, t) => (t !== activeTag ? Math.max(m, counts.get(t) || 0) : m), 0)
        : maxC;
    const _activeMinC = activeTag
        ? present.reduce((m, t) => (t !== activeTag && (counts.get(t) || 0) > 0 ? Math.min(m, counts.get(t) || Infinity) : m), Infinity)
        : minC;
    const __uniformScale = __S_MAX * 0.75;
    const __scaleForCount = (c, isActive) => {
        if (isActive) return __S_MAX;
        c = Math.max(0, c || 0);
        if (_activeMaxC <= 0 || !isFinite(_activeMinC) || _activeMaxC === _activeMinC) return __uniformScale;
        const rel = _clamp01((c - _activeMinC) / (_activeMaxC - _activeMinC));
        return __S_MIN + rel * (__S_MAX - __S_MIN);
    };

    const byFreq = present.slice().sort((a, b) => {
        const ca = counts.get(a) || 0;
        const cb = counts.get(b) || 0;
        if (cb !== ca) return cb - ca;
        return a.localeCompare(b);
    });

    const includeScale = new Map();
    let used = 0;
    let nShown = 0;

    if (activeTag) {
        const c = counts.get(activeTag) || minC;
        const s = __scaleForCount(c, true);
        includeScale.set(activeTag, s);
        used = baseHPx * s;
        nShown = 1;
    }

    if (selectedTags && selectedTags.size > 0) {
        for (const st of selectedTags) {
            if (includeScale.has(st)) continue;
            const c = counts.get(st) || 1;
            const s = __scaleForCount(c, false);
            includeScale.set(st, s);
            used += (nShown > 0 ? gapPx : 0) + baseHPx * s;
            nShown++;
        }
    }

    const limitH = Math.max(12, availH - 1);
    const epsilon = 0.15;

    for (let i = 0; i < byFreq.length; i++) {
        const t = byFreq[i];
        if (t === activeTag) continue;
        if (includeScale.has(t)) continue;
        const c = counts.get(t) || 0;
        const s = __scaleForCount(c, false);
        const h = baseHPx * s;
        const add = (nShown > 0 ? gapPx : 0) + h;

        if ((used + add) <= (limitH + epsilon)) {
            includeScale.set(t, s);
            used += add;
            nShown++;
            if ((limitH - used) < (baseHPx * __S_MIN * 0.75)) break;
        }
    }

    let needW = 194;
    const flow = [];
    let totalHPx = 0;

    for (let i = 0; i < _tagAllSorted.length; i++) {
        const t = _tagAllSorted[i];
        const el = _tagChipByTag.get(t);
        if (!el) continue;

        const isActive = (activeTag === t);
        const isSelItemTag = (selectedTags && selectedTags.has(t));

        el.href = _formatAddress({ view: _isPanelView() ? viewMode : 'map', t });

        let isDim = false;
        if (_isPanelView() || viewMode === 'monad') { if (selectedTags) isDim = !selectedTags.has(t); }
        if (isActive) isDim = false;

        const s = includeScale.get(t) || 0;
        const visible = (s > 0);

        el.classList.toggle('active', isActive);
        el.classList.toggle('hidden', !visible);

        if (visible) {
            el.classList.toggle('focus', !isActive && !!isSelItemTag);
            el.classList.toggle('dim', isDim);

            if (_tagMeasureEl) {
                const fw = (isActive || isSelItemTag) ? '750' : '250';
                const sRound = Math.round(s * 100);
                const cacheKey = t + '|' + sRound + '|' + fw;
                let wpx = _tagWidthCache.get(cacheKey);
                if (wpx === undefined) {
                    _tagMeasureEl.style.fontSize = (baseRem * s) + 'rem';
                    _tagMeasureEl.style.fontWeight = fw;
                    _tagMeasureEl.style.fontVariationSettings = '"wght" ' + fw;
                    _tagMeasureEl.textContent = t;
                    wpx = _tagMeasureEl.getBoundingClientRect().width;
                    _tagWidthCache.set(cacheKey, wpx);
                }
                if (wpx > needW) needW = wpx;
            }

            const hpx = baseHPx * s;
            flow.push({ t, el, s, hpx });
            totalHPx += hpx + gapPx;
        } else {
            el.classList.remove('dim');
            el.classList.remove('focus');
            el.style.setProperty('--ts', '0.001');
        }
    }

    if (flow.length > 0) totalHPx -= gapPx;

    const startY = (totalHPx > 0 && totalHPx < availH) ? ((availH - totalHPx) / 2) : 0;

    const flowByTag = new Map();
    for (let i = 0; i < flow.length; i++) flowByTag.set(flow[i].t, flow[i]);

    let y = startY;
    for (let i = 0; i < _tagAllSorted.length; i++) {
        const t = _tagAllSorted[i];
        const el = _tagChipByTag.get(t);
        if (!el) continue;

        const o = flowByTag.get(t);
        if (o) {
            const centerY = y + (o.hpx / 2);
            const ty = centerY - (baseHPx / 2);
            el.style.setProperty('--ty', ty.toFixed(2) + 'px');
            el.style.setProperty('--ts', o.s.toFixed(4));
            y += o.hpx + gapPx;
        } else {
            el.style.setProperty('--ty', (y - baseHPx / 2).toFixed(2) + 'px');
        }
    }

    needW += 26;
    _setTagSidebarW(needW);
    _syncItemPeek(true);
    _scheduleListLinksSettle();
}

if (_tagCloudEl) {
    _tagCloudEl.addEventListener('click', (e) => {
        const a = e.target.closest('a[data-tag]');
        if (!a) return;
        e.preventDefault();
        const tag = (a.getAttribute('data-tag') || a.textContent || '').trim();
        if (!tag) return;
        _commitTagPeek();
        _disarmTagHoverUntilMove(e.clientX, e.clientY);
        _toggleTagFilter(tag, true);
    });
    _tagCloudEl.addEventListener('mouseleave', () => {
        _listLinkHoverTag = '';
        _setTagPeek('');
        _scheduleListLinksDraw();
    });
}

(() => {
    const _lv = document.getElementById('list-view');
    if (!_lv) return;
    _lv.addEventListener('scroll', () => { if (!isMobile) _scheduleTagCloudUpdate(false); }, { passive: true });
    document.addEventListener('scroll', () => {
        if (!isMobile && document.body.classList.contains('list-view')) _scheduleTagCloudUpdate(false);
    }, { passive: true });
})();

function _handleTagSidebarBackgroundClick(e) {
    if (e.target.closest('a[data-tag]')) return;

    if (touchMoved || wasPinching) {
        touchMoved = false;
        wasPinching = false;
        return;
    }

    const now = performance.now();
    if (_tagSidebarDownT && (now - _tagSidebarDownT) < 1500) {
        const moveDistance = Math.hypot(e.clientX - _tagSidebarDownX, e.clientY - _tagSidebarDownY);
        if (moveDistance > 6) return;
    }

    if (lightboxOpen) {
        closeLightbox();
        return;
    }

    if (viewMode === 'monad') {
        _monadCloseSelection();
    } else if (viewMode === 'list') {
        _listBackgroundClear();
    }
}

const __tagBgEls = [_tagSidebarEl, _tagGapCoverEl].filter(Boolean);
if (__tagBgEls.length) {
    __tagBgEls.forEach((el) => {
        el.addEventListener('pointerdown', (e) => {
            _tagSidebarDownX = e.clientX;
            _tagSidebarDownY = e.clientY;
            _tagSidebarDownT = performance.now();
        }, { passive: true });

        el.addEventListener('click', _handleTagSidebarBackgroundClick);
        el.addEventListener('dblclick', (e) => {
            if (e.target.closest('a[data-tag]')) return;
            if (_isPanelView()) return;

            const now = performance.now();
            if (_tagSidebarDownT && (now - _tagSidebarDownT) < 1500) {
                const moveDistance = Math.hypot(e.clientX - _tagSidebarDownX, e.clientY - _tagSidebarDownY);
                if (moveDistance > 6) return;
            }

            resetView(true);
        });
    });
}

let _tagHoverArmed = true;
let _tagHoverAtX = 0;
let _tagHoverAtY = 0;
const TAG_HOVER_REARM_PX = 3;

function _disarmTagHoverUntilMove(x, y) {
    _tagHoverArmed = false;
    _tagHoverAtX = x;
    _tagHoverAtY = y;
}

function _applyTagHoverFrom(target) {
    const a = (target && target.closest) ? target.closest('a[data-tag]') : null;
    const tag = a ? (a.getAttribute('data-tag') || a.textContent || '').trim() : '';
    if (tag === _listLinkHoverTag) return;
    _listLinkHoverTag = tag;
    _setTagPeek(tag);
    _scheduleListLinksDraw();
}

document.addEventListener('mousemove', (e) => {
    if (_tagHoverArmed) return;
    if (Math.hypot(e.clientX - _tagHoverAtX, e.clientY - _tagHoverAtY) < TAG_HOVER_REARM_PX) return;
    _tagHoverArmed = true;
    _applyTagHoverFrom(e.target);
}, { passive: true, capture: true });

if (_tagCloudEl) {
    _tagCloudEl.addEventListener('mouseover', (e) => {
        if (!_tagHoverArmed) return;
        _applyTagHoverFrom(e.target);
    });
    _tagCloudEl.addEventListener('mouseout', (e) => {
        const a = e.target.closest && e.target.closest('a[data-tag]');
        if (!a) return;
        if (e.relatedTarget && a.contains(e.relatedTarget)) return;
        if (!_listLinkHoverTag) return;
        _listLinkHoverTag = '';
        _setTagPeek('');
        _scheduleListLinksDraw();
    });
}

let _tagPeek = '';

function _tagPeekElFor(id) {
    if (viewMode === 'list') return _getListItemEl(id);
    if (viewMode === 'grid') return (typeof _gridCardById !== 'undefined' && _gridCardById) ? _gridCardById[id] : null;
    return _articleById(id);
}

function _clearTagPeekMarks() {
    const marked = document.querySelectorAll('.tag-peek-match');
    for (let i = 0; i < marked.length; i++) marked[i].classList.remove('tag-peek-match');
}

function _setTagPeek(tag) {
    const t = (tag || '').trim();
    if (t === _tagPeek) return;
    const was = _tagPeek;
    _tagPeek = t;

    _clearTagPeekMarks();

    if (!t || t === (activeTag || '').trim()) {
        document.body.classList.remove('tag-peeking');
        _tagPeekIds = null;
        if (was) {
            document.body.classList.add('tag-peek-fade');
            _after('tag.peekFade', () => document.body.classList.remove('tag-peek-fade'), _cssMs('--quickTrans', 200) + 60);
        }
        _netRequestDraw(0);
        return;
    }
    const ids = new Set();
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (!it.tags || !it.tags.includes(t)) continue;
        ids.add(it.id);
        const el = _tagPeekElFor(it.id);
        if (el) el.classList.add('tag-peek-match');
    }
    _tagPeekIds = ids;
    _cancel('tag.peekFade');
    document.body.classList.remove('tag-peek-fade');
    document.body.classList.add('tag-peeking');
    _netRequestDraw(0);
}

const PEEK_ARM_MARGIN_PX = 120;
const PEEK_ARM_HYST_PX = 60;
const PEEK_DISARM_DELAY_MS = 300;
const PEEK_DISARM_CHUNK = 40;
let _peekArmed = false;
let _peekReachPx = 0;

function _peekReach() {
    if (_peekReachPx > 0) return _peekReachPx;
    const sb = document.getElementById('tag-sidebar');
    if (!sb) return 0;
    const wash = parseFloat(getComputedStyle(sb, '::before').width) || 0;
    _peekReachPx = sb.getBoundingClientRect().left + Math.max(wash, _tagSidebarW);
    return _peekReachPx;
}
function _peekReachInvalidate() { _peekReachPx = 0; }

function _peekLayersArm() {
    if (_peekArmed || !isAppleWebKit || isMobile) return;
    if (viewMode !== 'map' && viewMode !== 'search') return;
    if (!document.body.classList.contains('has-tag-sidebar')) return;
    if (typeof _viewTransitionActive === 'function' && _viewTransitionActive()) return;
    _cancel('peek.disarm', 'peek.disarmChunk');
    _peekArmed = true;
    const arts = document.querySelectorAll('main article');
    const showing = [];
    for (let i = 0; i < arts.length; i++) showing.push(getComputedStyle(arts[i]).opacity === '1');
    for (let i = 0; i < arts.length; i++) {
        arts[i].classList.add('peek-lyr');
        if (showing[i]) arts[i].classList.add('peek-warm');
    }
}

function _peekLayersDisarm() {
    _cancel('peek.disarm');
    if (!_peekArmed) return;
    _peekArmed = false;
    const arts = Array.from(document.querySelectorAll('main article.peek-lyr'));
    let i = 0;
    const step = () => {
        const end = Math.min(i + PEEK_DISARM_CHUNK, arts.length);
        for (; i < end; i++) arts[i].classList.remove('peek-lyr', 'peek-warm');
        if (i < arts.length) _onFrame('peek.disarmChunk', step);
    };
    step();
}

if (isAppleWebKit) {
    window.addEventListener('pointermove', (e) => {
        if (isMobile || (e.pointerType && e.pointerType !== 'mouse')) return;
        if (_peekArmed && viewMode !== 'map' && viewMode !== 'search') { _peekLayersDisarm(); return; }
        const reach = _peekReach();
        if (!reach) return;
        if (e.clientX < reach + PEEK_ARM_MARGIN_PX) {
            if (_peekArmed) { if (_pending('peek.disarm')) _cancel('peek.disarm'); } else _peekLayersArm();
        } else if (_peekArmed && e.clientX > reach + PEEK_ARM_MARGIN_PX + PEEK_ARM_HYST_PX && !_pending('peek.disarm')) {
            _after('peek.disarm', _peekLayersDisarm, PEEK_DISARM_DELAY_MS);
        }
    }, { passive: true });
    window.addEventListener('resize', _peekReachInvalidate, { passive: true });
}

let _itemPeekHoverId = '';
let _itemPeekId = '';

function _setItemPeek(id) {
    if (!_tagSidebarEnabled()) return;
    const v = (id || '').trim();
    if (v === _itemPeekHoverId) return;
    _itemPeekHoverId = v;
    if (!v && _itemPeekId && _itemPeekId === _selectedItemId()) return;
    _syncItemPeek();
}

function _syncItemPeek(force = false) {
    if (!_tagSidebarEnabled()) return;
    const want = (_itemPeekHoverId && _itemPeekHoverId !== _selectedItemId()) ? _itemPeekHoverId : '';
    if (want === _itemPeekId && !force) return;
    _itemPeekId = want;

    const prev = _tagCloudEl ? _tagCloudEl.querySelectorAll('.item-peek-match') : [];
    for (let i = 0; i < prev.length; i++) prev[i].classList.remove('item-peek-match');

    const it = want ? _getTagItemById()[want] : null;
    if (!it || !it.tags || !it.tags.length) {
        document.body.classList.remove('item-peeking');
        return;
    }
    for (let i = 0; i < it.tags.length; i++) {
        const chip = _tagChipByTag.get(it.tags[i]);
        if (chip) chip.classList.add('item-peek-match');
    }
    document.body.classList.add('item-peeking');
}

function _commitTagPeek() {
    if (!_tagPeek) return;
    if (!document.body.classList.contains('tag-peeking')) {
        _tagPeek = '';
        _tagPeekIds = null;
        return;
    }
    _tagPeek = '';
    _tagPeekIds = null;
    _cancel('tag.peekFade');
    document.body.classList.remove('tag-peeking', 'tag-peek-fade');
    document.body.classList.add('tag-peek-commit');
    _after('tag.peekCommit', () => {
        document.body.classList.remove('tag-peek-commit');
        _clearTagPeekMarks();
    }, SLOW_MS + 120);
    _netRequestDraw(0);
}

function _scheduleTagCloudUpdateAfterListMotion(extraEl) {
    if (!_tagSidebarEnabled()) return;

    _cancel('tag.cloudList');

    if (!extraEl) {
        _scheduleTagCloudUpdate(true);
        return;
    }

    const ms = _maxHeightTransitionMs(extraEl);
    _holdTagCloud(ms + 40);

    let done = false;
    const settle = () => {
        if (done) return;
        done = true;
        extraEl.removeEventListener('transitionend', onEnd);
        _tagCloudHoldUntil = 0;
        _cancel('tag.cloudHold');
        _scheduleTagCloudUpdate(true);
    };
    const onEnd = (ev) => {
        if (ev && ev.target !== extraEl) return;
        if (ev && ev.propertyName && ev.propertyName !== 'max-height') return;
        settle();
    };

    extraEl.addEventListener('transitionend', onEnd);
    _after('tag.cloudList', settle, ms + 90);
}

const _listLinksCanvas = document.getElementById('list-links');
let _listLinksCtx = null;
let _listLinksW = 0, _listLinksH = 0, _listLinksDPR = 0;
let _listLinksRAF = 0;
let _listLinksSettleUntil = 0;
const _listLinkRows = new Set();
let _listLinkIO = null;
let _listLinkHoverTag = '';

const LIST_LINK_ALPHA = 0.5;
const LIST_LINK_DIM = 0.25;
const LIST_LINK_GAP_REM = 0.5;
const LIST_LINK_BOW = 0.45;
const LIST_LINK_EDGE_FADE_REM = 5;
const LIST_LINK_FADE_STEPS = 24;

function _listLinksEnabled() {
    if (!_listLinksCtx || isMobile) return false;
    if (viewMode !== 'list') return false;
    if (!document.body.classList.contains('has-tag-sidebar')) return false;
    return !!(_tagChipByTag && _tagChipByTag.size);
}

function _listLinksResize() {
    if (!_listLinksCanvas) return;
    if (!_listLinksCtx) {
        if (!_listLinksCanvas.getContext) return;
        _listLinksCtx = _listLinksCanvas.getContext('2d');
        if (!_listLinksCtx) return;
    }
    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w === _listLinksW && h === _listLinksH && dpr === _listLinksDPR) return;
    _listLinksW = w; _listLinksH = h; _listLinksDPR = dpr;
    _listLinksCanvas.width = Math.round(w * dpr);
    _listLinksCanvas.height = Math.round(h * dpr);
    _listLinksCanvas.style.width = w + 'px';
    _listLinksCanvas.style.height = h + 'px';
    _listLinksCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function _listLinksDraw() {
    if (document.body.classList.contains('mode-xfade')) return;
    _listLinksResize();
    if (!_listLinksCtx) return;
    _listLinksCtx.clearRect(0, 0, _listLinksW, _listLinksH);
    if (!_listLinksEnabled() || !_listLinkRows.size) return;

    const rcs = _netGetRootCSCache();
    const gap = LIST_LINK_GAP_REM * _rootRemPx();
    const byId = _getTagItemById();
    const activeNow = (activeTag || '').trim();
    const chipRects = new Map();
    const rest = new Map();
    const hov = new Map();
    const sel = new Map();
    let peeking = !!_listLinkHoverTag;
    const fade = LIST_LINK_EDGE_FADE_REM * _rootRemPx();
    let _llColGap = -1;

    _listLinkRows.forEach((row) => {
        if (!row.isConnected || row.classList.contains('list-out')) return;
        const anchorEl = row.querySelector('img.list-thumb');
        const ar = anchorEl ? anchorEl.getBoundingClientRect() : null;
        const it = byId[row.getAttribute('data-id')];
        if (!it || !it.tags || !it.tags.length) return;
        let x2, y2;
        if (ar && ar.width > 0) {
            if (ar.bottom < 0 || ar.top > _listLinksH) return;
            x2 = ar.left - gap * 0.7;
            y2 = ar.top + ar.height / 2;
        } else if (row.classList.contains('placeholder-img')) {
            const title = row.querySelector('.list-title');
            if (!title) return;
            const tr = title.getBoundingClientRect();
            if (tr.width <= 0 || tr.bottom < 0 || tr.top > _listLinksH) return;
            if (_llColGap < 0) _llColGap = parseFloat(getComputedStyle(row).columnGap) || 0;
            const tcs = getComputedStyle(title);
            const fs = parseFloat(tcs.fontSize) || 16;
            const lh = parseFloat(tcs.lineHeight) || fs * 1.2;
            const sc = title.offsetHeight > 0 ? tr.height / title.offsetHeight : 1;
            x2 = tr.left - _llColGap - gap * 0.7;
            y2 = tr.top + lh * sc / 2;
        } else {
            return;
        }
        let rowA = fade > 0 ? _clamp01(Math.min(y2, _listLinksH - y2) / fade) : 1;
        if (rowA > 0 && row.classList.contains('list-folding')) {
            const o = parseFloat(getComputedStyle(row).opacity);
            if (o >= 0) rowA *= o;
        }
        const lvl = Math.round(rowA * LIST_LINK_FADE_STEPS);
        if (lvl <= 0) return;
        const rowSel = row.classList.contains('selected');
        const rowHov = row.classList.contains('row-hover');
        if (rowHov) peeking = true;

        for (let i = 0; i < it.tags.length; i++) {
            const tag = (it.tags[i] || '').trim();
            if (!tag || (activeNow && tag === activeNow)) continue;
            let cr = chipRects.get(tag);
            if (cr === undefined) {
                const chip = _tagChipByTag.get(tag);
                cr = (chip && !chip.classList.contains('hidden')) ? chip.getBoundingClientRect() : null;
                if (cr && (cr.width <= 0 || cr.height <= 0)) cr = null;
                chipRects.set(tag, cr);
            }
            if (!cr) continue;
            const x1 = cr.right + gap;
            const y1 = cr.top + cr.height * 0.55;
            if (x2 <= x1 || cr.bottom < 0 || cr.top > _listLinksH) continue;
            const bucket = rowSel ? sel
                : (rowHov || (_listLinkHoverTag && tag === _listLinkHoverTag)) ? hov
                : rest;
            let segs = bucket.get(lvl);
            if (segs === undefined) bucket.set(lvl, (segs = []));
            segs.push(x1, y1, x2, y2);
        }
    });

    _listLinksCtx.lineWidth = rcs.lineWidth;
    _listLinksCtx.lineCap = 'butt';
    _listLinksCtx.lineJoin = 'miter';

    const _strokeAll = (segs, colour, alpha) => {
        if (!segs.length) return;
        _listLinksCtx.globalAlpha = alpha;
        _listLinksCtx.strokeStyle = colour;
        _listLinksCtx.beginPath();
        for (let i = 0; i < segs.length; i += 4) {
            const x1 = segs[i], y1 = segs[i + 1], x2 = segs[i + 2], y2 = segs[i + 3];
            const k = (x2 - x1) * LIST_LINK_BOW;
            _listLinksCtx.moveTo(x1, y1);
            _listLinksCtx.bezierCurveTo(x1 + k, y1, x2 - k, y2, x2, y2);
        }
        _listLinksCtx.stroke();
    };

    const _strokeTier = (buckets, colour, alpha) => {
        buckets.forEach((segs, lvl) => _strokeAll(segs, colour, alpha * lvl / LIST_LINK_FADE_STEPS));
    };

    _strokeTier(rest, rcs.line, peeking ? LIST_LINK_DIM : 1);
    _strokeTier(hov, rcs.fg2 || rcs.fg, LIST_LINK_ALPHA);
    _strokeTier(sel, rcs.fg2 || rcs.fg, 1);
    _listLinksCtx.globalAlpha = 1;
}

const _LL_MOTION_PROPS = /^(transform|translate|scale|max-height|height|width|min-height|top|left|margin(-\w+)?|padding(-\w+)?|font-size|line-height|--ty|--ts|--wght)$/;
const _llMotions = new Map();
let _llMotionSince = 0;
function _llMotionTarget(e) {
    const t = e.target;
    if (!t || !_LL_MOTION_PROPS.test(e.propertyName) || !t.closest) return null;
    return (t.closest('#list-view') || t.closest('#tag-cloud')) ? t : null;
}
document.addEventListener('transitionrun', (e) => {
    const t = _llMotionTarget(e);
    if (!t) return;
    if (!_llMotions.size) _llMotionSince = performance.now();
    let set = _llMotions.get(t);
    if (!set) _llMotions.set(t, (set = new Set()));
    set.add(e.propertyName);
    _scheduleListLinksDraw();
}, true);
const _llMotionDone = (e) => {
    const t = _llMotionTarget(e);
    if (!t) return;
    const set = _llMotions.get(t);
    if (!set) return;
    set.delete(e.propertyName);
    if (!set.size) _llMotions.delete(t);
    if (!_llMotions.size) { _llMotionSince = 0; _scheduleListLinksDraw(); }
};
document.addEventListener('transitionend', _llMotionDone, true);
document.addEventListener('transitioncancel', _llMotionDone, true);
if (listView && typeof MutationObserver === 'function') {
    new MutationObserver(() => {
        if (viewMode === 'list') _scheduleListLinksDraw();
    }).observe(listView, { subtree: true, attributes: true, attributeFilter: ['class'] });
}
function _listLinksMoving() {
    if (!_llMotions.size) return false;
    if (performance.now() - _llMotionSince > 3000) { _llMotions.clear(); _llMotionSince = 0; return false; }
    return true;
}

function _scheduleListLinksDraw() {
    if (_listLinksRAF || isMobile) return;
    _listLinksRAF = requestAnimationFrame(() => {
        _listLinksRAF = 0;
        _listLinksDraw();
        if (performance.now() < _listLinksSettleUntil || (viewMode === 'list' && _listLinksMoving())) _scheduleListLinksDraw();
    });
}

function _scheduleListLinksSettle(ms) {
    _listLinksSettleUntil = Math.max(_listLinksSettleUntil,
        performance.now() + (typeof ms === 'number' ? ms : 900));
    _scheduleListLinksDraw();
}

function _bindListLinkRows() {
    if (isMobile || !listView || typeof IntersectionObserver === 'undefined') return;
    if (_listLinkIO) _listLinkIO.disconnect();
    _listLinkRows.clear();
    _listLinkIO = new IntersectionObserver((entries) => {
        for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            if (e.isIntersecting) _listLinkRows.add(e.target);
            else _listLinkRows.delete(e.target);
        }
        _scheduleListLinksDraw();
    }, { rootMargin: '15% 0px' });
    const els = listView.querySelectorAll('.list-item');
    for (let i = 0; i < els.length; i++) _listLinkIO.observe(els[i]);
    _scheduleListLinksSettle();
}

window.addEventListener('scroll', _scheduleListLinksDraw, { passive: true });
if (listView) listView.addEventListener('mousemove', _scheduleListLinksDraw, { passive: true });
if (listView) listView.addEventListener('mouseleave', _scheduleListLinksDraw, { passive: true });

const _onDesktop = (fn) => function (...args) { if (!isMobile) return fn.apply(this, args); };
Object.assign(tagVis, {
    update: _onDesktop(_tagCloudUpdate),
    updateAfterTransition: _onDesktop(_scheduleTagCloudUpdateAfterTransition),
    updateAfterListMotion: _onDesktop(_scheduleTagCloudUpdateAfterListMotion),
    requestSettle: _onDesktop(_requestTagCloudSettle),
    quietForFilterChange: _onDesktop(_quietTagCloudForFilterChange),
    setActiveOnly: _onDesktop(_setTagCloudActiveOnly),
    setSelectionOnly: _onDesktop(_setTagCloudSelectionOnly),
    updateIfKnown: _onDesktop(_updateTagCloudIfKnown),
    invalidateSizes: _onDesktop(() => {
        _tagWidthCache.clear();
        _tagCloudAvailH = 0;
        _tagCloudRemPx = 0;
    }),
    bindLinkRows: _onDesktop(_bindListLinkRows),
    linksSettle: _onDesktop(_scheduleListLinksSettle),
    drawLinksNow: _onDesktop(() => { if (viewMode === 'list') _listLinksDraw(); }),
});

function _tagCloudHeightSettle() {
    _after('tag.heightSettle', () => {
        if (isMobile || !_tagCloudEl || _tagCloudAvailH < 20) return;
        if (_readerTouchDown || performance.now() - _readerScrollAt < 600) { _tagCloudHeightSettle(); return; }
        const h = _tagCloudEl.getBoundingClientRect().height;
        if (h < 20 || Math.abs(h - _tagCloudAvailH) < 2) return;
        tagVis.invalidateSizes();
        _scheduleTagCloudUpdate(true);
    }, 400);
}
window.addEventListener('resize', _tagCloudHeightSettle, { passive: true });
if (window.visualViewport) window.visualViewport.addEventListener('resize', _tagCloudHeightSettle, { passive: true });

function _tagResetForModeSwitch() {
    if (_tagPeek) _setTagPeek('');
    if (_peekArmed) _peekLayersDisarm();
    _tagPeek = '';
    _peekArmed = false;
    _peekReachPx = 0;
    _itemPeekHoverId = _itemPeekId = '';
    _tagHoverArmed = true;
    _tagCloudLast = 0;
    _tagCloudNeeds = false;
    _tagCloudHoldUntil = 0;
    _tagChangeQuietUntil = 0;
    _tagAllSorted = null;
    _tagChipByTag = new Map();
    _tagCloudAvailH = 0;
    _tagCloudRemPx = 0;
    _tagWidthCache.clear();
    _tagSidebarW = 0;
    if (_tagCloudEl) _tagCloudEl.innerHTML = '';
    if (_listLinksRAF) { cancelAnimationFrame(_listLinksRAF); _listLinksRAF = 0; }
    if (_listLinkIO) { _listLinkIO.disconnect(); _listLinkIO = null; }
    _listLinkRows.clear();
    _listLinkHoverTag = '';
    _listLinksSettleUntil = 0;
    _llMotions.clear();
    _llMotionSince = 0;
    if (_listLinksCtx && _listLinksW && _listLinksH) _listLinksCtx.clearRect(0, 0, _listLinksW, _listLinksH);
    _listLinksW = _listLinksH = _listLinksDPR = 0;
}

// ---- src/app/trail.js ----
const TRAIL_SHOW_AFTER = 3;
const TRAIL_CLUSTER_AREA = 0.13;
const TRAIL_GRID_SHARE = () => (isMobile ? 0.47 : 0.335);
const TRAIL_STORE = 'atlas.trail';
const TRAIL_UNDER_STORE = 'atlas.trailUnder';

const _trailBtn = document.getElementById('trail-btn');
const _trailView = document.getElementById('trail-view');
const _trailPlane = document.getElementById('trail-plane');
const _trailTagsEl = document.getElementById('trail-tags');
const _trailTilesEl = document.getElementById('trail-tiles');
const _trailTiesEl = document.getElementById('trail-ties');
const _trailArcsEl = document.getElementById('trail-arcs');

let _trailSteps = [];
let _trailOpen = false;
let _trailBusy = false;
let _trailLastSel = '';
let _trailScrollX = 0;
let _trailSeenLatest = null;
let _trailMaxScroll = 0;
let _trailLay = null;
let _trailRel = {};
let _trailTagEl = {};
let _trailTagGone = {};
let _trailTileEl = {};
let _trailTagW = {};
let _trailDrag = null;
let _trailNoClickUntil = 0;
let _trailUnder = '';
let _trailRouting = false;

let _trailShown = false;

function _trailSave() {
    try { sessionStorage.setItem(TRAIL_STORE, JSON.stringify({ s: _trailSteps, on: _trailShown })); } catch (e) {}
    _trailMarkVisited();
}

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

function _trailList() { return _trailSteps; }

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

function _trailCount() {
    const seen = new Set();
    _trailSteps.forEach((s) => seen.add(s.id));
    return seen.size;
}
function _trailSyncButton() {
    const n = _trailCount(), was = _trailShown;
    if (n >= TRAIL_SHOW_AFTER) _trailShown = true;
    else if (n < 1) _trailShown = false;
    if (was !== _trailShown) _trailSave();
    document.body.classList.toggle('has-trail', _trailShown);
}

function _trailNote() {
    const id = _selectedItemId();
    if (id === _trailLastSel) return;
    _trailLastSel = id;
    if (!id || !_getTagItemById()[id]) return;
    _trailSteps.push({ id });
    _trailSave();
    _trailSyncButton();
}

function _trailSquarePx() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;height:0;width:calc(var(--ui-btn-w) * ' + (isMobile ? 0.24 : 0.32) + ')';
    document.body.appendChild(probe);
    const w = probe.getBoundingClientRect().width;
    probe.remove();
    return Math.round(w * Math.sqrt(TRAIL_GRID_SHARE())) || Math.round(_rootRemPx());
}

function _trailBox(id, area) {
    const it = _getTagItemById()[id];
    if (!it || it._isPlaceholderImg) {
        const s = _trailSquarePx();
        return { w: s, h: s, ph: true };
    }
    const m = imageMeta[id];
    const ar = (m && m.nw && m.nh) ? m.nw / m.nh : 4 / 3;
    const col = Math.sqrt(area * GRID_FILL_RATIO);
    const w = col * Math.min(1, Math.sqrt(ar / GRID_FILL_RATIO), ar * GRID_MAX_TALL);
    return { w: Math.round(w), h: Math.round(w / ar), ph: false };
}

function _trailLayout(order) {
    const byId = _getTagItemById();
    const rem = _rootRemPx();
    const W = window.innerWidth, H = window.innerHeight;
    const edgeOf = (id, side) => { const el = document.getElementById(id), r = el ? el.getBoundingClientRect() : null; return r && r.height ? r[side] : 0; };
    const tagTop = Math.max((isMobile ? 9.5 : 6.75) * rem, edgeOf('info-btn', 'bottom') + 2.2 * rem);
    const area = ((typeof _gridRestArea === 'function' && _gridRestArea()) || (7.9 * rem) * (5.25 * rem) / TRAIL_GRID_SHARE()) * TRAIL_GRID_SHARE();
    const picH = Math.sqrt(area / 1.5);
    const floor = (edgeOf('mode-btn', 'top') || H - 5 * rem) - 7.6 * rem;
    const mid = Math.max(tagTop + 2 * rem + picH, Math.min(floor, Math.max(tagTop + 10.75 * rem + picH, Math.round(H * 0.68) + picH / 2)));
    const gap = 1.6 * rem, capW = (isMobile ? 12.75 : 17) * rem, capGap = (isMobile ? 1.25 : 2.25) * rem;

    const cols = [], first = {};
    _trailList().forEach((s, n) => {
        if (!byId[s.id]) return;
        if (first[s.id]) return;
        const c = { id: s.id, n };
        first[s.id] = c; cols.push(c);
    });
    if (order) cols.sort((p, q) => order.indexOf(p.id) - order.indexOf(q.id));
    const tiles = [];
    const side = (isMobile ? 2.5 : 5.5) * rem;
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
        c.x = x + c.w / 2; c.y = mid - c.h / 2 - (c.sm ? picH * 1.0 : 0); x += c.w;
        c.nth = nth;
        tiles.push(c);
        prev = c;
    });
    if (prev) x += (prev.lw - prev.w) / 2;
    if (tiles.length && x + side < W) {
        const shift = (W - (x + side)) / 2;
        tiles.forEach((o) => { o.x += shift; });
    }
    _trailMaxScroll = Math.max(0, x + side - W);
    _trailPlane.style.width = (W + _trailMaxScroll) + 'px';
    _trailLay = { tiles, mid, tagTop, rem, picH, area };
}

function _trailTileHtml(o) {
    const it = _getTagItemById()[o.id];
    const bg = o.ph ? '' : ' style="background-color:' + _stubFillForId(o.id) + '"';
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

function _trailPlaneX() {
    return _trailScrollX - _trailView.getBoundingClientRect().left;
}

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
            if (src) _trailPlaceTile(el, { x: src.x + _trailPlaneX(), y: src.y, w: src.w, h: src.h });
            else { _trailPlaceTile(el, _trailTileRect(o)); if (from) el._stay = true; else el.style.opacity = '0'; }
            fresh.push(el);
            if (!o.ph) {
                const img = el.querySelector('img'), full = new Image();
                full.onload = () => { if (img.isConnected) img.src = full.src; };
                full.src = _imgUrl(o.id);
            }
        }
        el.className = 'trail-tile' + (o.ph ? ' placeholder-img' : '') + (el._stay ? ' stay' : '')
            + (_trailReorder && _trailReorder.el === el ? ' reordering' : '') + (o.sm ? ' small' : '');
        el.style.zIndex = o.sm ? String(10 + o.nth) : '';
        el.setAttribute('data-id', o.id);
        el.style.setProperty('--trail-cap-w', (o.lw || (isMobile ? 12.75 : 17) * _trailLay.rem) + 'px');
        el._tile = o;
        _trailTileEl[o.id] = el;
    });
    Object.keys(old).forEach((id) => old[id].remove());
    if (fresh.length) void _trailTilesEl.offsetWidth;
    _trailLay.tiles.forEach((o) => {
        const el = _trailTileEl[o.id];
        if (_trailReorder && _trailReorder.el === el) return;
        _trailPlaceTile(el, _trailTileRect(o));
        el.style.opacity = '';
    });
    _trailDrawArcs();
}

function _trailDrawArcs() {
    const byId = _getTagItemById(), t = _trailLay.tiles, out = [];
    const links = (id) => (byId[id] && byId[id].links) || [];
    for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
        if (!links(t[i].id).includes(t[j].id) && !links(t[j].id).includes(t[i].id)) continue;
        if (t[i].sm || t[j].sm) continue;
        out.push('<path class="trail-arc" data-a="' + _esc(t[i].id) + '" data-b="' + _esc(t[j].id) + '"/>');
    }
    _trailArcsEl.innerHTML = out.join('');
}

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

function _trailPlaceTag(el, x, y, s) {
    const baseH = __TAG_MAX_REM * _trailLay.rem * __TAG_LINE_EM;
    el.style.setProperty('--tx', x + 'px');
    el.style.setProperty('--ty', (y - baseH / 2) + 'px');
    el.style.setProperty('--ts', s);
    el._at = { x, y, s };
}

function _trailJitter(tag) {
    let h = 2166136261;
    for (let i = 0; i < tag.length; i++) { h ^= tag.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
    return [((h & 0xffff) / 0x7fff) - 1, (((h >>> 16) & 0xffff) / 0x7fff) - 1];
}

function _trailDrawTags(from) {
    if (!_trailLay) return;
    const byId = _getTagItemById();
    const { tiles, mid, tagTop, rem, picH } = _trailLay;
    const beyond = (isMobile ? 7 : 9.5) * rem;
    const a = _trailScrollX - beyond, b = _trailScrollX + window.innerWidth + beyond;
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

    const old = _trailTagEl, fresh = [];
    _trailTagEl = {};
    list.forEach((t) => {
        let el = old[t.tag];
        if (el) delete old[t.tag];
        else if (_trailTagGone[t.tag]) {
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
            el.setAttribute('role', 'button');
            el.draggable = false;
            el.textContent = t.tag;
            el.insertAdjacentHTML('beforeend', '<span class="trail-tag-rm" role="button" aria-label="Remove these items from the trail">'
                + '<svg viewBox="0 0 24 24"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg></span>');
            el.style.setProperty('--o', '0');
            _trailTagsEl.appendChild(el);
            t.fresh = true;
            fresh.push(t);
        }
        _trailTagEl[t.tag] = el;
        el._share = {};
        t.of.forEach(({ o, f }) => { el._share[o.id] = f / t.sw; });
        if (!_trailTagW[t.tag]) _trailTagW[t.tag] = el.offsetWidth;
    });
    Object.keys(old).forEach((t) => {
        const el = old[t];
        el.classList.add('gone');
        el.style.setProperty('--o', '0');
        if (el.classList.contains('removing')) el._held = { sx: _trailView.scrollLeft, lag: el._lag || 0 };
        _trailTagGone[t] = { el, timer: setTimeout(() => { el.remove(); if (_trailTagGone[t] && _trailTagGone[t].el === el) delete _trailTagGone[t]; }, _cssMs('--slowTrans', 800) + 40) };
    });

    const alone = {};
    Object.keys(tags).forEach((k) => { const g = tags[k]; if (g.wt === 1) { const id = g.only; alone[id] = (alone[id] || 0) + 1; } });
    const tallest = Math.max(0, ...Object.keys(alone).map((id) => alone[id]));
    const floorY = mid - picH - 1.9 * rem, room = floorY - tagTop, need = (tallest + 2) * 1.3 * rem;
    const open = Math.max(1, Math.min(3, 0.9 * room / need));
    list.forEach((t) => {
        t.s = hi > lo ? 0.55 + 0.55 * (t.wt - lo) / (hi - lo) : 0.825;
        t.w = _trailTagW[t.tag] * t.s; t.hh = baseH * t.s * 0.8;
        const [jx, jy] = _trailJitter(t.tag);
        t.x = t.sx / t.sw + (t.wt === 1 ? 0 : jx * 1.3 * rem);
        const base = mid - picH - 1.9 * rem;
        const rise = hi > lo ? Math.pow((t.wt - lo) / (hi - lo), 0.55) * Math.min(1, (hi - lo) / 3) : 0;
        const reach = Math.min(base - tagTop, Math.max(need * open + 4 * rem, 0.8 * (base - tagTop)));
        t.y0 = t.y = Math.max(tagTop, base - rise * reach - (jy + 1) / 2 * 1.3 * rem);
    });
    let placed = [], gap = 0.3 * rem;
    const air = (isMobile ? 0.8 : 1.1) * rem;
    const clash = (t) => placed.some((o) => Math.abs(o.x - t.x) < (o.w + t.w) / 2 + air && Math.abs(o.y - t.y) < (o.hh + t.hh) / 2 + gap);
    const onPicture = (t) => tiles.some((o) => Math.abs(o.x - t.x) < (o.w + t.w) / 2 + 0.4 * rem && t.y + t.hh / 2 > mid - o.h - 2.3 * rem);
    list.sort((p, q) => p.wt - q.wt || p.x - q.x);
    list.forEach((t) => { t.x1 = t.x; t.y1 = t.y; });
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
            else { t.x = t.x1; t.y = t.y0; none++; }
            placed.push(t);
        });
        return none;
    };
    if (open > 1.05) gap = (0.3 + 1.3 * (open - 1)) * rem;
    if (place() && gap > 0.3 * rem) {
        gap = (0.3 * rem + gap) / 2;
        if (place()) { gap = 0.3 * rem; place(); }
    }
    const ties = [];
    list.forEach((t) => t.of.forEach(({ o, f }) => ties.push('<path class="trail-tie" style="--o:' + f.toFixed(3) + '" data-a="' + _esc(o.id) + '" data-b="' + _esc(t.tag) + '"/>')));

    const stacks = {};
    list.forEach((t) => { if (t.wt === 1) (stacks[t.only] = stacks[t.only] || []).push(t); });
    Object.keys(stacks).forEach((id) => {
        stacks[id].forEach((t, k) => { if (k) t.x += (k % 2 ? -1 : 1) * 1.7 * rem; });
    });

    fresh.forEach((t) => {
        const src = from && from[t.tag], el = _trailTagEl[t.tag];
        el.style.transition = 'none';
        if (!src) { _trailPlaceTag(el, t.x - t.w / 2, t.y, t.s); if (from) el.classList.add('stay'); return; }
        _trailPlaceTag(el, src.x + _trailPlaneX(), src.y, src.s);
        el._came = (t.x - t.w / 2) - (src.x + _trailPlaneX());
        el.style.setProperty('--o', '1');
        src.el.classList.add('trail-lift');
    });
    if (fresh.length) void _trailTagsEl.offsetWidth;
    const sway = !from && !_trailBusy && _trailSwayOn(), sprung = [];
    list.forEach((t) => {
        const el = _trailTagEl[t.tag], x = t.x - t.w / 2, at = el._at;
        if (sway && !t.fresh && at && (Math.abs(at.x - x) > 0.5 || Math.abs(at.y - t.y) > 0.5)) {
            el._lag = (el._lag || 0) + at.x - x; el._lagY = (el._lagY || 0) + at.y - t.y;
            el._far = (el._far || 0) + Math.hypot(at.x - x, at.y - t.y);
            el.style.setProperty('--lag', el._lag.toFixed(2) + 'px'); el.style.setProperty('--lagY', (el._lagY + (el._dip || 0)).toFixed(2) + 'px');
            el.style.transition = 'none';
            sprung.push(el);
        }
        else el.style.transition = '';
        el.classList.remove('hl');
        el.style.setProperty('--shift', '0px');
        _trailPlaceTag(el, x, t.y, t.s);
        el.style.setProperty('--o', t.vis.toFixed(3));
        el.style.zIndex = String(1000 - Math.min(999, t.wt));
    });
    if (sprung.length) {
        void _trailTagsEl.offsetWidth;
        sprung.forEach((el) => { el.style.transition = ''; });
        _trailSwayKick();
    }
    _trailPlane.classList.remove('focus', 'tag-focus');
    _trailTiesEl.innerHTML = ties.join('');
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

let _trailMapEl = null;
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
    const n = tiles.length, size = Math.max(1.5, Math.min(0.5 * rem, room / (1.5 * n)));
    _trailMapEl.style.setProperty('--s', size.toFixed(2) + 'px');
    if (_trailMapEl.children.length !== n) _trailMapEl.innerHTML = new Array(n + 1).join('<i></i>');
    const x0 = _trailScrollX, x1 = x0 + W;
    tiles.forEach((o, i) => {
        const l = o.x - o.w / 2, w = Math.max(1, o.w), el = _trailMapEl.children[i];
        const from = Math.max(0, Math.min(1, (x0 - l) / w)), to = Math.max(from, Math.min(1, (x1 - l) / w));
        el.style.setProperty('--a', (from * 100).toFixed(1) + '%');
        el.style.setProperty('--b', (to * 100).toFixed(1) + '%');
        el.className = (to - from > 0.995 ? 'in' : '') + (o.sm ? ' sm' : '');
    });
    _trailMapEl.classList.toggle('all', !_trailMapEl.querySelector('i:not(.in)'));
}

let _trailFollowUntil = 0, _trailFollowing = false;
function _trailDrawLines() {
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

function _trailScrollTo(x) {
    _trailScrollX = Math.max(0, Math.min(_trailMaxScroll, x));
    if (Math.abs(_trailView.scrollLeft - _trailScrollX) > 0.5) _trailView.scrollLeft = _trailScrollX;
    _trailSyncSx();
    if (_trailOpen && !_trailBusy) _trailDrawTags(null);
}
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
        _trailDrawLines();
        requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}
const TRAIL_SWAY = true;
const TRAIL_SWAY_DAMP = 0.72;
const TRAIL_SWAY_NEAR = 1.4;
const TRAIL_SWAY_HIGH = 4;
let _trailSwaying = false, _trailSwayX = 0, _trailSwayAt = 0;
let _trailSx = 0;
function _trailSyncSx() {
    if (!_trailView) return;
    _trailSx = _trailView.scrollLeft;
    _trailTagsEl.style.setProperty('--sx', _trailSx + 'px');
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
            const stem = Math.max(0, foot - e._at.y), h = Math.min(1, stem / room);
            if (e._swayJ === undefined) e._swayJ = _trailJitter(t)[0];
            let lag = e._lag || 0, vel = e._vel || 0, lagY = e._lagY || 0, velY = e._velY || 0;
            const far = Math.min(1, Math.min(e._far || 0, Math.hypot(lag, lagY)) / (12 * rem));
            const w0 = 2 * Math.PI / ((TRAIL_SWAY_NEAR + (TRAIL_SWAY_HIGH - TRAIL_SWAY_NEAR) * h) * (1 + 0.1 * e._swayJ) * (1 + 2 * far)), reach = stem * 0.9 + 1.5 * rem;
            let damp = TRAIL_SWAY_DAMP + (1 - TRAIL_SWAY_DAMP) * far;
            const held = _trailTagDrag && _trailTagDrag.name === t;
            let w = w0;
            if (held) { w = 2 * Math.PI / TRAIL_TAGDRAG_S; damp = 0.85; }
            if (d) { const to = lag + d; lag = Math.abs(to) > reach && Math.abs(to) > Math.abs(lag) ? Math.sign(to) * Math.max(Math.abs(lag), reach) : to; }
            const rest = (e._pull || 0) + (e._dragX || 0) + (e._holdX || 0), restY = (e._dragY || 0) + (e._holdY || 0);
            vel += (-w * w * (lag - rest) - 2 * damp * w * vel) * dt;
            lag += vel * dt;
            velY += (-w * w * (lagY - restY) - 2 * (held ? damp : 0.7) * w * velY) * dt;
            lagY += velY * dt;
            if (Math.abs(lag - rest) < 0.1 && Math.abs(vel) < 1) { lag = rest; vel = 0; e._far = 0; } else more = true;
            if (Math.abs(lagY - restY) < 0.1 && Math.abs(velY) < 1) { lagY = restY; velY = 0; } else more = true;
            const lean = Math.min(Math.abs(lag), 0.95 * stem), want = stem > 1 && !held ? 0.3 * (stem - Math.sqrt(stem * stem - lean * lean)) : 0;
            const dip = Math.abs(want - (e._dip || 0)) < 0.1 ? want : (e._dip || 0) + (want - (e._dip || 0)) * (1 - Math.exp(-dt / 0.5));
            if (dip !== want) more = true;
            if (lag !== e._lag) e.style.setProperty('--lag', lag.toFixed(2) + 'px');
            e.style.setProperty('--lagY', (lagY + dip).toFixed(2) + 'px');
            e._dip = dip;
            e._lag = lag; e._vel = vel; e._lagY = lagY; e._velY = velY;
        });
        _trailDrawLines();
        if (more) requestAnimationFrame(step); else _trailSwaying = false;
    };
    requestAnimationFrame(step);
}

function _trailTagsFollow(id, dx, dy) {
    const sway = _trailSwayOn();
    Object.keys(_trailTagEl).forEach((t) => {
        const e = _trailTagEl[t], share = (dx || dy) && e._share ? (e._share[id] || 0) : 0;
        e._dragX = share * dx;
        e._dragY = share * dy * 0.6;
        if (sway) return;
        e.style.setProperty('--lag', e._dragX.toFixed(2) + 'px');
        e.style.setProperty('--lagY', e._dragY.toFixed(2) + 'px');
    });
    if (sway) _trailSwayKick(); else _trailFollow(100);
}

if (_trailView) _trailView.addEventListener('scroll', () => {
    _trailSyncSx();
    _trailSwayKick();
    const x = _trailView.scrollLeft;
    if (Math.abs(x - _trailScrollX) < 0.5) return;
    _trailScrollX = x;
    if (_trailOpen && !_trailBusy) _trailDrawTags(null);
}, { passive: true });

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

function _trailUnderAddress(fromAddress) {
    if (fromAddress) return _shownBase || '';
    const a = _parseAddress();
    return a.trails ? (_shownBase || '') : _formatAddress({ ...a, about: false, image: false });
}
const _trailBarePath = () => window.location.pathname + window.location.search;
function _trailUnderView() {
    const v = _parseAddress(_trailUnder).view;
    return v === 'list' || v === 'grid' ? v : 'map';
}

const TRAIL_MINE = { trailOwn: true };
const _trailAddress = () => _formatAddress({ trails: true, s: _trailEncode(_trailList()) });
function _trailWriteEdit() {
    if (!_trailOpen || _trailList().length < 1 || !_parseAddress().trails) return;
    const h = _trailAddress();
    if (window.location.hash !== h) history.pushState(TRAIL_MINE, '', h);
}

function _trailShow(fromAddress) {
    const turned = _trailTurned;
    _trailTurned = false;
    if (_trailOpen || _trailBusy || !_appBooted || _trailList().length < 1) return;
    if (lightboxOpen) closeLightbox(true);
    if (infoIsOpen()) closeInfo(false);
    _cancel('trail.done', 'trail.reveal', 'trail.show');
    _tipHide();
    _trailUnder = _trailUnderAddress(fromAddress);
    try { sessionStorage.setItem(TRAIL_UNDER_STORE, _trailUnder); } catch (e) {}
    if (!fromAddress) history.pushState(TRAIL_MINE, '', _trailAddress());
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
    const latest = _trailLay.tiles.length ? _trailLay.tiles[_trailLay.tiles.length - 1].id : '';
    if (latest !== _trailSeenLatest) _trailScrollX = _trailMaxScroll;
    _trailSeenLatest = latest;
    _trailScrollX = Math.max(0, Math.min(_trailMaxScroll, _trailScrollX));
    _trailView.scrollLeft = _trailScrollX;
    _trailPlane.classList.toggle('sway', _trailSwayOn());
    _trailSyncSx();
    if (rects) _trailLay.tiles.forEach((o) => { if (rects[o.id]) { const img = _viewPicture(o.id); if (img) img.classList.add('trail-lift'); } });
    _trailRenderTiles(rects);
    _trailDrawTags(chips);
    void _trailView.offsetWidth;
    _trailView.classList.add('on');
    document.body.classList.add('trail-open');
    _trailCrossTip(true);
    document.documentElement.classList.add('trail-noscroll');
    _updateDocTitle();
    if (still) { document.body.classList.add('trail-settled'); _trailPeek(false); return; }
    const moveMs = _cssMs('--slowTrans', 800), coverMs = _cssMs('--quickTrans', 200);
    _trailFollow(coverMs + moveMs + 150);
    _after('trail.done', () => {
        _trailBusy = false;
        _trailSwayStop();
        if (_trailSwayOn()) {
            const most = 2 * _trailLay.rem;
            Object.keys(_trailTagEl).forEach((t) => {
                const e = _trailTagEl[t], by = e._came ? Math.max(-most, Math.min(most, e._came * 0.06)) : _trailJitter(t)[0] * 0.3 * _trailLay.rem;
                e._came = 0;
                e._vel = by * 2.5;
            });
            _trailSwayKick();
        }
        _trailPeek(false);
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

function _trailClose(target, instant, keepAddress, bring) {
    if (!_trailOpen || (_trailBusy && !instant)) return;
    _cancel('trail.done', 'trail.route', 'trail.reveal', 'trail.show');
    _trailSwayStop();
    document.body.classList.remove('trail-settled');
    if (_still()) {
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
        if (instant) history.replaceState(null, '', _trailUnder || _trailBarePath());
        else history.pushState(null, '', _trailUnder || _trailBarePath());
    }
    const move = () => {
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
        _after('trail.done', () => {
            _trailView.classList.add('lifting');
            _trailView.classList.remove('on');
            _after('trail.done', _trailEnd, moveMs / 2 + 40);
        }, moveMs + 20);
    };
    const leave = () => {
        document.documentElement.classList.remove('trail-noscroll');
        if (routed && bring && bring.length) _trailBringIntoView(bring);
        if (routed) {
            if (typeof _updateTagCloud === 'function') _updateTagCloud();
            void document.body.offsetWidth;
            document.body.classList.remove('notransition', 'animated', 'stagger-reveal');
        }
        if (instant) { _trailEnd(); return; }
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
    if (routed) _after('trail.route', leave, 60); else leave();
}

function _trailCloseToView(view) {
    const a = _parseAddress(_trailUnder), was = isMobile ? a.i : '';
    _trailClose({ ...a, view, i: isMobile ? '' : a.i, t: '', q: '', y: '', about: false, trails: false, image: false, s: '' },
        false, false, was ? [was] : null);
}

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

function _trailLeavingByPress() {
    if (isMobile && _parseAddress(_trailUnder).i) return false;
    return _trailOpen && !_trailUndo && !_trailView.classList.contains('leaving');
}
function _trailPressTarget() {
    if (!_trailLeavingByPress()) return _trailBtn;
    return document.querySelector('#mode-btn .view-seg[data-view="' + _trailUnderView() + '"]') || _trailBtn;
}
function _trailLightReturn() {
    const seg = _trailPressTarget();
    if (seg !== _trailBtn && !_trailBusy) _pressFeedback(seg);
}
if (_trailBtn) _trailBtn.addEventListener('pointerdown', () => {
    if (!_trailLeavingByPress()) return;
    const seg = _trailPressTarget();
    if (seg === _trailBtn) return;
    if (_trailBtn._recentPressTimer) { clearTimeout(_trailBtn._recentPressTimer); _trailBtn._recentPressTimer = null; }
    _trailBtn.classList.remove('recent-press');
    _pressFeedback(seg);
}, { passive: true });
let _trailWant = '';
function _trailToggle() {
    if (_trailUndo) { _trailUndoClear(); return; }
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

function _trailRoute(a, initial) {
    if (_trailRouting || a.about) return false;
    if (a.trails) {
        const shared = a.s ? _trailDecode(a.s) : [];
        const mine = !!(history.state && history.state.trailOwn);
        const was = _trailEncode(_trailList());
        if (shared.length) {
            if (_trailCount() < 1) {
                _trailSteps = shared; _trailShown = true; _trailSave(); _trailSyncButton();
                if (_trailUndo) _trailUndoDrop();
            } else if (_trailEncode(shared) !== _trailEncode(_trailSteps)) {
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
            if (_trailEncode(_trailList()) !== was) _trailRedraw();
            if (window.location.hash !== address) history.replaceState(state, '', address);
            return true;
        }
        const nothing = _trailList().length < 1;
        if (_shownBase === null || nothing) {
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
        const show = () => {
            if (!_appBooted) { _after('trail.show', show, 120); return; }
            _trailShow(true);
        };
        show();
        return true;
    }
    _cancel('trail.show');
    if (!_trailOpen) return false;
    const to = _formatAddress({ ...a, image: false });
    if (to === _trailUnder) { _trailClose(null, _trailBusy, true); return true; }
    _trailClose(null, true, true);
    return false;
}

function _trailRedraw() {
    if (!_trailOpen) return;
    if (_trailList().length < 1) { _trailClose(null); return; }
    _trailLayout();
    _trailRenderTiles(null);
    _trailScrollTo(_trailScrollX);
    _trailFollow(_cssMs('--slowTrans', 800) + 150);
}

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
        _trailLayout();
        _trailScrollTo(_trailScrollX);
    };
    requestAnimationFrame(step);
}

function _trailOwn(id) {
    const ids = new Set(Array.isArray(id) ? id : [id]);
    const lines = [], others = {}, mine = {};
    _trailPlane.querySelectorAll('.trail-tie, .trail-arc').forEach((l) => {
        const a = l.getAttribute('data-a'), b = l.getAttribute('data-b');
        if (l.classList.contains('trail-arc')) { if (ids.has(a) || ids.has(b)) lines.push(l); return; }
        if (ids.has(a)) { lines.push(l); mine[b] = true; } else others[b] = true;
    });
    return { lines, tags: Object.keys(mine).filter((t) => !others[t] && _trailTagEl[t]).map((t) => _trailTagEl[t]) };
}

function _trailRemove(id) {
    const ids = Array.isArray(id) ? id : [id], gone = new Set(ids);
    _trailSteps = _trailSteps.filter((s) => !gone.has(s.id));
    if (gone.has(_trailLastSel)) _trailLastSel = '';
    _trailSave();
    const els = ids.map((i) => _trailTileEl[i]).filter(Boolean);
    const plain = !_trailOpen || !els.length || _still() || _trailList().length < 1 || _prefersReducedMotion();
    _trailWriteEdit();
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
        _trailTagsEl.querySelectorAll('.trail-tag.removing:not(.gone)').forEach((t) => t.classList.remove('removing'));
        _after('trail.rmDone', () => _trailView.classList.remove('closing'), closeMs + 40);
    }, ms);
}

function _trailClearAll() {
    if (!_trailOpen) return;
    _trailUndo = { steps: _trailSteps, seen: _trailSeenLatest, x: _trailScrollX };
    _trailSteps = [];
    _trailLastSel = _selectedItemId();
    _trailSeenLatest = null;
    _trailScrollX = 0;
    _trailSave();
    if (_trailBtn) _trailBtn.setAttribute('data-tip', 'Restore trail');
    _trailUndoOffer(TRAIL_UNDO_MS, TRAIL_UNDO_HOLD_MS);
    if (_trailBtn && typeof _tipShow === 'function') _after('trail.undoTip', () => {
        if (!_trailUndo) return;
        _tipShow(_trailBtn);
        _after('trail.undoTip', () => { if (!_tipFor) _tipHide(); }, TRAIL_UNDO_HOLD_MS + 300);
    }, 250);
    _trailClose(null);
}

const TRAIL_UNDO_MS = 5000, TRAIL_UNDO_AGAIN_MS = 3000;
const TRAIL_UNDO_HOLD_MS = 1500;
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
    const show = () => {
        if (_trailOpen || _trailBusy) { _after('trail.undoShow', show, 100); return; }
        _trailShow(false);
    };
    show();
}
if (_trailBtn) {
    _trailBtn.addEventListener('mouseenter', () => {
        if (!_trailUndo) return;
        _cancel('trail.undo');
        document.body.classList.add('trail-undo-hover');
    });
    _trailBtn.addEventListener('mouseleave', () => { if (_trailUndo) _trailUndoOffer(TRAIL_UNDO_AGAIN_MS); });
}

function _trailShareUrl() {
    return window.location.origin + _trailBarePath() + _formatAddress({ trails: true, s: _trailEncode(_trailList()) });
}
function _trailShare() {
    if (!_trailOpen) return;
    const url = _trailShareUrl(), btn = document.getElementById('trail-share-btn');
    if (isTouchFirst && navigator.share) { navigator.share({ title: document.title, url }).catch(() => {}); return; }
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

if (_trailBtn) _trailBtn.addEventListener('click', (e) => { e.stopPropagation(); _trailToggle(); });

if (_trailView) {
    _trailView.addEventListener('wheel', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (_trailBusy) return;
        _trailScrollTo(_trailScrollX + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY));
    }, { passive: false });
    _trailView.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); });
    _trailView.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (e.button || e.pointerType === 'touch' || _trailBusy || e.target.closest('.trail-rm, .trail-tag-rm')) return;
        const tile = e.target.closest('.trail-tile'), tag = tile ? null : e.target.closest('.trail-tag');
        _trailDrag = { x: e.clientX, y: e.clientY, on: false, tile: tile ? tile.getAttribute('data-id') : '', tag: tag ? tag.getAttribute('data-tag') : '' };
    });
    window.addEventListener('pointermove', (e) => {
        if (!_trailDrag) return;
        const dx = e.clientX - _trailDrag.x;
        if (_trailDrag.tile) {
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
        const light = (view) => _pressFeedback(document.querySelector('#mode-btn .view-seg[data-view="' + view + '"]'));
        if (tile) {
            const view = _trailUnderView();
            if (!isMobile) light(view);
            _trailClose({ view, i: tile.getAttribute('data-id') });
            return;
        }
        const tag = e.target.closest('.trail-tag');
        if (tag) {
            const name = tag.getAttribute('data-tag'), rel = _trailRel['t:' + name] || new Set();
            const a = _trailScrollX, b = a + window.innerWidth, tr = tag.getBoundingClientRect(), tx = tr.left + tr.width / 2 + _trailPlaneX();
            const near = _trailLay.tiles.filter((o) => rel.has('i:' + o.id) && o.x + o.w / 2 > a && o.x - o.w / 2 < b)
                .sort((p, q) => Math.abs(p.x - tx) - Math.abs(q.x - tx))[0];
            const bring = near ? [near.id] : [];
            tag.classList.add('chosen');
            light(_trailUnderView());
            _trailClose({ view: _trailUnderView(), t: name }, false, false, bring);
        }
    });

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
            l.classList.toggle('hl', l.classList.contains('trail-arc')
                ? (id ? (a === id || b === id) : (rel.has('i:' + a) && rel.has('i:' + b)))
                : (a === id || b === name));
        });
        if (tile) _trailGather();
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

const TRAIL_PRESS_MS = 350;
let _trailReorder = null;

function _trailReorderStart(id, clientX, clientY) {
    const el = _trailTileEl[id];
    if (!el || !_trailLay || _trailBusy || _trailReorder) return;
    const o = el._tile;
    _trailReorder = { id, el, grab: clientX + _trailScrollX - (o.x - o.w / 2), order: _trailLay.tiles.map((t) => t.id), x: clientX, y0: clientY, armed: false };
    _trailReorder.k = _trailReorder.order.indexOf(id);
    el.classList.add('reordering');
    _trailView.classList.add('reordering');
    _trailPlane.classList.remove('focus', 'tag-focus');
    const edge = () => {
        const r = _trailReorder;
        if (!r) return;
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
    if (clientY !== undefined && r.y0 !== undefined) {
        const d = Math.max(0, clientY - r.y0);
        r.down = d;
        r.el.style.transform = d ? 'translateY(' + d + 'px)' : '';
        r.armed = d >= TRAIL_PULL_REM * _trailLay.rem;
        _trailPullArm(r.id, r.el, r.armed);
    }
    const o = r.el._tile, left = clientX + _trailScrollX - r.grab, mid = left + o.w / 2;
    r.el.style.left = left + 'px';
    const others = _trailLay.tiles.filter((t) => t.id !== r.id);
    const k = others.filter((t) => t.x < mid).length;
    if (k !== r.k) {
        r.k = k;
        r.order = others.map((t) => t.id);
        r.order.splice(k, 0, r.id);
        _trailLayout(r.order);
        _trailRenderTiles(null);
        _trailDrawTags(null);
    }
    const at = r.el._tile || o;
    _trailTagsFollow(r.id, mid - at.x, clientY !== undefined && r.y0 !== undefined ? Math.max(0, clientY - r.y0) : (r.down || 0));
    _trailFollow(_cssMs('--slowTrans', 800) + 100);
}

function _trailReorderEnd() {
    const r = _trailReorder;
    if (!r) return;
    _trailReorder = null;
    _trailTagsFollow(r.id, 0, 0);
    const first = {};
    _trailList().forEach((s) => { if (!first[s.id]) first[s.id] = s; });
    const list = r.order.filter((id) => first[id]).map((id) => first[id]);
    _trailSteps = list; _trailSave();
    _trailSeenLatest = list.length ? list[list.length - 1].id : '';
    r.el.classList.remove('reordering');
    _trailView.classList.remove('reordering');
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

const TRAIL_PULL_REM = 5;
let _trailPull = null;

function _trailPullArm(id, el, on) {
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
    let press = null;
    _trailView.addEventListener('touchstart', (e) => {
        e.stopPropagation();
        _cancel('trail.press');
        press = null;
        const one = e.touches.length === 1 && e.target.closest;
        const tile = one ? e.target.closest('.trail-tile') : null, tag = one && !tile ? e.target.closest('.trail-tag') : null;
        if ((!tile && !tag) || _trailBusy || e.target.closest('.trail-rm')) return;
        const t = e.touches[0];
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
        _cancel('trail.press');
        if (!press.tag && dy > 0 && dy > Math.abs(dx)) { _trailPullStart(press.id, press.y); if (e.cancelable) e.preventDefault(); _trailPullMove(t.clientY); }
        press = null;
    }, { passive: false });
    const lift = () => { _cancel('trail.press'); press = null; _trailReorderEnd(); _trailPullEnd(); _trailTagDragEnd(); };
    _trailView.addEventListener('touchend', lift);
    _trailView.addEventListener('touchcancel', lift);
    _trailView.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('.trail-tile, .trail-tag')) e.preventDefault(); });
}

const TRAIL_TAGDRAG_S = 0.55;
const TRAIL_TAGDRAG_RISE_S = 0.4;
const TRAIL_TAGDRAG_SINK_S = 0.25;
let _trailTagDrag = null;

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
    const sw = {};
    tiles.forEach((t, i) => {
        const l = i ? (tiles[i - 1].x + t.x) / 2 : t.x - t.lw / 2, r = i < tiles.length - 1 ? (t.x + tiles[i + 1].x) / 2 : t.x + t.lw / 2;
        sw[t.id] = r - l;
    });
    _trailTagDrag = { name, x0: clientX, y0: clientY, x: clientX, y: clientY, gx: clientX - (r.left + r.width / 2), gy: clientY - (r.top + r.height / 2),
        cw: group.reduce((n, id) => n + _trailBox(id, _trailLay.area * TRAIL_CLUSTER_AREA).w + 0.5 * _trailLay.rem, 0) + 2 * _trailLay.rem,
        orig: ids, order: ids, group, others: ids.filter((id) => !rel.has('i:' + id)), sw, start: tiles[0].x - tiles[0].lw / 2, armed: false, k: -1 };
    _trailView.classList.add('tag-dragging');
    _trailDrawTags(null);
    _trailFocus(null, _trailTagEl[name]);
    if (_trailTagEl[name]) _trailTagEl[name].classList.add('dragging');
    const edge = () => {
        const d = _trailTagDrag;
        if (!d || !_trailLay) return;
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

function _trailTagPush() {
    const d = _trailTagDrag;
    if (!d || !_trailLay) return;
    const tag = _trailTagEl[d.name], rem = _trailLay.rem, r = tag ? tag.getBoundingClientRect() : null;
    const tallest = d.group.reduce((m, id) => { const o = _trailTileEl[id] && _trailTileEl[id]._tile; return o ? Math.max(m, _trailLay.mid - (o.y - o.h / 2)) : m; }, 0);
    const foot = r ? Math.max(d.y - d.gy + r.height / 2, r.bottom) : d.y;
    const push = Math.max(0, foot + rem - (_trailLay.mid - tallest));
    const way = Math.max(1, _trailLay.mid - d.y0), part = Math.max(0, (d.y - d.y0) / way), most = 1.5 * tallest + 5 * rem;
    const want = Math.max(push, part < 1 ? most * part * part * part : most + (d.y - _trailLay.mid));
    const now = performance.now(), dt = Math.min(0.05, Math.max(0.001, (now - (d.pushAt || now)) / 1000)), was = d.drop || 0;
    d.pushAt = now;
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
    const armed = d.armed || dist >= far;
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
        d.redrawn = true;
    };
    const was = d.armed;
    d.armed = armed;
    if (armed && (!was || k !== d.k)) {
        d.k = k;
        const order = d.others.slice();
        order.splice(k, 0, ...d.group);
        const byNear = d.group.slice().sort((p, q) => Math.abs(_trailTileEl[p]._tile.x - px) - Math.abs(_trailTileEl[q]._tile.x - px));
        byNear.forEach((id, n) => { _trailTileEl[id].style.transitionDelay = Math.min(240, n * 70) + 'ms'; });
        relay(order);
    }
    const tag = _trailTagEl[d.name];
    const line = _trailLay.mid - _trailLay.picH / 2 + (d.doomed ? -0.5 : 0.5) * rem, below = clientY - line;
    const doomed = below > 0;
    if (doomed !== !!d.doomed || (doomed && !_trailPlane.querySelector('.pull-armed'))) {
        d.doomed = doomed;
        _trailPullArm(d.group, d.group.map((id) => _trailTileEl[id]), doomed);
    }
    if (tag) tag.classList.toggle('doomed', doomed);
    let to = at;
    d.group.forEach((id) => {
        const el = _trailTileEl[id];
        if (!el) return;
        const want = to + d.sw[id] / 2; to += d.sw[id];
        const lean = armed ? 0 : Math.max(-2.5 * rem, Math.min(2.5 * rem, (want - el._tile.x) * 0.2 * Math.min(1, dist / far)));
        el.style.translate = lean ? lean.toFixed(1) + 'px 0' : '';
    });
    if (tag) {
        const r = tag.getBoundingClientRect();
        tag._holdX = clientX - d.gx - (r.left + r.width / 2 - (tag._lag || 0));
        tag._holdY = clientY - d.gy - (r.top + r.height / 2 - (tag._lagY || 0) - (tag._dip || 0));
        if (_trailSwayOn()) _trailSwayKick();
        else { tag.style.setProperty('--lag', tag._holdX.toFixed(2) + 'px'); tag.style.setProperty('--lagY', tag._holdY.toFixed(2) + 'px'); }
    }
    _trailFollow(_cssMs('--slowTrans', 800) + 300);
}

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
    if (d.doomed) { _trailRemoveTag(d.name, d.group); return; }
    d.group.forEach((id) => { const el = _trailTileEl[id]; if (el) { el.classList.remove('led'); el.style.transform = ''; } });
    _trailPullArm(d.group, d.group.map((id) => _trailTileEl[id]), false);
    if (d.armed && d.order.join() !== d.orig.join()) {
        const first = {};
        _trailList().forEach((s) => { if (!first[s.id]) first[s.id] = s; });
        const list = d.order.filter((id) => first[id]).map((id) => first[id]);
        _trailSteps = list; _trailSave();
        _trailSeenLatest = list.length ? list[list.length - 1].id : '';
        _trailWriteEdit();
    }
    _trailLayout();
    if (d.armed) _trailAnchorTo(d.group, d.x);
    _trailRenderTiles(null); _trailDrawTags(null);
    _trailSwayKick();
    _trailFollow(_cssMs('--slowTrans', 800) + 300);
}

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

document.addEventListener('click', (e) => {
    if (!_trailOpen || !e.target.closest) return;
    const seg = e.target.closest('.view-seg');
    if (seg && seg.getAttribute('data-view') === _trailUnderView() && !(isMobile && _parseAddress(_trailUnder).i)) { e.stopPropagation(); _trailClose(null); return; }
    if (seg) { e.stopPropagation(); e.preventDefault(); _trailCloseToView(seg.getAttribute('data-view')); return; }
    if (e.target.closest('#search-cancel-btn')) { e.stopPropagation(); e.preventDefault(); _trailLightReturn(); _trailClose(null); return; }
    if (seg || e.target.closest('#shuffle-btn, #search-box, #mastodon-btn')) _trailClose(null, true);
}, true);

document.addEventListener('touchend', (e) => {
    if (!_trailOpen || !e.target.closest || !e.target.closest('#search-cancel-btn')) return;
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
    _trailLightReturn();
    _trailClose(null);
}, { capture: true, passive: false });

window.addEventListener('keydown', (e) => {
    if (isMobile) return;
    if (typeof _welcomeOpen === 'function' && _welcomeOpen()) return;
    if (document.activeElement === searchInput) return;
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
        _trailLightReturn();
        _trailClose(null);
        return;
    }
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

let _trailTurned = false;
_onModeChange(() => {
    if (_trailUndo) _trailUndoDrop();
    if (_trailOpen) {
        _trailSwayStop();
        _trailEnd();
        _trailTurned = true;
    }
    _trailSyncButton();
});

const TRAIL_PEEK = '\u0000trail';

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

// ---- src/app/main.js ----
let _bootBase = null;
let _appBooted = false;
let _modeSwitchTo = null;

(window._itemsRequest || fetch('items.json', { cache: 'no-cache' }))
    .then(r => r.json())
    .then(async data => {
        items = hydrate(data);
        _ingestItemImages(items);
        _applyImageBundle(items);
        (window._smallRequest || fetch('items.bin', { cache: 'no-cache' }))
            .then(r => { if (!r.ok) throw new Error('items.bin: ' + r.status); return r.arrayBuffer(); })
            .then(_applySmallBundle)
            .catch(err => console.warn(err));

        await _yieldToBrowser();

        for (let i = 0; i < items.length; i++) {
            items[i]._dx = items[i].umap_x;
            items[i]._dy = items[i].umap_y;
        }
        await _yieldToBrowser();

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

        {
            const _itemById = _getTagItemById();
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
            for (const center of items) {
                const linkedSet = _preLinkedSet[center.id];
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
                    cls += isLow ? ' monad-low' : ' monad-show-label';
                    const baseScale = 0.022 + att * 0.063;
                    const imgScale = isLow ? 0 : (isLinked ? Math.max(baseScale, 0.04) : baseScale);
                    p._mc[center.id] = { cls, att, imgScale, isLow };
                }
            }
        }
        await _yieldToBrowser();

        _bootBase = {
            html: document.documentElement.className,
            body: document.body.className.replace(/\bbooting\b/, '').replace(/\s+/g, ' ').trim(),
            rootStyle: document.documentElement.getAttribute('style') || ''
        };
        document.body.classList.add('notransition');

        handleHashChange(true);

        if (!_isPanelView()) update();

        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(() => {
                if (viewMode === 'monad' && selectedMonadId) _monadReconcileLayout(selectedMonadId);
            }).catch(() => {});
        }

        window.addEventListener('hashchange', () => handleHashChange(false));

        const _a = _parseAddress();
        const _isMobileListHashLoad = isMobile && viewMode === 'list' && !!(_a.i || _a.t || _a.q || _a.y);
        const _waitFrames = (n, cb) => {
            if (n <= 0) return cb();
            requestAnimationFrame(() => _waitFrames(n - 1, cb));
        };
        _waitFrames(_isMobileListHashLoad ? 5 : 2, () => {
            document.body.classList.remove('notransition');
            document.body.classList.remove('animated', 'stagger-reveal');
            _endBooting();
            _scheduleImageHealthSweep(600);
            _appBooted = true;
            if (_modeSwitchTo !== null && _modeSwitchTo !== isMobile) _switchMode(_modeSwitchTo);
        });
    })
    .catch(err => { console.error(err); _endBooting(); });

function _endBooting() {
    const b = document.body;
    if (!b.classList.contains('booting')) return;
    b.classList.add('booted-now');
    b.classList.remove('booting');
    _after('boot.fade', () => b.classList.remove('booted-now'), _cssMs('--midTrans', 400) + 60);
}

update();
_netRequestDraw(0);

function _switchMode(mobile) {
    _modeSwitchTo = mobile;
    if (!_appBooted) return;
    _modeSwitching = true;
    const curtain = document.getElementById('mode-curtain');
    if (curtain) curtain.classList.add('up');
    if (_pending('mode.switch')) return;
    const busy = () => _viewTransitionActive() || _zoomAnimating || _modeBridgeInFlight || _stubBridgeActive;
    if (!busy()) { _runModeSwitch(); return; }
    _afterSettled('mode.switch', _runModeSwitch, { busy, stepMs: 40, capMs: 1500 });
}

function _runModeSwitch() {
    const mobile = _modeSwitchTo;
    if (mobile === isMobile) { _lowerModeCurtain(); return; }
    const anchor = _modeSwitchAnchor();
    try {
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
        window.scrollTo(0, 0);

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
        const collection = items;
        items = [];
        try { update(); } finally { items = collection; }
        _netRequestDraw(0);

        document.body.classList.add('notransition');
        handleHashChange(true);
        if (!_isPanelView()) update();
        _netRequestDraw(0);
        if (_isPanelView()) _applyBodyScroller();
    } catch (err) {
        console.error(err);
        try {
            const welcome = document.getElementById('welcome');
            sessionStorage.setItem('atlas.modeReload', welcome && !welcome.hidden ? 'welcome-open' : 'welcome-closed');
        } catch (e) {}
        location.reload();
        return;
    }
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
    if (curtain) curtain.classList.remove('up');
}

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
