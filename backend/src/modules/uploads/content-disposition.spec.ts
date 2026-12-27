import { attachmentDisposition } from './content-disposition';

describe('attachmentDisposition', () => {
  it('keeps plain ASCII names as they are', () => {
    expect(attachmentDisposition('Lesson 1 notes.pdf')).toBe(
      'attachment; filename="Lesson 1 notes.pdf"',
    );
  });

  it('encodes non-Latin names in filename* with an ASCII fallback', () => {
    const header = attachmentDisposition('ملخص الدرس.pdf');
    expect(header).toBe(
      `attachment; filename="_ _.pdf"; filename*=UTF-8''${encodeURIComponent('ملخص الدرس.pdf')}`,
    );
    // Only Latin-1 characters: valid as an HTTP header value
    expect(/^[\x20-\x7e]*$/.test(header)).toBe(true);
  });

  it('neutralises quotes, slashes and line breaks', () => {
    expect(attachmentDisposition('a"b\\c/d\r\ne.pdf')).toBe(
      'attachment; filename="a_b_c_d__e.pdf"',
    );
    expect(attachmentDisposition("l'été (v2)*.pdf")).toBe(
      `attachment; filename="l'_t_ (v2)*.pdf"; filename*=UTF-8''l%27%C3%A9t%C3%A9%20%28v2%29%2A.pdf`,
    );
    expect(attachmentDisposition('   ')).toBe(
      'attachment; filename="download"',
    );
  });
});
