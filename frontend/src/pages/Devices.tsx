import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Laptop, LogOut, Smartphone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { account, type SessionRow } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Badge, Button, ErrorState, Modal, Skeleton, useToast } from '../components/ui';
import { formatDate, relative } from '../lib/format';

function browserName(ua: string) {
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\//.test(ua)) return 'Opera';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Safari\//.test(ua)) return 'Safari';
  return '';
}

function systemName(ua: string) {
  if (/Windows/.test(ua)) return 'Windows';
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (/Mac OS X/.test(ua)) return 'macOS';
  if (/Linux/.test(ua)) return 'Linux';
  return '';
}

function deviceName(row: SessionRow, locale: string) {
  if (row.deviceName) {
    return locale === 'ar' ? row.deviceName.replace(/ on /, ' على ') : row.deviceName;
  }
  const ua = row.userAgent ?? '';
  const parts = [browserName(ua), systemName(ua)].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
}

function isMobile(ua: string) {
  return /Android|iPhone|iPad|iPod/.test(ua);
}

function maskedIp(ip: string | null) {
  if (!ip) return '—';
  const clean = ip.replace('::ffff:', '');
  const parts = clean.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.x.x`;
  return clean;
}

export function DevicesPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [confirmAll, setConfirmAll] = useState(false);

  const sessions = useQuery({ queryKey: ['auth-sessions'], queryFn: () => account.sessions() });

  const endOne = useMutation({
    mutationFn: (id: string) => account.endSession(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
      toast(t('devices.signedOut'), 'success');
    },
  });

  const endAll = useMutation({
    mutationFn: () => account.logoutAll(),
    onSuccess: () => {
      setConfirmAll(false);
      void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
      toast(t('devices.signedOutAll'), 'success');
    },
  });

  // One row per browser profile: several refresh tokens for the same browser are the same device.
  const rows = [...(sessions.data ?? [])]
    .sort((a, b) => new Date(b.lastUsedAt).getTime() - new Date(a.lastUsedAt).getTime())
    .filter((row, index, all) => {
      const key = `${row.userAgent ?? ''}|${row.ip ?? ''}`;
      return all.findIndex((other) => `${other.userAgent ?? ''}|${other.ip ?? ''}` === key) === index;
    });
  const current = rows.find((row) => row.current) ?? rows[0];
  const others = rows.filter((row) => row.id !== current?.id);

  return (
    <div className="animate-fade-up space-y-3">
      <div>
        <Link to="/profile" className="text-[12px] font-medium text-brand hover:underline">
          ← {t('profile.title')}
        </Link>
        <h1 className="mt-1 text-[20px]">{t('devices.title')}</h1>
      </div>

      {sessions.isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : sessions.isError ? (
        <ErrorState message={t('common.error')} onRetry={() => sessions.refetch()} />
      ) : (
        <>
          {current ? (
            <div className="card border-brand/30 p-3.5">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
                  {isMobile(current.userAgent ?? '') ? <Smartphone size={18} /> : <Laptop size={18} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-[13.5px] font-semibold text-ink">{deviceName(current, locale)}</p>
                    <Badge tone="brand">{t('devices.thisDevice')}</Badge>
                  </div>
                  <p className="num mt-0.5 text-[11.5px] text-ink-mute">
                    {t('devices.signedInOn', { date: formatDate(current.createdAt, locale) })}
                  </p>
                  <p className="text-[11.5px] font-medium text-success">{t('devices.activeNow')}</p>
                </div>
              </div>
            </div>
          ) : null}

          {others.length ? (
            <div className="space-y-2">
              {others.map((row) => (
                <div key={row.id} className="card p-3.5">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface text-ink-mute">
                      {isMobile(row.userAgent ?? '') ? <Smartphone size={18} /> : <Laptop size={18} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold text-ink">{deviceName(row, locale)}</p>
                      <p className="text-[11.5px] text-ink-mute">
                        {t('devices.lastActive', { when: relative(row.lastUsedAt, locale) })}
                      </p>
                      <p className="num text-[11px] text-ink-faint" dir="ltr">
                        {maskedIp(row.ip)}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={endOne.isPending && endOne.variables === row.id}
                      onClick={() => endOne.mutate(row.id)}
                    >
                      {t('devices.signOut')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-card border border-dashed border-surface-line py-6 text-center text-[12.5px] text-ink-mute">
              {t('devices.onlyThis')}
            </p>
          )}

          <Button variant="danger" fullWidth onClick={() => setConfirmAll(true)}>
            <LogOut size={15} /> {t('devices.signOutAll')}
          </Button>
          <p className="text-center text-[11px] text-ink-mute">{t('devices.note')}</p>
        </>
      )}

      <Modal
        open={confirmAll}
        onClose={() => setConfirmAll(false)}
        title={t('devices.signOutAll')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmAll(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={endAll.isPending} onClick={() => endAll.mutate()}>
              {t('devices.signOutAll')}
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-ink-soft">{t('devices.confirmAll')}</p>
      </Modal>
    </div>
  );
}
