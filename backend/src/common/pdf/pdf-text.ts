import * as fontkit from 'fontkit';
import type { Font } from 'fontkit';
import { join } from 'path';
import PDFDocument from 'pdfkit';
import { hasRtl, shapeLine } from './rtl-text';

/**
 * Text drawing for generated PDFs (certificates, receipts) with the embedded
 * Amiri font, which covers Arabic and Latin. Latin-only text is written as
 * real (selectable) PDF text; text containing Arabic is shaped with fontkit
 * (bidi, joining, ligatures) and drawn as vector glyphs, because PDFKit
 * can't lay out right-to-left text.
 */

const ASSETS = join(__dirname, 'assets');
const FONT_FILES = {
  bold: join(ASSETS, 'Amiri-Bold.ttf'),
  regular: join(ASSETS, 'Amiri-Regular.ttf'),
};

let fontCache: { bold: Font; regular: Font } | null = null;
const fonts = () =>
  (fontCache ??= {
    bold: fontkit.openSync(FONT_FILES.bold) as Font,
    regular: fontkit.openSync(FONT_FILES.regular) as Font,
  });

/** Invisible direction marks (Intl adds some): the layout is done by shapeLine. */
const BIDI_CONTROLS = /[‎‏؜‪-‮⁦-⁩]/g;
const ELLIPSIS = '…';

export interface TextStyle {
  size: number;
  bold?: boolean;
  color?: string;
  /**
   * Paragraph direction of mixed Arabic/Latin text: the document's, so a
   * title starting with a Latin word still reads right-to-left on an Arabic
   * page (default: from the first strong character).
   */
  direction?: 'ltr' | 'rtl';
}

export interface TextOptions extends TextStyle {
  /** The anchor: left edge, centre or right edge depending on `align` */
  x: number;
  /** Top of the line box (as in PDFKit) */
  y: number;
  align?: 'left' | 'center' | 'right';
  /** Longer text is cut with an ellipsis */
  maxWidth?: number;
}

const clean = (text: string) =>
  text.replace(BIDI_CONTROLS, '').replace(/\s+/g, ' ').trim();

const useLatinFont = (
  doc: PDFKit.PDFDocument,
  style: TextStyle,
  color?: string,
) => {
  doc.font(style.bold ? FONT_FILES.bold : FONT_FILES.regular);
  doc.fontSize(style.size);
  if (color) doc.fillColor(color);
};

const measure = (doc: PDFKit.PDFDocument, text: string, style: TextStyle) => {
  if (!hasRtl(text)) {
    useLatinFont(doc, style);
    return doc.widthOfString(text);
  }
  const font = style.bold ? fonts().bold : fonts().regular;
  return (
    (shapeLine(font, text, style.direction).advance * style.size) /
    font.unitsPerEm
  );
};

/** Width of one line of text, in points. */
export const textWidth = (
  doc: PDFKit.PDFDocument,
  text: string,
  style: TextStyle,
) => measure(doc, clean(text), style);

/** The text, cut with an ellipsis if it's wider than `maxWidth`. */
export function fitText(
  doc: PDFKit.PDFDocument,
  text: string,
  maxWidth: number,
  style: TextStyle,
) {
  const value = clean(text);
  if (measure(doc, value, style) <= maxWidth) return value;
  const chars = [...value];
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = chars.slice(0, mid).join('').trimEnd() + ELLIPSIS;
    if (measure(doc, candidate, style) <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return chars.slice(0, low).join('').trimEnd() + ELLIPSIS;
}

/** Draws one line of text; returns its width. */
export function drawText(
  doc: PDFKit.PDFDocument,
  text: string,
  opts: TextOptions,
) {
  const value =
    opts.maxWidth !== undefined
      ? fitText(doc, text, opts.maxWidth, opts)
      : clean(text);
  if (!value) return 0;
  const color = opts.color ?? '#1f2937';
  const width = measure(doc, value, opts);
  const align = opts.align ?? 'left';
  const left =
    align === 'left'
      ? opts.x
      : align === 'right'
        ? opts.x - width
        : opts.x - width / 2;

  if (!hasRtl(value)) {
    useLatinFont(doc, opts, color);
    doc.text(value, left, opts.y, { lineBreak: false });
    return width;
  }

  const font = opts.bold ? fonts().bold : fonts().regular;
  const scale = opts.size / font.unitsPerEm;
  const { runs } = shapeLine(font, value, opts.direction);
  // Match PDFKit's text positioning: y is the top of the line box.
  const baseline = opts.y + font.ascent * scale;
  let x = left;
  for (const run of runs) {
    run.glyphs.forEach((glyph, i) => {
      const pos = run.positions[i];
      const path = glyph.path.toSVG();
      if (path) {
        doc.save();
        doc.translate(x + pos.xOffset * scale, baseline - pos.yOffset * scale);
        doc.scale(scale, -scale);
        doc.path(path).fill(color);
        doc.restore();
      }
      x += pos.xAdvance * scale;
    });
  }
  return width;
}

/** Creates a document, lets `draw` fill it and resolves with the PDF bytes. */
export function renderPdf(
  options: PDFKit.PDFDocumentOptions,
  draw: (doc: PDFKit.PDFDocument) => void,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument(options);
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      draw(doc);
      doc.end();
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}
