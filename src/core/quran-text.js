// Display-time cleanup of Qur'an text for the bundled KFGQPC Uthmanic Hafs
// font (issue #61). The data in src/data/quran stays a verbatim copy of the
// Tanzil text (its licence forbids changes); only what is shown changes.
//
// The font has no real glyph for these signs and draws each of them as a
// large dotted ring beside the word. The verse is shown only as context for
// its tafsir, on pages Aisha has already memorized, so the signs are hidden
// rather than repositioned:
//   U+06DF  small high rounded zero (silent alif, e.g. كُلُوا۟), 3,988 times
//   U+06E3  small low seen, once
//   U+06EB  empty centre high stop, once
// Remove this when the font changes: check the new font's glyphs first.

export const HIDDEN_SIGNS = Object.freeze(['۟', 'ۣ', '۫']);

const HIDDEN_RE = /[ۣ۟۫]/g;

/** Returns the verse text without the signs the Qur'an font cannot draw. */
export function hideUnsupportedSigns(text) {
  return text.replace(HIDDEN_RE, '');
}
