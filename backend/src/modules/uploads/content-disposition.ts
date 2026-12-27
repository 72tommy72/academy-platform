/**
 * `Content-Disposition: attachment` for any file name. HTTP headers must be
 * ISO-8859-1, so non-Latin names (Arabic...) go in `filename*` (RFC 6266 /
 * RFC 5987, UTF-8, percent-encoded) with an ASCII fallback in `filename`.
 * S3 refuses a signed download whose disposition isn't encoded like this.
 */
export function attachmentDisposition(fileName: string): string {
  const clean = fileName.replace(/[\r\n"\\/]/g, '_').trim() || 'download';
  const ascii = clean.replace(/[^\x20-\x7e]+/g, '_');
  if (ascii === clean) return `attachment; filename="${clean}"`;
  const encoded = encodeURIComponent(clean).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
