import { renderCertificatePdf } from './certificate-pdf';

describe('renderCertificatePdf', () => {
  it('renders Arabic names and titles, diacritics included', async () => {
    // "مُحمّد" and "شكرًا" used to crash fontkit's mark positioning (HTTP 500)
    const pdf = await renderCertificatePdf({
      appName: 'منصة التعلّم',
      studentName: 'مُحمّد حاتم',
      courseTitle: 'NestJS مِن الصفر (شكرًا)',
      instructorName: 'أحمد عليّ',
      issuedAt: new Date('2026-09-24T12:00:00Z'),
      code: 'LMS-ABCD-EFGH',
      verifyUrl: 'https://learn.example.com/certificates/LMS-ABCD-EFGH',
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(5000);
  });
});
