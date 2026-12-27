import bidiFactory from 'bidi-js';
import type { Font, GlyphRun } from 'fontkit';

const bidi = bidiFactory();

interface Run {
  text: string;
  level: number;
}

export interface ShapedLine {
  runs: GlyphRun[];
  /** Width in font units */
  advance: number;
}

/**
 * Shapes one line of mixed Arabic/Latin text in *visual* order.
 *
 * PDFKit can't lay out right-to-left text correctly (it reverses words and
 * Latin fragments), so we do it properly:
 *  1. Unicode bidi algorithm (bidi-js) -> embedding level per character,
 *     with mirrored brackets in RTL runs.
 *  2. Split into runs of equal level and re-order them (rule L2).
 *  3. Shape every run with fontkit (Arabic joining, ligatures) in its
 *     direction; fontkit returns RTL glyphs already in visual order.
 */
export function shapeLine(
  font: Font,
  text: string,
  /** Paragraph direction (default: from the first strong character) */
  direction?: 'ltr' | 'rtl',
): ShapedLine {
  const { levels } = bidi.getEmbeddingLevels(text, direction);

  const mirrored = bidi.getMirroredCharactersMap(text, levels);
  const chars = [...text];
  // getMirroredCharactersMap indexes UTF-16 code units; our text is BMP-only in practice.
  mirrored.forEach((char, index) => {
    chars[index] = char;
  });
  const visualText = chars.join('');

  const runs: Run[] = [];
  for (let i = 0; i < visualText.length; ) {
    let j = i;
    while (j < visualText.length && levels[j] === levels[i]) j++;
    runs.push({ text: visualText.slice(i, j), level: levels[i] });
    i = j;
  }

  // L2: from the highest level down to the lowest odd level, reverse any
  // contiguous sequence of runs at that level or higher.
  const allLevels = runs.map((r) => r.level);
  const highest = Math.max(...allLevels);
  const lowestOdd = Math.min(
    ...allLevels.filter((l) => l % 2 === 1),
    highest + 1,
  );
  for (let level = highest; level >= lowestOdd; level--) {
    for (let i = 0; i < runs.length; ) {
      if (runs[i].level < level) {
        i++;
        continue;
      }
      let j = i;
      while (j < runs.length && runs[j].level >= level) j++;
      runs.splice(i, j - i, ...runs.slice(i, j).reverse());
      i = j;
    }
  }

  const shaped = runs.map((run) =>
    layoutRun(font, run.text, run.level % 2 === 1 ? 'rtl' : 'ltr'),
  );
  const advance = shaped.reduce(
    (sum, run) => sum + run.positions.reduce((s, p) => s + p.xAdvance, 0),
    0,
  );
  return { runs: shaped, advance };
}

/** Arabic diacritics (harakat, tanween, shadda, Quranic marks). */
const ARABIC_MARKS =
  /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7\u06e8\u06ea-\u06ed]/g;

/**
 * fontkit 2 crashes while positioning some diacritics of the embedded font
 * ("Cannot read properties of null (reading 'xCoordinate')": a mark anchor
 * the font leaves empty), e.g. on "شكرًا" or "محمّد". Diacritics are
 * optional in Arabic, so such a run is drawn without them rather than
 * failing the whole PDF.
 */
function layoutRun(font: Font, text: string, direction: 'rtl' | 'ltr') {
  const layout = (value: string, features?: Record<string, boolean>) =>
    font.layout(value, features, undefined, undefined, direction);
  try {
    return layout(text);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
  }
  const plain = text.replace(ARABIC_MARKS, '');
  try {
    return layout(plain);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return layout(plain, { mark: false, mkmk: false });
  }
}

/** True when the text needs the custom RTL renderer. */
export const hasRtl = (text: string) =>
  /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(text);
