import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Download, Printer, Share2, ShieldCheck, ShieldX } from 'lucide-react';
import { API_BASE, certificates as certsApi } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, Skeleton, useToast } from '../components/ui';
import { formatDate } from '../lib/format';

/** Public verification page: anyone with the code (or the QR) can open it cold. */
export function CertificateViewPage() {
  const { code = '' } = useParams();
  const { t, locale } = useI18n();
  const toast = useToast();

  const cert = useQuery({
    queryKey: ['certificate-verify', code],
    queryFn: () => certsApi.verify(code),
    retry: false,
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast(t('certificates.copied'), 'success');
    } catch {
      toast(window.location.href, 'neutral');
    }
  };

  if (cert.isLoading) {
    return (
      <div className="mx-auto max-w-[900px] px-4 py-10">
        <Skeleton className="h-[420px] w-full" />
      </div>
    );
  }

  if (cert.isError || !cert.data?.valid) {
    return (
      <div className="mx-auto max-w-[640px] px-4 py-14 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-danger-soft text-danger">
          <ShieldX size={26} />
        </span>
        <h1 className="mt-4 text-[22px] font-bold text-ink">{t('certificateView.notFoundTitle')}</h1>
        <p className="mt-2 text-[13px] leading-6 text-ink-soft">{t('certificateView.notFoundBody', { code })}</p>
        <Link to="/" className="mt-5 inline-block">
          <Button variant="secondary">{t('certificateView.backHome')}</Button>
        </Link>
      </div>
    );
  }

  const certificate = cert.data;
  const qr = `${API_BASE}/certificates/verify/${encodeURIComponent(certificate.code)}/qr`;
  const pdf = `${API_BASE}/certificates/verify/${encodeURIComponent(certificate.code)}/pdf`;

  return (
    <div className="mx-auto max-w-[980px] px-4 py-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-2">
          <ShieldCheck className="text-success" size={20} />
          <p className="text-[13.5px] font-semibold text-ink">{t('certificateView.validTitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => void copy()}>
            <Share2 size={15} /> {t('certificates.copyLink')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => window.print()}>
            <Printer size={15} /> {t('certificateView.print')}
          </Button>
          <Button size="sm" onClick={() => (window.location.href = pdf)}>
            <Download size={15} /> {t('certificates.download')}
          </Button>
        </div>
      </div>

      <article className="relative overflow-hidden rounded-[20px] border-[3px] border-brand/70 bg-white p-1 print:border-2">
        <div className="rounded-[16px] border border-brand/25 px-6 py-9 text-center sm:px-12 sm:py-12">
          <p className="text-[13px] font-bold tracking-[.18em] text-brand">ACADEMY</p>
          <h1 className="mt-3 text-[26px] font-bold text-ink sm:text-[34px]">{t('certificateView.heading')}</h1>
          <p className="mt-6 text-[13px] text-ink-mute">{t('certificateView.certifies')}</p>
          <p dir="auto" className="mt-2 text-[26px] font-bold text-ink sm:text-[32px]">{certificate.studentName}</p>
          <div className="mx-auto mt-5 h-px w-56 bg-surface-line" />
          <p className="mt-5 text-[13px] text-ink-mute">{t('certificateView.completed')}</p>
          <p className="mt-1 text-[20px] font-semibold leading-8 text-ink sm:text-[24px]">{certificate.courseTitle}</p>
          {certificate.instructorName ? (
            <p className="mt-2 text-[12.5px] text-ink-mute">
              {t('certificateView.instructor')}:{' '}
              <span dir="ltr" className="inline-block">{certificate.instructorName}</span>
            </p>
          ) : null}

          <div className="mt-8 flex flex-wrap items-end justify-between gap-4 text-start">
            <div>
              <p className="text-[11px] text-ink-faint">{t('certificateView.issuedOn')}</p>
              <p className="mt-0.5 text-[13px] font-semibold text-ink">{formatDate(certificate.issuedAt, locale)}</p>
              <p className="mt-3 text-[11px] text-ink-faint">{t('certificates.code')}</p>
              <p className="num mt-0.5 text-[13px] font-semibold text-ink" dir="ltr">
                {certificate.code}
              </p>
            </div>
            <div className="text-center">
              <img
                src={qr}
                alt={t('certificateView.scan')}
                width={104}
                height={104}
                className="mx-auto h-[104px] w-[104px] rounded-md border border-surface-line bg-white p-1"
              />
              <p className="mt-1.5 text-[10.5px] text-ink-faint">{t('certificateView.scan')}</p>
            </div>
          </div>
        </div>
      </article>

      <p className="mt-4 text-center text-[11.5px] leading-6 text-ink-faint print:hidden">
        {t('certificateView.note')}
      </p>
    </div>
  );
}
