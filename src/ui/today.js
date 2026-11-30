// Today screen: date (Gregorian + Hijri), greeting, a prayer dial with the
// next prayer and a countdown (the middle of the night and the last third
// are markers on that ring), the five prayer times plus Shurooq, and a
// reflection verse with its tafsir from the last memorized page. A button on
// the card, or pulling the page down, loads another verse from that same page.
import './today.css';
import './prayer-dial.css';
import { store } from '../adapters/storage.js';
import { nextPrayer, getNightTimes, getCurrentNight } from '../core/prayer.js';
import { pickReflectionVerse, pickAnotherVerse } from '../core/memorization.js';
import { timeLeftInWindow } from '../core/dial.js';
import { hideUnsupportedSigns } from '../core/quran-text.js';
import { tap } from '../adapters/haptics.js';
import { navigate } from '../router.js';
import { esc, icon } from './kit.js';
import { attachPullToRefresh } from './pull-to-refresh.js';
import { createScene } from './scene.js';
import { createFigure } from './figure.js';
import {
  TODAY_TIME_KEYS, PRAYER_LABELS, prayerLocation, formatTime, todayPrayerTimes,
} from './prayer-view.js';
import { dialHtml } from './prayer-dial.js';

const REFRESH_MS = 30_000;

// --- Quran data (lazy, separate chunk) ---------------------------------------

let quranPromise = null;
function loadQuran() {
  quranPromise ??= Promise.all([
    import('../data/quran/pages.json'),
    import('../data/quran/surahs.json'),
    import('../data/quran/tafsir-muyassar.json'),
  ]).then(([pages, surahs, tafsir]) => ({
    pages: pages.default,
    surahs: surahs.default,
    tafsir: tafsir.default,
  }));
  quranPromise.catch(() => { quranPromise = null; });
  return quranPromise;
}

// The reflection verse is picked once per app open (and again when the memorized
// page changes or she asks for another one), so it stays the same while moving between tabs.
let reflection = null; // { upTo, verse }
function reflectionFor(progress, pages) {
  if (!reflection || reflection.upTo !== progress.memorizedUpTo) {
    reflection = { upTo: progress.memorizedUpTo, verse: pickReflectionVerse(progress, pages) };
  }
  return reflection.verse;
}

// --- pure HTML builders ------------------------------------------------------

/** "Thursday, November 12" plus the Hijri date, in the prayer location's zone. */
function dateHtml(now, settings) {
  const { timeZone } = prayerLocation(settings);
  const zone = timeZone ? { timeZone } : {};
  const greg = new Intl.DateTimeFormat('en-US', {
    weekday: 'long', day: 'numeric', month: 'long', ...zone,
  }).format(now);
  let hijri = '';
  try {
    hijri = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      day: 'numeric', month: 'long', year: 'numeric', ...zone,
    }).format(now);
  } catch {
    // Islamic calendar not available in this browser: show the weekday only.
  }
  return `<b>${esc(greg)}</b>${hijri ? `<span>${esc(hijri)}</span>` : ''}`;
}

/** The current next prayer, or null when it cannot be computed. */
function findNext(settings, now) {
  try {
    return nextPrayer(now, prayerLocation(settings));
  } catch {
    return null;
  }
}

/** The five prayers and Shurooq in six columns, the next prayer highlighted. */
function timesRowHtml(times, next, settings) {
  const items = TODAY_TIME_KEYS.map((key) => {
    const isNext = key === next.name;
    const time = formatTime(times[key], settings).replace(/\s?(AM|PM)$/i, '');
    return `<li class="today-times__item${isNext ? ' today-times__item--next' : ''}${key === 'sunrise' ? ' today-times__item--marker' : ''}"${isNext ? ' aria-current="true"' : ''}>${PRAYER_LABELS[key]}<b>${esc(time)}</b></li>`;
  }).join('');
  return `<ul class="today-times" aria-label="Today's prayer times">${items}</ul>`;
}

/** The night whose two events go on the ring, or undefined when unavailable. */
function currentNightOf(now, loc) {
  try {
    const night = getCurrentNight(now, loc);
    return night && !Number.isNaN(night.middle.getTime()) ? night : undefined;
  } catch {
    return undefined;
  }
}

/** The Fajr that ends the coming night, or undefined when unavailable. */
function nextFajrOf(now, loc) {
  try {
    const fajr = getNightTimes(now, loc)?.fajr;
    return fajr && !Number.isNaN(fajr.getTime()) ? fajr : undefined;
  } catch {
    return undefined;
  }
}

/** Milliseconds until the dial's current window ends, or null when unknown. */
function msToNextWindow(settings, now) {
  const times = todayPrayerTimes(settings, now);
  if (!times) return null;
  const ms = timeLeftInWindow(times, now, nextFajrOf(now, prayerLocation(settings)));
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function prayersHtml(settings, now) {
  const loc = prayerLocation(settings);
  const times = todayPrayerTimes(settings, now);
  const next = times ? findNext(settings, now) : null;
  if (!times || !next) {
    return `<section class="card today-note">
      <p class="muted">Prayer times are not available for this location.</p>
      <a class="today-link" href="#/settings">Change location in Me ${icon('arrow')}</a>
    </section>`;
  }
  return dialHtml(times, next, now, settings, {
    timeZone: loc.timeZone, nextFajr: nextFajrOf(now, loc), night: currentNightOf(now, loc),
  }) + timesRowHtml(times, next, settings);
}

const REFLECTION_LABEL = "Today's reflection";

function reflectionShell(label, bodyHtml) {
  return `<p class="section-label">${esc(label)}</p><div class="today-reflect__body">${bodyHtml}</div>`;
}

function verseHtml(verse, surahs, tafsir) {
  if (!verse) return reflectionShell(REFLECTION_LABEL, '<p class="muted today-reflect__note">No verse found for this page.</p>');
  const surah = surahs.find((x) => x.number === verse.s);
  const tafsirText = tafsir[`${verse.s}:${verse.a}`] ?? '';
  return reflectionShell(`${REFLECTION_LABEL} · page ${verse.page}`, `
    <p class="today-reflect__ayah font-quran" lang="ar" dir="rtl">${esc(hideUnsupportedSigns(verse.text))}</p>
    <p class="today-reflect__ref" lang="ar" dir="rtl">سورة ${esc(surah ? surah.nameAr : verse.s)} · آية ${esc(verse.a.toLocaleString('ar-EG'))}</p>
    <h2 class="today-reflect__tafsir-title" lang="ar" dir="rtl">التفسير الميسر</h2>
    <p class="today-reflect__tafsir font-adhkar" lang="ar" dir="rtl">${esc(tafsirText)}</p>`);
}

// --- render ------------------------------------------------------------------

/**
 * @param {HTMLElement} view  The emptied <main class="app-view">.
 * @returns {() => void} Cleanup: stops the timer and the store subscription.
 */
export function render(view) {
  view.innerHTML = `<div class="screen today">
    <p class="today-date"></p>
    <h1 class="today-hello"></h1>
    <div class="today-prayers"></div>
    <section class="card today-reflect" aria-label="${REFLECTION_LABEL}">
      <div class="today-reflect__content" aria-live="polite"></div>
      <button type="button" class="icon-btn icon-btn--ghost today-reflect__again" aria-label="Show another verse" hidden>${icon('reset')}</button>
    </section>
  </div>`;
  const dateEl = view.querySelector('.today-date');
  const helloEl = view.querySelector('.today-hello');
  const prayersEl = view.querySelector('.today-prayers');
  const reflectEl = view.querySelector('.today-reflect__content');
  const againEl = view.querySelector('.today-reflect__again');
  let alive = true;
  const scene = createScene(view.querySelector('.today')); // sky behind the dial
  const figure = createFigure(scene.figureSpot); // walks in once per opening of Today
  let shownUpTo = null; // memorizedUpTo the reflection card was painted for
  let windowTimer = null; // repaints the moment the dial's window changes

  function paintTop(state) {
    const now = new Date();
    dateEl.innerHTML = dateHtml(now, state.settings);
    helloEl.innerHTML = `<span>Assalamu alaikum,</span>${esc(state.settings.name)} 🤍`;
    scene.hold();
    prayersEl.innerHTML = prayersHtml(state.settings, now);
    clearTimeout(windowTimer);
    const ms = msToNextWindow(state.settings, now);
    // Capped so a very long timeout can never overflow; the 30 s tick covers the rest.
    if (ms !== null && ms < 86_400_000) {
      windowTimer = setTimeout(() => { if (alive) paintTop(store.get()); }, ms + 250);
    }
    scene.sync(prayersEl.querySelector('.today-dial'), state.settings, now);
    figure.sync();
  }

  function paintReflection(state) {
    const upTo = state.progress.memorizedUpTo;
    if (upTo === shownUpTo) return;
    shownUpTo = upTo;
    againEl.hidden = true;
    if (upTo === 0) {
      reflectEl.innerHTML = reflectionShell(REFLECTION_LABEL, `
        <p class="muted today-reflect__note">Once you mark a page as memorized, a verse from it will be waiting for you here.</p>
        <button type="button" class="btn btn-primary today-reflect__cta">Go to Qur'an ${icon('arrow')}</button>`);
      reflectEl.querySelector('.today-reflect__cta').addEventListener('click', () => navigate('/quran'));
      return;
    }
    // Skip the placeholder when the verse is already cached (tab switches).
    if (!reflection || reflection.upTo !== upTo) {
      reflectEl.innerHTML = reflectionShell(REFLECTION_LABEL, '<p class="muted today-reflect__note">Loading…</p>');
    }
    loadQuran().then(({ pages, surahs, tafsir }) => {
      if (!alive || shownUpTo !== upTo) return;
      reflectEl.innerHTML = verseHtml(reflectionFor(state.progress, pages), surahs, tafsir);
      againEl.hidden = !reflection.verse;
    }).catch(() => {
      if (!alive || shownUpTo !== upTo) return;
      shownUpTo = null; // try again on the next repaint
      reflectEl.innerHTML = reflectionShell(REFLECTION_LABEL, '<p class="muted today-reflect__note">Could not load the Qur\'an text.</p>');
    });
  }

  /** Replaces the verse with a different one from the last memorized page. */
  function showAnotherVerse() {
    const { progress } = store.get();
    const upTo = progress.memorizedUpTo;
    if (upTo === 0 || !reflection || reflection.upTo !== upTo) return; // nothing shown yet
    loadQuran().then(({ pages, surahs, tafsir }) => {
      if (!alive || shownUpTo !== upTo) return;
      reflection = { upTo, verse: pickAnotherVerse(progress, pages, reflection?.verse) };
      reflectEl.innerHTML = verseHtml(reflection.verse, surahs, tafsir);
      againEl.hidden = !reflection.verse;
      againEl.classList.remove('is-turning');
      void againEl.offsetWidth; // restart the turn on quick taps
      againEl.classList.add('is-turning');
    }).catch(() => {}); // keep the current verse
  }

  /** Pull to refresh: prayer times, dial and scene for now, and another verse. */
  function refresh() {
    const state = store.get();
    paintTop(state);
    paintReflection(state); // retries when the Qur'an text failed to load
    showAnotherVerse();
  }

  function paintAll() {
    const state = store.get();
    paintTop(state);
    paintReflection(state);
  }

  againEl.addEventListener('click', () => {
    tap();
    showAnotherVerse();
  });
  const detachPull = attachPullToRefresh(view, refresh);

  paintAll();
  const unsubscribe = store.subscribe(() => { if (alive) paintAll(); });
  // Keep the dial, the countdown and the highlighted prayer current.
  const timer = setInterval(() => paintTop(store.get()), REFRESH_MS);

  return () => {
    alive = false;
    detachPull();
    unsubscribe();
    clearInterval(timer);
    clearTimeout(windowTimer);
    figure.destroy();
    scene.destroy();
  };
}
