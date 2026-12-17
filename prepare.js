#!/usr/bin/env node

/**
 * prepare.js
 *
 * One-stop script to:
 *  1) parse a BibDesk-exported BibTeX file (optionally selecting a BibDesk Static Group)
 *  2) write items.json, the single artifact the web app loads
 *  3) generate / update one preview image per item in ./images/<id>.webp
 *  4) write the small tier: each item's size and average colour into items.json,
 *     the thumbnails themselves into one binary file, items.bin
 *  5) generate an RSS 2.0 feed (feed.xml by default, newest 100 items), which
 *     takes new items one at a time, as the Mastodon bot posts them
 *  6) optionally upload whatever differs from the last upload, through Transmit (--upload)
 *  7) optionally post one item a day to the atlas's Mastodon bot (--mastodon)
 *  8) build the deployed index.html from index_dev.html (lean: markup, a link to
 *     the stylesheet and a script tag, every comment stripped) and bundle the
 *     scripts in src/app into src/app.js
 *
 * items.json holds the shape the interface consumes directly, so nothing is
 * parsed on either side of the build: the fields come out of BibTeX already
 * named and typed the way the app reads them, and JSON.parse is the whole
 * client-side reader.
 *
 * Defaults are tuned for local dev on http://localhost:5500
 * Override via env vars (examples):
 *   BIB_PATH=/path/to/ref.bib ITEMS_PATH=items.json node prepare.js
 *   SITE_BASE="http://localhost:5500" FEED_PATH=feed.xml FEED_TITLE="..." node prepare.js
 *   UPLOAD_FAVORITE="infovis" UPLOAD_REMOTE_ROOT="/atlas" node prepare.js --upload
 *   MASTODON_INSTANCE="https://datavis.social" MASTODON_TIME="12:00" node prepare.js --mastodon
 *   node prepare.js --postdates   # write the days of past posts into BibDesk, then exit
 */

const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const { UMAP } = require("umap-js");
const crypto = require("crypto");
const { spawn, execFile, execFileSync } = require("child_process");

// -------------------- Config --------------------

const bibtexPath = process.env.BIB_PATH || "/Users/doerk/Library/Mobile Documents/com~apple~Preview/Documents/BibDesk/ref.bib";
const itemsPath = process.env.ITEMS_PATH || "./items.json";

// The page that is developed against (separate files, comments and all) and the
// one that is deployed, built from it. See "Deployed page" below.
const devIndexPath = process.env.INDEX_DEV_PATH || "./index_dev.html";
const indexPath = process.env.INDEX_PATH || "./index.html";
// The stylesheet stays a file of its own, linked from index.html as it is. The
// scripts in src/app are bundled into one file, which index.html loads.
const stylePath = process.env.STYLE_PATH || "./src/style.css";
const appBundlePath = process.env.APP_BUNDLE_PATH || "./src/app.js";

const outDir = process.env.IMAGES_DIR || "./images";
const archiveDir = process.env.IMAGES_ARCHIVE_DIR || "../images_";
const sourceDir = process.env.SOURCE_IMAGES_DIR || "../_images";
// Images are constrained by max *area* (width * height) rather than max side, so
// images with differing aspect ratios get a comparable pixel budget.
// Override via IMAGE_SIZE_AREA and IMAGE_SIZE_S_AREA.

// One image per item, written straight into outDir as <id>.webp. There is no
// tier subdirectory because there is no longer a tier to choose: the small tier
// travels in items.bin and covers map, list and grid, and this one file
// covers everything else, selection and lightbox alike.
const imageArea = Number(process.env.IMAGE_SIZE_AREA || 1000000);
// 20000 px (about 120 x 168 for a portrait page, 190 x 106 for a 16:9 frame):
// sharp at the list's and the grid's thumbnail sizes on a 2x screen. Twice the
// bytes of the 10000 it was while the thumbnails rode inside items.json, which
// no longer matters to the first paint: nothing waits for them.
const smallArea = Number(process.env.IMAGE_SIZE_S_AREA || 20000);

const webpQuality = Number(process.env.IMAGE_WEBP_QUALITY || 65);

// -------------------- Small tier (items.json + items.bin) --------------------
// Split in two so the data comes first. Every item that has an image carries
// one "image" object in items.json, holding the dimensions the layout needs
// before anything is decoded and the average colour its stub is painted in: all
// the first paint wants. The small webps themselves go into one binary file,
// items.bin, which the interface asks for alongside items.json and
// applies when it arrives; until then each thumbnail is its stub colour. One
// request rather than one per thumbnail (the server speaks HTTP/1.1, so a few
// hundred would queue six at a time), and raw bytes rather than base64 inside
// the JSON, a third smaller.
// An item with no image simply has NO image property, so absence is the signal
// and the interface never requests one.
//
// The file names its own contents, so items.json and it never have to match:
//   "DIDS"                 4 bytes, ASCII
//   header length          uint32, little-endian
//   header                 UTF-8 JSON, [[id, offset, length], ...], offsets
//                          counted from the end of the header
//   the webps, end to end
// An upload that has sent one of the two files and not yet the other leaves an
// item without its thumbnail for a moment (it stays its colour), never with
// another item's.
const imagesCachePath = path.join(outDir, ".images-cache.json");
// Beside items.json and named after it (items.json -> items.bin), so the two
// halves of the small tier sit together.
const smallBundlePath = process.env.SMALL_BUNDLE_PATH ||
  path.join(path.dirname(itemsPath), path.basename(itemsPath, path.extname(itemsPath)) + ".bin");
const SMALL_BUNDLE_MAGIC = "DIDS";
// The cache is a record of what the previous run found, so a run that starts
// from scratch has to start without it: RESET_IMAGE_CACHE=1, or --reset-images
// on the command line, deletes it once at startup. Not on every build: the
// noImage half is the only thing that keeps watch mode from re-fetching an
// og:image for every image-less item each time a file changes.
const resetImageCache =
  (process.env.RESET_IMAGE_CACHE && process.env.RESET_IMAGE_CACHE !== "0") ||
  process.argv.includes("--reset-images");
// Encoded from the full-size file, so the downscale to the small area hides the
// recompression rather than stacking it on an already-small source.
// Bumped when the format or the encode settings change, to force a full rebuild.
// "5": w,h now hold the full-size image's dimensions, not the thumbnail's.
// "6": the thumbnails move to images/small.bin (since moved to items.bin, beside items.json), at 20000 px instead of 10000.
const SMALL_FORMAT = "6";

// Every earlier layout of this directory: images/s/ and images/m/ were tiers,
// images/l/ held what now sits directly in outDir, and s.csv held what is now
// the image property in items.json. None is served any more, so each is removed
// on sight rather than left to go stale behind a build that no longer writes it.
const legacySmallDir = path.join(outDir, "s");
const legacyMediumDir = path.join(outDir, "m");
const legacyLargeDir = path.join(outDir, "l");
const legacySmallCsv = path.join(outDir, "s.csv");
const legacySmallCache = path.join(outDir, ".s-cache.json");
const legacySmallBundle = path.join(outDir, "small.bin");

// If an og:image is extremely small (often just a publisher logo),
// treat it as "no image" and fall back to the gray placeholder.
// Override via env var if needed.
const minOgImageBytes = Number(process.env.MIN_OG_IMAGE_BYTES || 8 * 1024);
// An og:image smaller than this on BOTH sides is skipped as well (icons,
// logos, tiny thumbnails). One side at or above it is enough to keep it.
const minOgImageSide = Number(process.env.MIN_OG_IMAGE_SIDE || 300);


// Ignore Tag blacklist (comma-separated via env TAG_BLACKLIST). Tokens are normalized like other tags.
// Example: TAG_BLACKLIST="critical,overview"
const tagBlacklistRaw = [ "visualization", "critical", "philosophy", "cscw", "hci",  "_a", "_na" ];

// Minimum keyword/tag frequency: a tag is only kept if it appears on at least
// this many items across the collection. Tags below the threshold are dropped
// from items.json (and from the items used for RSS). Counting is
// case-insensitive and per-item (a tag repeated within one item counts once).
//   1 => keep everything
//   2 => drop tags that appear only once
//   3 => also drop tags that appear only twice (default)
// Override via env var MIN_TAG_FREQUENCY.
const minTagFrequency = (() => {
  const n = Number(process.env.MIN_TAG_FREQUENCY);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 3;
})();

// Public base URL of the web app (maps to the local output paths below).
// Examples:
//   SITE_BASE="https://infovis.fh-potsdam.de/atlas"
//   SITE_BASE="http://localhost:5500"
const siteBaseUrl = (() => {
  const raw = String(process.env.SITE_BASE || "https://infovis.fh-potsdam.de/atlas/").trim();
  return raw.endsWith("/") ? raw : `${raw}/`;
})();
const siteBase = siteBaseUrl.replace(/\/$/, "");

// FEED_PATH is a local file path; it may include the webDir (e.g., "atlas/feed.xml").
// For public URLs we strip any duplicated base path segment from SITE_BASE (e.g., "/atlas/").
const feedPathRaw = process.env.FEED_PATH || "./feed.xml";
const feedPath = path.resolve(feedPathRaw);
const feedTitle = process.env.FEED_TITLE || "Data in Dialogue";
const feedLink = process.env.FEED_LINK || siteBaseUrl;
// Channel description (subtitle of the web app)
const feedDescription =
  process.env.FEED_DESCRIPTION || "An Atlas of Critical Data Visualization";

// How many items the feed carries. Subscribers want the recent end of the
// atlas, not its whole back catalogue on every fetch. Set FEED_MAX_ITEMS to 0
// for no limit.
const feedMaxItems = (() => {
  const raw = process.env.FEED_MAX_ITEMS;
  if (raw === undefined || String(raw).trim() === "") return 100;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return Infinity;
  return Math.floor(n);
})();

// From this moment on, the feed takes new items in the Mastodon bot's rhythm: an
// item that arrives in the atlas later than this is held back until the bot has
// posted it, and goes into the feed dated by that post. Items that arrived
// before keep the entry they were announced with on arrival, so the bot working
// its way back through them adds nothing to the feed. See feedDateIso.
const feedFollowsMastodonSince = process.env.FEED_MASTODON_SINCE || "2026-10-27T00:00:00Z";

function normalizePublicPath(pth) {
  const raw = String(pth || "").trim().replace(/\\/g, "/");
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;

  let rel = raw;

  // If it looks like an absolute file path, fall back to basename.
  if (/^(\/|[A-Za-z]:[\\/])/.test(raw)) {
    rel = raw.split("/").filter(Boolean).pop() || "";
  } else {
    rel = raw.replace(/^\.\/+/, "");
  }

  rel = rel.replace(/^\/+/, "");

  // Strip duplicate SITE_BASE pathname prefix:
  // SITE_BASE ".../atlas" + "atlas/feed.xml" → "feed.xml"
  try {
    const u = new URL(siteBaseUrl);
    const basePath = String(u.pathname || "").replace(/\/+$/, ""); // "/atlas"
    const basePrefix = basePath.replace(/^\/+/, ""); // "atlas"
    if (basePrefix && rel.startsWith(`${basePrefix}/`)) {
      rel = rel.slice(basePrefix.length + 1);
    }
  } catch {
    // ignore URL parse errors
  }

  return rel;
}

const feedIconPath = process.env.FEED_ICON_PATH || "favicon.png";
const feedIconUrl = (() => {
  const p = String(feedIconPath || "").trim();
  if (!p) return "";
  if (/^https?:\/\//i.test(p)) return p;
  const rel = normalizePublicPath(process.env.FEED_ICON_PUBLIC_PATH || p);
  return rel ? new URL(rel, siteBaseUrl).href : "";
})();

const feedPublicPath = normalizePublicPath(process.env.FEED_PUBLIC_PATH || feedPathRaw);

// Atom self-link (RSS 2.0 with atom:link rel="self")
const feedSelfUrl =
  process.env.FEED_SELF_URL ||
  new URL(feedPublicPath || "feed.xml", siteBaseUrl).href;

// -------------------- Upload config --------------------
// Off by default, since a watch run against localhost would otherwise push every
// rebuild. UPLOAD=1 or --upload sends every site file that differs from what was
// last uploaded, whenever it changed: see "Upload" below.
// The transfer goes through a saved Transmit favorite, so the credentials stay
// in Transmit and the keychain rather than in this script or its environment.
const uploadEnabled =
    (process.env.UPLOAD && process.env.UPLOAD !== "0") ||
    process.argv.includes("--upload");
const uploadFavorite = process.env.UPLOAD_FAVORITE || "iv…atlas";
// The local directory that mirrors the remote one: <webRoot>/images/x.webp goes
// to <remoteRoot>/images/x.webp.
const uploadWebRoot = path.resolve(process.env.UPLOAD_WEB_ROOT || ".");
const uploadRemoteRoot = (process.env.UPLOAD_REMOTE_ROOT || "/public/atlas").replace(/\/+$/, "");
// What has been uploaded, as a checksum per file. A dotfile, so git leaves it
// out: it describes this machine's view of the server, not the project.
const uploadLedgerPath = path.resolve(process.env.UPLOAD_LEDGER || "./.uploaded.json");


// -------------------- Helpers --------------------

// A run reports itself on ONE line. Everything log() is handed while a run is
// open is collected and printed together when the run ends, so a rebuild reads
// as a single entry rather than a column of five. Outside a run — before the
// first one, or from a watcher — a line prints straight away.
let runLog = null;

function beginRun() {
  runLog = [];
}

// Groups the run's notes by their status word, keeping the order each first
// appeared. A status that occurred once carries its message; one that occurred
// many times is counted, with the first few named so a surprise is still
// traceable ("ERROR 4: a, b, c, …").
function endRun() {
  const entries = runLog || [];
  runLog = null;
  if (!entries.length) return;

  const order = [];
  const byStatus = new Map();
  for (const { status, msg } of entries) {
    if (!byStatus.has(status)) {
      byStatus.set(status, []);
      order.push(status);
    }
    byStatus.get(status).push(msg);
  }

  const NAMED = 3;
  const parts = order.map((status) => {
    const msgs = byStatus.get(status).filter(Boolean);
    if (byStatus.get(status).length === 1) {
      return msgs.length ? `${status} ${msgs[0]}` : status;
    }
    const named = msgs.slice(0, NAMED).join(", ");
    const rest = msgs.length > NAMED ? ", …" : "";
    return `${status} ${byStatus.get(status).length}${named ? ` (${named}${rest})` : ""}`;
  });

  console.log(parts.join(" · "));
}

function log(status, msg = "") {
  if (runLog) {
    runLog.push({ status: String(status), msg: String(msg) });
    return;
  }
  // Statuses run from "reset" to "dropped grey", so the column is padded rather
  // than fixed, and the space is added separately: at 8 characters or more,
  // padEnd contributes nothing and "no image" would run into the id.
  console.log(String(status).padEnd(8) + " " + String(msg));
}

function statMtimeMs(pth) {
  try {
    return fs.statSync(pth).mtimeMs || 0;
  } catch {
    return 0;
  }
}


function fileMtimeMs(pth) {
  return statMtimeMs(pth);
}



async function writeTextIfChanged(outPath, text) {
  try {
    if (fs.existsSync(outPath)) {
      const existing = await fs.promises.readFile(outPath, "utf8");
      if (existing === text) return false;
    }
  } catch {
    // ignore
  }
  await fs.promises.writeFile(outPath, text, "utf8");
  return true;
}


function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/* For a value going inside an HTML attribute, which needs more than text content does. escapeHtml leaves quote
   marks alone — correct between tags, fatal between them: a title like Design Study "Lite" Methodology ends the
   attribute at its first quote and the rest of it becomes stray markup, which is what a feed validator trips over.
   Numeric references rather than &quot; and &apos;: both are safe in XML, but &apos; is not defined in every HTML
   profile a reader might parse the CDATA with, and a number always is. */
function escapeAttr(str) {
  return escapeHtml(str)
    .replace(/\"/g, "&#34;")
    .replace(/'/g, "&#39;");
}

function cdata(str) {
  const safe = String(str).replace(/\]\]>/g, "]]\]>]]><![CDATA[>");
  return `<![CDATA[${safe}]]>`;
}

// Accepts what this script stores as a date: a year, a year-month, a full date,
// or a full timestamp with an optional offset ("2026-09-27T14:05:00Z",
// "2026-09-27 14:05", "2026-09-27 14:05:00 +0200"). A value with no time is
// midnight UTC, and one with no offset is read as UTC.
function isoToRfc822(iso) {
  if (!iso) return null;
  const s = String(iso).trim();

  const day = s.match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/);
  if (day) {
    const year = Number(day[1]);
    const month = day[2] ? Number(day[2]) : 1;
    const dayOfMonth = day[3] ? Number(day[3]) : 1;
    const d = new Date(Date.UTC(year, month - 1, dayOfMonth, 0, 0, 0));
    return Number.isNaN(d.getTime()) ? null : d.toUTCString();
  }

  const ts = s.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?\s*(Z|[+-]\d{2}:?\d{2})?$/
  );
  if (ts) {
    const [, y, mo, d, hh, mm, ss = "00", tzRaw] = ts;
    const tz = !tzRaw || tzRaw === "Z"
      ? "Z"
      : (tzRaw.includes(":") ? tzRaw : `${tzRaw.slice(0, 3)}:${tzRaw.slice(3)}`);
    const t = Date.parse(`${y}-${mo}-${d}T${hh}:${mm}:${ss}${tz}`);
    if (Number.isFinite(t)) return new Date(t).toUTCString();
  }

  return null;
}

// The spelling this script stores timestamps in: UTC, to the second, no
// milliseconds. isoToRfc822 reads it back.
function msToIsoSeconds(ms) {
  const t = Number(ms);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function normalizeNewlines(text) {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

function paragraphize(text) {
  if (!text) return [];
  const normalized = normalizeNewlines(text);
  return normalized
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}


function normalizeTagToken(token) {
  return String(token || "")
    .replace(/^#/, "")
    .trim()
    .replace(/\s+/g, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "");
}


const tagBlacklistSet = new Set(
  (tagBlacklistRaw || [])
    .map((t) => normalizeTagToken(t).toLowerCase())
    .filter(Boolean)
);

function isBlacklistedTag(token) {
  if (!tagBlacklistSet.size) return false;
  const t = normalizeTagToken(token).toLowerCase();
  return Boolean(t) && tagBlacklistSet.has(t);
}

function dedupe(arr) {
  const seen = new Set();
  const out = [];
  for (const x of arr || []) {
    const k = String(x);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(x);
  }
  return out;
}

// True when a tag occurs often enough to be kept, per minTagFrequency.
// countsLower maps lowercased tag -> number of items it appears on.
// When countsLower is missing, the tag is kept (no frequency data to apply).
function tagMeetsFrequency(tag, countsLower) {
  if (!countsLower) return true;
  return (countsLower.get(String(tag).toLowerCase()) || 0) >= minTagFrequency;
}

// Remove tags that fall below minTagFrequency across the collection. This is
// the last pass over the tags, and items.json, the feed and the Mastodon posts
// all read its result, so a tag that survives it is on at least
// minTagFrequency items wherever it appears.
//
// Counting ignores case, so the tags are first brought to one spelling each:
// otherwise "Design" on two items and "design" on one would count as three
// and be kept, but show up as two separate tags with fewer items each. The
// spelling used is the one most items carry; on a tie, the lower-case one if
// there is one, else the first one met.
function pruneInfrequentTags(items) {
    // Remove globally blacklisted tags first
    for (const it of items || []) {
        if (it.tags && it.tags.length) it.tags = it.tags.filter((t) => !isBlacklistedTag(t));
    }

    const spellings = new Map(); // lowerTag -> Map(spelling -> number of items)
    for (const it of items || []) {
        for (const t of new Set((it.tags || []).map(String))) {
            const lower = t.toLowerCase();
            if (!spellings.has(lower)) spellings.set(lower, new Map());
            const forms = spellings.get(lower);
            forms.set(t, (forms.get(t) || 0) + 1);
        }
    }
    const canonical = new Map();
    for (const [lower, forms] of spellings) {
        let best = null;
        for (const [form, n] of forms) {
            if (!best || n > best.n || (n === best.n && form === lower && best.form !== lower)) {
                best = { form, n };
            }
        }
        canonical.set(lower, best.form);
    }

    const counts = new Map(); // lowerTag -> number of items
    for (const it of items || []) {
        if (!it.tags || !it.tags.length) continue;
        // One spelling, so dedupe also removes "Design" next to "design".
        it.tags = dedupe(it.tags.map((t) => canonical.get(String(t).toLowerCase())));
        for (const t of it.tags) {
            const lower = t.toLowerCase();
            counts.set(lower, (counts.get(lower) || 0) + 1);
        }
    }

    for (const it of items || []) {
        if (!it.tags || !it.tags.length) continue;
        it.tags = it.tags
            .filter((t) => tagMeetsFrequency(t, counts))
            .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
    }
    return items;
}

function parseDateAdded(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  // BibDesk often stores: "YYYY-MM-DD HH:MM:SS +0000". Where it carries a time
  // of day, that is kept: an item filed this morning should sort ahead of one
  // filed this afternoon, which a bare date cannot express.
  const withTime = s.match(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)\s*(Z|[+-]\d{2}:?\d{2})?$/
  );
  if (withTime) {
    const t = Date.parse(isoToRfc822(s) || "");
    if (Number.isFinite(t)) return msToIsoSeconds(t);
  }
  const m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const m2 = s.match(/^(\d{4})-(\d{2})$/);
  if (m2) return `${m2[1]}-${m2[2]}`;
  const m3 = s.match(/^(\d{4})$/);
  if (m3) return `${m3[1]}`;
  return null;
}

function parseDateAddedMs(raw) {
  if (!raw) return -Infinity;
  const s = String(raw).trim();

  // BibDesk often stores: "YYYY-MM-DD HH:MM:SS +0000"
  const m = s.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?(?:\s*(Z|[+-]\d{4}))?$/
  );
  if (m) {
    const [, y, mo, d, hh = "00", mm = "00", ss = "00", tzRaw = "Z"] = m;
    const tz = tzRaw === "Z" ? "Z" : `${tzRaw.slice(0, 3)}:${tzRaw.slice(3)}`;
    const iso = `${y}-${mo}-${d}T${hh}:${mm}:${ss}${tz}`;
    const t = Date.parse(iso);
    if (Number.isFinite(t)) return t;
  }

  return isoLikeToMs(parseDateAdded(raw));
}

function isoLikeToMs(raw) {
  const rfc = isoToRfc822(raw);
  const t = rfc ? Date.parse(rfc) : NaN;
  return Number.isFinite(t) ? t : -Infinity;
}

function extractYearNumber(raw) {
  const m = String(raw || "").trim().match(/^(\d{4})/);
  return m ? Number(m[1]) : -Infinity;
}

function getEntryPubDateIso(entry) {
  return buildIsoPubDate(entry || {}) || "";
}

function getEntryYearNumber(entry) {
  return extractYearNumber(getEntryPubDateIso(entry) || entry?.year || "");
}

function compareBibEntriesForOutput(a, b) {
  const yearDiff = getEntryYearNumber(b) - getEntryYearNumber(a);
  if (yearDiff) return yearDiff;

  const aAdded = parseDateAddedMs(a?.["date-added"] || a?.dateadded || a?.["date_added"]);
  const bAdded = parseDateAddedMs(b?.["date-added"] || b?.dateadded || b?.["date_added"]);
  if (bAdded !== aAdded) return bAdded - aAdded;

  const pubDiff = isoLikeToMs(getEntryPubDateIso(b)) - isoLikeToMs(getEntryPubDateIso(a));
  if (pubDiff) return pubDiff;

  return String(a?.key || "").localeCompare(String(b?.key || ""), undefined, {
    sensitivity: "base",
  });
}

function buildIsoPubDate(entry) {
  const e = entry || {};
  const date = String(e.date || "").trim();
  if (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(date)) return date;

  const y = String(e.year || "").trim();
  if (!/^\d{4}$/.test(y)) return "";

  const monthRaw = String(e.month || "").replace(/[{}]/g, "").trim().toLowerCase();
  if (!monthRaw) return y;

  const monthMap = {
    jan: "01", january: "01",
    feb: "02", february: "02",
    mar: "03", march: "03",
    apr: "04", april: "04",
    may: "05",
    jun: "06", june: "06",
    jul: "07", july: "07",
    aug: "08", august: "08",
    sep: "09", sept: "09", september: "09",
    oct: "10", october: "10",
    nov: "11", november: "11",
    dec: "12", december: "12",
  };

  let mm = "";
  if (/^\d{1,2}$/.test(monthRaw)) mm = String(Number(monthRaw)).padStart(2, "0");
  else if (monthMap[monthRaw]) mm = monthMap[monthRaw];
  else if (monthMap[monthRaw.slice(0, 3)]) mm = monthMap[monthRaw.slice(0, 3)];

  if (!mm) return y;

  const dayRaw = String(e.day || "").trim();
  let dd = "";
  if (/^\d{1,2}$/.test(dayRaw)) dd = String(Number(dayRaw)).padStart(2, "0");

  return dd ? `${y}-${mm}-${dd}` : `${y}-${mm}`;
}


function ensureDirs() {
  // Images sit directly in outDir, so there is no per-tier subdirectory to make.
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  if (!fs.existsSync(archiveDir)) fs.mkdirSync(archiveDir, { recursive: true });
}



// -------------------- BibTeX → items --------------------

function parseBibtexEntry(entryText) {
  const entry = {};
  const headerMatch = entryText.match(/@(\w+)\{([^,]+),/);
  if (!headerMatch) return null;
  entry.type = headerMatch[1].toLowerCase();
  entry.key = headerMatch[2].trim();

  // Brace-balanced field parser (handles nested braces like Nogu{\' {e}}s)
  const bodyStart = headerMatch.index + headerMatch[0].length;
  const body = entryText.slice(bodyStart);

  let i = 0;
  const len = body.length;

  const skipWsAndCommas = () => {
    while (i < len && /[\s,]/.test(body[i])) i += 1;
  };

  const readWord = () => {
    const start = i;
    while (i < len && /[A-Za-z0-9_-]/.test(body[i])) i += 1;
    return body.slice(start, i);
  };

  const readBalancedBraces = () => {
    // assumes body[i] === '{'
    let depth = 0;
    let out = "";
    while (i < len) {
      const ch = body[i];
      if (ch === "\\" && i + 1 < len) {
        // An escaped character passes through as written. \{ and \} are text,
        // not grouping, so counting them would close the field early.
        out += ch + body[i + 1];
        i += 2;
        continue;
      }
      if (ch === "{") {
        depth += 1;
        if (depth > 1) out += ch;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          i += 1;
          break;
        }
        out += ch;
      } else {
        out += ch;
      }
      i += 1;
    }
    return out;
  };

  const readQuoted = () => {
    // assumes body[i] === '"'
    i += 1;
    let out = "";
    while (i < len) {
      const ch = body[i];
      if (ch === '"') {
        i += 1;
        break;
      }
      if (ch === "\\" && i + 1 < len) {
        // simple escape handling
        out += body[i + 1];
        i += 2;
        continue;
      }
      out += ch;
      i += 1;
    }
    return out;
  };

  const readBare = () => {
    const start = i;
    while (i < len && body[i] !== "," && body[i] !== "\n" && body[i] !== "}") i += 1;
    return body.slice(start, i);
  };

  while (i < len) {
    skipWsAndCommas();
    if (i >= len) break;
    if (body[i] === "}") break;

    const fieldNameRaw = readWord();
    const fieldName = String(fieldNameRaw || "").toLowerCase();
    if (!fieldName) {
      i += 1;
      continue;
    }

    skipWsAndCommas();
    if (body[i] !== "=") {
      // malformed; skip to next comma
      while (i < len && body[i] !== "," && body[i] !== "\n" && body[i] !== "}") i += 1;
      if (body[i] === ",") i += 1;
      continue;
    }

    i += 1; // '='
    skipWsAndCommas();

    let value = "";
    if (body[i] === "{") value = readBalancedBraces();
    else if (body[i] === '"') value = readQuoted();
    else value = readBare();

    entry[fieldName] = String(value).trim();

    // advance to next field
    while (i < len && body[i] !== ",") {
      if (body[i] === "}") break;
      i += 1;
    }
    if (body[i] === ",") i += 1;
  }

  return entry;
}

function extractBibtexEntries(content) {
  const entries = {};
  const entryPattern = /@(?!comment)(\w+)\{([^,]+),([\s\S]*?)(?=\n@|\n*$)/gi;
  let match;
  while ((match = entryPattern.exec(content)) !== null) {
    const fullEntry = match[0];
    const parsed = parseBibtexEntry(fullEntry);
    if (parsed) entries[parsed.key] = parsed;
  }
  return entries;
}

function cleanLatex(text) {
  if (!text) return text;
  return String(text)
    // Umlauts
    .replace(/\{\\"a\}/g, "ä").replace(/\\"a/g, "ä")
    .replace(/\\"\{a\}/g, "ä")
    .replace(/\{\\"e\}/g, "ë").replace(/\\"e/g, "ë")
    .replace(/\\"\{e\}/g, "ë")
    .replace(/\{\\"i\}/g, "ï").replace(/\\"i/g, "ï")
    .replace(/\\"\{i\}/g, "ï")
    .replace(/\{\\"o\}/g, "ö").replace(/\\"o/g, "ö")
    .replace(/\\"\{o\}/g, "ö")
    .replace(/\{\\"u\}/g, "ü").replace(/\\"u/g, "ü")
    .replace(/\\"\{u\}/g, "ü")
    .replace(/\{\\"A\}/g, "Ä").replace(/\\"A/g, "Ä")
    .replace(/\\"\{A\}/g, "Ä")
    .replace(/\{\\"E\}/g, "Ë").replace(/\\"E/g, "Ë")
    .replace(/\{\\"I\}/g, "Ï").replace(/\\"I/g, "Ï")
    .replace(/\{\\"O\}/g, "Ö").replace(/\\"O/g, "Ö")
    .replace(/\\"\{O\}/g, "Ö")
    .replace(/\{\\"U\}/g, "Ü").replace(/\\"U/g, "Ü")
    .replace(/\\"\{U\}/g, "Ü")
    // Acute
    .replace(/\\'\{a\}/g, "á").replace(/\\'\{e\}/g, "é").replace(/\\'\{i\}/g, "í").replace(/\\'\{o\}/g, "ó").replace(/\\'\{u\}/g, "ú")
    .replace(/\\'\{A\}/g, "Á").replace(/\\'\{E\}/g, "É").replace(/\\'\{I\}/g, "Í").replace(/\\'\{O\}/g, "Ó").replace(/\\'\{U\}/g, "Ú")
    .replace(/\{\\'a\}/g, "á").replace(/\\'a/g, "á")
    .replace(/\{\\'e\}/g, "é").replace(/\\'e/g, "é")
    .replace(/\{\\'i\}/g, "í").replace(/\\'i/g, "í")
    .replace(/\{\\'o\}/g, "ó").replace(/\\'o/g, "ó")
    .replace(/\{\\'u\}/g, "ú").replace(/\\'u/g, "ú")
    .replace(/\{\\'A\}/g, "Á").replace(/\\'A/g, "Á")
    .replace(/\{\\'E\}/g, "É").replace(/\\'E/g, "É")
    .replace(/\{\\'I\}/g, "Í").replace(/\\'I/g, "Í")
    .replace(/\{\\'O\}/g, "Ó").replace(/\\'O/g, "Ó")
    .replace(/\{\\'U\}/g, "Ú").replace(/\\'U/g, "Ú")
    // Grave
    .replace(/\\`\{a\}/g, "à").replace(/\\`\{e\}/g, "è").replace(/\\`\{i\}/g, "ì").replace(/\\`\{o\}/g, "ò").replace(/\\`\{u\}/g, "ù")
    .replace(/\\`\{A\}/g, "À").replace(/\\`\{E\}/g, "È").replace(/\\`\{I\}/g, "Ì").replace(/\\`\{O\}/g, "Ò").replace(/\\`\{U\}/g, "Ù")
    .replace(/\{\\`a\}/g, "à").replace(/\\`a/g, "à")
    .replace(/\{\\`e\}/g, "è").replace(/\\`e/g, "è")
    .replace(/\{\\`i\}/g, "ì").replace(/\\`i/g, "ì")
    .replace(/\{\\`o\}/g, "ò").replace(/\\`o/g, "ò")
    .replace(/\{\\`u\}/g, "ù").replace(/\\`u/g, "ù")
    .replace(/\{\\`A\}/g, "À").replace(/\\`A/g, "À")
    .replace(/\{\\`E\}/g, "È").replace(/\\`E/g, "È")
    .replace(/\{\\`I\}/g, "Ì").replace(/\\`I/g, "Ì")
    .replace(/\{\\`O\}/g, "Ò").replace(/\\`O/g, "Ò")
    .replace(/\{\\`U\}/g, "Ù").replace(/\\`U/g, "Ù")
    // Circumflex
    .replace(/\\\^\{a\}/g, "â").replace(/\\\^\{e\}/g, "ê").replace(/\\\^\{i\}/g, "î").replace(/\\\^\{o\}/g, "ô").replace(/\\\^\{u\}/g, "û")
    .replace(/\\\^\{A\}/g, "Â").replace(/\\\^\{E\}/g, "Ê").replace(/\\\^\{I\}/g, "Î").replace(/\\\^\{O\}/g, "Ô").replace(/\\\^\{U\}/g, "Û")
    .replace(/\{\\\^a\}/g, "â").replace(/\\\^a/g, "â")
    .replace(/\{\\\^e\}/g, "ê").replace(/\\\^e/g, "ê")
    .replace(/\{\\\^i\}/g, "î").replace(/\\\^i/g, "î")
    .replace(/\{\\\^o\}/g, "ô").replace(/\\\^o/g, "ô")
    .replace(/\{\\\^u\}/g, "û").replace(/\\\^u/g, "û")
    .replace(/\{\\\^A\}/g, "Â").replace(/\\\^A/g, "Â")
    .replace(/\{\\\^E\}/g, "Ê").replace(/\\\^E/g, "Ê")
    .replace(/\{\\\^I\}/g, "Î").replace(/\\\^I/g, "Î")
    .replace(/\{\\\^O\}/g, "Ô").replace(/\\\^O/g, "Ô")
    .replace(/\{\\\^U\}/g, "Û").replace(/\\\^U/g, "Û")
    // Tilde
    .replace(/\\~\{a\}/g, "ã").replace(/\\~\{n\}/g, "ñ").replace(/\\~\{o\}/g, "õ")
    .replace(/\\~\{A\}/g, "Ã").replace(/\\~\{N\}/g, "Ñ").replace(/\\~\{O\}/g, "Õ")
    .replace(/\{\\~a\}/g, "ã").replace(/\\~a/g, "ã")
    .replace(/\{\\~n\}/g, "ñ").replace(/\\~n/g, "ñ")
    .replace(/\{\\~o\}/g, "õ").replace(/\\~o/g, "õ")
    .replace(/\{\\~A\}/g, "Ã").replace(/\\~A/g, "Ã")
    .replace(/\{\\~N\}/g, "Ñ").replace(/\\~N/g, "Ñ")
    .replace(/\{\\~O\}/g, "Õ").replace(/\\~O/g, "Õ")
    // Cedilla
    .replace(/\\c\{c\}/g, "ç").replace(/\\c\{C\}/g, "Ç")
    // Ring
    .replace(/\{\\aa\}/g, "å").replace(/\\aa/g, "å")
    .replace(/\{\\AA\}/g, "Å").replace(/\\AA/g, "Å")
    // Stroke
    .replace(/\{\\o\}/g, "ø").replace(/\\o(?![a-zA-Z])/g, "ø")
    .replace(/\{\\O\}/g, "Ø").replace(/\\O(?![a-zA-Z])/g, "Ø")
    // German eszett
    .replace(/\{\\ss\}/g, "ß").replace(/\\ss/g, "ß")
    // Ellipsis
    .replace(/\{\\ldots\}/g, "…").replace(/\\ldots/g, "…")
    // Other special characters
    .replace(/\\&/g, "&")
    .replace(/\\%/g, "%")
    .replace(/\\\$/g, "$")
    .replace(/\\_/g, "_")
    .replace(/\\#/g, "#")
    // Quotes
    .replace(/``/g, '"').replace(/''/g, '"')
    // Dashes
    .replace(/---/g, "—").replace(/--/g, "–")
    // LaTeX non-breaking space
    // In BibTeX exports this often appears as a literal '~' (e.g., 'Jean~Claude').
    .replace(/~/g, "\u00A0")
    // Grouping braces. Everything they could have carried (accents, ligatures,
    // special characters) has been translated above, so what is left is
    // BibTeX's capitalisation guard: {DNA}, {{HCI}}, Nogu{\'e}s. Those braces
    // are markup, not text, and the words they guard already sit in the case
    // the author typed, so the braces simply go: every one of them, at any
    // nesting depth, balanced or not. An escaped \{ or \} is a real character
    // and survives as one.
    .replace(/\\([{}])|[{}]/g, (_m, escaped) => escaped || "")
    .trim();
}

function parseAuthors(authorField) {
  if (!authorField) return null;
  // Clean basic LaTeX (including '~' as non-breaking space) before splitting.
  const authors = String(cleanLatex(authorField)).split(/\s+and\s+/i);
  const cleaned = authors
    .map((author) => {
      const a = String(author).trim();
      if (!a) return null;
      if (/\bet\s+al\.?\b/i.test(a)) return null;
      if (a.includes(",")) {
        const parts = a.split(",").map((p) => p.trim());
        if (parts.length >= 2) return `${parts[1]} ${parts[0]}`.trim();
      }
      return a;
    })
    .filter(Boolean);

  if (!cleaned.length) return null;
  return cleaned.join(", ");
}

function buildSource(entry) {
  const e = entry || {};
  let sourceStr = "";

  if (e.type === "mastersthesis" || e.type === "phdthesis") {
    const thesisType = e.type === "phdthesis" ? "PhD thesis" : "Master's thesis";
    sourceStr = e.school ? `${thesisType}, ${cleanLatex(e.school)}` : thesisType;
  } else if (e.journal) {
    sourceStr = cleanLatex(e.journal);
    if (e.volume) {
      sourceStr += `, ${e.volume}`;
      if (e.number || e.issue) sourceStr += `(${e.number || e.issue})`;
    }
    if (e.pages) sourceStr += `, ${cleanLatex(e.pages)}`;
  } else if (e.type === "inbook") {
    sourceStr = cleanLatex(e.title || "");
    if (e.pages) sourceStr += `, ${cleanLatex(e.pages)}`;
    if (e.publisher) sourceStr += `, ${cleanLatex(e.publisher)}`;
  } else if (e.booktitle) {
    sourceStr = cleanLatex(e.booktitle);
    if (e.pages) sourceStr += `, ${cleanLatex(e.pages)}`;
    if (e.publisher) sourceStr += `, ${cleanLatex(e.publisher)}`;
  } else if (e.howpublished) {
    sourceStr = cleanLatex(e.howpublished);
  } else if (e.publisher) {
    sourceStr = cleanLatex(e.publisher);
  }

  return sourceStr;
}

function parseRelatedKeys(relatedField) {
  if (!relatedField) return [];
  return String(relatedField)
    .split(/[\s,]+/)
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
}

function splitKeywordsToTokens(keywordsField) {
  if (!keywordsField) return [];
  return String(keywordsField)
    .split(/[,;]+/)
    .map((k) => normalizeTagToken(k))
    .filter((t) => t && !isBlacklistedTag(t));
}

// Title convention shared with the interface: the first separator present in
// the list splits the display title from its subtitle. Question and exclamation
// marks stay attached to the title, colons and dashes do not.
// Abstract text, whitespace-collapsed per line so a hard-wrapped BibTeX field
// does not carry its wrapping into the interface, blank lines kept as paragraph
// breaks and never more than one in a row.
function abstractToText(raw) {
  if (!raw) return "";
  return normalizeNewlines(cleanLatex(raw))
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildByline(entry) {
  const authors = parseAuthors(entry.author);
  if (authors) return authors;
  if (entry.editor) {
    const editors = parseAuthors(entry.editor);
    if (editors) {
      const count = String(entry.editor).split(/\s+and\s+/i).filter((s) => s.trim()).length;
      return `${editors} ${count === 1 ? "(editor)" : "(editors)"}`;
    }
  }
  return "";
}

// One link per item, in order of what it actually opens: the entry's own URL
// first, then a PDF, then the DOI, then source, and a URL found in the note as
// a last resort. A DOI is the most durable pointer but the least direct, and it
// resolves to a landing page that is often a paywall or an interstitial, so it
// sits behind the links the record names itself. The URL also goes ahead of the
// PDF because a page carries an og:image and a PDF does not (see pickPreviewUrl)
// The first candidate that exists wins and the rest are dropped, so the field
// the interface reads is a plain string rather than a list.
function buildUrl(entry) {
  const candidates = [];
  if (entry.url) candidates.push(entry.url);
  if (entry.pdf && /^https?:\/\//i.test(entry.pdf)) candidates.push(entry.pdf);
  if (entry.doi) candidates.push(`https://doi.org/${entry.doi}`);
  if (entry.source && /^https?:\/\//i.test(entry.source)) candidates.push(entry.source);
  if (entry.note) {
    const urlMatch = String(entry.note).match(/https?:\/\/[^\s}]+/);
    if (urlMatch) candidates.push(urlMatch[0]);
  }
  return candidates.map((u) => String(u).trim()).find(Boolean) || "";
}

// One BibTeX entry to one item, named exactly as index.html reads them:
//   id         cite key, also the URL fragment
//   title      the FULL title. Splitting a display title off from a subtitle at a
//              colon or a dash is a matter of formatting, not of what the record
//              says, so the interface does it (see splitTitle in index.html) and
//              this file stays out of it.
//   authors    byline as one string, "First Last, First Last"
//   source     journal, venue, publisher or thesis line
//   date       always a string starting with the 4-digit year: YYYY, YYYY-MM or
//              YYYY-MM-DD. The interface slices the year off the front, so this
//              stays one field rather than a year/date pair that can disagree.
//   tags       sorted, blacklisted and infrequent ones already dropped
//   url        one link as a string: url, else pdf, else doi, else source
//   links      related cite keys, restricted to keys that are in the collection.
//              One-directional as curated; the interface closes them both ways.
//   umap_x     map position in [0,1], written by computeUmapLayout after every
//   umap_y     item is known. Not derived from this record alone, so it is added
//              to the item later rather than here.
//   text       abstract
//   similar    [{ id, s }] best-first, written by computeSimilar once every item
//              is known. The ring's neighbours by tf-idf cosine over title,
//              abstract and tags. Curated `links` are NOT repeated here: the
//              interface places those anyway, and the two together are what the
//              cap of 12 applies to.
//   image      attached later by attachSmallImages, so it stays the last key
// Feed-only, ignored by the interface:
//   added      BibDesk date-added, for RSS ordering and pubDate
//   note       rss-description
//   postdate   the day this entry is to be posted on (YYYY-MM-DD), from the
//              .bib's Postdate field. The bot posts newest-first; a postdate
//              takes an entry out of that queue and puts it on its own day.
//              See mastodonDueItems. Left out once the entry has been posted:
//              in the .bib it then holds the day of the post (see "BibDesk"),
//              which mastodon.at already says here.
// Copied in from the Mastodon ledger (see applyMastodonPosts):
//   mastodon   { id, at, url } of the bot's post about the item, once there is one.
//              For an item that arrived since feedFollowsMastodonSince, at is
//              also when it goes into the feed.
// Empty fields are left out rather than written as "" or [], except tags, which
// is always an array so the client can iterate without a guard. An item with no
// link simply has no url property, so absence is the signal there too.
/* A day the entry is to be posted on, as written in the .bib's `Postdate` field. Strict YYYY-MM-DD and nothing
   else: this decides what goes out on a given day, so a half-understood date is worse than none, and anything
   that is not exactly a calendar day is dropped rather than guessed at. */
function parsePostDate(raw) {
  const v = String(raw == null ? "" : raw).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return "";
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return "";
  // Reject the days a month does not have, so 2026-02-30 does not quietly become March.
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return "";
  return v;
}

function toItem(entry, validKeys, tagCountsLower = null) {
  const title =
    cleanLatex(entry.type === "inbook" && entry.chapter ? entry.chapter : entry.title) || "";

  const date = buildIsoPubDate(entry);
  const year = extractYearNumber(date || entry.year);

  let tokens = splitKeywordsToTokens(entry.keywords);
  if (tagCountsLower) tokens = tokens.filter((t) => tagMeetsFrequency(t, tagCountsLower));
  const tags = dedupe(tokens).sort((a, b) =>
    a.localeCompare(b, "en", { sensitivity: "base" })
  );

  const links = parseRelatedKeys(entry.related).filter(
    (k) => validKeys.has(k) && k !== entry.key
  );

  const added = parseDateAdded(entry["date-added"] || entry.dateadded || entry["date_added"]);
  const source = buildSource(entry);
  const authors = buildByline(entry);
  const text = abstractToText(entry.abstract);
  const note = entry["rss-description"] ? cleanLatex(entry["rss-description"]).trim() : "";

  const item = { id: entry.key, title };
  if (authors) item.authors = authors;
  if (source) item.source = source;
  // Fall back to the bare year when buildIsoPubDate found no usable date, so an
  // item that has a year always carries one the interface can slice.
  const dateStr = date || (Number.isFinite(year) ? String(year) : "");
  if (dateStr) item.date = dateStr;
  // A stand-in only: applyAtlasAdded replaces added with the moment the item
  // arrived in the atlas, and falls back to this on a first build, where nothing
  // has recorded an arrival yet.
  if (added) item.added = added;
  item.tags = tags;
  const url = buildUrl(entry);
  if (url) item.url = url;
  if (links.length) item.links = links;
  if (text) item.text = text;
  if (note) item.note = note;
  const postdate = parsePostDate(entry.postdate);
  if (postdate) item.postdate = postdate;

  return item;
}

// Returns the items a BibTeX run would produce, or null when there is no bib
// file to read, in which case items.json is the source of record.
function itemsFromBibtex() {
  if (!fs.existsSync(bibtexPath)) {
    log("NO BIB", bibtexPath);
    return null;
  }

  const bibtexContent = fs.readFileSync(bibtexPath, "utf8");
  const allEntries = extractBibtexEntries(bibtexContent);

  // Select entries that have "_a" as a keyword
  let selectedEntries = Object.values(allEntries).filter((e) => {
    const kw = String(e.keywords || "");
    return kw.split(/[,;]+/).some((t) => t.trim().toLowerCase() === "_a");
  });

  selectedEntries = selectedEntries
    .map((e, idx) => ({ e, idx }))
    .sort((a, b) => compareBibEntriesForOutput(a.e, b.e) || (a.idx - b.idx))
    .map(({ e }) => e);

  const validKeys = new Set(selectedEntries.map((e) => e.key));

  // Compute keyword/tag frequencies (case-insensitive) across selected entries.
  const tagCountsLower = new Map();
  for (const e of selectedEntries) {
    const uniq = new Set(splitKeywordsToTokens(e.keywords).map((t) => String(t).toLowerCase()));
    for (const t of uniq) tagCountsLower.set(t, (tagCountsLower.get(t) || 0) + 1);
  }

  return selectedEntries
    .map((e) => toItem(e, validKeys, tagCountsLower))
    .filter((it) => it.id && it.id !== "cite-key");
}

// -------------------- source images --------------------

const exts = ["jpg", "jpeg", "png", "gif", "tif", "tiff", "bmp", "webp", "pdf"];

function findSourceImage(id) {
  if (!id) return null;
  for (const ext of exts) {
    const found = findFileInsensitive(sourceDir, `${id}.${ext}`);
    if (found) return found;
  }
  return null;
}


// A drop-in is a source image placed in outDir by hand, to be converted and then
// archived. Since the output now lives in outDir too (rather than in outDir/l),
// the item's own <id>.webp sits in the very directory being scanned, so it has to
// be excluded by path: without this every item looks like it has a fresh drop-in
// on every run, and processItem would convert the output onto itself and then
// rename it into the archive, taking the item's only image with it.
function isOwnOutput(candidate, id) {
  return path.resolve(candidate) === path.resolve(imageOutPath(id));
}

// The drop-in itself, or null. processItem converts it and archives it; the
// callers below only need to know whether there is one.
function findDropInImage(id) {
  if (!id) return null;
  for (const ext of exts) {
    const candidate = findFileInsensitive(outDir, `${id}.${ext}`);
    if (candidate && !isOwnOutput(candidate, id)) return candidate;
  }
  return null;
}

function hasDropInImage(id) {
  return Boolean(findDropInImage(id));
}

const binaryExts = [
  "pdf",
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "tif",
  "tiff",
  "bmp",
  "zip",
  "rar",
  "7z",
  "mp4",
  "mov",
  "avi",
  "mp3",
  "wav",
];

// -------------------- items.json --------------------

// items.json is the whole dataset: the interface fetches it and calls
// JSON.parse, and nothing else is parsed anywhere. It is also read back at the
// start of every run, both as the source of items when there is no BibTeX file
// and, with items.bin, as the store the small images are reused from, so
// a rebuild does not re-encode thumbnails whose source has not moved.
function readItemsJson() {
  if (!fs.existsSync(itemsPath)) return null;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(itemsPath, "utf8"));
  } catch (e) {
    log("BAD JSON", `${itemsPath} (${e.message})`);
    return null;
  }
  const arr = Array.isArray(parsed)
    ? parsed
    : (parsed && Array.isArray(parsed.items) ? parsed.items : null);
  if (!arr) {
    log("BAD JSON", `${itemsPath} (expected an array of items)`);
    return null;
  }
  const items = arr.filter((it) => it && typeof it === "object" && it.id);

  // Earlier builds wrote a urls array. Collapse it to the single url this one
  // writes, so a hand-curated file survives the change without an edit pass.
  for (const it of items) {
    if (!Array.isArray(it.urls)) continue;
    const first = it.urls.map((u) => String(u || "").trim()).find(Boolean);
    if (!it.url && first) it.url = first;
    delete it.urls;
  }

  return items;
}

// One item per line inside a normal JSON array. Still a single JSON.parse for
// the client, but a diff shows which items changed instead of one unreadable
// line, and grep still finds an item by its id.
function serializeItems(items) {
  if (!items.length) return "[]\n";
  return `[\n${items.map((it) => JSON.stringify(it)).join(",\n")}\n]\n`;
}

async function writeItems(items) {
  const wrote = await writeTextIfChanged(itemsPath, serializeItems(items));
  if (wrote) {
    log("items", `${itemsPath} (${items.length})`);
  }
  return wrote;
}

// The interface reads the hash as a prefixed route: "#i:<id>" opens one item,
// "#t:<tag>" opens the tag's selection.
function itemInterfaceLink(id) {
  return `${siteBase}/#i:${encodeURIComponent(id)}`;
}

// One file tier, so there is no size to choose.
function itemImageUrl(id) {
  return `${siteBase}/images/${id}.webp`;
}

function tagInterfaceLink(tag) {
  return `${siteBase}/#t:${encodeURIComponent(tag)}`;
}

// -------------------- added to the atlas --------------------

// An item's "added" is when it arrived HERE, as a UTC timestamp to the second.
// BibTeX date-added does not survive into items.json: re-filing an old
// reference, or a library rebuilt from scratch, would otherwise reshuffle the
// feed and re-announce items subscribers have already had. Written once and
// never rewritten, it is what the feed dates and orders items by.
//
// Where an item's date comes from, in order:
//   1. added in the previous items.json — the ledger every run writes
//   2. the pubDate in the existing feed.xml, for an item the ledger has no date
//      for: what subscribers were actually told, and the only record left if
//      items.json is lost or rebuilt
//   3. its BibTeX date-added (or publication date), but only when there is no
//      ledger at all, so a first build does not stamp a whole library as
//      arriving at once
//   4. now, for an item that appears in a run with a ledger in place — the case
//      this is all for

// The id out of an item link or guid, in both the current "#i:<id>" spelling and
// the bare "#<id>" one earlier feeds were written with.
function idFromInterfaceLink(href) {
  const hash = String(href || "").split("#")[1] || "";
  const raw = hash.startsWith("i:") ? hash.slice(2) : hash;
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

// The feed's own dates come back with their time of day intact, so a date read
// out of a published feed says as much as one written now.
function rfc822ToIso(raw) {
  const t = Date.parse(String(raw || "").trim());
  return Number.isFinite(t) ? msToIsoSeconds(t) : null;
}

function nowIso() {
  return msToIsoSeconds(Date.now());
}

// The dates the published feed already carries, by item id. Read with regexes
// rather than an XML parser: this reads back a file written a few lines below,
// whose shape is known.
function readFeedPubDates() {
  const dates = Object.create(null);
  let xml = "";
  try {
    xml = fs.readFileSync(feedPath, "utf8");
  } catch {
    return dates; // no feed yet
  }
  for (const block of xml.match(/<item\b[\s\S]*?<\/item>/gi) || []) {
    const href = (block.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i) || [])[1]
      || (block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1]
      || "";
    const id = idFromInterfaceLink(href);
    const iso = rfc822ToIso((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1]);
    if (id && iso) dates[id] = iso;
  }
  return dates;
}

// Sets item.added on every item, replacing whatever the BibTeX entry carried.
// previous is the items.json read at the start of the run, which is both the
// ledger and the record of which items existed before it.
function applyAtlasAdded(items, previous) {
  const ledger = Object.create(null);
  for (const it of previous || []) {
    if (!it || !it.id) continue;
    // A build in between carried the same date under "seen"; it is the atlas
    // date, so it wins over the BibTeX one that sat in added beside it.
    const recorded = it.seen || it.added;
    if (recorded) ledger[it.id] = String(recorded).trim();
  }
  // With no ledger this is a first build — from a fresh clone, or before this
  // script ever ran — and BibTeX dates stand in for the history nothing
  // recorded. With one, an item missing from it is new.
  const firstBuild = Object.keys(ledger).length === 0;
  const feedDates = readFeedPubDates();
  // One timestamp for the whole run, so items arriving together share it and
  // their items.json order is what breaks the tie.
  const now = nowIso();
  let fresh = 0, carried = 0;

  for (const item of items) {
    const fromBibtex = item.added || item.date || "";
    delete item.seen; // written by a build in between; added is the field now

    const recorded = ledger[item.id] || feedDates[item.id];
    if (recorded) {
      item.added = recorded;
      carried++;
      continue;
    }
    if (firstBuild) {
      item.added = fromBibtex || now;
      carried++;
      continue;
    }
    item.added = now;
    fresh++;
  }

  // Only an arrival is news. Carrying dates over happens on every run and says
  // nothing, so it is reported alongside a new item or under SHOW_STATUS.
  if (fresh || (carried && process.env.SHOW_STATUS)) {
    log("added", `${fresh} new (${now})` + (carried ? `, ${carried} carried over` : ""));
  }
}

// An item with no image has no image property, so that is also the test for
// whether the feed gets a preview.
function buildDescriptionHtml(item) {
  const parts = [];

  // image first (skipped for items without one)
  if (item.id && item.image) {
    const href = itemInterfaceLink(item.id);
    const src = itemImageUrl(item.id);
    const alt = item.title || item.id;
    parts.push(
      `<p><a href="${escapeXml(href)}"><img src="${escapeXml(src)}" alt="${escapeAttr(alt)}"/></a></p>`
    );
  }

  // authors (no "by")
  if (item.authors) parts.push(`<p>${escapeHtml(item.authors)}</p>`);

  // source + year on one line (matches web interface appearance)
  if (item.source || item.date) {
    const sourcePart = item.source || "";
    const datePart = item.date ? String(item.date).slice(0, 4) : "";
    const combined = sourcePart && datePart
      ? `${sourcePart}, ${datePart}`
      : sourcePart || datePart;
    parts.push(`<p>${escapeHtml(combined)}</p>`);
  }

  // quote (abstract / blurb)
  // The 100-word limit applies to the whole quote, not to each line.
  // Lines are walked in order, drawing from a shared word budget: those that
  // fit are kept intact, the line that crosses the limit is truncated, and any
  // remaining lines are dropped.
  if (item.text) {
    const MAX_WORDS = 100;
    let remaining = MAX_WORDS;
    const rendered = [];

    for (const line of String(item.text).split("\n")) {
      if (remaining <= 0) break;
      const words = escapeHtml(line).split(/\s+/).filter(Boolean);
      if (!words.length) continue;
      if (words.length <= remaining) {
        rendered.push(words.join(" "));
        remaining -= words.length;
      } else {
        rendered.push(words.slice(0, remaining).join(" ") + "\u2026");
        remaining = 0;
      }
    }

    if (rendered.length) parts.push(`<blockquote>${rendered.join("<br/>")}</blockquote>`);
  }

  // tags directly under blockquote (linked)
  if (item.tags && item.tags.length) {
    const rendered = item.tags
      .map((t) => {
        const href = tagInterfaceLink(t);
        return `<a href="${escapeXml(href)}">#${escapeHtml(t)}</a>`;
      })
      .join(" ");
    parts.push(`<p>${rendered}</p>`);
  }

  // feed-only body text (rss-description)
  for (const p of paragraphize(item.note)) {
    parts.push(`<p>${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`);
  }

  // link (bold, no list / label)
  if (item.url) {
    const href = String(item.url);
    parts.push(`<p><strong><a href="${escapeXml(href)}">${escapeHtml(href)}</a></strong></p>`);
  }

  return parts.join("\n");
}



// Newest first, by the date each item arrived in the atlas (see applyAtlasAdded),
// falling back to the publication date. Items sharing a date keep their
// items.json order. The feed and the Mastodon bot both read the items this way.
function itemsByAdded(items) {
    return (items || [])
        .map((it, idx) => ({ it, idx, ms: isoLikeToMs(it.added || it.date || "") }))
        .sort((a, b) => (b.ms - a.ms) || (a.idx - b.idx))
        .map((row) => row.it);
}

// When an item goes into the feed, which is also its pubDate, or null while it
// is still waiting for that. An item that arrived before feedFollowsMastodonSince
// was announced on arrival (see applyAtlasAdded), falling back to the
// publication date for one that somehow carries none. An item that arrived
// since is announced with the bot's post about it, so new items reach
// subscribers one a day, or on their Postdate, as they reach Mastodon, rather
// than in a batch the moment they arrive. Nothing else the bot posts is news to
// the feed: those items had their entry when they arrived.
// A FEED_MASTODON_SINCE that cannot be read as a date ("off", say) leaves every
// item announced on arrival.
const feedSyncMs = (() => {
  const ms = isoLikeToMs(feedFollowsMastodonSince);
  return Number.isFinite(ms) ? ms : Infinity;
})();

function feedDateIso(item) {
  if (!(isoLikeToMs(item.added || "") >= feedSyncMs)) return item.added || item.date || null;
  return (item.mastodon && item.mastodon.at) || null;
}

// Returns true when feed.xml was written.
function writeRss(items) {
  const now = new Date().toUTCString();

  // The feed carries the newest items only, cut by the same date each item
  // publishes as its pubDate (see feedDateIso). Taking the head of items.json
  // instead would sort by publication year, so a 2009 paper added today would
  // sit behind a hundred newer publications and never reach a subscriber. Items
  // sharing a date keep their items.json order, which is where the year
  // ordering still shows.
  const feedItems = (items || [])
    .map((it, idx) => ({ it, idx, pubIso: feedDateIso(it) }))
    .filter((row) => row.pubIso)
    .map((row) => ({ ...row, ms: isoLikeToMs(row.pubIso) }))
    .sort((a, b) => (b.ms - a.ms) || (a.idx - b.idx))
    .slice(0, feedMaxItems);

  const itemXml = feedItems
    .map(({ it, pubIso }) => {
      const pubDate = isoToRfc822(pubIso);
      const title = it.title || "(untitled)";
      const link = itemInterfaceLink(it.id);
      const guid = itemInterfaceLink(it.id);
      const descHtml = buildDescriptionHtml(it);

      const cats = (it.tags || [])
        .map((t) => `<category>${escapeXml(t)}</category>`)
        .join("");

      const creators = it.authors ? `<dc:creator>${escapeXml(it.authors)}</dc:creator>` : "";

      let enclosureLine = "";
      if (it.image) {
        const enclosureUrl = itemImageUrl(it.id);
        let enclosureLen = 0;
        try {
          const localPath = imageOutPath(it.id);
          enclosureLen = fs.existsSync(localPath) ? fs.statSync(localPath).size : 0;
        } catch {
          enclosureLen = 0;
        }
        enclosureLine = `  <enclosure url="${escapeXml(enclosureUrl)}" length="${Number(enclosureLen) || 0}" type="image/webp"/>`;
      }

      return [
        "<item>",
        `  <title>${escapeXml(title)}</title>`,
        `  <link>${escapeXml(link)}</link>`,
        pubDate ? `  <pubDate>${escapeXml(pubDate)}</pubDate>` : "",
        `  <guid isPermaLink="true">${escapeXml(guid)}</guid>`,
        `  <description>${cdata(descHtml)}</description>`,
        enclosureLine,
        creators ? `  ${creators}` : "",
        cats ? `  ${cats}` : "",
        "</item>",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">',
    "<channel>",
    `  <title>${escapeXml(feedTitle)}</title>`,
    `  <link>${escapeXml(feedLink)}</link>`,
    `  <description>${escapeXml(feedDescription)}</description>`,
    `  <atom:link href="${escapeXml(feedSelfUrl)}" rel="self" type="application/rss+xml" />`,
    `  <lastBuildDate>${escapeXml(now)}</lastBuildDate>`,
    feedIconUrl
      ? [
          "  <image>",
          `    <url>${escapeXml(feedIconUrl)}</url>`,
          `    <title>${escapeXml(feedTitle)}</title>`,
          `    <link>${escapeXml(feedLink)}</link>`,
          "  </image>",
        ].join("\n")
      : "",
    itemXml ? `\n${itemXml}\n` : "",
    "</channel>",
    "</rss>",
    "",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const prev = fs.existsSync(feedPath) ? fs.readFileSync(feedPath, "utf8") : null;
    // lastBuildDate is "now", so comparing it would rewrite (and upload) the
    // feed on every run. Only a change in the content counts, and the build
    // date moves with it.
    const withoutBuildDate = (s) =>
        String(s || "").replace(/<lastBuildDate>[\s\S]*?<\/lastBuildDate>/, "");
    if (prev === null || withoutBuildDate(prev) !== withoutBuildDate(xml)) {
      fs.writeFileSync(feedPath, xml, "utf8");
      // keep quiet; RSS is rebuilt frequently during dev
      return true;
    }
  } catch (e) {
    console.error("Failed to write RSS feed:", e);
  }
  return false;
}


// -------------------- Image generation --------------------

function imageOutPath(label) {
  return path.join(outDir, `${label}.webp`);
}

// Legacy grey squares: earlier versions wrote a solid-colour image for items
// with no image. They are no longer generated — absence from s.csv is the signal
// now — but existing ones must still be recognised, and are deleted on sight.
// Detect by content: a solid fill has ~zero per-channel variance, whereas any
// real preview image carries some. (A byte-size test misclassified small but
// real og:images and dropped them from the feed.)
async function isPlaceholderImage(filePath) {
  try {
    const { channels } = await sharp(filePath).stats();
    return channels.length > 0 && channels.every((c) => c.stdev < 2);
  } catch {
    // Unreadable/decode failure: don't force a placeholder classification here;
    // a genuinely missing file is handled separately by the caller.
    return false;
  }
}

function imageExists(label) {
  return fs.existsSync(imageOutPath(label));
}

function imageMtimeMs(label) {
  const p = imageOutPath(label);
  return fs.existsSync(p) ? fileMtimeMs(p) : 0;
}

async function writeWebpFromSharp(img, label) {
  // Scaled to a target *area* (preserving aspect ratio) rather than a max side
  // length, so images of differing aspect ratios get a comparable pixel budget.
  const meta = await img.metadata();
  const srcW = meta.width || 0;
  const srcH = meta.height || 0;
  const pipeline = img.clone();
  if (srcW > 0 && srcH > 0) {
    // For a target area A and source W x H, the width that yields area A while
    // keeping the aspect ratio is sqrt(A * W / H). Passing only the width lets
    // sharp derive the matching height. withoutEnlargement keeps images that
    // are already under the area cap untouched.
    pipeline.resize({
      width: Math.max(1, Math.round(Math.sqrt((imageArea * srcW) / srcH))),
      withoutEnlargement: true,
    });
  } else {
    // Dimensions unknown: fall back to a square bounding box whose area
    // matches the cap.
    const side = Math.max(1, Math.round(Math.sqrt(imageArea)));
    pipeline.resize({
      width: side,
      height: side,
      fit: "inside",
      withoutEnlargement: true,
    });
  }
  await pipeline.webp({ quality: webpQuality }).toFile(imageOutPath(label));
}

async function convertLocalToWebp(inputPath, label) {
  await writeWebpFromSharp(sharp(inputPath), label);
}

async function convertBufferToWebp(buf, label) {
  await writeWebpFromSharp(sharp(buf), label);
}

// Average colour of an image, mirroring _sampleAvgColor in index.html so a
// precomputed colour and a canvas-sampled one agree: sample 16x16, drop near-white
// and near-black pixels (page backgrounds, scan borders), weight the rest by
// chroma so characteristic colours dominate instead of collapsing to grey, then
// lift saturation. Falls back to the plain mean for images that really are only
// white or black. Doing it here also means the client never needs a canvas
// read-back, which privacy browsers poison before the first gesture.
async function smallAverageColor(srcBuf) {
  const WHITE_MIN = 245, BLACK_MAX = 10, CHROMA_BOOST = 2, SAT_LIFT = 1.35;
  let d;
  try {
    d = await sharp(srcBuf)
      .resize({ width: 16, height: 16, fit: "fill" })
      .ensureAlpha()
      .raw()
      .toBuffer();
  } catch {
    return null;
  }
  let rSum = 0, gSum = 0, bSum = 0, wSum = 0;
  let rAll = 0, gAll = 0, bAll = 0, aAll = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
    rAll += r * a; gAll += g * a; bAll += b * a; aAll += a;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mn >= WHITE_MIN || mx <= BLACK_MAX) continue;
    const w = a * (1 + CHROMA_BOOST * (mx - mn) / 255);
    rSum += r * w; gSum += g * w; bSum += b * w; wSum += w;
  }
  if (aAll < n * 8) return null;
  if (wSum < aAll * 0.05) { rSum = rAll; gSum = gAll; bSum = bAll; wSum = aAll; }
  let _r = rSum / wSum, _g = gSum / wSum, _b = bSum / wSum;
  const luma = 0.2126 * _r + 0.7152 * _g + 0.0722 * _b;
  _r = luma + (_r - luma) * SAT_LIFT;
  _g = luma + (_g - luma) * SAT_LIFT;
  _b = luma + (_b - luma) * SAT_LIFT;
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return [clamp(_r), clamp(_g), clamp(_b)];
}

function smallSourcePath(id) {
  const p = imageOutPath(id);
  return fs.existsSync(p) ? p : null;
}

// Cheap change detector: the manifest is one file, so rebuilding it means
// decoding every item again. Signing each row against its source lets a watcher
// re-sample only what moved and reuse the rest from the existing csv.
function smallSignature(p) {
  try {
    const st = fs.statSync(p);
    return `${Math.round(st.mtimeMs)}:${st.size}`;
  } catch {
    return "";
  }
}

// Signatures only. The thumbnails themselves are reused from the previous
// items.bin.
function readImagesCache() {
  let sigs = {}, noImage = [], grey = {};
  try {
    const c = JSON.parse(fs.readFileSync(imagesCachePath, "utf8"));
    if (c && c.format === SMALL_FORMAT) {
      sigs = c.sigs || {};
      noImage = c.noImage || [];
      grey = c.grey || {};
    }
  } catch { /* no usable cache */ }
  return { sigs, noImage: new Set(noImage), grey };
}

// Local sources already known to encode to a solid, image-less square, keyed by
// item id and holding the source file's signature. Without this the run is a
// loop: the source is converted, the result is recognised as a grey square and
// deleted, and with the output gone the next run converts the very same file
// again. Each source is judged once, and only re-judged once the file changes.
let greySources = {};

function sourceSignature(p) {
  try {
    const st = fs.statSync(p);
    return `${path.basename(p)}:${Math.round(st.mtimeMs)}:${st.size}`;
  } catch {
    return "";
  }
}

function isKnownGreySource(id, srcPath) {
  const sig = sourceSignature(srcPath);
  return Boolean(sig) && greySources[id] === sig;
}

// Whether the file just written is a solid square rather than a picture. Byte
// size comes first because it is cheap and a flat image is always small; the
// pixels decide.
async function wroteGreySquare(label) {
  const p = imageOutPath(label);
  try {
    if (fs.statSync(p).size >= minOgImageBytes) return false;
  } catch {
    return false;
  }
  return isPlaceholderImage(p);
}

// Converts a local source, then keeps the result only if it is a real picture.
// Returns true when an image is in place; false means the item has none, and
// the source was written off so the next run leaves it alone.
async function convertLocalChecked(inputPath, label) {
  if (isKnownGreySource(label, inputPath)) return false;
  await convertLocalToWebp(inputPath, label);
  if (!(await wroteGreySquare(label))) return true;
  try {
    fs.unlinkSync(imageOutPath(label));
  } catch { /* leave it */ }
  const sig = sourceSignature(inputPath);
  if (sig) greySources[label] = sig;
  log("grey source", `${label} (${path.basename(inputPath)})`);
  return false;
}

// Items known to have no image, carried across runs. Without placeholder files
// there is nothing on disk to make imageExists() true for them, so this is
// what stops every run re-fetching an og:image that was already ruled out.
let knownNoImage = new Set();

// The image property of an item that HAS an image:
//   w,h    pixel dimensions of the full-size images/<id>.webp, so the layout
//          has both the aspect ratio and the real resolution before anything
//          is decoded (the thumbnail's own size is img.naturalWidth/Height)
//   r,g,b  average colour, painted as the item's stub at overview zoom, where a
//          thumbnail would render at ~12 css px and carry nothing a colour does
//          not (see stubsim.js)
// and, beside them for items.bin only, never written into items.json:
//   buf    the small webp itself
// Items with no image have no image property at all.
async function buildSmallImage(id) {
  const srcPath = smallSourcePath(id);
  if (!srcPath) return null;
  let srcBuf;
  try {
    srcBuf = fs.readFileSync(srcPath);
  } catch {
    return null;
  }
  let out, w = 0, h = 0;
  try {
    const meta = await sharp(srcBuf).metadata();
    const sw = meta.width || 0, sh = meta.height || 0;
    const pipeline = sharp(srcBuf);
    if (sw > 0 && sh > 0) {
      // Same area-preserving rule as the full-size image.
      pipeline.resize({
        width: Math.max(1, Math.round(Math.sqrt((smallArea * sw) / sh))),
        withoutEnlargement: true,
      });
    } else {
      const side = Math.max(1, Math.round(Math.sqrt(smallArea)));
      pipeline.resize({ width: side, height: side, fit: "inside", withoutEnlargement: true });
    }
    out = await pipeline.webp({ quality: webpQuality }).toBuffer();
    if (sw > 0 && sh > 0) {
      // srcPath is the full-size images/<id>.webp, so these are its real pixels.
      w = sw; h = sh;
    } else {
      // Header without dimensions: the thumbnail's are the best available.
      const om = await sharp(out).metadata();
      w = om.width || 0; h = om.height || 0;
    }
  } catch {
    return null;
  }
  const rgb = (await smallAverageColor(out)) || [128, 128, 128];
  return {
    w,
    h,
    r: rgb[0],
    g: rgb[1],
    b: rgb[2],
    buf: out,
  };
}

// The bytes of items.bin for [[id, buf], ...], in that order.
function encodeSmallBundle(entries) {
  const index = [];
  let offset = 0;
  for (const [id, buf] of entries) {
    index.push([id, offset, buf.length]);
    offset += buf.length;
  }
  const header = Buffer.from(JSON.stringify(index), "utf8");
  const pre = Buffer.alloc(8);
  pre.write(SMALL_BUNDLE_MAGIC, 0, "ascii");
  pre.writeUInt32LE(header.length, 4);
  return Buffer.concat([pre, header, ...entries.map((e) => e[1])]);
}

// The thumbnails of an items.bin, as a Map from id to its bytes. Empty
// for a missing or unreadable file: then every thumbnail is encoded afresh.
function readSmallBundle() {
  const out = new Map();
  let buf;
  try {
    buf = fs.readFileSync(smallBundlePath);
  } catch {
    return out;
  }
  try {
    if (buf.length < 8 || buf.toString("ascii", 0, 4) !== SMALL_BUNDLE_MAGIC) return out;
    const headLen = buf.readUInt32LE(4);
    const start = 8 + headLen;
    const index = JSON.parse(buf.toString("utf8", 8, start));
    for (const [id, offset, length] of index) {
      if (start + offset + length > buf.length) continue;
      out.set(id, Buffer.from(buf.subarray(start + offset, start + offset + length)));
    }
  } catch { /* unreadable: start over */ }
  return out;
}

async function writeBinaryIfChanged(outPath, buf) {
  try {
    if (fs.existsSync(outPath) && (await fs.promises.readFile(outPath)).equals(buf)) return false;
  } catch { /* write it */ }
  await fs.promises.writeFile(outPath, buf);
  return true;
}

// Sets item.image on every item that has one, and removes it from the rest, so
// the property is authoritative rather than left over from an earlier build,
// and writes the thumbnails into items.bin in items.json's order.
// prevImages holds what the previous run wrote (items.json's image objects with
// their bytes from items.bin): a matching signature means the source has
// not moved and the thumbnail can be carried over instead of re-encoded.
async function attachSmallImages(items, missing, prevImages) {
  const { sigs } = readImagesCache();
  const nextSigs = {};
  const nextNoImage = [];
  let encoded = 0, reused = 0, payloadBytes = 0;
  const entries = [];

  for (const item of items) {
    delete item.image;
    const id = item.id;

    if (missing.has(id)) { nextNoImage.push(id); continue; }
    const srcPath = smallSourcePath(id);
    if (!srcPath) { nextNoImage.push(id); continue; }

    const sig = smallSignature(srcPath);
    const cached = prevImages[id];

    let image;
    if (sigs[id] === sig && cached && cached.buf) {
      image = cached;
      reused++;
    } else {
      image = await buildSmallImage(id);
      encoded++;
    }

    if (!image) { nextNoImage.push(id); continue; }
    item.image = { w: image.w, h: image.h, r: image.r, g: image.g, b: image.b };
    entries.push([id, image.buf]);
    nextSigs[id] = sig;
    payloadBytes += image.buf.length;
  }

  if (await writeBinaryIfChanged(smallBundlePath, encodeSmallBundle(entries))) {
    log("small", `${smallBundlePath} (${entries.length}, ${Math.round(payloadBytes / 1024)} KB)`);
  }

  try {
    fs.writeFileSync(
      imagesCachePath,
      JSON.stringify({
        format: SMALL_FORMAT,
        sigs: nextSigs,
        noImage: nextNoImage,
        grey: greySources,
      }),
      "utf8"
    );
  } catch { /* cache is an optimisation, not a requirement */ }

  if (process.env.SHOW_STATUS || encoded) {
    const kb = (b) => (b / 1024).toFixed(0) + " KB";
    const withImage = items.length - nextNoImage.length;
    log(
      "images",
      `${withImage} thumbnails (${nextNoImage.length} without), ` +
      `${encoded} encoded / ${reused} reused, ${kb(payloadBytes)} of webp`
    );
  }
}

// A directory listing and a cite key can spell the same name differently:
// macOS stores filenames decomposed (NFD, "o" plus a combining diaeresis) while
// the .bib carries them composed (NFC, a single "ö"). The bytes differ, so a
// plain string comparison misses, and an item whose id is not pure ASCII never
// finds the file sitting right there in the directory. Compare in one normal
// form everywhere a readdir result meets an id.
function nfc(s) {
  return String(s || "").normalize("NFC");
}

// One listing per directory per build, keyed by normalized lower-case filename.
// Every lookup below is by name and the same few directories are searched for
// every item and every extension, so reading them per lookup costs roughly
// twenty listings per item: a few hundred items turn into several thousand
// readdir calls over directories that do not change while the build runs. The
// index is dropped at the start of each build and whenever the script itself
// moves a file, which is the only way these directories change mid-run.
const dirIndexes = new Map();

function dirIndex(dir) {
  let index = dirIndexes.get(dir);
  if (index) return index;
  index = new Map();
  try {
    for (const file of fs.readdirSync(dir)) {
      index.set(nfc(file).toLowerCase(), path.join(dir, file));
    }
  } catch { /* not there yet: an empty index is the right answer */ }
  dirIndexes.set(dir, index);
  return index;
}

function forgetDirIndex(dir) {
  if (dir === undefined) dirIndexes.clear();
  else dirIndexes.delete(dir);
}

function findFileInsensitive(dir, baseName) {
  return dirIndex(dir).get(nfc(baseName).toLowerCase()) || null;
}

function findFallbackImage(id) {
  if (!id) return null;
  for (const ext of exts) {
    const found = findFileInsensitive(archiveDir, `${id}.${ext}`);
    if (found) return found;
  }
  return null;
}

// An archive file overrules the noImage cache, but only while it is a file worth
// converting: one already written off as a solid square is not, or the item is
// re-examined on every run for a source that cannot yield an image.
function findUsableFallbackImage(id) {
  const found = findFallbackImage(id);
  return found && !isKnownGreySource(id, found) ? found : null;
}

function findNumberedArchiveImages(id) {
  if (!id) return [];
  const results = [];
  for (let num = 2; num <= 99; num++) {
    let found = null;
    for (const ext of exts) {
      found = findFileInsensitive(archiveDir, `${id}${num}.${ext}`);
      if (found) break;
    }
    if (!found) break; // numbering is contiguous: the first gap ends the run
    results.push({ num, path: found });
  }
  return results;
}

// Images sit directly in outDir alongside the dot-prefixed cache, so the scan
// takes only *.webp at the top level. Numbered extras (id2, id3) are kept as
// long as their base id is still in the collection.
function purgeOrphanedImages(items) {
  // Both sides normalized: otherwise an item whose id is not pure ASCII does
  // not recognise its own file and the purge deletes the image it just wrote.
  const validIds = new Set(items.map((item) => nfc(item.id)));
  if (!fs.existsSync(outDir)) return;

  for (const file of fs.readdirSync(outDir)) {
    if (!file.endsWith(".webp")) continue;
    const basename = nfc(path.basename(file, ".webp"));
    if (validIds.has(basename)) continue;
    // Numbered extras are <id><n> with n from 2 to 99. The split cannot be
    // "everything up to the trailing digits", because cite keys end in a year:
    // doerk20152 would be read as doerk + 20152 and the extra purged on every
    // run, then rebuilt by the extras pass on the next one. Take off one digit,
    // then two, and keep the file if either leaves an id that is still here.
    const withoutOne = basename.slice(0, -1);
    const withoutTwo = basename.slice(0, -2);
    if (/\d$/.test(basename) && validIds.has(withoutOne)) continue;
    if (/\d\d$/.test(basename) && validIds.has(withoutTwo)) continue;
    try {
      fs.unlinkSync(path.join(outDir, file));
      log("purged", basename);
    } catch { /* already gone or not removable */ }
  }
}

function findNewerArchiveFile(item, label = null) {
  const id = label || (item ? item.id : "");
  if (!id) return null;
  const outOldest = imageMtimeMs(id);
  for (const ext of exts) {
    const found = findFileInsensitive(archiveDir, `${id}.${ext}`);
    // No output yet: any archive file is the one to build from, which is what
    // lets an image dropped in for a previously image-less item be picked up.
    // With an output in place, only a file newer than it is worth a re-encode.
    if (found && (!outOldest || fileMtimeMs(found) > outOldest)) return found;
  }
  return null;
}

// With one url per item there is nothing left to choose between, so the only
// question is whether that url is worth fetching at all. A direct PDF or image
// link has no og:image to read, so it is skipped and the item falls through to
// the placeholder.
function pickPreviewUrl(item) {
  const url = String(item.url || "").trim();
  if (!url) return null;
  const lower = url.toLowerCase().split("?")[0].split("#")[0];
  const ext = lower.includes(".") ? lower.split(".").pop() : "";
  return binaryExts.includes(ext) ? null : url;
}

// The preview tag is written in more than one way: property= or name=, content
// before or after it, og:image or only twitter:image. Locate the meta tags
// first, then read their attributes, rather than insisting on one attribute
// order.
function findMetaImage(html, baseUrl) {
  const tags = String(html || "").match(/<meta\b[^>]*>/gi) || [];
  const byKey = new Map();
  for (const tag of tags) {
    const key = (tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1];
    const content = (tag.match(/content\s*=\s*["']([^"']*)["']/i) || [])[1];
    if (key && content && !byKey.has(key.toLowerCase())) byKey.set(key.toLowerCase(), content);
  }
  for (const key of ["og:image", "og:image:url", "og:image:secure_url", "twitter:image"]) {
    if (byKey.has(key) && !isGenericPreviewImage(byKey.get(key), baseUrl)) return byKey.get(key);
  }
  return null;
}

// Some sites put the same site-wide logo into every page's og:image. It is big
// enough to pass the size checks, but it says nothing about the item, so it is
// treated as "no image". Matched on the file name, so a new version in the
// path (arxiv.org/static/browse/0.3.4/images/arxiv-logo-fb.png) still matches.
const genericPreviewImages = [
  /^(https?:)?\/\/([^/]+\.)?arxiv\.org\/(.*\/)?arxiv-logo[^/]*\.(png|jpe?g|svg|webp)$/i,
];

// The tag is often root-relative (arXiv writes /static/browse/…), so it is
// resolved against the page first; the host is part of what is matched.
function isGenericPreviewImage(url, baseUrl) {
  let full = String(url || "").trim();
  try {
    full = new URL(full, baseUrl || undefined).href;
  } catch {
    // unparseable: match it as written
  }
  const bare = full.split("?")[0].split("#")[0];
  return genericPreviewImages.some((re) => re.test(bare));
}

async function processItem(item, label = null) {
  const id = label || item.id;
  // If the image already exists, we normally skip work.
  // However, we still allow upgrading if a new source image is dropped into images/.
  if (imageExists(id) && !hasDropInImage(id)) return "none";

  // Check for id.ext dropped into images/ (never the item's own output: see isOwnOutput)
  const dropIn = findDropInImage(id);
  if (dropIn) {
    try {
      const kept = await convertLocalChecked(dropIn, id);
      // Archived under the item's own spelling of the name, not the file's. A
      // solid square is archived too, so it is out of the drop-in directory
      // and not picked up again on the next run.
      fs.renameSync(dropIn, path.join(archiveDir, `${id}${path.extname(dropIn).toLowerCase()}`));
      forgetDirIndex(outDir);
      forgetDirIndex(archiveDir);
      if (kept) {
        log("cache", id);
        return "real";
      }
    } catch {
      log("ERROR", id);
      return "error";
    }
  }

  // Check for id.ext in images_/
  const fallback = findUsableFallbackImage(id);
  if (fallback) {
    try {
      if (await convertLocalChecked(fallback, id)) {
        log("local", id);
        return "real";
      }
      // Solid square: fall through to the og:image attempt below.
    } catch {
      log("ERROR", id);
      return "error";
    }
  }

  // Try to fetch og:image from a suitable URL
  const previewUrl = pickPreviewUrl(item);
  if (previewUrl) {
    try {
      const response = await fetch(previewUrl, { redirect: "follow" });
      const html = await response.text();

      const rawImage = findMetaImage(html, response.url || previewUrl);
      if (rawImage) {
        // The tag routinely carries a root-relative path (/assets/preview.png)
        // or a protocol-relative one (//cdn.example/preview.png). Resolve it
        // against the page it was read from, after redirects, or fetch throws
        // on an unparseable URL and the item quietly ends up image-less.
        const imageUrl = new URL(rawImage, response.url || previewUrl).href;
        const imgResponse = await fetch(imageUrl, { redirect: "follow" });
        // Some sites expose a tiny og:image (often just a publisher logo).
        // If it's below the threshold, we skip it and generate the gray placeholder.
        const headerLen = Number(imgResponse.headers && imgResponse.headers.get
          ? imgResponse.headers.get("content-length")
          : 0);
        if (headerLen && headerLen < minOgImageBytes) {
          log("TINY", `${id} (${headerLen}b)`);
        } else {
          const buf = await imgResponse.arrayBuffer();
          if (buf.byteLength < minOgImageBytes) {
            log("TINY", `${id} (${buf.byteLength}b)`);
          } else {
            const imgBuf = Buffer.from(buf);
            const { width = 0, height = 0 } = await sharp(imgBuf).metadata();
            if (width < minOgImageSide && height < minOgImageSide) {
              log("SMALL", `${id} (${width}x${height})`);
            } else {
              await convertBufferToWebp(imgBuf, id);
              log("saved", id);
              return "real";
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // No image found

  try {
    log("no image", id);
    return "placeholder";
  } catch {
    log("ERROR", id);
    return "error";
  }
}

let itemsWithoutImage = new Map();

// Writes the one image per item and decides, per item, whether an image exists at
// all. Returns the map of items without one; the small tier and the feed both
// read that verdict afterwards.
async function processImages(items) {
  ensureDirs();
  // Before anything reads outDir: an older layout is brought up to date in
  // place, so a first run after this change finds the images where it expects.
  migrateLegacyImageLayout();

  const missing = new Map();
  // One fresh listing per directory for this build; see dirIndex.
  forgetDirIndex();
  // Carried from the previous run: with no placeholder files on disk, this is the
  // only thing that stops an item already ruled out from being re-fetched every run.
  const cache = readImagesCache();
  knownNoImage = cache.noImage;
  // Carried across runs alongside it: the sources already judged image-less.
  greySources = cache.grey || {};

  purgeOrphanedImages(items);

  for (const item of items) {
    // Prefer a raw source image from SOURCE_IMAGES_DIR (default: ../_images)
    // Compare by modified time (mtime).
    let mainHandled = false;
    const srcInDir = findSourceImage(item.id);
    if (srcInDir) {
      const outOldest = imageMtimeMs(item.id);
      const srcMtime = fileMtimeMs(srcInDir);
      if (!imageExists(item.id) || !outOldest || srcMtime > outOldest) {
        try {
          if (await convertLocalChecked(srcInDir, item.id)) {
            log(outOldest ? "updated" : "local", item.id);
          }
        } catch {
          log("ERROR", item.id);
        }
      }
      mainHandled = true;
    }

    if (!mainHandled) {
      // update if archive has a newer version
      const newerArchive = findNewerArchiveFile(item);
      if (newerArchive) {
        // "updated" only when there was an image to update: with nothing on
        // disk this is the item's first one, which is what "local" says.
        const hadImage = imageExists(item.id);
        try {
          if (await convertLocalChecked(newerArchive, item.id)) {
            log(hadImage ? "updated" : "local", item.id);
          }
        } catch {
          log("ERROR", item.id);
        }
      }

      // What the cache is for: not re-fetching an og:image that was already
      // ruled out. It says nothing about files, so it is consulted only while
      // there is nothing on disk, and a file sitting in the archive overrules
      // it outright. Without that last clause a hand-added image for an item
      // the previous run wrote off is never looked at.
      const shouldAttempt = hasDropInImage(item.id)
        || (!imageExists(item.id)
          && (!knownNoImage.has(item.id) || Boolean(findUsableFallbackImage(item.id))));
      // The archive conversion above may have just produced the image the cache
      // still claims does not exist.
      if (!shouldAttempt && !imageExists(item.id) && knownNoImage.has(item.id)) {
        missing.set(item.id, item);
      }
      if (shouldAttempt) {
        const res = await processItem(item, item.id);
        if (res === "placeholder") missing.set(item.id, item);
        else missing.delete(item.id);
      }
    }

    // numbered extras (id2, id3, ...) from archive
    const numbered = findNumberedArchiveImages(item.id);
    for (const { num, path: archivePath } of numbered) {
      const label = `${item.id}${num}`;
      const outOldest = imageMtimeMs(label);
      const srcMtime = fileMtimeMs(archivePath);

      if (!imageExists(label) || (outOldest && srcMtime > outOldest)) {
        try {
          if (await convertLocalChecked(archivePath, label)) {
            log(outOldest ? "updated" : "local", label);
          }
        } catch {
          log("ERROR", label);
        }
      }
    }
  }

  // Some items may still carry only a placeholder from an earlier run, where
  // processItem was skipped because the image already existed. Flag those so the
  // feed omits their image, but decide by content, not by byte size.
  //
  // Byte size is only a one-directional signal: a comfortably large webp is
  // certainly a real image, but a small one is ambiguous. It may be the solid
  // placeholder OR a well-compressed real og:image. The previous code treated
  // "small" as sufficient to declare a placeholder, which dropped real og:image
  // previews from the feed even though the image existed and was shown
  // in the interface. So skip large files cheaply, and confirm small ones
  // against the actual pixels before excluding them.
  for (const item of items) {
    if (missing.has(item.id)) continue; // already known to have none
    const largePath = imageOutPath(item.id);
    if (!fs.existsSync(largePath)) {
      missing.set(item.id, item); // no image at all
      continue;
    }
    let size = 0;
    try {
      size = fs.statSync(largePath).size;
    } catch {
      missing.set(item.id, item);
      continue;
    }
    // Large file → unambiguously a real image; no need to decode it.
    if (size >= minOgImageBytes) continue;
    // Small file → it may be a legacy grey square from a previous version. Those
    // are no longer generated, so delete them rather than carry them forward.
    if (await isPlaceholderImage(largePath)) {
      missing.set(item.id, item);
      try {
        const p = imageOutPath(item.id);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch { /* leave it */ }
      log("dropped grey", item.id);
    }
  }

  itemsWithoutImage = missing;
  return missing;
}

// Brings an older images/ layout up to the current one, in place, before
// anything reads the directory.
//
// images/l/ holds the files that now live directly in outDir, so those are
// MOVED rather than deleted: for an item whose only source was a fetched
// og:image there is nothing on disk to regenerate from, and the remote URL may
// be long dead. images/s/ and images/m/ were downscales of the same picture, so
// they carry nothing that is not recoverable and are simply removed, as are
// s.csv and its cache, whose contents are now the image property in items.json.
// The thumbnail bundle used to be images/small.bin. Moved rather than rebuilt,
// since it is also the store the thumbnails are reused from, so it has to run
// before readSmallBundle. Of two copies the newer is kept: an older prepare.js
// still running may have written the old path since. A copy missing an entry
// costs only a re-encode of that thumbnail.
function migrateLegacySmallBundle() {
  try {
    if (!fs.existsSync(legacySmallBundle) || path.resolve(legacySmallBundle) === path.resolve(smallBundlePath)) return;
    if (fs.existsSync(smallBundlePath) && fs.statSync(smallBundlePath).mtimeMs >= fs.statSync(legacySmallBundle).mtimeMs) {
      fs.unlinkSync(legacySmallBundle);
      log("removed", `images/small.bin (now ${smallBundlePath})`);
    } else {
      fs.renameSync(legacySmallBundle, smallBundlePath);
      log("moved", `images/small.bin -> ${smallBundlePath}`);
    }
  } catch { /* leave it where it is */ }
}

function migrateLegacyImageLayout() {
  // Move first, so the files are in place before anything looks for them.
  let moved = 0, kept = 0;
  try {
    if (fs.existsSync(legacyLargeDir)) {
      for (const f of fs.readdirSync(legacyLargeDir)) {
        if (!f.endsWith(".webp")) continue;
        const from = path.join(legacyLargeDir, f);
        const to = path.join(outDir, f);
        try {
          // Never clobber a file already at the new location: a build may have
          // written it since, and the newer one is the one to keep.
          if (fs.existsSync(to)) { fs.unlinkSync(from); kept++; continue; }
          fs.renameSync(from, to);
          moved++;
        } catch { /* leave this one where it is */ }
      }
      fs.rmdirSync(legacyLargeDir);
      log("moved", `images/l/*.webp -> images/ (${moved} moved${kept ? `, ${kept} already current` : ""})`);
    }
  } catch { /* directory not empty or not removable, harmless */ }

  for (const [dir, label] of [
    [legacySmallDir, "images/s (now items.bin)"],
    [legacyMediumDir, "images/m (folded into the single image)"],
  ]) {
    try {
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir)) {
        if (f.endsWith(".webp")) fs.unlinkSync(path.join(dir, f));
      }
      fs.rmdirSync(dir);
      log("removed", label);
    } catch { /* directory not empty or not removable, harmless */ }
  }

  for (const p of [legacySmallCsv, legacySmallCache]) {
    try {
      if (fs.existsSync(p)) {
        fs.unlinkSync(p);
        log("removed", `${path.basename(p)} (now items.bin)`);
      }
    } catch { /* leave it */ }
  }
}




// -------------------- Similar items --------------------
// What goes on the ring around an opened item, decided here rather than in the
// browser. The interface used to rank neighbours by Jaccard overlap of TAG SETS
// alone, plus a two-hop term (sim + 0.1 * sim*sim) meant to catch indirect
// relatedness. Two things were wrong with that. The two-hop sum is unnormalised,
// so it grows with how many neighbours an item happens to have and roughly
// doubled the score for items in dense parts of the collection: pairs sharing a
// single keyword were lifted over the cutoff, which is what put unrelated things
// on the ring. And measured against the hand-curated `links` — the only
// human-made statement of relatedness in the data, and one no similarity measure
// here ever sees — the two-hop version was WORSE than plain Jaccard
// (recall@12 50.0% against 54.7%).
//
// This uses tf-idf cosine over the title, the abstract and the tags together.
// Neither half is enough on its own: tags alone reach 58% on that measure and
// title+abstract alone 57%, while the two blended reach 68%. Tags carry the
// curation, the abstract carries what the thing is actually about, and they
// disagree often enough to be worth having both. Weights are repeats into one
// bag, so it stays a single tf-idf space rather than two spaces to reconcile.
//
// No word2vec, no embedding service: 400 records with ~140-word abstracts is
// squarely tf-idf territory, and a model would add a download or an API call to
// the build for no measurable gain at this size.
/* The ring's capacity, shared between the curated links and the computed neighbours: five links leave room for
   five similar, ten links leave none. A separate limit on the computed half alone was tried and dropped — it kept
   the links' places at the cost of two numbers meaning nearly the same thing, and the ring is one ring. */
const similarCap = Math.max(0, Number(process.env.SIMILAR_CAP || 10));
/* A floor on what counts as related, measured against the LOCAL SCALE of the pair rather than against either
   item's best neighbour or an absolute number.
   An absolute cutoff does not travel: the top cosine is 0.127 at the 10th percentile of items and 0.305 at the
   90th, so one number either pads the sparse items or starves the dense ones. Measuring against each item's own
   best neighbour (the previous rule, two thirds of it) fixed that and introduced a subtler bias in its place: the
   bar an item sets for its ring IS its best match, so the items with one outstanding neighbour keep the fewest.
   Those are disproportionately the ones with little text — a short abstract dilutes the cosine less, so its top
   score runs higher — and the count ended up tracking description length. Measured across the collection, the
   number of neighbours correlated 0.195 with the length of the description, and items under 400 characters
   averaged 4.1 against 6.5 for those over 1200.
   The scale here is the one from local scaling (Zelnik-Manor & Perona): sigma_i is how strong this item's
   similarLocalK-th neighbour is — what "a good match" means in its own neighbourhood — and a pair is judged by
   s / sqrt(sigma_i * sigma_j), which asks the same question of both ends and so stays symmetric. A thinly
   connected item still gets a short ring, but because its neighbours really are weak for it, not because its
   best one happened to be strong.
   Where the number lands, measured across the collection (407 entries) against a ring capacity of 12, so that the
   cap rarely bound and the floor's own effect is visible:

       floor   mean ring   corr with description length   entries at the cap
       0.92       6.3                -0.03                      14
       0.90       6.8                 0.00                      25
       0.85       8.1                 0.02                      70
       0.80       9.3                 0.05                     120
       0.75      10.1                 0.10                     189
       0.70      10.8                 0.13                     250
       0.50      11.3                -0.06                     318

   0.9 is where the floor alone does the deciding and the bias is gone: the correlation with description length is
   0.00 against 0.195 under the old rule, and the length bands even out (6.7 / 6.4 / 7.1 / 6.7 against 4.1 / 5.5 /
   5.8 / 6.5).
   Past about 1.0 it tips the other way, short entries keeping more than long ones rather than fewer.
   Below about 0.8 the cap starts doing it instead, and at 0.5 the floor is inert — four entries in five are filled
   to the ceiling, `similar` is simply the top N by cosine, and the near-zero correlation there means only that
   almost everything is at the same ceiling. The bump back up at 0.70 is the same artefact from the other side:
   the entries NOT yet at the cap are the short ones, so the length bias reappears until they reach it too.
   Renamed from SIMILAR_FLOOR deliberately: the number means something different now, and an old 0.666 read as a
   local-scale ratio would be far more permissive rather than merely stricter. SIMILAR_LOCAL_FLOOR=0 keeps every
   slot. */
const similarFloor = Number(process.env.SIMILAR_LOCAL_FLOOR || 0.9);
/* Which neighbour stands for "a good match here". Near the length of a typical similar list, since the ring holds
   similarCap minus the curated links: the scale is then set by the weakest neighbour an item would actually show,
   not by an outlier at either end. */
const similarLocalK = Math.max(1, Number(process.env.SIMILAR_LOCAL_K || 7));
const SIMILAR_WEIGHTS = { title: 3, tags: 4, text: 1 };

// Words carrying no subject matter, plus the ones this collection says about
// itself on nearly every record ("data", "visualization", "research"): a term
// present everywhere has almost no idf left anyway, and dropping it outright
// keeps it out of the short abstracts where it would otherwise dominate.
const SIMILAR_STOPWORDS = new Set((
  "a an the and or of in on for to with by from as at is are was were be been being this that these those " +
  "it its their they we our you your he she his her them us i how what which who whom when where why can " +
  "could may might will would shall should must not no nor but if then than so such other others more most " +
  "some any all both each few own same very just also into about over under between through during before " +
  "after above below up down out off again further once here there new use used using one two three many " +
  "within without across upon among toward towards per via due still yet much less least often however " +
  "paper article book chapter thesis study studies work works approach approaches based present presents " +
  "presented propose proposed introduce introduces describe describes discuss discusses show shows " +
  "provide provides offer offers explore explores examine examines"
).split(" "));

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

          // Step 1a
          re = /^(.+?)(ss|i)es$/;
          re2 = /^(.+?)([^s])s$/;
          if (re.test(w)) w = w.replace(re, '$1$2');
          else if (re2.test(w)) w = w.replace(re2, '$1$2');

          // Step 1b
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

          // Step 1c
          re = /^(.+?)y$/;
          if (re.test(w)) {
              const fp = re.exec(w);
              stem = fp[1];
              if (s_v.test(stem)) w = stem + 'i';
          }

          // Step 2
          re = /^(.+?)(ational|tional|enci|anci|izer|bli|alli|entli|eli|ousli|ization|ation|ator|alism|iveness|fulness|ousness|aliti|iviti|biliti|logi)$/;
          if (re.test(w)) {
              const fp = re.exec(w);
              stem = fp[1]; suffix = fp[2];
              if (mgr0.test(stem)) w = stem + step2list[suffix];
          }

          // Step 3
          re = /^(.+?)(icate|ative|alize|iciti|ical|ful|ness)$/;
          if (re.test(w)) {
              const fp = re.exec(w);
              stem = fp[1]; suffix = fp[2];
              if (mgr0.test(stem)) w = stem + step3list[suffix];
          }

          // Step 4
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

          // Step 5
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

function similarTokens(text) {
  const out = [];
  const raw = String(text || "").toLowerCase().match(/[a-z0-9]+/g) || [];
  for (const t of raw) {
    if (t.length < 3) continue;
    if (SIMILAR_STOPWORDS.has(t)) continue;
    out.push(porterStem(t));
  }
  return out;
}

/** Write `similar` on every item: the best non-linked neighbours, best first.
 *  The ring holds at most `similarCap` items INCLUDING the curated links, which
 *  are placed unconditionally by the interface and so are left out of this list
 *  rather than repeated in it: five links leaves room for seven similar. */
function computeSimilar(items) {
  const N = items.length;
  if (!N) return;

  // One bag of stems per item, each field repeated by its weight.
  const tfs = items.map((it) => {
    const bag = [];
    const push = (text, w) => {
      if (!text || w <= 0) return;
      const ts = similarTokens(text);
      for (let k = 0; k < w; k++) bag.push(...ts);
    };
    push(it.title, SIMILAR_WEIGHTS.title);
    push((it.tags || []).join(" "), SIMILAR_WEIGHTS.tags);
    push(it.text, SIMILAR_WEIGHTS.text);
    const tf = new Map();
    for (const t of bag) tf.set(t, (tf.get(t) || 0) + 1);
    return tf;
  });

  const df = new Map();
  for (const tf of tfs) for (const t of tf.keys()) df.set(t, (df.get(t) || 0) + 1);

  // Log-scaled term frequency against inverse document frequency, then L2
  // normalised, so the cosine below is a plain dot product and a long abstract
  // does not outrank a short one just by having more words in it.
  const vecs = tfs.map((tf) => {
    const v = new Map();
    let n = 0;
    for (const [t, c] of tf) {
      const w = (1 + Math.log(c)) * Math.log(N / (df.get(t) || 1));
      if (w > 0) { v.set(t, w); n += w * w; }
    }
    n = Math.sqrt(n) || 1;
    for (const [t, w] of v) v.set(t, w / n);
    return v;
  });
  const cosine = (a, b) => {
    let s = 0;
    const [small, big] = a.size < b.size ? [a, b] : [b, a];
    for (const [t, w] of small) { const u = big.get(t); if (u) s += w * u; }
    return s;
  };

  // The curated links, closed both ways exactly as the interface closes them, so
  // a one-directional curation still excludes the pair from both lists.
  const byId = new Map(items.map((it, i) => [it.id, i]));
  const linked = items.map(() => new Set());
  items.forEach((it, i) => {
    for (const id of it.links || []) {
      const j = byId.get(id);
      if (j != null && j !== i) { linked[i].add(j); linked[j].add(i); }
    }
  });

  /* Silent, as the UMAP layout above it is: this runs on every rebuild, including the ones a save to the .bib
     sets off, and what it did is only worth a line when it changed something. It did, writeItems says so. */
  /* Every candidate for every item, best first, before any of them is cut: the local scale below is a property of
     the OTHER end as much as of this one, so nothing can be judged until all of them have been scored. */
  const scored = [];
  for (let i = 0; i < N; i++) {
    const a = [];
    for (let j = 0; j < N; j++) {
      if (j === i || linked[i].has(j)) continue;
      const s = cosine(vecs[i], vecs[j]);
      if (s > 0) a.push([j, s]);
    }
    a.sort((x, y) => y[1] - x[1]);
    scored.push(a);
  }
  // What a good match is worth to each item, in its own terms. See similarFloor.
  const sigma = scored.map((a) => (a.length ? a[Math.min(similarLocalK, a.length) - 1][1] : 0));

  for (let i = 0; i < N; i++) {
    const room = similarCap - linked[i].size;
    if (room <= 0) { delete items[i].similar; continue; }
    const keep = [];
    for (const [j, s] of scored[i]) {
      if (keep.length >= room) break;
      /* The best one is always kept: an item with any neighbour at all has a nearest one, and dropping it would
         say the item resembles nothing, which is a stronger claim than this measure can make. The rest answer to
         the floor. */
      if (keep.length && similarFloor > 0) {
        const scale = Math.sqrt(sigma[i] * sigma[j]);
        if (!(scale > 0) || s < similarFloor * scale) break;
      }
      keep.push({ id: items[j].id, s: Math.round(s * 1000) / 1000 });
    }
    if (keep.length) items[i].similar = keep;
    else delete items[i].similar;
  }
}

// -------------------- UMAP layout --------------------
// The map's position for every item, computed here rather than in the browser.
//
// This used to run on every page load, which cost a second or two of the boot
// budget and — because the seed was Math.random() — gave a DIFFERENT map each
// time. Precomputing fixes both: the layout is written once into items.json as
// umap_x / umap_y in [0,1], and the interface just reads them.
//
// Being a build step, it can afford to be thorough where the browser could not:
// UMAP_EPOCHS defaults to 1000 rather than the 200 the client used, the overlap
// relaxation gets more iterations, and the seed is FIXED so the same input gives
// the same map every run. UMAP_RESTARTS > 1 runs the whole fit several times from
// different seeds and keeps the one that best preserves the neighbourhoods of the
// input space, which is the part no amount of extra epochs buys you.

const umapEpochs = Math.max(1, Number(process.env.UMAP_EPOCHS || 1000));
const umapNeighbors = Math.max(2, Number(process.env.UMAP_NEIGHBORS || 15));
const umapMinDist = Number(process.env.UMAP_MIN_DIST || 0.1);
const umapSeed = Number(process.env.UMAP_SEED || 42);
// UNVERIFIED: on a 360-item synthetic corpus with known cluster structure, three
// restarts scored WORSE on trustworthiness than one, and 1000 epochs scored worse
// than 200 — the opposite of what more work should buy. Until that is understood
// the default is a single fit, and restarts are opt-in rather than on.
const umapRestarts = Math.max(1, Number(process.env.UMAP_RESTARTS || 1));
const umapRelaxIterations = Math.max(0, Number(process.env.UMAP_RELAX_ITERATIONS || 60));
const umapRelaxStrength = Number(process.env.UMAP_RELAX_STRENGTH || 0.65);
// n / hexagonal packing capacity. Hexagonal packing fits about 2/(sqrt(3)*d^2)
// points at separation d, so a FIXED d is a fixed capacity and would push
// everything outward once the collection outgrew it. Solving for d at a constant
// load holds the same headroom as the corpus grows.
const umapRelaxLoad = Number(process.env.UMAP_RELAX_LOAD || 0.39);
// How many shared tags a curated link counts as in the Jaccard distance. At 1, two
// items with 8 tags each and nothing else in common score 1/17; at 3, 3/19.
const umapLinkWeight = Math.max(1, Math.round(Number(process.env.UMAP_LINK_WEIGHT || 3)));

// -------------------- quadrant pinning --------------------
//
// UMAP has no preferred orientation: the same neighbourhoods can come out
// rotated or mirrored from one build to the next, so a reader who learned where
// "mapping" sits finds it somewhere else next month. The fix is to turn the
// finished map so four keyword clusters land in the quadrants below. Only the
// whole map is rotated and, if that fits better, mirrored, so every distance and
// neighbourhood UMAP found is preserved exactly. What this cannot do is change
// which clusters are adjacent: if the projection puts design next to mapping
// rather than across from it, the best orientation is still the wrong diagonal.
// The accuracy printed after each run is what tells you that.
//
// Quadrants are numbered counter-clockwise from the top right, and named for
// what the READER sees on screen, not for the sign of umap_y:
//
//     q2 culture, collections, art  |  q1 design
//     ------------------------------+------------------------------
//     q3 mapping, cities, …         |  q4 storytelling, journalism
//
// Tags are matched after the same normalisation the items use, and an item
// counts as an anchor only when its tags fall in exactly ONE quadrant: an item
// tagged both design and journalism says nothing about where either belongs.
const quadrantTags = {
    q1: ["theory", "speculation", "semiotics", "analytics"], // cluster B, 41 anchors
    q2: ["art", "participation", "physicalization", "community"], // cluster D, 57 anchors
    q3: ["mapping", "journalism", "storytelling", "climate"], // cluster C, 90 anchors
    q4: ["education", "literacy", "sociology", "misinformation"], // cluster A, 32 anchors
};

// Set UMAP_PIN=0 to leave the map at whatever orientation the fit produced.
const pinQuadrants = (process.env.UMAP_PIN || "1") !== "0";
// The interface draws umap_y downward, the way screen coordinates run: y = 0 is
// the TOP of the map. The quadrant names above are what the reader sees, so the
// targets are flipped to match. Set UMAP_Y_UP=1 for the mathematical convention
// if the interface ever switches, rather than renaming the clusters.
const quadrantYUp = process.env.UMAP_Y_UP === "1";

// Quadrant centres, in a square centred on the origin. Only their directions
// matter: the fit is scaled to the unit box afterwards either way.
function quadrantTargets() {
  const y = quadrantYUp ? 1 : -1;
  return {
    q1: [1, y],
    q2: [-1, y],
    q3: [-1, -y],
    q4: [1, -y],
  };
}

// -------------------- cluster sanity check --------------------
//
// A separate question from pinning: do four natural groups exist in the tag
// space at all, and are they the four you named? This clusters the items with
// the SAME distance UMAP uses, then prints the tags that distinguish each group
// (how often a tag appears in the group against how often it appears overall),
// plus where each quadrant's anchors landed. Anchors spread evenly across the
// groups mean that quadrant is not a cluster, and no rotation will make it one.
// Opt in with CHECK_CLUSTERS=1 or --clusters, since it is a diagnostic rather
// than part of the build.
const clusterCheckEnabled =
  (process.env.CHECK_CLUSTERS && process.env.CHECK_CLUSTERS !== "0") ||
  process.argv.includes("--clusters");
const clusterCount = Math.max(2, Number(process.env.CLUSTER_K || 4));

// k-medoids rather than k-means: the distance is Jaccard over tag sets, where a
// mean has no meaning but a most-central member does. Farthest-first init from
// the fixed seed keeps it reproducible.
function clusterTagGroups(items, k) {
  const n = items.length;
  if (n < k) return null;
  const vecs = umapFeatureVectors(items);
  const dist = (i, j) => 1 - sortedOverlapRatio(vecs[i], vecs[j]);

  const rnd = seededRandom(umapSeed);
  const medoids = [Math.min(n - 1, Math.floor(rnd() * n))];
  while (medoids.length < k) {
    let pick = 0, farthest = -1;
    for (let i = 0; i < n; i++) {
      let d = Infinity;
      for (const m of medoids) d = Math.min(d, dist(i, m));
      if (d > farthest) { farthest = d; pick = i; }
    }
    medoids.push(pick);
  }

  const assign = new Array(n).fill(0);
  for (let iter = 0; iter < 25; iter++) {
    for (let i = 0; i < n; i++) {
      let bestC = 0, bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const d = dist(i, medoids[c]);
        if (d < bestD) { bestD = d; bestC = c; }
      }
      assign[i] = bestC;
    }
    let moved = false;
    for (let c = 0; c < k; c++) {
      const members = [];
      for (let i = 0; i < n; i++) if (assign[i] === c) members.push(i);
      if (!members.length) continue;
      let bestM = medoids[c], bestCost = Infinity;
      for (const a of members) {
        let cost = 0;
        for (const b of members) cost += dist(a, b);
        if (cost < bestCost) { bestCost = cost; bestM = a; }
      }
      if (bestM !== medoids[c]) { medoids[c] = bestM; moved = true; }
    }
    if (!moved) break;
  }
  return { assign, medoids, k };
}

function clusterReportLines(items, k) {
  const res = clusterTagGroups(items, k);
  if (!res) return [];
  const n = items.length;
  const letter = (c) => String.fromCharCode(65 + c);

  const globalCounts = new Map();
  const perCluster = Array.from({ length: k }, () => new Map());
  const sizes = new Array(k).fill(0);
  items.forEach((it, i) => {
    const c = res.assign[i];
    sizes[c]++;
    const tags = new Set(
      (it.tags || []).map((t) => normalizeTagToken(t).toLowerCase()).filter(Boolean)
    );
    for (const t of tags) {
      globalCounts.set(t, (globalCounts.get(t) || 0) + 1);
      perCluster[c].set(t, (perCluster[c].get(t) || 0) + 1);
    }
  });

  const lines = [`clusters ${k} groups by tag similarity, ${n} items (seed ${umapSeed})`];
  for (let c = 0; c < k; c++) {
    // A tag is only telling if it is common in the group AND rarer outside it,
    // so the floor keeps one-off tags with a huge ratio out of the list.
    const floor = Math.max(3, Math.round(sizes[c] * 0.08));
    const rows = [...perCluster[c]]
      .filter(([, cnt]) => cnt >= floor)
      .map(([tag, cnt]) => ({
        tag,
        cnt,
        lift: (cnt / sizes[c]) / ((globalCounts.get(tag) || 1) / n),
      }))
      .sort((a, b) => b.lift - a.lift || b.cnt - a.cnt)
      .slice(0, 6)
      .map((r) => `${r.tag} ${r.cnt}x ${r.lift.toFixed(1)}`)
      .join(", ");
    lines.push(`  ${letter(c)}  ${sizes[c]} items: ${rows || "(nothing above the floor)"}`);
  }

  lines.push(...suggestQuadrantConfig(items, res, perCluster, globalCounts, sizes));

  lines.push("  quadrant anchors, by cluster:");
  for (const [q, idx] of quadrantAnchors(items)) {
    const label = `${q} ${quadrantTags[q].join("/")}`;
    if (!idx.length) {
      lines.push(`    ${label}: no anchors`);
      continue;
    }
    const counts = new Array(k).fill(0);
    for (const i of idx) counts[res.assign[i]]++;
    const spread = counts.map((cnt, c) => `${letter(c)} ${cnt}`).join(", ");
    const share = Math.max(...counts) / idx.length;
    lines.push(`    ${label}: ${idx.length} anchors (${spread}), ${(share * 100).toFixed(0)}% in one group`);
  }
  return lines;
}

// -------------------- suggested quadrant config --------------------
//
// The clusters above describe what is there; this turns them into a config you
// can paste over quadrantTags. Each cluster is matched to the quadrant it
// already occupies on the current map, so adopting the suggestion asks the
// pinning for the smallest possible turn, and each one gets the few tags that
// actually point that way:
//   - common enough to anchor anything (SUGGEST_MIN_COUNT, default 4 items)
//   - mostly inside one cluster rather than spread across them
//   - away from the middle of the map (SUGGEST_CENTER, default 0.12 of the
//     half-width): a tag whose items average out near the centre has no
//     direction to pin, which is the "skip the centre" rule
//   - pointing at that quadrant rather than merely not at another
// At most SUGGEST_MAX_TAGS (default 4) survive per quadrant, best first.
const suggestMaxTags = Math.max(1, Number(process.env.SUGGEST_MAX_TAGS || 4));
const suggestMinCount = Math.max(2, Number(process.env.SUGGEST_MIN_COUNT || 4));
const suggestCenterRadius = Number(process.env.SUGGEST_CENTER || 0.12);

function permutations(arr) {
  if (arr.length <= 1) return [arr];
  const out = [];
  arr.forEach((v, i) => {
    for (const rest of permutations([...arr.slice(0, i), ...arr.slice(i + 1)])) {
      out.push([v, ...rest]);
    }
  });
  return out;
}

function suggestQuadrantConfig(items, res, perCluster, globalCounts, sizes) {
  const k = res.k;
  const targets = quadrantTargets();
  const keys = Object.keys(targets);
  if (k !== keys.length) {
    return [`  (no config suggested: CLUSTER_K is ${k}, the quadrants are ${keys.length})`];
  }
  if (!items.every((it) => typeof it.umap_x === "number")) {
    return ["  (no config suggested: the map has no positions yet)"];
  }

  // Where each cluster sits, relative to the middle of the map.
  const centroids = Array.from({ length: k }, () => ({ x: 0, y: 0, n: 0 }));
  items.forEach((it, i) => {
    const c = centroids[res.assign[i]];
    c.x += it.umap_x - 0.5;
    c.y += it.umap_y - 0.5;
    c.n++;
  });
  for (const c of centroids) if (c.n) { c.x /= c.n; c.y /= c.n; }

  const pointing = (x, y, q) => {
    const [tx, ty] = targets[q];
    const len = Math.hypot(x, y) || 1;
    return (x * tx + y * ty) / (len * Math.SQRT2);
  };

  // Which cluster belongs to which quadrant: the assignment that best matches
  // where the clusters already are. Four clusters is 24 permutations, so the
  // best one can simply be looked for rather than approximated.
  let best = null;
  for (const perm of permutations(keys)) {
    const total = perm.reduce((sum, q, c) => sum + pointing(centroids[c].x, centroids[c].y, q), 0);
    if (!best || total > best.total) best = { perm, total };
  }

  // Per tag: how many items carry it, how they split across clusters, and where
  // they sit on the map.
  const stats = new Map();
  items.forEach((it, i) => {
    const c = res.assign[i];
    const tags = new Set(
      (it.tags || []).map((t) => normalizeTagToken(t).toLowerCase()).filter(Boolean)
    );
    for (const t of tags) {
      let s = stats.get(t);
      if (!s) { s = { total: 0, per: new Array(k).fill(0), x: 0, y: 0 }; stats.set(t, s); }
      s.total++;
      s.per[c]++;
      s.x += it.umap_x - 0.5;
      s.y += it.umap_y - 0.5;
    }
  });
  for (const s of stats.values()) {
    s.x /= s.total;
    s.y /= s.total;
    s.radius = Math.hypot(s.x, s.y);
  }

  const config = {};
  const notes = [];
  const central = [];
  best.perm.forEach((q, c) => {
    const rows = [...stats]
      .map(([tag, s]) => ({
        tag,
        s,
        exclusivity: s.per[c] / s.total,
        pull: pointing(s.x, s.y, q),
      }))
      .filter((r) => {
        if (r.s.total < suggestMinCount || r.s.per[c] < 2) return false;
        if (r.exclusivity < 0.6) return false;
        if (r.s.radius < suggestCenterRadius) {
          if (r.exclusivity >= 0.6) central.push(`${r.tag} ${r.s.total}x`);
          return false;
        }
        return r.pull > 0.3;
      })
      .sort((a, b) =>
        (b.exclusivity * b.pull * Math.sqrt(b.s.per[c])) -
        (a.exclusivity * a.pull * Math.sqrt(a.s.per[c])))
      .slice(0, suggestMaxTags);
    // A quadrant with nothing left would make the config unusable, so rather
    // than an empty list it gets the cluster's most exclusive tag, marked as
    // the weak choice it is.
    let weak = false;
    if (!rows.length) {
      const fallback = [...stats]
        .map(([tag, s]) => ({ tag, s, exclusivity: s.per[c] / s.total, pull: pointing(s.x, s.y, q) }))
        .filter((r) => r.s.per[c] >= 2 && r.exclusivity >= 0.5)
        .sort((a, b) => (b.exclusivity * b.s.per[c]) - (a.exclusivity * a.s.per[c]))[0];
      if (fallback) {
        rows.push(fallback);
        weak = true;
      }
    }
    config[q] = rows.map((r) => r.tag);
    notes.push({ q, rows, cluster: c, weak });
  });

  // What the suggestion would buy, measured against the map as it stands.
  const anchors = quadrantAnchors(items, config);
  let anchored = 0, placed = 0;
  for (const [q, idx] of anchors) {
    const [tx, ty] = targets[q];
    for (const i of idx) {
      anchored++;
      const dx = items[i].umap_x - 0.5, dy = items[i].umap_y - 0.5;
      if (Math.sign(dx) === Math.sign(tx) && Math.sign(dy) === Math.sign(ty)) placed++;
    }
  }

  const letter = (c) => String.fromCharCode(65 + c);
  const lines = ["  suggested config, paste over quadrantTags:", "", "const quadrantTags = {"];
  for (const q of keys) {
    const tags = config[q] || [];
    const body = tags.length ? tags.map((t) => `"${t}"`).join(", ") : "";
    const note = notes.find((nn) => nn.q === q);
    const detail = !tags.length
      ? `${letter(note.cluster)}, nothing distinctive enough`
      : `${letter(note.cluster)}, ${anchors.get(q).length} anchors` +
        (note.weak ? ", weak: near the centre" : "");
    lines.push(`    ${q}: [${body}],${" ".repeat(Math.max(1, 34 - body.length))}// cluster ${detail}`);
  }
  lines.push("};", "");
  lines.push(
    `  as it stands that anchors ${anchored} items, ` +
    `${anchored ? (placed / anchored).toFixed(2) : "0.00"} of them already in their quadrant`
  );
  if (central.length) {
    lines.push(`  skipped as central: ${[...new Set(central)].slice(0, 8).join(", ")}`);
  }
  return lines;
}

// Which quadrants an item's tags fall in, as quadrant keys. config defaults to
// the configured sets; the suggestion below passes a candidate one instead.
function itemQuadrants(item, config = quadrantTags) {
  const tags = new Set(
    (item.tags || []).map((t) => normalizeTagToken(t).toLowerCase()).filter(Boolean)
  );
  const hits = [];
  for (const [q, keywords] of Object.entries(config)) {
    if (keywords.some((k) => tags.has(normalizeTagToken(k).toLowerCase()))) hits.push(q);
  }
  return hits;
}

// The anchors, by quadrant: items belonging to exactly one of them.
function quadrantAnchors(items, config = quadrantTags) {
  const anchors = new Map();
  for (const q of Object.keys(config)) anchors.set(q, []);
  items.forEach((item, i) => {
    const hits = itemQuadrants(item, config);
    if (hits.length === 1) anchors.get(hits[0]).push(i);
  });
  return anchors;
}

// Turns (and if it fits better, mirrors) the whole map so the anchor clusters
// sit in their quadrants. Writes xs/ys in place and returns what it did, or null
// when there is nothing to align to.
//
// Fitting the four centroids by least squares (the Kabsch way) optimises the
// wrong thing: what matters is not how close a centroid lands to a corner but
// how many of its items end up on the right side of both axes, and the axes are
// drawn after the map has been stretched to the unit box. So each candidate
// orientation is scored the way the result will be read: rotate, square off the
// box exactly as normalizeToUnit will, then count. A full turn at one-degree
// steps, in both handednesses, is 720 candidates and a few milliseconds.
const pinAngleSteps = Math.max(8, Number(process.env.UMAP_PIN_STEPS || 360));

function alignToQuadrants(xs, ys, items) {
  const anchors = quadrantAnchors(items);
  const targets = quadrantTargets();
  const groups = [...anchors].filter(([, idx]) => idx.length);
  // One cluster fixes nothing: it can be rotated anywhere and still be alone.
  if (groups.length < 2) return null;

  const n = xs.length;
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += xs[i]; cy += ys[i]; }
  cx /= n; cy /= n;

  const rx = new Float64Array(n);
  const ry = new Float64Array(n);

  // Per quadrant rather than per item, so a large cluster cannot buy the
  // orientation at a small one's expense. The cosine term only separates
  // candidates that place the same number of items correctly.
  const score = (angle, mirror) => {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const ax = xs[i] - cx;
      const ay = (ys[i] - cy) * (mirror ? -1 : 1);
      const x = cos * ax - sin * ay;
      const y = sin * ax + cos * ay;
      rx[i] = x; ry[i] = y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;

    let inside = 0, cosine = 0;
    for (const [q, idx] of groups) {
      const [wantX, wantY] = targets[q];
      let hit = 0, aligned = 0;
      for (const i of idx) {
        const ux = (rx[i] - minX) / spanX - 0.5;
        const uy = (ry[i] - minY) / spanY - 0.5;
        if (Math.sign(ux) === Math.sign(wantX) && Math.sign(uy) === Math.sign(wantY)) hit++;
        const len = Math.hypot(ux, uy) || 1;
        aligned += (ux * wantX + uy * wantY) / (len * Math.SQRT2);
      }
      inside += hit / idx.length;
      cosine += aligned / idx.length;
    }
    return (inside + 0.001 * cosine) / groups.length;
  };

  let best = null;
  for (const mirror of [false, true]) {
    for (let step = 0; step < pinAngleSteps; step++) {
      const angle = (2 * Math.PI * step) / pinAngleSteps;
      const value = score(angle, mirror);
      if (!best || value > best.value) best = { angle, mirror, value };
    }
  }

  const cos = Math.cos(best.angle), sin = Math.sin(best.angle);
  for (let i = 0; i < n; i++) {
    const ax = xs[i] - cx;
    const ay = (ys[i] - cy) * (best.mirror ? -1 : 1);
    xs[i] = cos * ax - sin * ay;
    ys[i] = sin * ax + cos * ay;
  }
  return { ...best, anchors };
}

// The share of each quadrant's anchors that ended up in the right quadrant,
// measured on the final unit-square coordinates. This is the number that says
// whether the four keyword sets really are four separable clusters: a low score
// is the projection disagreeing with the arrangement, not a bug in the turning.
function quadrantAccuracy(items, anchors) {
  const targets = quadrantTargets();
  const rows = [];
  for (const [q, idx] of anchors) {
    if (!idx.length) continue;
    const [wantX, wantY] = targets[q];
    let hit = 0;
    for (const i of idx) {
      const dx = items[i].umap_x - 0.5, dy = items[i].umap_y - 0.5;
      if (Math.sign(dx) === Math.sign(wantX) && Math.sign(dy) === Math.sign(wantY)) hit++;
    }
    rows.push({ q, label: quadrantTags[q][0], n: idx.length, share: hit / idx.length });
  }
  return rows;
}

function seededRandom(seed) {
  let s = seed;
  return function () {
    s = Math.imul(s, 16807) % 2147483647;
    if (s < 0) s += 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Jaccard overlap of two SORTED index lists, merged in O(|a|+|b|) rather than
// scanning a full one-hot vector. UMAP wants the distance (1 - this).
function sortedOverlapRatio(a, b) {
  let i = 0, j = 0, inter = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { inter++; i++; j++; }
    else if (a[i] < b[j]) i++;
    else j++;
  }
  const union = a.length + b.length - inter;
  return union === 0 ? 0 : inter / union;
}

// Two items at exactly the same point have no direction to separate along.
// Derive one from their indices so it is stable across runs rather than random.
function coincidentJitter(i, j) {
  const h = (i * 73856093) ^ (j * 19349663);
  const a = (h % 6283) / 1000;
  const dx = Math.cos(a) * 1e-6;
  const dy = Math.sin(a) * 1e-6;
  return { dx, dy, d2: dx * dx + dy * dy };
}

function normalizeToUnit(a) {
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < a.length; i++) {
    if (a[i] < mn) mn = a[i];
    if (a[i] > mx) mx = a[i];
  }
  const span = mx - mn;
  for (let i = 0; i < a.length; i++) a[i] = span > 0 ? (a[i] - mn) / span : 0.5;
}

// Push overlapping points apart, on a uniform grid so each item only tests its
// own cell and the eight around it.
function relaxOverlaps(xs, ys, opts) {
  const minDist = (opts && opts.minDist) || 0.03;
  const iterations = (opts && opts.iterations) || 20;
  const strength = (opts && opts.strength) || 0.5;
  const n = xs.length;
  if (n < 2) return;
  const minD2 = minDist * minDist;
  const inv = 1 / minDist;
  for (let iter = 0; iter < iterations; iter++) {
    const grid = new Map();
    for (let i = 0; i < n; i++) {
      const key = Math.floor(xs[i] * inv) + "," + Math.floor(ys[i] * inv);
      let bucket = grid.get(key);
      if (!bucket) grid.set(key, (bucket = []));
      bucket.push(i);
    }
    const dxs = new Float64Array(n);
    const dys = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const cx = Math.floor(xs[i] * inv);
      const cy = Math.floor(ys[i] * inv);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const bucket = grid.get((cx + ox) + "," + (cy + oy));
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) {
            const j = bucket[k];
            if (j <= i) continue;
            let dx = xs[j] - xs[i];
            let dy = ys[j] - ys[i];
            let d2 = dx * dx + dy * dy;
            if (d2 === 0) {
              const jit = coincidentJitter(i, j);
              dx = jit.dx; dy = jit.dy; d2 = jit.d2;
            }
            if (d2 < minD2) {
              const d = Math.sqrt(d2);
              const overlap = minDist - d;
              const rel = d / (minDist || 1e-6);
              const t = Math.max(0, (0.35 - rel) / 0.35);
              const closeBoost = 1 + 2.0 * t * t;
              const push = (overlap / (d || 1e-6)) * 0.5 * strength * closeBoost;
              const px = dx * push;
              const py = dy * push;
              dxs[i] -= px; dys[i] -= py;
              dxs[j] += px; dys[j] += py;
            }
          }
        }
      }
    }
    // No bounds clamp: pinning an item to the wall leaves its tangential
    // component free, which beads items into lines and corner piles. The
    // overflow is about 1% of the span and the caller renormalises.
    const step = 1 - iter / iterations;
    for (let i = 0; i < n; i++) {
      xs[i] += dxs[i] * step;
      ys[i] += dys[i] * step;
    }
  }
}

// One sparse feature vector per item: its own tags, plus umapLinkWeight synthetic
// tags per related pair, so a link pulls two items together like that many shared tags.
function umapFeatureVectors(items) {
  const n = items.length;
  const idSet = new Set(items.map((it) => it.id));
  const idToIndex = new Map(items.map((it, i) => [it.id, i]));

  // The curated `links` are one-directional; close them both ways first.
  const links = items.map(() => []);
  for (let i = 0; i < n; i++) {
    for (const key of items[i].links || []) {
      const j = idToIndex.get(key);
      if (j !== undefined && j !== i) {
        if (!links[i].includes(key)) links[i].push(key);
        if (!links[j].includes(items[i].id)) links[j].push(items[i].id);
      }
    }
  }

  let tagsPerItem = items.map((it) => (it.tags || []).slice());
  const pairTag = new Map();
  for (let i = 0; i < n; i++) {
    const a = items[i].id;
    for (const b of links[i]) {
      if (!idSet.has(b)) continue;
      const k = a < b ? a + "\u0000" + b : b + "\u0000" + a;
      let t = pairTag.get(k);
      if (!t) {
        t = "__link__" + k.replace(/\u0000/g, "__");
        pairTag.set(k, t);
      }
      // umapLinkWeight copies, so the link counts as that many shared tags.
      const bi = idToIndex.get(b);
      for (let w = 0; w < umapLinkWeight; w++) {
        const tw = t + "__" + w;
        tagsPerItem[i].push(tw);
        if (bi !== undefined) tagsPerItem[bi].push(tw);
      }
    }
  }
  tagsPerItem = tagsPerItem.map((ts) => [...new Set(ts)]);

  const allTags = [...new Set(tagsPerItem.flat())];
  const tagIndex = Object.fromEntries(allTags.map((tag, i) => [tag, i]));
  return tagsPerItem.map((tags) => {
    const ids = tags.map((t) => tagIndex[t]);
    ids.sort((a, b) => a - b);
    return Int32Array.from(ids);
  });
}

// Exact k-nearest-neighbours under the sparse Jaccard, passed to UMAP via
// setPrecomputedKNN so it skips its own projection forest and NN-descent. O(n^2)
// distances, which is the kind of cost a build step can pay and a page load
// cannot; it also removes the approximation as a source of run-to-run drift.
function umapExactKnn(vecs, k) {
  const n = vecs.length;
  const knnIndices = new Array(n);
  const knnDistances = new Array(n);
  const row = new Array(n);
  for (let i = 0; i < n; i++) {
    const vi = vecs[i];
    for (let j = 0; j < n; j++) {
      row[j] = [j, i === j ? 0 : 1 - sortedOverlapRatio(vi, vecs[j])];
    }
    // Nearest first; self (distance 0) lands at index 0.
    row.sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]));
    const idx = new Array(k);
    const dst = new Array(k);
    for (let m = 0; m < k; m++) { idx[m] = row[m][0]; dst[m] = row[m][1]; }
    knnIndices[i] = idx;
    knnDistances[i] = dst;
  }
  return { knnIndices, knnDistances };
}

// Trustworthiness: of each item's k nearest neighbours in the 2D layout, how many
// were also near it in the feature space. 1.0 is perfect, and it is the standard
// way to ask whether a projection kept its neighbourhoods — which is what picks
// the winner among restarts.
function umapTrustworthiness(embedding, knnIndices, k) {
  const n = embedding.length;
  if (n <= k + 1) return 0;
  let kept = 0, total = 0;
  const row = new Array(n);
  for (let i = 0; i < n; i++) {
    const [xi, yi] = embedding[i];
    for (let j = 0; j < n; j++) {
      const dx = embedding[j][0] - xi, dy = embedding[j][1] - yi;
      row[j] = [j, i === j ? -1 : dx * dx + dy * dy];
    }
    row.sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]));
    const near = new Set(knnIndices[i]);
    for (let m = 1; m <= k && m < n; m++) {
      if (near.has(row[m][0])) kept++;
      total++;
    }
  }
  return total ? kept / total : 0;
}

// Writes umap_x / umap_y on every item, in [0,1].
// prevCoords maps id to the [x, y] the previous items.json held, and decides
// whether the run has anything to report about the map.
function computeUmapLayout(items, prevCoords) {
  const n = items.length;
  if (!n) return;

  if (n < 2) {
    const rnd = seededRandom(umapSeed);
    for (const it of items) { it.umap_x = round4(rnd()); it.umap_y = round4(rnd()); }
    return;
  }

  const vecs = umapFeatureVectors(items);
  // umap-js throws when n <= nNeighbors, so a small collection has to lower it
  // rather than fall through to a meaningless random scatter.
  const nn = Math.min(umapNeighbors, n - 1);
  const k = nn;
  const t0 = Date.now();
  const { knnIndices, knnDistances } = umapExactKnn(vecs, k);

  let best = null;
  for (let r = 0; r < umapRestarts; r++) {
    let embedding;
    try {
      const inst = new UMAP({
        nNeighbors: nn,
        nEpochs: umapEpochs,
        minDist: umapMinDist,
        distanceFn: (a, b) => 1 - sortedOverlapRatio(a, b),
        // Fixed and derived from the restart index, so the whole run is
        // reproducible: same items.json in, same map out.
        random: seededRandom(umapSeed + r * 7919),
      });
      inst.setPrecomputedKNN(knnIndices, knnDistances);
      embedding = inst.fit(vecs);
    } catch (e) {
      log("UMAP", `restart ${r + 1} failed (${e.message})`);
      continue;
    }
    const score = umapRestarts > 1 ? umapTrustworthiness(embedding, knnIndices, k) : 1;
    if (!best || score > best.score) best = { embedding, score };
  }

  if (!best) {
    log("UMAP", "every restart failed — falling back to a deterministic scatter");
    const rnd = seededRandom(umapSeed);
    for (const it of items) { it.umap_x = round4(rnd()); it.umap_y = round4(rnd()); }
    return;
  }

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) { xs[i] = best.embedding[i][0]; ys[i] = best.embedding[i][1]; }

  // Turned before the box is squared off, so the rotation happens on the raw
  // embedding rather than on axes that have already been scaled apart.
  const pinned = pinQuadrants ? alignToQuadrants(xs, ys, items) : null;

  normalizeToUnit(xs);
  normalizeToUnit(ys);

  relaxOverlaps(xs, ys, {
    minDist: Math.sqrt((2 * umapRelaxLoad) / (Math.sqrt(3) * n)),
    iterations: umapRelaxIterations,
    strength: umapRelaxStrength,
  });
  // The relaxation is unbounded, so fold the small overflow back in.
  normalizeToUnit(xs);
  normalizeToUnit(ys);

  for (let i = 0; i < n; i++) {
    items[i].umap_x = round4(xs[i]);
    items[i].umap_y = round4(ys[i]);
  }

  // The layout is seeded, so an unchanged collection lands in exactly the same
  // place. Saying so on every run is noise; the line is for a map that moved.
  if (layoutChanged(items, prevCoords) || process.env.SHOW_STATUS) {
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    log("umap", `${n} items, ${umapEpochs} epochs x ${umapRestarts}` +
      (umapRestarts > 1 ? `, trustworthiness ${best.score.toFixed(3)}` : "") + `, ${secs}s`);
    if (pinned) {
      const rows = quadrantAccuracy(items, pinned.anchors)
        .map((r) => `${r.label} ${r.share.toFixed(2)} (${r.n})`)
        .join(", ");
      const turn = `${Math.round((pinned.angle * 180) / Math.PI)}°${pinned.mirror ? " mirrored" : ""}`;
      log("pinned", `${turn}: ${rows}`);
    }
  }
}

// Whether any item sits somewhere other than where the previous items.json had
// it. With no previous positions to compare against, the map is new.
function layoutChanged(items, prevCoords) {
  if (!prevCoords) return true;
  for (const it of items) {
    const prev = prevCoords[it.id];
    if (!prev || prev[0] !== it.umap_x || prev[1] !== it.umap_y) return true;
  }
  return false;
}

function round4(v) {
  return Math.round(v * 10000) / 10000;
}

// -------------------- layout comparison --------------------
//
// A diagnostic, not part of the build: `node prepare.js --compare-layouts` (or
// COMPARE_LAYOUTS=1) reads the items the way a build would, lays them out
// several ways, scores every layout against the same all-pairs similarity,
// prints a table, writes a side-by-side page (COMPARE_OUT) and exits. Nothing
// else runs: items.json, the images and the feed are left alone.
//
// Everything starts from ONE matrix: the distance between every pair of items,
// 1 - Jaccard over their tag sets with curated links counted as shared tags,
// which is exactly what UMAP sees through its kNN. Every method reads it and
// every score is measured against it, so the comparison is between the
// methods, not between what each of them was given.
//
//   mds        classical MDS of the matrix: the best a linear projection can do
//              for the global arrangement; nothing to tune, no seed
//   umap       what the build does now: umap-js, started from a random scatter
//   umap+mds   the same UMAP, started from the MDS layout
//   tsne       exact t-SNE over the full matrix, started from a random scatter
//   tsne+mds   the same t-SNE, started from the MDS layout (no randomness left)
//
// Each layout then goes through the build's own finishing (quadrant pinning,
// squaring to the unit box, overlap relaxation), so the scores describe the map
// a reader would get. The ones before the relaxation are printed as well.
//
//   trust   trustworthiness at k: are an item's neighbours on the map really
//           near it by tags? Intruders cost by how far down the tag ranking
//           they come from.
//   cont    continuity at k: are the items nearest by tags still near on the
//           map? Each one missing costs by how far away it ended up.
//   knn     share of each item's k nearest on the map that are among its k
//           nearest by tags (items tied at the k-th distance count as near)
//   global  Spearman correlation of map distance with tag distance over all
//           pairs: does far stay far, and middling stay middling
//   quad    mean share of quadrant anchors that land in their quadrant
//   shift   how far the overlap relaxation moved items on average, in % of
//           the map's width: distortion added after the projection
//   seed    Procrustes disparity between runs that differ only in their seed
//           (0 = the same map up to rotation and mirroring, 1 = unrelated)
//
// Random-start methods run COMPARE_SEEDS times (default 5) from the seeds the
// build's restarts would use, so the first umap run IS the current map before
// finishing. Scores are the mean over the runs, ± their spread.

const compareLayoutsEnabled =
  (process.env.COMPARE_LAYOUTS && process.env.COMPARE_LAYOUTS !== "0") ||
  process.argv.includes("--compare-layouts");
const compareSeeds = Math.max(1, Number(process.env.COMPARE_SEEDS || 5));
const compareK = Math.max(2, Number(process.env.COMPARE_K || umapNeighbors));
const compareOutPath = process.env.COMPARE_OUT || "./mockups/layout-comparison.html";
const tsnePerplexity = Number(process.env.TSNE_PERPLEXITY || 30);
const tsneIterations = Math.max(300, Number(process.env.TSNE_ITERATIONS || 1000));
const tsneExaggeration = Number(process.env.TSNE_EXAGGERATION || 12);

// The matrix: n x n, row-major, symmetric, zero on the diagonal.
function pairwiseTagDistances(vecs) {
  const n = vecs.length;
  const D = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = 1 - sortedOverlapRatio(vecs[i], vecs[j]);
      D[i * n + j] = d;
      D[j * n + i] = d;
    }
  }
  return D;
}

// Classical (Torgerson) MDS: double-centre the squared distances and take the
// top two eigenvectors. Jaccard is a metric but not a Euclidean one, so the
// centred matrix can have large NEGATIVE eigenvalues too; shifting it by its
// Gershgorin bound makes every eigenvalue nonnegative, so the subspace iteration
// converges on the two largest positive ones rather than on whichever is
// largest in magnitude. Deterministic start, deterministic signs.
function classicalMds(D, n) {
  const B = new Float64Array(n * n);
  const rowMean = new Float64Array(n);
  let grand = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += D[i * n + j] * D[i * n + j];
    rowMean[i] = s / n;
    grand += s;
  }
  grand /= n * n;
  let shift = 0;
  for (let i = 0; i < n; i++) {
    let abs = 0;
    for (let j = 0; j < n; j++) {
      const d2 = D[i * n + j] * D[i * n + j];
      const v = -0.5 * (d2 - rowMean[i] - rowMean[j] + grand);
      B[i * n + j] = v;
      abs += Math.abs(v);
    }
    if (abs > shift) shift = abs;
  }

  const mul = (v, out) => {
    for (let i = 0; i < n; i++) {
      let s = shift * v[i];
      const o = i * n;
      for (let j = 0; j < n; j++) s += B[o + j] * v[j];
      out[i] = s;
    }
  };
  const dot = (a, b) => { let s = 0; for (let i = 0; i < n; i++) s += a[i] * b[i]; return s; };
  const unit = (a) => { const l = Math.sqrt(dot(a, a)) || 1; for (let i = 0; i < n; i++) a[i] /= l; };

  let V = [new Float64Array(n), new Float64Array(n)];
  let W = [new Float64Array(n), new Float64Array(n)];
  for (let i = 0; i < n; i++) { V[0][i] = Math.sin(i + 1); V[1][i] = Math.cos(3 * i + 1); }
  unit(V[0]);
  for (let it = 0; it < 20000; it++) {
    mul(V[0], W[0]);
    mul(V[1], W[1]);
    unit(W[0]);
    const p = dot(W[1], W[0]);
    for (let i = 0; i < n; i++) W[1][i] -= p * W[0][i];
    unit(W[1]);
    const settled = 1 - Math.abs(dot(W[0], V[0])) < 1e-13 && 1 - Math.abs(dot(W[1], V[1])) < 1e-13;
    [V, W] = [W, V];
    if (settled) break;
  }

  const out = [];
  const tmp = new Float64Array(n);
  for (const v of V) {
    mul(v, tmp);
    const lambda = dot(v, tmp) - shift;
    let skew = 0;
    for (let i = 0; i < n; i++) skew += v[i] * v[i] * v[i];
    const s = Math.sqrt(Math.max(lambda, 0)) * (skew < 0 ? -1 : 1);
    out.push(Float64Array.from(v, (x) => x * s));
  }
  return { xs: out[0], ys: out[1] };
}

// Exact t-SNE (van der Maaten & Hinton 2008) over the full matrix. At a few
// hundred items the O(n^2) gradient is a few milliseconds per iteration, so no
// Barnes-Hut approximation is needed. Defaults follow scikit-learn: perplexity
// 30, early exaggeration 12 for 250 iterations, momentum 0.5 then 0.8, gains,
// learning rate max(n / 12 / 4, 50) for its gradient with the factor 4 in it,
// and an MDS/PCA start scaled to a standard deviation of 1e-4.
function tsneLayout(D, n, { init = null, seed = umapSeed } = {}) {
  const perplexity = Math.min(tsnePerplexity, (n - 1) / 3);
  const target = Math.log(perplexity);
  const P = new Float64Array(n * n);

  for (let i = 0; i < n; i++) {
    const o = i * n;
    // Distances are shifted by the row minimum before the exponential, so a
    // sharp kernel cannot underflow every entry to zero; it cancels out of the
    // normalised row.
    let minD2 = Infinity;
    for (let j = 0; j < n; j++) if (j !== i) minD2 = Math.min(minD2, D[o + j] * D[o + j]);
    let beta = 1, lo = 0, hi = Infinity, sum = 0;
    for (let t = 0; t < 200; t++) {
      sum = 0;
      let dsum = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) { P[o + j] = 0; continue; }
        const d2 = D[o + j] * D[o + j] - minD2;
        const p = Math.exp(-beta * d2);
        P[o + j] = p;
        sum += p;
        dsum += d2 * p;
      }
      const H = Math.log(sum) + (beta * dsum) / sum;
      if (Math.abs(H - target) < 1e-6) break;
      if (H > target) { lo = beta; beta = hi === Infinity ? beta * 2 : (beta + hi) / 2; }
      else { hi = beta; beta = (beta + lo) / 2; }
    }
    for (let j = 0; j < n; j++) P[o + j] /= sum;
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const p = Math.max((P[i * n + j] + P[j * n + i]) / (2 * n), 1e-12);
      P[i * n + j] = p;
      P[j * n + i] = p;
    }
  }

  const Y = new Float64Array(2 * n);
  if (init) {
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += init.xs[i]; my += init.ys[i]; }
    mx /= n; my /= n;
    let v = 0;
    for (let i = 0; i < n; i++) v += (init.xs[i] - mx) ** 2;
    const s = 1e-4 / (Math.sqrt(v / n) || 1);
    for (let i = 0; i < n; i++) { Y[2 * i] = (init.xs[i] - mx) * s; Y[2 * i + 1] = (init.ys[i] - my) * s; }
  } else {
    const rnd = seededRandom(seed);
    for (let k = 0; k < 2 * n; k++) {
      const u = Math.max(rnd(), 1e-12), w = rnd();
      Y[k] = 1e-4 * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w);
    }
  }

  const lr = Number(process.env.TSNE_LEARNING_RATE) || Math.max(n / tsneExaggeration / 4, 50);
  const upd = new Float64Array(2 * n);
  const gains = new Float64Array(2 * n).fill(1);
  const grad = new Float64Array(2 * n);
  const Q = new Float64Array(n * n);
  const stopExaggeration = 250;

  for (let it = 0; it < tsneIterations; it++) {
    const ex = it < stopExaggeration ? tsneExaggeration : 1;
    const momentum = it < stopExaggeration ? 0.5 : 0.8;
    let sumQ = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = Y[2 * i] - Y[2 * j], dy = Y[2 * i + 1] - Y[2 * j + 1];
        const q = 1 / (1 + dx * dx + dy * dy);
        Q[i * n + j] = q;
        Q[j * n + i] = q;
        sumQ += 2 * q;
      }
    }
    for (let i = 0; i < n; i++) {
      let gx = 0, gy = 0;
      const o = i * n;
      const yx = Y[2 * i], yy = Y[2 * i + 1];
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const q = Q[o + j];
        const m = (ex * P[o + j] - q / sumQ) * q;
        gx += m * (yx - Y[2 * j]);
        gy += m * (yy - Y[2 * j + 1]);
      }
      grad[2 * i] = 4 * gx;
      grad[2 * i + 1] = 4 * gy;
    }
    let cx = 0, cy = 0;
    for (let k = 0; k < 2 * n; k++) {
      gains[k] = upd[k] * grad[k] < 0 ? gains[k] + 0.2 : Math.max(0.01, gains[k] * 0.8);
      upd[k] = momentum * upd[k] - lr * gains[k] * grad[k];
      Y[k] += upd[k];
      if (k % 2) cy += Y[k]; else cx += Y[k];
    }
    cx /= n; cy /= n;
    for (let i = 0; i < n; i++) { Y[2 * i] -= cx; Y[2 * i + 1] -= cy; }
  }

  const xs = new Float64Array(n), ys = new Float64Array(n);
  for (let i = 0; i < n; i++) { xs[i] = Y[2 * i]; ys[i] = Y[2 * i + 1]; }
  return { xs, ys };
}

// The build's UMAP, optionally from a given start. umap-js has no option for
// one, but its optimiser works on inst.embedding in place, so overwriting that
// between initializeFit and optimizeLayout is enough. Scaled to the extent
// umap-learn gives its spectral start (10), plus a 1e-4 jitter from the seed as
// umap-learn adds, so runs differ in the optimisation and not in the start.
function umapRun(vecs, knn, nn, seed, init) {
  const inst = new UMAP({
    nNeighbors: nn,
    nEpochs: umapEpochs,
    minDist: umapMinDist,
    distanceFn: (a, b) => 1 - sortedOverlapRatio(a, b),
    random: seededRandom(seed),
  });
  inst.setPrecomputedKNN(knn.knnIndices, knn.knnDistances);
  inst.initializeFit(vecs);
  if (init) {
    const n = vecs.length;
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += init.xs[i]; my += init.ys[i]; }
    mx /= n; my /= n;
    let ext = 0;
    for (let i = 0; i < n; i++) ext = Math.max(ext, Math.abs(init.xs[i] - mx), Math.abs(init.ys[i] - my));
    const s = 10 / (ext || 1);
    const rnd = seededRandom(seed + 1);
    const emb = inst.embedding;
    for (let i = 0; i < n; i++) {
      emb[i][0] = (init.xs[i] - mx) * s + (rnd() - 0.5) * 2e-4;
      emb[i][1] = (init.ys[i] - my) * s + (rnd() - 0.5) * 2e-4;
    }
  }
  inst.optimizeLayout();
  const emb = inst.getEmbedding();
  return {
    xs: Float64Array.from(emb, (p) => p[0]),
    ys: Float64Array.from(emb, (p) => p[1]),
  };
}

// The build's finishing, step for step as computeUmapLayout does it, on copies.
function finishLayout(layout, items) {
  const n = items.length;
  const xs = Float64Array.from(layout.xs), ys = Float64Array.from(layout.ys);
  if (pinQuadrants) alignToQuadrants(xs, ys, items);
  normalizeToUnit(xs);
  normalizeToUnit(ys);
  const before = { xs: Float64Array.from(xs), ys: Float64Array.from(ys) };
  relaxOverlaps(xs, ys, {
    minDist: Math.sqrt((2 * umapRelaxLoad) / (Math.sqrt(3) * n)),
    iterations: umapRelaxIterations,
    strength: umapRelaxStrength,
  });
  normalizeToUnit(xs);
  normalizeToUnit(ys);
  let shift = 0;
  for (let i = 0; i < n; i++) shift += Math.hypot(xs[i] - before.xs[i], ys[i] - before.ys[i]);
  return { before, final: { xs, ys }, shift: shift / n };
}

// Ranks with ties averaged, 1-based, of values[0..m).
function averageRanks(values) {
  const m = values.length;
  const order = Array.from({ length: m }, (_, i) => i).sort((a, b) => values[a] - values[b] || a - b);
  const ranks = new Float64Array(m);
  for (let p = 0; p < m; ) {
    let q = p;
    while (q + 1 < m && values[order[q + 1]] === values[order[p]]) q++;
    const r = (p + q) / 2 + 1;
    for (let t = p; t <= q; t++) ranks[order[t]] = r;
    p = q + 1;
  }
  return ranks;
}

// What every score is measured against, computed once from the matrix: each
// item's ranking of the others (ties averaged, since many pairs share no tag
// and sit at exactly 1), its k-th smallest distance, and the all-pairs ranks
// the global score correlates with.
function tagReference(D, n, k) {
  const rank = new Float64Array(n * n);
  const kth = new Float64Array(n);
  const row = new Float64Array(n - 1);
  for (let i = 0; i < n; i++) {
    const o = i * n;
    let c = 0;
    for (let j = 0; j < n; j++) if (j !== i) row[c++] = D[o + j];
    const r = averageRanks(row);
    c = 0;
    for (let j = 0; j < n; j++) if (j !== i) rank[o + j] = r[c++];
    kth[i] = Float64Array.from(row).sort()[k - 1];
  }
  const pairs = new Float64Array((n * (n - 1)) / 2);
  let c = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs[c++] = D[i * n + j];
  return { D, n, k, rank, kth, pairRanks: averageRanks(pairs) };
}

function pearson(a, b) {
  const m = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < m; i++) { ma += a[i]; mb += b[i]; }
  ma /= m; mb /= m;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < m; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    sab += x * y; saa += x * x; sbb += y * y;
  }
  return sab / Math.sqrt(saa * sbb || 1);
}

function scoreLayout({ xs, ys }, ref, anchors) {
  const { D, n, k, rank, kth } = ref;
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = Math.hypot(xs[i] - xs[j], ys[i] - ys[j]);
      L[i * n + j] = d;
      L[j * n + i] = d;
    }
  }

  let intrude = 0, missing = 0, kept = 0;
  const others = new Array(n - 1);
  const mapPos = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * n;
    let c = 0;
    for (let j = 0; j < n; j++) if (j !== i) others[c++] = j;
    others.sort((a, b) => L[o + a] - L[o + b] || a - b);
    for (let m = 0; m < n - 1; m++) mapPos[others[m]] = m + 1;
    // Near on the map but not by tags: strictly beyond the k-th tag distance.
    for (let m = 0; m < k; m++) {
      const j = others[m];
      if (D[o + j] <= kth[i]) kept++;
      else intrude += rank[o + j] - k;
    }
    // Near by tags but not on the map: strictly closer than the k-th distance,
    // so a tie at the boundary is never demanded of the map.
    for (let j = 0; j < n; j++) {
      if (j !== i && D[o + j] < kth[i] && mapPos[j] > k) missing += mapPos[j] - k;
    }
  }
  const norm = 2 / (n * k * (2 * n - 3 * k - 1));

  const pairs = new Float64Array((n * (n - 1)) / 2);
  let c = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs[c++] = L[i * n + j];

  let quad = 0, groups = 0;
  const targets = quadrantTargets();
  for (const [q, idx] of anchors) {
    if (!idx.length) continue;
    const [wx, wy] = targets[q];
    let hit = 0;
    for (const i of idx) {
      if (Math.sign(xs[i] - 0.5) === Math.sign(wx) && Math.sign(ys[i] - 0.5) === Math.sign(wy)) hit++;
    }
    quad += hit / idx.length;
    groups++;
  }

  return {
    trust: 1 - norm * intrude,
    cont: 1 - norm * missing,
    knn: kept / (n * k),
    global: pearson(ref.pairRanks, averageRanks(pairs)),
    quad: groups ? quad / groups : NaN,
  };
}

// Procrustes disparity of two layouts: 1 - the best squared correlation over
// translation, uniform scale, rotation and mirroring. In 2D the nuclear norm of
// the 2x2 cross-product matrix has a closed form, so no SVD is needed.
function procrustesDisparity(a, b) {
  const n = a.xs.length;
  const centred = ({ xs, ys }) => {
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
    mx /= n; my /= n;
    const x = Float64Array.from(xs, (v) => v - mx), y = Float64Array.from(ys, (v) => v - my);
    let s = 0;
    for (let i = 0; i < n; i++) s += x[i] * x[i] + y[i] * y[i];
    s = Math.sqrt(s) || 1;
    for (let i = 0; i < n; i++) { x[i] /= s; y[i] /= s; }
    return [x, y];
  };
  const [ax, ay] = centred(a), [bx, by] = centred(b);
  let p = 0, q = 0, r = 0, t = 0;
  for (let i = 0; i < n; i++) { p += ax[i] * bx[i]; q += ax[i] * by[i]; r += ay[i] * bx[i]; t += ay[i] * by[i]; }
  const nuclear = Math.max(Math.hypot(p + t, q - r), Math.hypot(p - t, q + r));
  return Math.max(0, 1 - nuclear * nuclear);
}

function meanSpread(values) {
  const m = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / m;
  const sd = m > 1 ? Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / (m - 1)) : 0;
  return { mean, sd };
}

function compareLayouts(items) {
  const n = items.length;
  if (n < 10) {
    console.log(`compare  ${n} items is too few to compare layouts`);
    return;
  }
  const t0 = Date.now();
  const vecs = umapFeatureVectors(items);
  const D = pairwiseTagDistances(vecs);
  const k = Math.min(compareK, n - 2);
  const nn = Math.min(umapNeighbors, n - 1);
  const knn = umapExactKnn(vecs, nn);
  const ref = tagReference(D, n, k);
  const anchors = quadrantAnchors(items);

  let disjoint = 0, total = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { total++; if (D[i * n + j] === 1) disjoint++; }
  console.log(
    `compare  ${n} items, ${total} pairs, ${((100 * disjoint) / total).toFixed(0)}% of pairs share nothing; ` +
    `k ${k}, ${compareSeeds} seed${compareSeeds > 1 ? "s" : ""} for random starts`
  );

  const mds = classicalMds(D, n);
  const seeds = Array.from({ length: compareSeeds }, (_, r) => umapSeed + r * 7919);
  const variants = [
    { name: "mds", runs: () => [mds] },
    { name: "umap", runs: () => seeds.map((s) => umapRun(vecs, knn, nn, s, null)) },
    { name: "umap+mds", runs: () => seeds.map((s) => umapRun(vecs, knn, nn, s, mds)) },
    { name: "tsne", runs: () => seeds.map((s) => tsneLayout(D, n, { seed: s })) },
    { name: "tsne+mds", runs: () => [tsneLayout(D, n, { init: mds })] },
  ];

  const results = [];
  for (const v of variants) {
    const tv = Date.now();
    const raws = v.runs();
    const secs = (Date.now() - tv) / 1000 / raws.length;
    const finished = raws.map((r) => finishLayout(r, items));
    const scores = {
      final: finished.map((f) => scoreLayout(f.final, ref, anchors)),
      before: finished.map((f) => scoreLayout(f.before, ref, anchors)),
    };
    const seedDisparity = [];
    for (let a = 0; a < raws.length; a++) {
      for (let b = a + 1; b < raws.length; b++) seedDisparity.push(procrustesDisparity(raws[a], raws[b]));
    }
    results.push({
      name: v.name,
      runs: raws.length,
      secs,
      finished,
      shift: meanSpread(finished.map((f) => f.shift)),
      seed: seedDisparity.length ? meanSpread(seedDisparity) : null,
      summary: Object.fromEntries(["final", "before"].map((when) => [
        when,
        Object.fromEntries(["trust", "cont", "knn", "global", "quad"].map((key) => [
          key, meanSpread(scores[when].map((s) => s[key])),
        ])),
      ])),
    });
  }

  const cell = ({ mean, sd }, digits = 3) =>
    (mean.toFixed(digits) + (sd >= 0.0005 ? `±${sd.toFixed(digits)}` : "")).padEnd(12);
  const head = "  " + "layout".padEnd(10) + ["trust", "cont", "knn", "global", "quad"].map((h) => h.padEnd(12)).join("");
  const lines = [];
  for (const when of ["final", "before"]) {
    lines.push(when === "final" ? "final map, as a reader sees it:" : "before the overlap relaxation:");
    lines.push(head + (when === "final" ? "shift %".padEnd(10) + "seed".padEnd(14) + "s/run" : ""));
    for (const r of results) {
      const s = r.summary[when];
      let line = "  " + r.name.padEnd(10) + ["trust", "cont", "knn", "global", "quad"].map((key) => cell(s[key])).join("");
      if (when === "final") {
        line += (r.shift.mean * 100).toFixed(2).padEnd(10);
        line += (r.seed ? cell(r.seed) + "  " : "deterministic ").padEnd(14);
        line += r.secs.toFixed(1);
      }
      lines.push(line);
    }
  }
  for (const line of lines) console.log(line);

  writeLayoutComparisonPage(items, results, ref, lines);
  console.log(`compare  ${compareOutPath} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}

// Small multiples of the first run of every layout, finished as the build would
// finish it. Hovering an item marks it and its k nearest by tags in every
// panel at once, which is the comparison the scores summarise.
function writeLayoutComparisonPage(items, results, ref, reportLines) {
  const n = items.length;
  const { D, k } = ref;
  const clusters = clusterTagGroups(items, clusterCount);
  const clusterNames = [];
  if (clusters) {
    for (let c = 0; c < clusters.k; c++) {
      const counts = new Map();
      const all = new Map();
      let size = 0;
      items.forEach((it, i) => {
        const tags = new Set((it.tags || []).map((t) => normalizeTagToken(t).toLowerCase()).filter(Boolean));
        for (const t of tags) all.set(t, (all.get(t) || 0) + 1);
        if (clusters.assign[i] !== c) return;
        size++;
        for (const t of tags) counts.set(t, (counts.get(t) || 0) + 1);
      });
      const floor = Math.max(3, Math.round(size * 0.08));
      const top = [...counts]
        .filter(([, cnt]) => cnt >= floor)
        .sort((a, b) => b[1] / all.get(b[0]) - a[1] / all.get(a[0]) || b[1] - a[1])
        .slice(0, 3)
        .map(([t]) => t);
      clusterNames.push({ size, label: top.join(", ") || "mixed" });
    }
  }
  const near = items.map((_, i) => {
    const o = i * n;
    return Array.from({ length: n }, (_, j) => j)
      .filter((j) => j !== i)
      .sort((a, b) => D[o + a] - D[o + b] || a - b)
      .slice(0, k);
  });
  const data = {
    k,
    items: items.map((it, i) => ({ id: it.id, title: it.title || it.id, c: clusters ? clusters.assign[i] : 0 })),
    near,
    clusters: clusterNames,
    layouts: results.map((r) => ({
      name: r.name,
      final: r.summary.final,
      shift: r.shift,
      seed: r.seed,
      xy: Array.from(r.finished[0].final.xs, (x, i) => [round4(x), round4(r.finished[0].final.ys[i])]),
    })),
    report: reportLines,
  };
  const json = JSON.stringify(data).replace(/</g, "\\u003c");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Layout comparison</title>
<style>
:root {
  color-scheme: light;
  --surface: #fcfcfb; --panel: #ffffff; --line: #e4e3df; --ink: #1d1d1b; --ink-2: #5f5e58; --ink-3: #8a8980;
  --s1: #2a78d6; --s2: #eb6834; --s3: #1baf7a; --s4: #eda100; --focus: #1d1d1b;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --surface: #1a1a19; --panel: #222220; --line: #3a3a37; --ink: #f0efec; --ink-2: #c3c2b7; --ink-3: #8f8e86;
    --s1: #3987e5; --s2: #d95926; --s3: #199e70; --s4: #c98500; --focus: #f0efec;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--surface); color: var(--ink); font: 14px/1.45 system-ui, sans-serif; padding: 24px 16px 48px; }
main { max-width: 1400px; margin: 0 auto; }
h1 { font-size: 20px; margin: 0 0 4px; }
p.lead { color: var(--ink-2); margin: 0 0 16px; max-width: 70ch; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 0 0 16px; color: var(--ink-2); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend i { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; }
figure { margin: 0; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
figcaption { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 8px; }
figcaption b { font-size: 15px; }
figcaption small { color: var(--ink-3); }
svg { width: 100%; height: auto; display: block; overflow: visible; }
svg .q { stroke: var(--line); stroke-width: 1; }
svg circle { stroke: var(--panel); stroke-width: 1; }
svg.focus circle { opacity: 0.18; }
svg.focus circle.near { opacity: 1; }
svg.focus circle.self { opacity: 1; stroke: var(--focus); stroke-width: 2; }
dl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px 8px; margin: 8px 0 0; font-variant-numeric: tabular-nums; }
dl div { min-width: 0; }
dt { color: var(--ink-3); font-size: 12px; }
dd { margin: 0; }
dd small { color: var(--ink-3); font-size: 11px; margin-left: 2px; }
#tip { position: fixed; pointer-events: none; background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; max-width: 320px; font-size: 13px; box-shadow: 0 2px 8px rgba(0,0,0,.12); display: none; }
#tip small { color: var(--ink-3); display: block; }
pre { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px; overflow-x: auto; color: var(--ink-2); font-size: 12px; margin-top: 24px; }
</style>
</head>
<body>
<main>
<h1>Layout comparison</h1>
<p class="lead">The same all-pairs tag distance, laid out five ways and finished as the build finishes a map: quadrant pinning, box squaring and overlap relaxation. Hover an item to mark its <span id="kk"></span> nearest by tags in every panel. Colour is the item's tag cluster (k-medoids on the same distance).</p>
<div class="legend" id="legend"></div>
<div class="grid" id="grid"></div>
<pre id="report"></pre>
</main>
<div id="tip"></div>
<script type="application/json" id="data">${json}</script>
<script>
const data = JSON.parse(document.getElementById("data").textContent);
const NS = "http://www.w3.org/2000/svg";
const colour = (c) => "var(--s" + ((c % 4) + 1) + ")";
document.getElementById("kk").textContent = data.k;
document.getElementById("report").textContent = data.report.join("\\n");
const legend = document.getElementById("legend");
data.clusters.forEach((cl, c) => {
  const s = document.createElement("span");
  s.innerHTML = '<i style="background:' + colour(c) + '"></i>';
  s.append(cl.label + " (" + cl.size + ")");
  legend.append(s);
});
const fmt = (m, d = 3) => m.mean.toFixed(d) + (m.sd >= 0.0005 ? "±" + m.sd.toFixed(d) : "");
const cellOf = (m, d = 3) => [m.mean.toFixed(d), m.sd >= 0.0005 ? "±" + m.sd.toFixed(d) : ""];
const svgs = [];
const tip = document.getElementById("tip");
const S = 300, PAD = 6;
for (const L of data.layouts) {
  const fig = document.createElement("figure");
  const cap = document.createElement("figcaption");
  cap.innerHTML = "<b></b><small></small>";
  cap.querySelector("b").textContent = L.name;
  cap.querySelector("small").textContent = L.seed ? "seed disparity " + fmt(L.seed, 2) : "deterministic";
  fig.append(cap);
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", [-PAD, -PAD, S + 2 * PAD, S + 2 * PAD].join(" "));
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", L.name + " layout of " + data.items.length + " items");
  for (const [x1, y1, x2, y2] of [[S / 2, 0, S / 2, S], [0, S / 2, S, S / 2]]) {
    const l = document.createElementNS(NS, "line");
    l.setAttribute("class", "q");
    l.setAttribute("x1", x1); l.setAttribute("y1", y1); l.setAttribute("x2", x2); l.setAttribute("y2", y2);
    svg.append(l);
  }
  const dots = L.xy.map(([x, y], i) => {
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("cx", (x * S).toFixed(1));
    c.setAttribute("cy", (y * S).toFixed(1));
    c.setAttribute("r", 4);
    c.setAttribute("fill", colour(data.items[i].c));
    c.dataset.i = i;
    svg.append(c);
    return c;
  });
  svgs.push({ svg, dots });
  fig.append(svg);
  const dl = document.createElement("dl");
  const rows = [["trust", cellOf(L.final.trust)], ["cont", cellOf(L.final.cont)], ["knn", cellOf(L.final.knn)],
    ["global", cellOf(L.final.global)], ["quad", cellOf(L.final.quad, 2)], ["shift", [(L.shift.mean * 100).toFixed(2) + "%", ""]]];
  for (const [t, [v, sd]] of rows) {
    const d = document.createElement("div");
    d.innerHTML = "<dt></dt><dd><span></span><small></small></dd>";
    d.querySelector("dt").textContent = t;
    d.querySelector("dd span").textContent = v;
    d.querySelector("dd small").textContent = sd;
    dl.append(d);
  }
  fig.append(dl);
  document.getElementById("grid").append(fig);
}
let current = -1;
function focus(i) {
  if (i === current) return;
  current = i;
  for (const { svg, dots } of svgs) {
    svg.classList.toggle("focus", i >= 0);
    dots.forEach((d) => d.setAttribute("class", ""));
    if (i < 0) continue;
    for (const j of data.near[i]) dots[j].setAttribute("class", "near");
    dots[i].setAttribute("class", "self");
    dots[i].parentNode.append(dots[i]);
  }
}
document.addEventListener("pointermove", (e) => {
  const t = e.target.closest && e.target.closest("circle");
  if (!t) { focus(-1); tip.style.display = "none"; return; }
  const i = +t.dataset.i;
  focus(i);
  const it = data.items[i];
  tip.innerHTML = "<span></span><small></small>";
  tip.firstChild.textContent = it.title;
  tip.lastChild.textContent = it.id + " · " + (data.clusters[it.c] ? data.clusters[it.c].label : "");
  tip.style.display = "block";
  const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8);
  tip.style.left = x + "px";
  tip.style.top = (e.clientY + 14) + "px";
});
</script>
</body>
</html>
`;
  fs.mkdirSync(path.dirname(compareOutPath), { recursive: true });
  fs.writeFileSync(compareOutPath, html);
}

// The one-shot behind --compare-layouts: the items exactly as buildOnce gets
// them up to the layout, then the comparison, and nothing after it.
function compareLayoutsOnce() {
  let items = itemsFromBibtex();
  if (!items) items = readItemsJson() || [];
  if (!items.length) {
    console.log(`compare  no items (${bibtexPath}, ${itemsPath})`);
    return;
  }
  pruneInfrequentTags(items);
  compareLayouts(items);
}


// -------------------- Deployed page --------------------
//
// index_dev.html loads the stylesheet and the scripts in src/app as separate
// files, which is what development wants. The site gets two things instead,
// built from it here:
//
//   index.html  the dev page's markup with every comment removed, the link to
//               the stylesheet kept (src/style.css is served as it is), and the
//               script loader replaced by one <script src="src/app.js">. Both
//               urls carry a short content hash (?v=...), so a changed file is
//               never served stale next to a new index.html. Small enough for
//               crawlers that read only the head, og preview included.
//   src/app.js  the scripts of src/app in the order the dev loader runs them,
//               comments stripped, each under a banner naming its source file.
//
// The dev loader is the one <script> with a data-app attribute: data-app-dir
// says where the scripts are, data-app lists them in order, and a name marked
// :mobile or :desktop runs in that mode only. Such a script is wrapped in a
// check of isMobile that appends it as a <script> element, so it still runs in
// the global scope, at the same point in the order. It carries a sourceURL line
// so the browser's devtools list it under its own file name.
//
// Without --upload both files are built on every run, and edits to
// index_dev.html, src/style.css or src/app rebuild them too. With --upload they
// are built once, at startup, so code goes live only by starting prepare.js,
// never halfway through an edit.

const appDirPath = process.env.APP_DIR || "./src/app";
const sourceRepoUrl = process.env.SOURCE_REPO_URL || "https://github.com/uclab-potsdam/data-in-dialogue";

// Stands in for a removed comment until tidyStripped decides what the line it
// was on becomes.
const COMMENT_GAP = "\u0000";

// Keywords after which a "/" starts a regular expression rather than dividing.
const REGEX_AFTER_WORDS = new Set([
  "return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw",
  "case", "do", "else", "yield", "await",
]);

// A small JS scanner, just enough to tell a comment from a string, a template
// literal or a regular expression that happens to contain "//" or "/*". It
// copies everything else through untouched. Whether a "/" starts a regex is
// decided by the token before it, which is wrong only in contrived code (a
// regex statement straight after a closing brace, say); buildIndexHtml checks
// each result with node --check.
function stripJsComments(src) {
  const n = src.length;
  let out = "";
  let i = 0;
  // The last token, as far as the regex test needs it: "" at the start, "value"
  // after anything a division can follow, otherwise the punctuator itself.
  let last = "";
  let braceDepth = 0;
  // Brace depths at which a template literal's ${ … } closes.
  const templateStack = [];

  const isWordChar = (c) => /[A-Za-z0-9_$\u0080-￿]/.test(c);

  // Copies a template literal from i (just past a "`" or a "}" closing ${ … })
  // to its end or to its next ${.
  const readTemplate = () => {
    while (i < n) {
      const c = src[i];
      if (c === "\\") {
        out += src.slice(i, i + 2);
        i += 2;
      } else if (c === "`") {
        out += c;
        i++;
        last = "value";
        return;
      } else if (c === "$" && src[i + 1] === "{") {
        out += "${";
        i += 2;
        templateStack.push(braceDepth);
        last = "{";
        return;
      } else {
        out += c;
        i++;
      }
    }
  };

  while (i < n) {
    const c = src[i];
    const d = src[i + 1];

    if (c === "/" && d === "/") {
      while (i < n && src[i] !== "\n") i++;
      out += COMMENT_GAP;
    } else if (c === "/" && d === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? n : end + 2;
      out += COMMENT_GAP;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
      last = "value";
    } else if (c === "`") {
      out += c;
      i++;
      readTemplate();
    } else if (c === "/" && (last === "" || (last !== "value" && last !== ")" && last !== "]"))) {
      let j = i + 1;
      let inClass = false;
      while (j < n && src[j] !== "\n") {
        const r = src[j];
        if (r === "\\") { j += 2; continue; }
        if (r === "[") inClass = true;
        else if (r === "]") inClass = false;
        else if (r === "/" && !inClass) break;
        j++;
      }
      j++;
      while (j < n && /[a-z]/i.test(src[j])) j++;
      out += src.slice(i, j);
      i = j;
      last = "value";
    } else if (isWordChar(c)) {
      let j = i;
      while (j < n && isWordChar(src[j])) j++;
      const word = src.slice(i, j);
      out += word;
      i = j;
      last = REGEX_AFTER_WORDS.has(word) ? "keyword" : "value";
    } else if (/\s/.test(c)) {
      out += c;
      i++;
    } else if (c === "}" && templateStack.length && templateStack[templateStack.length - 1] === braceDepth) {
      templateStack.pop();
      out += c;
      i++;
      readTemplate();
    } else {
      if (c === "{") braceDepth++;
      else if (c === "}") braceDepth--;
      out += c;
      i++;
      last = c === ")" || c === "]" ? "value" : c;
    }
  }
  return tidyStripped(out);
}

// Removes the gaps the comments left: a line that held nothing but comments
// goes entirely, a comment between two tokens leaves one space, and runs of
// blank lines become one. Trailing whitespace goes too.
function tidyStripped(text) {
  const lines = [];
  for (let line of text.split("\n")) {
    if (line.includes(COMMENT_GAP)) {
      if (!line.split(COMMENT_GAP).join("").trim()) continue;
      line = line.replace(/(\S?)\u0000+(\S?)/g, (m, a, b) => (a && b ? `${a} ${b}` : a + b));
    }
    lines.push(line.replace(/[ \t]+$/, ""));
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "").replace(/\n*$/, "\n");
}

function toPosixPath(p) {
  return p.split(path.sep).join("/");
}

function isRelativeUrl(u) {
  return !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(u);
}

function shortHash(data) {
  return crypto.createHash("sha1").update(data).digest("hex").slice(0, 8);
}

// Fails on a syntax error in the stripped code, which would mean the scanner
// misread something. With html set, also on what would end or confuse an
// inline <script>.
function checkScript(code, label, { html = false } = {}) {
  if (html && /<\/script|<!--/i.test(code)) {
    throw new Error(`${label} contains "</script" or "<!--", which would break it as an inline script`);
  }
  try {
    execFileSync(process.execPath, ["--check", "-"], { input: code, stdio: ["pipe", "ignore", "pipe"] });
  } catch (e) {
    throw new Error(`${label} no longer parses once its comments are stripped:\n${String(e.stderr || e.message).trim()}`);
  }
}

// The dev loader's scripts, concatenated in its order into one file.
function buildAppBundle(attrs, pageDir) {
  const dir = (attrs.match(/\bdata-app-dir="([^"]*)"/) || [])[1] || toPosixPath(path.relative(pageDir, path.resolve(appDirPath)));
  const list = (attrs.match(/\bdata-app="([^"]*)"/) || [])[1] || "";
  const parts = [``];
  for (const entry of list.split(/\s+/).filter(Boolean)) {
    const [name, only] = entry.split(":");
    const rel = `${dir}/${name}.js`;
    const code = stripJsComments(fs.readFileSync(path.resolve(pageDir, rel), "utf8"));
    checkScript(code, rel);
    if (!only) {
      // A file that starts with a bracket, a template or an operator would
      // otherwise continue the statement the file before it ended on.
      const lead = /^[(\[`+\-*\/,.]/.test(code) ? ";" : "";
      parts.push(`// ---- ${rel} ----\n${lead}${code}`);
      continue;
    }
    if (only !== "mobile" && only !== "desktop") throw new Error(`data-app: unknown mode "${only}" for ${name}`);
    // Kept as a template literal so it stays readable; the escapes restore the
    // code exactly.
    const escaped = code.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
    parts.push(
      `// ---- ${rel} (${only} only) ----\n` +
      `if (${only === "mobile" ? "" : "!"}isMobile) {\n` +
      `    const s = document.createElement('script');\n` +
      `    s.text = \`${escaped}//# sourceURL=${rel}\n\`;\n` +
      `    document.body.appendChild(s);\n` +
      `}\n`
    );
  }
  const bundle = parts.join("\n");
  // The wrapped parts are only checked as a whole, to catch a bad join.
  checkScript(bundle, "the app bundle");
  return bundle;
}

// Returns { html, appJs }; appJs is null when the dev page has no app loader.
function buildIndexHtml() {
  const pageDir = path.dirname(path.resolve(devIndexPath));
  const outDirOfPage = path.dirname(path.resolve(indexPath));
  const dev = fs.readFileSync(devIndexPath, "utf8");
  let appJs = null;

  // Inlined code is held aside while the markup is tidied, and put back after,
  // so tidying the markup never touches it.
  const held = [];
  const hold = (text) => `\u0001${held.push(text) - 1}\u0001`;

  const markup = dev.replace(
    /<link\b[^>]*\brel="stylesheet"[^>]*>|<script\b([^>]*)>([\s\S]*?)<\/script>|<!--[\s\S]*?-->/gi,
    (m, scriptAttrs, scriptBody) => {
      if (m.startsWith("<!--")) return COMMENT_GAP;
      if (scriptAttrs === undefined) {
        // The stylesheet stays a file: only its url gets a content hash.
        const href = (m.match(/\bhref="([^"]+)"/) || [])[1];
        if (!href || !isRelativeUrl(href)) return m;
        const bare = href.split(/[?#]/)[0];
        const file = path.resolve(pageDir, bare);
        if (!fs.existsSync(file)) throw new Error(`${href} is linked from ${devIndexPath} but does not exist`);
        return m.replace(href, () => `${bare}?v=${shortHash(fs.readFileSync(file))}`);
      }
      if (/\bdata-app=/.test(scriptAttrs)) {
        appJs = buildAppBundle(scriptAttrs, pageDir);
        const src = toPosixPath(path.relative(outDirOfPage, path.resolve(appBundlePath)));
        // defer: the page paints before the bundle has downloaded and run (the controls, the welcome card), as
        // the dev loader's inserted scripts let it. It still runs after the inline scripts before it, in order.
        return hold(`<script defer src="${src}?v=${shortHash(appJs)}"></script>`);
      }
      if (/\bsrc=/.test(scriptAttrs)) return m;
      const code = stripJsComments(scriptBody);
      checkScript(code, `inline script in ${devIndexPath}`, { html: true });
      return hold(`<script${scriptAttrs}>\n${code}</script>`);
    }
  );

  const html = tidyStripped(markup)
    .replace(/^(<!DOCTYPE html>\n)?/i, (m) => `${m}<!-- Built from index_dev.html by prepare.js. The commented source: ${sourceRepoUrl} -->\n`)
    .replace(/\u0001(\d+)\u0001/g, (m, k) => held[Number(k)]);
  return { html, appJs };
}

async function writeIndexHtml() {
  try {
    const { html, appJs } = buildIndexHtml();
    // The bundle first, so index.html never points at a file that is not there.
    if (appJs !== null && (await writeTextIfChanged(appBundlePath, appJs))) {
      log("app", `${appBundlePath} (${Math.round(Buffer.byteLength(appJs) / 1024)} KB)`);
    }
    if (await writeTextIfChanged(indexPath, html)) {
      log("index", `${indexPath} (${Math.round(Buffer.byteLength(html) / 1024)} KB)`);
    }
  } catch (e) {
    // The previous files stay in place, so a broken build never ships.
    log("INDEX FAILED", e.message);
  }
}


// -------------------- Upload --------------------
//
// Uploads go through Transmit's AppleScript interface: one script per batch,
// which opens a window, connects to the favorite, uploads each file into the
// matching remote directory and closes the window again.
//
// Order matters to whoever reads the site mid-upload: images first, items.json
// next, then index.html, feed.xml last, so neither the interface nor a feed
// reader is pointed at an image that has not arrived yet, and new code finds
// the data it expects.
//
// What goes up is decided by comparison, not by what a run wrote: the ledger
// (.uploaded.json) holds each site file's checksum as of its last successful
// upload, and every site file whose content differs from it is sent. So a file
// built while prepare.js ran without --upload still goes up with the next run
// that has it, and a failed upload is simply tried again. The first run
// without a ledger sends everything; deleting the ledger forces that again,
// say after the server was wiped. Editing the server by hand is invisible to
// it, though: the ledger records what was sent, not what is there.
//
// Removed files are not removed remotely. A purged image left on the server is
// referenced by nothing and costs only disk space.
//
// At startup, whatever is pending goes up straight away. After that, changes
// are not sent right away: the upload waits until nothing has changed for
// uploadDelaySeconds (60 by default, UPLOAD_DELAY_SECONDS), and each further
// change starts the wait again. A burst of edits to the BibTeX file thus goes
// up as one batch once it has settled.

let uploadQueue = new Set();
let uploading = false;
let uploadTimer = null;

const uploadDelaySeconds = (() => {
    const n = Number(process.env.UPLOAD_DELAY_SECONDS);
    return Number.isFinite(n) && n >= 0 ? n : 60;
})();

// Starts the wait, or starts it again if it is already running.
function scheduleUploads() {
    if (!uploadEnabled || !uploadQueue.size) return;
    if (uploadTimer) {
        clearTimeout(uploadTimer);
    } else {
        console.log(`${"upload".padEnd(8)} in ${uploadDelaySeconds} s unless more changes follow`);
    }
    uploadTimer = setTimeout(() => {
        uploadTimer = null;
        flushUploads().catch((e) => console.error("upload:", e));
    }, uploadDelaySeconds * 1000);
}

function appleScriptString(s) {
    return `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

// null for a file outside the web root, which has no remote counterpart.
function remoteDirFor(localPath) {
    const rel = path.relative(uploadWebRoot, localPath);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
    const dir = path.posix.dirname(rel.split(path.sep).join("/"));
    return dir === "." ? uploadRemoteRoot : `${uploadRemoteRoot}/${dir}`;
}

// Every file the site is served from. Dotfiles stay out (.DS_Store, the image
// cache), and so does everything only development or the build needs.
function siteFiles() {
    const files = [itemsPath, smallBundlePath, indexPath, appBundlePath, stylePath, feedPath, "info.md", "favicon.ico", "favicon.png", "favicon.svg"]
        .map((p) => path.resolve(p));
    // From src itself only the font, which the stylesheet loads, and its licence, which has to travel with it.
    const only = { [outDir]: /\.webp$/i, src: /\.(woff2|pdf)$/i };
    for (const dir of [outDir, "src", "src/img"]) {
        try {
            for (const f of fs.readdirSync(dir)) {
                if (f.startsWith(".")) continue;
                if (only[dir] && !only[dir].test(f)) continue;
                files.push(path.resolve(dir, f));
            }
        } catch { /* not there (yet) */ }
    }
    return files.filter((f) => fs.existsSync(f) && fs.statSync(f).isFile());
}

function fileChecksum(p) {
    return crypto.createHash("sha1").update(fs.readFileSync(p)).digest("hex");
}

function ledgerKey(p) {
    return path.relative(uploadWebRoot, p).split(path.sep).join("/");
}

// An unreadable ledger counts as empty: the worst that does is send everything
// once more.
function readUploadLedger() {
    try {
        return JSON.parse(fs.readFileSync(uploadLedgerPath, "utf8")) || {};
    } catch (e) {
        if (e.code !== "ENOENT") console.log(`${"upload".padEnd(8)} ledger unreadable (${e.message}), starting over`);
        return {};
    }
}

function writeUploadLedger(ledger) {
    const sorted = Object.fromEntries(Object.keys(ledger).sort().map((k) => [k, ledger[k]]));
    fs.writeFileSync(uploadLedgerPath, JSON.stringify(sorted, null, 1) + "\n", "utf8");
}

// The code as it stood at startup: index.html, the bundle and the stylesheet, by checksum. The stylesheet is served
// straight from where it is edited, so without this any later run (a BibTeX change, the daily post) would send it
// halfway through an edit, under the version index.html already names. A code file that has changed since waits for
// the next start.
const codeAtStart = new Map();

function noteCodeAtStart() {
    for (const p of [indexPath, appBundlePath, stylePath]) {
        const f = path.resolve(p);
        if (fs.existsSync(f)) codeAtStart.set(f, fileChecksum(f));
    }
}

function editedSinceStart(f) {
    return codeAtStart.has(f) && codeAtStart.get(f) !== fileChecksum(f);
}

// Queues every site file the ledger does not have in its current form.
function queuePendingUploads() {
    const ledger = readUploadLedger();
    for (const f of siteFiles()) {
        if (ledger[ledgerKey(f)] !== fileChecksum(f) && !editedSinceStart(f)) uploadQueue.add(f);
    }
}

function uploadRank(p) {
    if (p === path.resolve(feedPath)) return 3;
    if (p === path.resolve(indexPath)) return 2;
    if (p === path.resolve(itemsPath)) return 1;
    return 0;
}

function runOsascript(script) {
    return new Promise((resolve, reject) => {
        const child = spawn("osascript", ["-"]);
        let stderr = "";
        child.stderr.on("data", (d) => { stderr += d; });
        child.on("error", reject);
        child.on("close", (code) => {
            if (code === 0) resolve();
            else reject(new Error(stderr.trim() || `osascript exited with ${code}`));
        });
        child.stdin.end(script);
    });
}

// "with resume mode overwrite" replaces the remote file without asking. Without
// it Transmit stops at the first conflict and waits for a click.
async function uploadWithTransmit(files) {
    const lines = files.map((f) =>
        `                upload item at path ${appleScriptString(f)} ` +
        `to ${appleScriptString(remoteDirFor(f))} with resume mode overwrite`
    );
    // AppleScript gives up on a command after 2 minutes by default, which a
    // big batch (the first upload without a ledger sends everything) exceeds.
    const script = [
        "with timeout of 3600 seconds",
        'tell application "Transmit"',
        `    set fav to item 1 of (favorites whose name is ${appleScriptString(uploadFavorite)})`,
        "    set doc to make new document at end",
        "    tell current tab of doc",
        "        connect to fav",
        "        tell remote browser",
        ...lines,
        "        end tell",
        "    end tell",
        "    try",
        "        close doc",
        "    end try",
        "end tell",
        "end timeout",
    ].join("\n");
    await runOsascript(script);
}

// Drains the queue, one Transmit batch at a time. Files changed while a batch is
// in flight land in the queue and go in the next one. A failed batch stays
// queued and goes again with the next scheduled upload.
async function flushUploads() {
    if (!uploadEnabled || uploading) return;
    uploading = true;
    try {
        while (uploadQueue.size) {
            const batch = [...uploadQueue];
            uploadQueue = new Set();
            const files = batch
                .filter((f) => fs.existsSync(f))
                // Again here: it may have been edited while it waited, or since an upload of it failed.
                .filter((f) => !editedSinceStart(f))
                .filter((f) => {
                    if (remoteDirFor(f)) return true;
                    console.log(`${"upload".padEnd(8)} skipped ${f} (outside ${uploadWebRoot})`);
                    return false;
                })
                .sort((a, b) => uploadRank(a) - uploadRank(b));
            if (!files.length) continue;
            // Taken before the upload: a file that changes while it is on its
            // way then differs from its entry and goes again next time.
            const sums = new Map(files.map((f) => [f, fileChecksum(f)]));
            // Transmit takes a while for a big batch and says nothing until it
            // is done, so the start is announced too.
            console.log(`${"upload".padEnd(8)} sending ${files.length} file${files.length === 1 ? "" : "s"} …`);
            try {
                await uploadWithTransmit(files);
                const ledger = readUploadLedger();
                for (const [f, sum] of sums) ledger[ledgerKey(f)] = sum;
                writeUploadLedger(ledger);
                const names = files.slice(0, 3).map((f) => path.basename(f)).join(", ");
                const rest = files.length > 3 ? ", …" : "";
                console.log(`${"uploaded".padEnd(8)} ${files.length} (${names}${rest})`);
            } catch (e) {
                console.error(`${"upload".padEnd(8)} FAILED ${e.message}`);
                for (const f of files) uploadQueue.add(f);
                break;
            }
        }
    } finally {
        uploading = false;
    }
}

// -------------------- Mastodon --------------------
//
// One post a day to the atlas's Mastodon bot, at 12:00 Berlin time by default
// (see the schedule below for when that is not possible). Each post presents
// the newest item that has not been posted yet. The bot therefore starts with
// the most recent addition and works its way back into the archive, and an
// item added in the meantime is newer than everything left in the backlog, so
// it goes next.
//
// Which items have been posted is recorded in mastodon-posted.json. That file
// is a ledger rather than a cache: deleting it makes the bot start over from
// the newest item. Remove a single entry to have that item posted again, or
// add entries by hand to have items skipped.
//
// Each item's post is also copied into items.json, as mastodon: { id, at, url },
// so the atlas can refer back to it. The ledger stays the record: items.json is
// rebuilt from BibTeX on every run, and an item that leaves the collection and
// comes back would otherwise lose its post and be posted again.
//
// The feed follows the bot for new items: one that arrived since
// FEED_MASTODON_SINCE goes into the feed with its post, not before. The bot's
// walk back through the archive adds nothing to it (see feedDateIso).
//
// Items are chosen from the items.json the public site serves, not the local
// one, so a post never links to an item that has not been uploaded yet. The
// image is read from the local images directory, falling back to the site.
//
// The schedule runs inside the watch process and checks the clock once a
// minute, which also copes with the machine sleeping, where one long timer
// would fire late or not at all.
//
// Off by default:
//   --mastodon / MASTODON=1   post once a day, from 12:00 on
//   --mastodon-now            post the next item right away, at startup
//   --mastodon-preview        print what the next post would be, post nothing
//   --mastodon-test           post the next item as a test: private (followers
//                             only, MASTODON_TEST_VISIBILITY) and not recorded,
//                             so the item is still next for the real post
//
// The access token comes from MASTODON_TOKEN or, failing that, the macOS
// keychain (service MASTODON_KEYCHAIN_SERVICE), so like the upload credentials
// it does not have to sit in this script or a shell profile. The token needs
// the scopes write:media and write:statuses, nothing else.

const mastodonEnabled =
    (process.env.MASTODON && process.env.MASTODON !== "0") ||
    process.argv.includes("--mastodon");
const mastodonNow = process.argv.includes("--mastodon-now");
const mastodonPreview = process.argv.includes("--mastodon-preview");
const mastodonTest = process.argv.includes("--mastodon-test");

const mastodonInstance = String(process.env.MASTODON_INSTANCE || "https://datavis.social").replace(/\/+$/, "");
const mastodonKeychainService = process.env.MASTODON_KEYCHAIN_SERVICE || "data-in-dialogue-mastodon";
const mastodonLedgerPath = path.resolve(process.env.MASTODON_LEDGER || "./mastodon-posted.json");
const mastodonTimeZone = process.env.MASTODON_TZ || "Europe/Berlin";
// The daily posting time, and how long a failed attempt waits before the next.
const mastodonTime = parseClock(process.env.MASTODON_TIME || "12:00");
const mastodonRetryMinutes = Math.max(1, Number(process.env.MASTODON_RETRY_MINUTES || 10));
const mastodonVisibility = process.env.MASTODON_VISIBILITY || "public";
// "private" on Mastodon means followers only; "direct" with nobody mentioned
// is visible to the bot account alone.
const mastodonTestVisibility = process.env.MASTODON_TEST_VISIBILITY || "private";
const mastodonMaxChars = Number(process.env.MASTODON_MAX_CHARS || 500);
// Added to every post, after the item's own hashtags.
const mastodonFixedHashtags = ["#datavis"];
// What the public site serves: itemsPath mapped onto SITE_BASE, as for the feed.
const liveItemsUrl = new URL(normalizePublicPath(itemsPath) || "items.json", siteBaseUrl).href;

function mastodonLog(msg) {
    console.log(`${"mastodon".padEnd(8)} ${msg}`);
}

// "12:00" as minutes after midnight. Anything unreadable falls back to noon.
function parseClock(raw) {
    const m = String(raw).match(/^\s*(\d{1,2}):(\d{2})\s*$/);
    if (m) {
        const minutes = Number(m[1]) * 60 + Number(m[2]);
        if (minutes < 24 * 60) return minutes;
    }
    return 12 * 60;
}

function minutesToClock(minutes) {
    const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
    const mm = String(minutes % 60).padStart(2, "0");
    return `${hh}:${mm}`;
}

// The calendar day and the minute of the day in mastodonTimeZone, daylight
// saving time included.
function zonedClock(ms) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: mastodonTimeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).formatToParts(new Date(ms));
    const get = (type) => (parts.find((p) => p.type === type) || {}).value || "0";
    return {
        day: `${get("year")}-${get("month")}-${get("day")}`,
        minutes: Number(get("hour")) * 60 + Number(get("minute")),
    };
}

// The calendar day before day ("YYYY-MM-DD"), by the calendar rather than by
// subtracting 24 hours, which a daylight-saving change would throw off.
function previousDay(day) {
    const [y, m, d] = String(day).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

// -------------------- Mastodon: ledger --------------------
//
//   lastDay   the last day (in mastodonTimeZone) that has had its post, so
//             the bot posts once a day however often the script restarts
//   lastAt    when the bot last posted, or last found nothing left to post
//   posted    item id -> { id, at, title, url } for every item posted so far,
//             where id is the status id on the instance
//
// A missing file is a bot that has not posted yet. An unreadable one stops the
// bot instead of being read as empty, which would start it over from the top.

function readMastodonLedger() {
    let text;
    try {
        text = fs.readFileSync(mastodonLedgerPath, "utf8");
    } catch (e) {
        if (e.code === "ENOENT") return { lastDay: "", lastAt: "", posted: {} };
        throw e;
    }
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch (e) {
        throw new Error(`${mastodonLedgerPath} is not valid JSON (${e.message})`);
    }
    return {
        lastDay: typeof parsed.lastDay === "string" ? parsed.lastDay : "",
        lastAt: typeof parsed.lastAt === "string" ? parsed.lastAt : "",
        posted: parsed.posted && typeof parsed.posted === "object" ? parsed.posted : {},
    };
}

// Written to a temporary file and renamed into place, so an interrupted write
// cannot leave half a ledger behind.
function writeMastodonLedger(ledger) {
    const tmp = `${mastodonLedgerPath}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(ledger, null, 4)}\n`, "utf8");
    fs.renameSync(tmp, mastodonLedgerPath);
}

// -------------------- Mastodon: the status text --------------------
//
//     Title
//     by Authors (five or more: the first three, et al.)
//     Source, Year
//
//     💬 https://infovis.fh-potsdam.de/atlas/#i:<id>
//     🔗 <the item's own url, when it has one>
//
//     #tag #tag #tag #datavis
//
// plus the item's image, when it has one. Two links cost little: Mastodon
// counts each as 23 characters, whatever its length. Everything is written out in full as
// long as the post fits. When it does not, source, authors and title are
// shortened to 100 characters, in that order and only as far as needed. If it
// still does not fit, the item's hashtags are dropped from the end (#datavis
// stays), and only after the last one has gone are the three shortened
// further, in steps of 10 down to 20.
// At 500 characters that last step never happens: three times 100 plus the
// link leaves room to spare, so it is there for a lower MASTODON_MAX_CHARS.

// Mastodon counts every link as 23 characters, whatever its length.
function mastodonLength(text) {
    return [...String(text).replace(/https?:\/\/\S+/g, "x".repeat(23))].length;
}

function clipText(text, max) {
    const chars = [...String(text || "").trim()];
    if (chars.length <= max) return chars.join("");
    return `${chars.slice(0, max - 1).join("").trimEnd()}\u2026`;
}

// Five authors or more become the first three and "et al.". buildByline's
// "(editor)" or "(editors)" suffix stays attached.
function shortenByline(authors) {
    const s = String(authors || "").trim();
    const role = s.match(/\s\(editors?\)$/);
    const names = (role ? s.slice(0, role.index) : s).split(", ").filter(Boolean);
    const shown = names.length > 4 ? `${names.slice(0, 3).join(", ")} et al.` : names.join(", ");
    return role ? `${shown}${role[0]}` : shown;
}

// Hashtags take letters, digits and underscores, and not digits alone. They
// are written in lower case, as the tags appear in the interface, and a hyphen
// is dropped: data-journalism -> #datajournalism.
function mastodonHashtag(tag) {
    const word = String(tag || "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_]/gu, "");
    return word && !/^[\d_]+$/.test(word) ? `#${word}` : "";
}

function composeMastodonStatus(item) {
    const year = item.date ? String(item.date).slice(0, 4) : "";
    const full = {
        title: String(item.title || item.id).trim(),
        authors: shortenByline(item.authors),
        source: String(item.source || "").trim(),
    };
    // #datavis goes on every post and is never dropped. Hashtags are matched
    // without regard to case, so an item tagged datavis does not repeat it.
    const fixed = mastodonFixedHashtags;
    const fixedLower = new Set(fixed.map((t) => t.toLowerCase()));
    const seen = new Set();
    const hashtags = (item.tags || [])
        .map(mastodonHashtag)
        .filter((t) => {
            const k = t.toLowerCase();
            if (!t || fixedLower.has(k) || seen.has(k)) return false;
            seen.add(k);
            return true;
        });

    // The atlas entry first, then the item's own link, each behind an emoji
    // label so the two are told apart.
    const sourceUrl = /^https?:\/\//i.test(String(item.url || "").trim()) ? String(item.url).trim() : "";
    const links = [
        `\u{1F4AC} ${itemInterfaceLink(item.id)}`,
        sourceUrl ? `\u{1F517} ${sourceUrl}` : "",
    ].filter(Boolean).join("\n");

    const build = (f, tags) => [
        [
            f.title,
            f.authors ? `by ${f.authors}` : "",
            [f.source, year].filter(Boolean).join(", "),
        ].filter(Boolean).join("\n"),
        links,
        [...tags, ...fixed].join(" "),
    ].filter(Boolean).join("\n\n");
    const fits = (f, tags) => mastodonLength(build(f, tags)) <= mastodonMaxChars;

    const fields = { ...full };
    const shorten = (cap, tags) => {
        for (const key of ["source", "authors", "title"]) {
            if (fits(fields, tags)) return;
            fields[key] = clipText(full[key], cap);
        }
    };

    shorten(100, hashtags);
    const tags = hashtags.slice();
    while (tags.length && !fits(fields, tags)) tags.pop();
    for (let cap = 90; cap >= 20 && !fits(fields, tags); cap -= 10) shorten(cap, tags);

    return build(fields, tags);
}

function mastodonAltText(item) {
    return clipText(`Teaser image for ${item.title || item.id}`, 1500);
}

// -------------------- Mastodon: items.json --------------------

// Sets item.mastodon from the ledger on every item that has been posted, and
// removes it from the rest, so the field always matches the ledger. image is
// moved back to the end, where attachSmallImages puts it, so that a full build
// and recordMastodonPostInItems write the same bytes. If the ledger cannot be
// read, the values the previous items.json carried are kept.
function applyMastodonPosts(items, previous = []) {
    let posted;
    try {
        posted = readMastodonLedger().posted;
    } catch (e) {
        log("mastodon", `ledger unreadable, kept the previous post records (${e.message})`);
        posted = Object.create(null);
        for (const it of previous) if (it && it.mastodon) posted[it.id] = it.mastodon;
    }
    for (const item of items) {
        const image = item.image;
        delete item.image;
        delete item.mastodon;
        const p = posted[item.id];
        if (p && (p.id || p.url)) {
            const post = {};
            if (p.id) post.id = String(p.id);
            if (p.at) post.at = String(p.at);
            if (p.url) post.url = String(p.url);
            item.mastodon = post;
            // No longer a booking, and mastodon.at has the day.
            delete item.postdate;
        }
        if (image) item.image = image;
    }
}

// Right after a post, so the record does not wait for the next rebuild: the
// local items.json is updated in place and, with --upload, sent straight away.
// The feed with it, since a post about an item that arrived since
// feedFollowsMastodonSince is that item's entry in the feed (see feedDateIso).
async function recordMastodonPostInItems() {
    const items = readItemsJson();
    if (!items) return;
    applyMastodonPosts(items);
    const itemsChanged = await writeTextIfChanged(itemsPath, serializeItems(items));
    if (itemsChanged) mastodonLog(`post recorded in ${itemsPath}`);
    const feedChanged = writeRss(items);
    if (feedChanged) mastodonLog(`post added to ${feedPathRaw}`);
    if (uploadEnabled && (itemsChanged || feedChanged)) {
        if (itemsChanged) uploadQueue.add(path.resolve(itemsPath));
        if (feedChanged) uploadQueue.add(feedPath);
        scheduleUploads();
    }
}

// -------------------- Mastodon: BibDesk --------------------
//
// Once an entry has been posted, its Postdate in the .bib is set to the day it
// went out, so BibDesk shows what has been posted (a day past) next to what is
// booked (a day to come). The ledger stays the record: nothing reads these days
// back, and a day that could not be written changes nothing about the posting.
//
// BibDesk makes the change, asked through AppleScript, rather than this script
// editing the file. With autosave on, BibDesk holds the whole library in memory
// and writes all of it on every save, so an edit made behind its back would be
// lost or collide with unsaved work. It saves the change in its own time.
//
// BibDesk is never launched for this. While it is closed, or the library is not
// open in it, nothing is written, and the missing days are found again by
// comparing the ledger with the .bib: at startup, after each post and whenever
// the .bib is saved, which is when BibDesk is sure to be running.
//
// The process that runs this needs permission to control BibDesk (System
// Settings > Privacy & Security > Automation); macOS asks the first time.
//
//   --postdates               write the missing days once and exit, no build
//   POSTDATE_WRITEBACK=0      leave the .bib's Postdates alone

const postdatesOnly = process.argv.includes("--postdates");
const postdateWritebackEnabled = process.env.POSTDATE_WRITEBACK !== "0";

/* Posted entries whose Postdate does not say the day they went out, as { key, old, day }. Two cases: no Postdate
   at all, and one earlier than the post, a booking that went out late. A later one was typed in after the post,
   say to book a second one before taking the entry out of the ledger, so it is left alone, as is anything that
   is not a date. */
function missingPostdates(ledger, entries) {
    const out = [];
    for (const [key, p] of Object.entries(ledger.posted)) {
        // Entries added to the ledger by hand, to be skipped, were never posted.
        if (!p || !(p.id || p.url)) continue;
        const ms = isoLikeToMs(p.at || "");
        const entry = Object.prototype.hasOwnProperty.call(entries, key) ? entries[key] : null;
        if (!entry || !Number.isFinite(ms)) continue;
        const day = zonedClock(ms).day;
        const old = String(entry.postdate || "").trim();
        if (old && !(parsePostDate(old) && old < day)) continue;
        out.push({ key, old, day });
    }
    return out;
}

/* Arguments: the library's path, then key, old value and day for each entry. The old value is what the file on
   disk says; if BibDesk holds something else, that is an edit not saved yet, and it stands. Prints "closed" or
   "not open", or one line per entry: "set", "kept" or "unknown", a tab, and the key. */
const postdateScript = `
on run argv
    if application id "edu.ucsd.cs.mmccrack.bibdesk" is not running then return "closed"
    set wantedPath to item 1 of argv
    set out to {}
    with timeout of 120 seconds
        tell application id "edu.ucsd.cs.mmccrack.bibdesk"
            set lib to missing value
            repeat with d in documents
                try
                    if (POSIX path of ((file of d) as text)) is wantedPath then set lib to contents of d
                end try
            end repeat
            if lib is missing value then return "not open"
            repeat with i from 2 to (count of argv) by 3
                set k to item i of argv
                set outcome to "unknown"
                repeat with p in (get every publication of lib whose cite key is k)
                    considering case
                        set sameKey to ((cite key of p) is k)
                    end considering
                    if sameKey then
                        if (value of field "Postdate" of p) is (item (i + 1) of argv) then
                            set value of field "Postdate" of p to (item (i + 2) of argv)
                            set outcome to "set"
                        else
                            set outcome to "kept"
                        end if
                        exit repeat
                    end if
                end repeat
                set end of out to outcome & tab & k
            end repeat
        end tell
    end timeout
    set AppleScript's text item delimiters to linefeed
    return out as text
end run
`;

function runPostdateScript(args) {
    return new Promise((resolve, reject) => {
        // Longer than the script's own timeout, which also covers the wait for
        // an answer when macOS asks for permission.
        const child = execFile("osascript", ["-", ...args], { encoding: "utf8", timeout: 150 * 1000 },
            (err, stdout, stderr) => {
                if (!err) return resolve(stdout.trim());
                const why = String(stderr || "").trim() || err.message;
                reject(new Error(/-1743/.test(why)
                    ? "macOS does not allow it, see System Settings > Privacy & Security > Automation"
                    : why));
            });
        child.stdin.on("error", () => {});   // osascript gone before it read the script: the callback reports it
        child.stdin.end(postdateScript);
    });
}

let postdatesBusy = false;
let postdatesAgain = false;
let postdatesLastNote = "";

// Never throws, and says the same thing only once in a row: with BibDesk closed
// or not permitted, every rebuild would repeat it.
async function syncPostdates() {
    if (!postdateWritebackEnabled) return;
    if (postdatesBusy) {
        postdatesAgain = true;
        return;
    }
    postdatesBusy = true;
    let note = "";
    try {
        if (!fs.existsSync(bibtexPath)) return;
        const ledger = readMastodonLedger();
        const missing = missingPostdates(ledger, extractBibtexEntries(fs.readFileSync(bibtexPath, "utf8")));
        if (!missing.length) {
            if (postdatesOnly) note = "every post has its Postdate";
            return;
        }
        const count = `${missing.length} Postdate${missing.length === 1 ? "" : "s"}`;
        const answer = await runPostdateScript([
            fs.realpathSync(bibtexPath),
            ...missing.flatMap((m) => [m.key, m.old, m.day]),
        ]);
        if (answer === "closed") {
            note = `${count} to write once BibDesk is running`;
        } else if (answer === "not open") {
            note = `${count} to write once ${path.basename(bibtexPath)} is open in BibDesk`;
        } else {
            const dayByKey = new Map(missing.map((m) => [m.key, m.day]));
            const set = answer.split(/\r\n|\r|\n/).map((l) => l.split("\t")).filter(([o]) => o === "set").map(([, k]) => k);
            // Nothing set: the days are in BibDesk already and waiting for its next save.
            if (set.length === 1) note = `Postdate of ${set[0]} set to ${dayByKey.get(set[0])} in BibDesk`;
            else if (set.length) note = `${set.length} Postdates set in BibDesk`;
            else if (postdatesOnly) note = "nothing to set, BibDesk has newer values it has not saved yet";
        }
    } catch (e) {
        note = `Postdates not written to BibDesk: ${e.message}`;
    } finally {
        if (note && note !== postdatesLastNote) mastodonLog(note);
        postdatesLastNote = note;
        postdatesBusy = false;
        if (postdatesAgain) {
            postdatesAgain = false;
            syncPostdates();
        }
    }
}

// -------------------- Mastodon: API --------------------

function mastodonToken() {
    const fromEnv = String(process.env.MASTODON_TOKEN || "").trim();
    if (fromEnv) return fromEnv;
    try {
        return execFileSync(
            "security",
            ["find-generic-password", "-s", mastodonKeychainService, "-w"],
            { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
        ).trim();
    } catch {
        return "";
    }
}

// One authenticated request. Throws with the server's own error message on
// anything other than a 2xx.
async function mastodonApi(method, pathname, token, { body, headers = {} } = {}) {
    const res = await fetch(`${mastodonInstance}${pathname}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...headers },
        body,
    });
    const text = await res.text();
    let json = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch { /* an HTML error page, say */ }
    if (!res.ok) {
        const reason = (json && json.error) || text.slice(0, 200) || res.statusText;
        throw new Error(`${method} ${pathname} answered ${res.status}: ${reason}`);
    }
    return { status: res.status, json };
}

// POST /api/v2/media answers 200 with a processed attachment, or 202 while the
// server is still processing it. In that case its url is null, and a status
// attaching it would be refused, so the attachment is polled until it has one:
// GET /api/v1/media/:id answers 206 while processing and 200 when done.
async function uploadMastodonMedia(token, buf, filename, description) {
    const form = new FormData();
    form.append("file", new Blob([buf], { type: "image/webp" }), filename);
    form.append("description", description);
    let { json: media } = await mastodonApi("POST", "/api/v2/media", token, { body: form });
    for (let tries = 0; media && !media.url && tries < 30; tries++) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const res = await mastodonApi("GET", `/api/v1/media/${media.id}`, token);
        if (res.status === 200) media = res.json;
    }
    if (!media || !media.url) throw new Error("the image did not finish processing");
    return media;
}

/* A Postdate is written in the .bib, so the working copy is what it means — and it is read by this script alone,
   which is the only thing that ever acts on it. What has to be PUBLISHED is the entry: the status is composed from
   the live record and the image is fetched beside it, so an entry the site does not have cannot go out whatever
   its date says. Two questions, and they were being answered by one file: the schedule was taken wholesale from
   the site, so a date typed today was read, written to the local items.json, and then not in the schedule until an
   upload happened to carry it across. For an entry the site already has, that upload adds nothing the posting
   needs. So the live records are kept for everything they are used for and only the day is taken from here.
   An entry the working copy does not mention keeps whatever the site says; one the working copy mentions without a
   date loses the site's, since removing a Postdate is also a decision. */
function applyLocalPostdates(live) {
    let raw;
    try {
        raw = JSON.parse(fs.readFileSync(itemsPath, "utf8"));
    } catch {
        return live;   // nothing local to go on: the site's own dates stand
    }
    const local = Array.isArray(raw) ? raw : (raw && raw.items);
    if (!Array.isArray(local)) return live;
    const dayById = new Map();
    for (const it of local) if (it && it.id) dayById.set(it.id, parsePostDate(it.postdate));
    return live.map((it) => {
        if (!dayById.has(it.id)) return it;
        const day = dayById.get(it.id);
        if (day === parsePostDate(it.postdate)) return it;
        const merged = { ...it };
        if (day) merged.postdate = day;
        else delete merged.postdate;
        return merged;
    });
}

async function fetchLiveItems() {
    // The query only defeats a cache between here and the server.
    const res = await fetch(`${liveItemsUrl}?t=${Date.now()}`);
    if (!res.ok) throw new Error(`${liveItemsUrl} answered ${res.status}`);
    const parsed = await res.json();
    const arr = Array.isArray(parsed) ? parsed : (parsed && parsed.items);
    if (!Array.isArray(arr)) throw new Error(`${liveItemsUrl} holds no list of items`);
    return applyLocalPostdates(arr.filter((it) => it && typeof it === "object" && it.id));
}

async function itemImageBuffer(id) {
    try {
        return await fs.promises.readFile(imageOutPath(id));
    } catch {
        const res = await fetch(itemImageUrl(id));
        return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    }
}

// Posts link to SITE_BASE, so a local one would send followers to localhost.
function siteIsLocal() {
    try {
        const host = new URL(siteBaseUrl).hostname;
        return ["localhost", "127.0.0.1", "[::1]"].includes(host) || host.endsWith(".local");
    } catch {
        return true;
    }
}

/* ── The posting order ───────────────────────────────────────────────────────────
   By default the bot works newest-first through whatever has not been posted. A `Postdate` in the .bib takes an
   entry out of that queue and gives it a day of its own: on that day it goes out INSTEAD of whatever was next,
   and before then it is held back rather than reached in the ordinary order, or scheduling it would mean nothing.
   Three states, by the day in mastodonTimeZone:
     ahead    postdate is still to come — reserved, and skipped by the newest-first fallback
     due      postdate is today, or up to mastodonPostdateGrace days back — posted at the next slot
     stale    postdate is further back than that — ignored, and the entry takes its ordinary turn
   The grace exists because the bot posts once a day at a fixed time: a machine asleep over a weekend would
   otherwise walk straight past the day an entry was meant for. Widen it to recover a longer gap.
   Already posted is always the end of it: the ledger wins, and a postdate on a posted entry books
   nothing. It is then the day the entry went out, written back by syncPostdates. */
const mastodonPostdateGrace = Math.max(0, Number(process.env.MASTODON_POSTDATE_GRACE_DAYS || 2));

/** The day `n` days before `day` ("YYYY-MM-DD"), by the calendar. */
function daysBefore(day, n) {
    const [y, m, d] = String(day).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

function postDateOf(it) {
    return parsePostDate(it && it.postdate);
}

/** Everything with a postdate still to come, soonest first, as [day, [item, ...]] — the schedule, for the log. */
function mastodonSchedule(items, ledger, today) {
    const byDay = new Map();
    for (const it of items || []) {
        if (!it || ledger.posted[it.id]) continue;
        const d = postDateOf(it);
        if (!d || d <= today) continue;
        if (!byDay.has(d)) byDay.set(d, []);
        byDay.get(d).push(it);
    }
    return [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** What goes out at this slot: every entry whose postdate has come, or — when none has — the single newest entry
 *  that is neither posted nor reserved for a later day. Returns a list, because a day can carry several. */
function mastodonDueItems(items, ledger, today) {
    const unposted = itemsByAdded(items).filter((it) => it && !ledger.posted[it.id]);
    const floor = daysBefore(today, mastodonPostdateGrace);
    const due = unposted.filter((it) => {
        const d = postDateOf(it);
        return d && d <= today && d >= floor;
    });
    // Oldest postdate first, so a day that caught up on two posts them in the order they were meant to go out.
    if (due.length) return due.sort((a, b) => (postDateOf(a) < postDateOf(b) ? -1 : 1));
    const next = unposted.find((it) => {
        const d = postDateOf(it);
        return !d || d <= today;   // a date still ahead holds the entry back; one long past is ignored
    });
    return next ? [next] : [];
}

/* ── The calendar ──────────────────────────────────────────────────────────────────
   Which entry goes out on which day, projected forward by running the same rules the scheduler will: a booking
   takes its own day, every other day is filled by the newest entry still unposted. One line each, so a booking
   and the queue working through itself are told apart at a glance.
   Every booking is listed, however far out. The unscheduled days between them are not: they carry nothing but the
   newest-first order doing what it always does, so a few are enough to show where the queue stands and the rest
   are elided. Listing five weeks of them to reach one booking is a long way of saying "as before". */
const mastodonFillerRows = Math.max(0, Number(process.env.MASTODON_FILLER_ROWS || 3));

/** The day after `day` ("YYYY-MM-DD"), by the calendar. */
function nextDay(day) {
    return daysBefore(day, -1);
}

/** The day the next post falls on: today if one is due or still to come today, otherwise tomorrow. */
function nextPostDay(ledger, now = Date.now()) {
    const { day, minutes } = zonedClock(now);
    if (mastodonDue(now, ledger)) return day;
    return minutes < mastodonTime ? day : nextDay(day);
}

/** [{ day, id, scheduled }], one per post, in the order they will go out. */
function mastodonCalendar(items, ledger, today, firstDay) {
    const left = itemsByAdded(items).filter((it) => it && !ledger.posted[it.id]);
    const floor = daysBefore(today, mastodonPostdateGrace);
    // How far to run: past the last booking, or far enough to fill the window, whichever is later.
    let lastBooking = firstDay;
    for (const it of left) {
        const d = postDateOf(it);
        if (d && d >= firstDay && d > lastBooking) lastBooking = d;
    }
    const taken = new Set();
    const rows = [];
    let day = firstDay;
    // Bounded: a run of days that places nothing still advances, and the collection is finite.
    for (let guard = 0; guard < 4000; guard++) {
        const avail = left.filter((it) => !taken.has(it.id));
        if (!avail.length) break;
        const due = avail.filter((it) => {
            const d = postDateOf(it);
            if (!d) return false;
            // The grace window is the first day's alone: it is there to catch up a booking already missed.
            return (day === firstDay) ? (d <= day && d >= floor) : (d === day);
        });
        if (due.length) {
            for (const it of due.sort((x, y) => (postDateOf(x) < postDateOf(y) ? -1 : 1))) {
                taken.add(it.id);
                rows.push({ day: day, id: it.id, scheduled: true });
            }
        } else {
            // A booking still ahead is not reached here either; it is waiting for its own day below.
            const next = avail.find((it) => { const d = postDateOf(it); return !d || d < day; });
            if (next) {
                taken.add(next.id);
                rows.push({ day: day, id: next.id, scheduled: false });
            }
        }
        // Far enough: past the last booking, and holding more unscheduled rows than the display will show.
        if (day >= lastBooking && rows.filter((r) => !r.scheduled).length > mastodonFillerRows) break;
        day = nextDay(day);
    }
    return rows;
}

/** The calendar as console lines: the near window in full, then anything booked past it. */
function mastodonCalendarLines(items, ledger, today, firstDay) {
    const rows = mastodonCalendar(items, ledger, today, firstDay);
    if (!rows.length) return [];
    // Only a booking is worth naming. A bare row IS the standing newest-first order, and saying so on most of the
    // lines would bury the few that differ from it.
    const fmt = (r) => `${r.day} ${r.id}${r.scheduled ? " (scheduled)" : ""}`;
    /* Every booking, but only the first few unscheduled days: those say where the queue stands, and the ones after
       them say it again. */
    const lines = [];
    let fillers = 0;
    for (const r of rows) {
        if (!r.scheduled) {
            if (fillers >= mastodonFillerRows) continue;
            fillers++;
        }
        lines.push(fmt(r));
    }
    return lines;
}

/* Bookings whose ENTRY the site does not have. Since applyLocalPostdates hands the schedule the working copy's
   dates, a booking on an entry the site already carries needs nothing further and appears in the calendar above
   like any other. What is left is the case the date cannot fix: a new entry, booked, not yet uploaded. It would
   drop out of the schedule silently, so it is named here instead, and it goes once the upload publishes it.
   Days already past are left out: a booking the site never heard about and whose day has gone is not going to
   happen, and naming it every minute would be noise rather than news. */
function unpublishedBookings(live, ledger, today) {
    let raw;
    try {
        raw = JSON.parse(fs.readFileSync(itemsPath, "utf8"));
    } catch {
        return [];   // no local file to compare against, which is its own answer
    }
    const local = Array.isArray(raw) ? raw : (raw && raw.items);
    if (!Array.isArray(local)) return [];
    const liveById = new Map((live || []).map((it) => [it.id, it]));
    const out = [];
    for (const it of local) {
        if (!it || !it.id) continue;
        const day = parsePostDate(it.postdate);
        if (!day || day < today) continue;
        if (ledger.posted[it.id]) continue;
        if (liveById.has(it.id)) continue;   // on the site, so its local date already drives the schedule
        out.push({ day, id: it.id });
    }
    return out.sort((a, b) => (a.day !== b.day ? (a.day < b.day ? -1 : 1) : (a.id < b.id ? -1 : 1)));
}

/** Print it, unprefixed: these are rows of a table, not events, and the mastodon tag on each would be noise. */
function printMastodonCalendar(items, ledger) {
    try {
        const today = zonedClock(Date.now()).day;
        for (const line of mastodonCalendarLines(items, ledger, today, nextPostDay(ledger))) console.log(line);
        const pending = unpublishedBookings(items, ledger, today);
        if (pending.length) {
            mastodonLog(
                `${pending.length} booked entr${pending.length === 1 ? "y is" : "ies are"} not on the site yet, ` +
                `so ${pending.length === 1 ? "it" : "they"} cannot be posted — upload to publish ` +
                `${pending.length === 1 ? "it" : "them"}:`
            );
            for (const b of pending) console.log(`${b.day} ${b.id} (not uploaded)`);
        }
    } catch (e) {
        mastodonLog(`schedule unavailable (${e.message})`);
    }
}

/** Post one entry: its image first (an entry with one is never posted without it), then the status, then the
 *  ledger. Writing the ledger per entry rather than per slot means a day that carries several does not lose the
 *  ones that went out if a later one fails. Marking the DAY done is the caller's, once the whole slot is through. */
async function postOneToMastodon(item, token, { test = false } = {}) {
    const text = composeMastodonStatus(item);

    // An item with an image is not posted without it. A failed upload throws,
    // nothing is posted or recorded, and the scheduler tries the same item
    // again after mastodonRetryMinutes.
    const mediaIds = [];
    if (item.image) {
        let buf;
        try {
            buf = await itemImageBuffer(item.id);
        } catch (e) {
            throw new Error(`image for ${item.id} could not be read (${e.message}), nothing posted`);
        }
        if (!buf) throw new Error(`image for ${item.id} not found, nothing posted`);
        try {
            const media = await uploadMastodonMedia(token, buf, `${item.id}.webp`, mastodonAltText(item));
            mediaIds.push(media.id);
        } catch (e) {
            throw new Error(`image upload for ${item.id} failed (${e.message}), nothing posted`);
        }
    }

    // With an idempotency key, a request that is sent again (after a timeout,
    // say) returns the status the first one created instead of posting a
    // second one. Mastodon keeps the keys for an hour, so a test post gets a
    // key of its own: sharing the item's key, the real post within that hour
    // would come back as the private test post instead of going out.
    const idempotencyKey = test
        ? `data-in-dialogue:test:${item.id}:${Date.now()}`
        : `data-in-dialogue:${item.id}`;
    const { json: status } = await mastodonApi("POST", "/api/v1/statuses", token, {
        headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
            status: text,
            media_ids: mediaIds,
            visibility: test ? mastodonTestVisibility : mastodonVisibility,
            language: "en",
        }),
    });

    const url = (status && status.url) || "";
    if (test) {
        mastodonLog(`test post (${mastodonTestVisibility}) of ${item.id}${url ? ` ${url}` : ""}, not recorded`);
        return item;
    }

    const ledger = readMastodonLedger();
    ledger.posted[item.id] = {
        id: String((status && status.id) || ""),
        at: nowIso(),
        title: clipText(item.title || "", 120),
        url,
    };
    writeMastodonLedger(ledger);
    const when = postDateOf(item) ? ` (scheduled for ${postDateOf(item)})` : "";
    mastodonLog(`posted ${item.id}${when}${url ? ` ${url}` : ""}`);
    return item;
}

// Posts what this slot is due, or with dryRun prints the first status it would post. Returns the last item
// posted, or null once everything has been posted. A slot is usually one entry; a day several entries carry a
// postdate for is all of them. A test post goes out with mastodonTestVisibility and is recorded nowhere: not in
// the ledger, not as the day's post and not in items.json.
async function postNextToMastodon({ dryRun = false, test = false } = {}) {
    if (siteIsLocal()) {
        throw new Error(`SITE_BASE is ${siteBaseUrl}, and posts have to link to the public site`);
    }
    const ledger = readMastodonLedger();
    const clock = zonedClock(Date.now());
    const live = await fetchLiveItems();
    const queue = mastodonDueItems(live, ledger, clock.day);

    if (!queue.length) {
        /* Two different nothings, and the difference matters when reading the log: the collection is exhausted, or
           everything still unposted is booked for a later day. The day is marked done either way — there is no post
           to make today, and leaving it undone would have the scheduler asking again every minute until midnight. */
        const ahead = mastodonSchedule(live, ledger, clock.day);
        if (ahead.length) {
            mastodonLog(`nothing due today; next is ${ahead[0][0]}`);
            printMastodonCalendar(live, ledger);
        } else {
            mastodonLog("nothing left to post");
        }
        if (!dryRun && !test) {
            markMastodonPosted(ledger, clock);
            writeMastodonLedger(ledger);
        }
        return null;
    }

    if (dryRun) {
        const item = queue[0];
        const text = composeMastodonStatus(item);
        mastodonLog(
            `next is ${item.id}${item.image ? " with its image" : ", no image"}, ` +
            `${mastodonLength(text)} of ${mastodonMaxChars} characters:`
        );
        console.log(text.replace(/^/gm, "    "));
        printMastodonCalendar(live, ledger);
        return item;
    }

    const token = mastodonToken();
    if (!token) {
        throw new Error(`no token: set MASTODON_TOKEN, or add one to the keychain as ${mastodonKeychainService}`);
    }

    // A test exercises one entry and stops: it records nothing, so posting the whole queue would send the same
    // ones again on the next run.
    if (test) return await postOneToMastodon(queue[0], token, { test: true });

    let last = null;
    for (const item of queue) {
        last = await postOneToMastodon(item, token);
    }
    // The day is done only once the whole slot is through: a throw above leaves it undone, so the retry picks up
    // the entries that did not make it rather than waiting for tomorrow. The ones that went out are in the ledger.
    const fresh = readMastodonLedger();
    markMastodonPosted(fresh, clock);
    writeMastodonLedger(fresh);
    printMastodonCalendar(live, fresh);
    // The post is in the ledger; now into items.json too, and up to the server,
    // without waiting for the next .bib change. A failure here is not a failed
    // post, so it is logged on its own and never retried as one.
    try {
        await recordMastodonPostInItems();
    } catch (e) {
        mastodonLog(`post made, but items.json not updated: ${e.message}`);
    }
    // Not waited for: it reports on itself, and the post does not depend on it.
    syncPostdates();
    return last;
}

// -------------------- Mastodon: schedule --------------------
//
// Each day has one post, due at mastodonTime (12:00):
//   - from 12:00 on, if today has not had its post yet. If it cannot go out at
//     12:00 (the machine is asleep or offline, the script is not running), it
//     goes out at the first chance after that, and a failed attempt is tried
//     again every mastodonRetryMinutes (10).
//   - before 12:00, if an earlier day went without its post. Then the post goes
//     out at the first chance, whatever the time, and stands for that missed
//     day. Today's own post still follows from 12:00 on.
//
// Several missed days are made up by one post, not one each. A day missed
// whose next chance only comes after 12:00 the following day is not made up:
// that day's own post covers it, and there is no second post that afternoon.
// The very first post waits for 12:00.

let mastodonBusy = false;
let mastodonRetryAt = 0;

// A post from 12:00 on is today's. One before 12:00 stands for the day before,
// so it never takes the place of today's post.
function markMastodonPosted(ledger, clock) {
    ledger.lastAt = nowIso();
    ledger.lastDay = clock.minutes >= mastodonTime ? clock.day : previousDay(clock.day);
}

// The last post, or the last time there was nothing left to post, in ms.
function lastMastodonPostMs(ledger) {
    let last = isoLikeToMs(ledger.lastAt || "");
    for (const p of Object.values(ledger.posted || {})) {
        last = Math.max(last, isoLikeToMs((p && p.at) || ""));
    }
    return last;
}

function mastodonDue(ms, ledger) {
    const { day, minutes } = zonedClock(ms);
    if (minutes >= mastodonTime) return ledger.lastDay !== day;
    // Before 12:00: only a catch-up, and only once the bot has posted at all.
    // Day strings compare correctly as text.
    return Number.isFinite(lastMastodonPostMs(ledger)) && ledger.lastDay < previousDay(day);
}

// When the next post is due, for the log.
function nextMastodonSlot() {
    const now = Date.now();
    if (mastodonDue(now, readMastodonLedger())) return "now";
    const { minutes } = zonedClock(now);
    return `${minutes < mastodonTime ? "today" : "tomorrow"} at ${minutesToClock(mastodonTime)}`;
}

// Runs once a minute. A failure is tried again after mastodonRetryMinutes.
async function mastodonTick() {
    if (mastodonBusy || Date.now() < mastodonRetryAt) return;
    mastodonBusy = true;
    try {
        if (!mastodonDue(Date.now(), readMastodonLedger())) return;
        await postNextToMastodon();
        mastodonLog(`next post ${nextMastodonSlot()} (${mastodonTimeZone})`);
    } catch (e) {
        mastodonLog(`FAILED ${e.message}, trying again in ${mastodonRetryMinutes} minutes`);
        mastodonRetryAt = Date.now() + mastodonRetryMinutes * 60 * 1000;
    } finally {
        mastodonBusy = false;
    }
}

// Called once from main, after the first build.
async function startMastodon() {
    try {
        if (mastodonPreview) await postNextToMastodon({ dryRun: true });
        if (mastodonTest) await postNextToMastodon({ test: true });
        if (mastodonNow) await postNextToMastodon();
    } catch (e) {
        mastodonLog(`FAILED ${e.message}`);
    }

    if (!mastodonEnabled) return;
    if (siteIsLocal()) {
        mastodonLog(`not scheduled: SITE_BASE ${siteBaseUrl} is not the public site`);
        return;
    }
    try {
        mastodonLog(`next post ${nextMastodonSlot()} (${mastodonTimeZone})`);
        /* And the calendar under it: the line above says WHEN the next post is, each row below says what goes
           out on which day. Printed once at startup rather than on every tick — the queue only moves when
           something is posted or the .bib changes, and both of those print their own. */
        printMastodonCalendar(await fetchLiveItems(), readMastodonLedger());
    } catch (e) {
        mastodonLog(`not scheduled: ${e.message}`);
        return;
    }
    const tick = () => mastodonTick().catch((e) => mastodonLog(`FAILED ${e.message}`));
    setInterval(tick, 60 * 1000);
    tick();
}


// -------------------- Main + watchers --------------------

// startup is the first run, the one that builds index.html when uploading (see
// "Deployed page") and sends what is pending without waiting.
async function runAll({ startup = false } = {}) {
  // Everything logged from here on is held back and printed as one line, even
  // if a step throws: see beginRun / endRun.
  beginRun();
  try {
    if (startup || !uploadEnabled) await writeIndexHtml();
    if (startup && uploadEnabled) noteCodeAtStart();
    await buildOnce();
  } finally {
    if (process.env.SHOW_STATUS) {
      log(itemsWithoutImage.size ? "missing" : "ready", itemsWithoutImage.size || "");
    }
    endRun();
    // After the run's own line, since it is a report rather than a status.
    if (pendingReport) {
      for (const line of pendingReport) console.log(line);
      pendingReport = null;
    }
    if (uploadEnabled) {
      queuePendingUploads();
      if (startup && !uploadQueue.size) console.log(`${"upload".padEnd(8)} the server is up to date`);
      if (startup) flushUploads().catch((e) => console.error("upload:", e));
      // Waits for changes to settle; see scheduleUploads.
      else scheduleUploads();
    }
    // Days that could not be written earlier. See "Mastodon: BibDesk".
    if (mastodonEnabled) syncPostdates();
  }
}

let pendingReport = null;

async function buildOnce() {
  ensureDirs();

  // Read first: the previous items.json is both the source of items when there
  // is no BibTeX file to build from, and, with items.bin, the store the
  // small images are reused from. Either way both are read before anything
  // overwrites them.
  const previous = readItemsJson() || [];
  migrateLegacySmallBundle();
  const prevSmall = readSmallBundle();
  const prevImages = Object.create(null);
  const prevCoords = Object.create(null);
  for (const it of previous) {
    if (it.image && prevSmall.has(it.id)) prevImages[it.id] = { ...it.image, buf: prevSmall.get(it.id) };
    if (typeof it.umap_x === "number" && typeof it.umap_y === "number") {
      prevCoords[it.id] = [it.umap_x, it.umap_y];
    }
  }

  let items = itemsFromBibtex();
  if (!items) {
    items = previous;
    if (!items.length) {
      log("NO ITEMS", itemsPath);
      return;
    }
    log("items", `${itemsPath} (${items.length}, hand-curated)`);
  }

  // Before anything writes: added becomes the moment the item arrived here,
  // carried over from the previous items.json or the published feed.
  applyAtlasAdded(items, previous);
  applyMastodonPosts(items, previous);

  pruneInfrequentTags(items);

  // Map positions, before the images: it is the slowest part of a cold build and
  // failing here should not leave a half-written items.json behind.
  computeUmapLayout(items, prevCoords);

  // The ring's neighbours, after the tag pruning above so it sees the tags the
  // interface will actually have. Cheap next to the layout: one pass over the
  // texts and an N^2 of sparse dot products.
  computeSimilar(items);

  // After the layout, so the check can see where tags actually sit and skip the
  // ones sitting in the middle.
  if (clusterCheckEnabled) pendingReport = clusterReportLines(items, clusterCount);

  const missing = await processImages(items);
  await attachSmallImages(items, missing, prevImages);

  // RSS after the images, so it knows which items have a preview.
  writeRss(items);
  await writeItems(items);
}

async function main() {
  // A diagnostic that exits on its own: no build, no watchers. See "layout comparison".
  if (compareLayoutsEnabled) {
    compareLayoutsOnce();
    return;
  }
  // Only the Postdates: no build, no upload, no watchers. See "Mastodon: BibDesk".
  if (postdatesOnly) {
    await syncPostdates();
    return;
  }

  if (resetImageCache) {
    try {
      if (fs.existsSync(imagesCachePath)) {
        fs.unlinkSync(imagesCachePath);
        log("reset", imagesCachePath);
      }
    } catch { /* nothing to reset */ }
  }

  await runAll({ startup: true });

  await startMastodon();

  let debounceTimer = null;
  const debounce = (fn, delay = 600) => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(fn, delay);
  };

  // watch items.json (manual edits, or our own rewrite). Writing it back is
  // idempotent: the second pass produces identical text, writeTextIfChanged
  // skips the write, and the watcher settles.
  fs.watchFile(itemsPath, { interval: 500 }, (curr, prev) => {
    if (curr.mtimeMs !== prev.mtimeMs) {
      debounce(async () => {
        await runAll();
      });
    }
  });

  // watch bibtex (if present)
  if (fs.existsSync(bibtexPath)) {
    fs.watchFile(bibtexPath, { interval: 500 }, (curr, prev) => {
      if (curr.mtimeMs !== prev.mtimeMs) {
        debounce(async () => {
          await runAll();
        });
      }
    });
  }

  // watch the dev page and its sources, to keep index.html in step while
  // developing. Not while uploading: see "Deployed page".
  if (!uploadEnabled) {
    let indexTimer = null;
    const rebuildIndex = () => {
      clearTimeout(indexTimer);
      indexTimer = setTimeout(async () => {
        beginRun();
        try {
          await writeIndexHtml();
        } finally {
          endRun();
        }
      }, 300);
    };
    // The stylesheet is watched as well: its content hash is part of index.html.
    for (const watched of [devIndexPath, stylePath]) {
      fs.watchFile(watched, { interval: 500 }, (curr, prev) => {
        if (curr.mtimeMs !== prev.mtimeMs) rebuildIndex();
      });
    }
    if (fs.existsSync(appDirPath)) fs.watch(appDirPath, rebuildIndex);
  }

  // watch archive dir for new local images
  const recentlyProcessed = new Set();
  if (fs.existsSync(archiveDir)) {
    fs.watch(archiveDir, (eventType, filename) => {
      if (!filename) return;
      const ext = path.extname(filename).slice(1).toLowerCase();
      if (!exts.includes(ext)) return;
      if (recentlyProcessed.has(filename)) return;
      recentlyProcessed.add(filename);
      setTimeout(() => recentlyProcessed.delete(filename), 2000);
      debounce(async () => {
        await runAll();
      });
    });
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});