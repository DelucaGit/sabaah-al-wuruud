import { describe, it, expect } from 'vitest';
import pages from '../data/quran/pages.json';
import { hideUnsupportedSigns, HIDDEN_SIGNS } from './quran-text.js';

const SILENT_ALIF_SIGN = '۟'; // ARABIC SMALL HIGH ROUNDED ZERO
const verses = pages.flat();
const verse = (s, a) => verses.find((v) => v.s === s && v.a === a).text;

describe('hideUnsupportedSigns', () => {
  it('removes the silent-alif sign and keeps every other character (2:60)', () => {
    const original = verse(2, 60);
    expect(original).toContain(SILENT_ALIF_SIGN);
    const shown = hideUnsupportedSigns(original);
    expect(shown).not.toContain(SILENT_ALIF_SIGN);
    expect(shown).toBe([...original].filter((c) => c !== SILENT_ALIF_SIGN).join(''));
  });

  it('leaves the upright zero in أَنَا۠ (U+06E0) alone, the font draws it', () => {
    const original = verse(109, 4);
    expect(original).toContain('۠');
    expect(hideUnsupportedSigns(original)).toBe(original);
  });

  it('returns text without hidden signs unchanged', () => {
    expect(hideUnsupportedSigns(verse(1, 1))).toBe(verse(1, 1));
    expect(hideUnsupportedSigns('')).toBe('');
  });

  it('hides exactly the signs the font draws as a ring', () => {
    expect(HIDDEN_SIGNS.map((c) => c.codePointAt(0).toString(16))).toEqual(['6df', '6e3', '6eb']);
  });

  it('leaves no hidden sign in any of the 6,236 verses and removes nothing else', () => {
    expect(verses).toHaveLength(6236);
    for (const { s, a, text } of verses) {
      const shown = hideUnsupportedSigns(text);
      const removed = [...text].length - [...shown].length;
      const hiddenCount = [...text].filter((c) => HIDDEN_SIGNS.includes(c)).length;
      expect(HIDDEN_SIGNS.some((c) => shown.includes(c)), `${s}:${a}`).toBe(false);
      expect(removed, `${s}:${a}`).toBe(hiddenCount);
    }
  });
});
