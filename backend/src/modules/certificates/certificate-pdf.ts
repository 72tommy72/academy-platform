import { drawText, renderPdf } from 'src/common/pdf/pdf-text';

export interface CertificateContent {
  appName: string;
  studentName: string;
  courseTitle: string;
  instructorName: string | null;
  issuedAt: Date;
  code: string;
  verifyUrl: string;
}

const COLORS = {
  ink: '#1f2937',
  muted: '#6b7280',
  accent: '#4f46e5',
  border: '#c7d2fe',
};

/** One line centred on `centerX` (Arabic and mixed text laid out right-to-left). */
const centeredText = (
  doc: PDFKit.PDFDocument,
  text: string,
  opts: {
    y: number;
    size: number;
    bold?: boolean;
    color?: string;
    centerX: number;
  },
) =>
  drawText(doc, text, {
    ...opts,
    x: opts.centerX,
    align: 'center',
    color: opts.color ?? COLORS.ink,
  });

/** Renders the certificate (A4 landscape) and resolves with the PDF bytes. */
export function renderCertificatePdf(
  content: CertificateContent,
): Promise<Buffer> {
  return renderPdf(
    {
      size: 'A4',
      layout: 'landscape',
      margin: 0,
      info: {
        Title: `Certificate of completion — ${content.courseTitle}`,
        Author: content.appName,
        Subject: content.code,
      },
    },
    (doc) => {
      const { width, height } = doc.page;
      const centerX = width / 2;

      // Frame
      doc
        .rect(24, 24, width - 48, height - 48)
        .lineWidth(3)
        .stroke(COLORS.accent);
      doc
        .rect(36, 36, width - 72, height - 72)
        .lineWidth(1)
        .stroke(COLORS.border);

      centeredText(doc, content.appName, {
        y: 70,
        size: 18,
        color: COLORS.accent,
        centerX,
      });
      centeredText(doc, 'Certificate of Completion', {
        y: 110,
        size: 40,
        bold: true,
        centerX,
      });
      centeredText(doc, 'This is to certify that', {
        y: 185,
        size: 16,
        color: COLORS.muted,
        centerX,
      });
      centeredText(doc, content.studentName, {
        y: 215,
        size: 38,
        bold: true,
        centerX,
      });
      doc
        .moveTo(centerX - 180, 280)
        .lineTo(centerX + 180, 280)
        .lineWidth(1)
        .stroke(COLORS.border);
      centeredText(doc, 'has successfully completed the course', {
        y: 295,
        size: 16,
        color: COLORS.muted,
        centerX,
      });
      centeredText(doc, content.courseTitle, {
        y: 325,
        size: 28,
        bold: true,
        centerX,
      });

      if (content.instructorName) {
        centeredText(doc, `Instructor: ${content.instructorName}`, {
          y: 385,
          size: 15,
          color: COLORS.muted,
          centerX,
        });
      }

      const issued = content.issuedAt.toISOString().slice(0, 10);
      centeredText(doc, `Issued on ${issued}`, { y: 430, size: 14, centerX });
      centeredText(doc, `Certificate ID: ${content.code}`, {
        y: 470,
        size: 12,
        color: COLORS.muted,
        centerX,
      });
      centeredText(doc, `Verify at ${content.verifyUrl}`, {
        y: 490,
        size: 11,
        color: COLORS.accent,
        centerX,
      });
    },
  );
}
