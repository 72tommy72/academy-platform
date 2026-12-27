import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Award, Download, ExternalLink, ShieldCheck } from 'lucide-react';
import { certificates as certsApi, downloadFile } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, EmptyState, ErrorState, Skeleton, useToast } from '../components/ui';
import { formatDate } from '../lib/format';

export function CertificatesPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const list = useQuery({ queryKey: ['certificates', 'mine'], queryFn: () => certsApi.mine({ limit: 24 }) });

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast(t('certificates.copied'), 'success');
    } catch {
      toast(url, 'neutral');
    }
  };

  return (
    <div className="mx-auto max-w-[1180px] space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-ink">{t('certificates.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('certificates.subtitle')}</p>
      </header>

      {list.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-52 w-full" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState onRetry={() => list.refetch()} retryLabel={t('common.retry')} />
      ) : !list.data || list.data.data.length === 0 ? (
        <EmptyState
          icon={<Award size={22} />}
          title={t('certificates.emptyTitle')}
          body={t('certificates.emptyBody')}
          action={
            <Button variant="secondary" onClick={() => (window.location.href = '/my-learning')}>
              {t('certificates.goLearning')}
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.data.data.map((certificate) => (
            <article key={certificate.id} className="card overflow-hidden">
              <div className="relative bg-gradient-to-br from-brand to-brand-dark px-5 py-6 text-white">
                <div className="absolute inset-3 rounded-[10px] border border-white/25" />
                <p className="relative text-[11px] uppercase tracking-wide text-white/70">{t('certificates.certificate')}</p>
                <h2 className="relative mt-2 line-clamp-2 text-lg font-bold leading-7">{certificate.courseTitle}</h2>
                <p className="relative mt-1 text-xs text-white/80">
                  {formatDate(certificate.issuedAt, locale)}
                </p>
              </div>
              <div className="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-ink-soft">{t('certificates.code')}</span>
                  <span className="num rounded-md bg-surface px-2 py-1 text-[11px] font-semibold text-ink" dir="ltr">
                    {certificate.code}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void downloadFile(`/certificates/${certificate.id}/pdf`, `certificate-${certificate.code}.pdf`)}
                  >
                    <Download size={15} />
                    {t('certificates.download')}
                  </Button>
                  <Link to={`/certificates/${certificate.code}`}>
                    <Button size="sm" variant="ghost">
                      <ExternalLink size={15} />
                      {t('certificateView.open')}
                    </Button>
                  </Link>
                  <Button size="sm" variant="ghost" onClick={() => copyLink(certificate.verifyUrl)}>
                    <ExternalLink size={15} />
                    {t('certificates.copyLink')}
                  </Button>
                </div>
                <p className="flex items-center gap-1.5 text-[11px] text-ink-soft">
                  <ShieldCheck size={13} className="text-success" />
                  {t('certificates.verifiedNote')}
                </p>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
