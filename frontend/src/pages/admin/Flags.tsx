
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, RotateCcw } from 'lucide-react';
import { administration, type FeatureFlag } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, MixedValue, Skeleton, Switch, Table, Td, Th, useToast } from '../../components/ui';
import { formatDateTime } from '../../lib/format';

export function AdminFlagsPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const flags = useQuery({ queryKey: ['admin', 'flags'], queryFn: () => administration.featureFlags() });

  const save = useMutation({
    mutationFn: (flag: FeatureFlag) => administration.saveFlag(flag.key, { enabled: flag.enabled }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'flags'] });
      toast(t('admin.flags.saved'), 'success');
      setBusy(null);
    },
  });

  const reset = useMutation({
    mutationFn: (key: string) => administration.clearFlag(key),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'flags'] });
      toast(t('admin.flags.saved'), 'success');
    },
  });

  const rows = flags.data ?? [];
  // The API ships the description in English; the known flags have their own copy.
  const describe = (flag: FeatureFlag) => {
    const translate = t as unknown as (key: string) => string;
    const key = `admin.flags.desc.${flag.key}`;
    const translated = translate(key);
    return translated === key ? flag.description : translated;
  };

  return (
    <div className="animate-fade-up space-y-3">
      <div>
        <h1 className="text-[18px] font-bold">{t('admin.flags.title')}</h1>
        <p className="text-[12.5px] text-ink-mute">{t('admin.flags.subtitle')}</p>
      </div>

      <div className="card overflow-hidden">
        {flags.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : flags.isError ? (
          <div className="p-4">
            <ErrorState message={t('common.error')} onRetry={() => flags.refetch()} />
          </div>
        ) : rows.length ? (
          <Table>
            <thead>
              <tr>
                <Th>{t('admin.flags.key')}</Th>
                <Th>{t('admin.flags.description')}</Th>
                <Th>{t('admin.flags.state')}</Th>
                <Th>{t('admin.flags.updated')}</Th>
                <Th className="text-end">{t('admin.users.actions')}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((flag) => (
                <tr key={flag.key}>
                  <Td>
                    <span dir="ltr" className="num text-[12px] font-medium text-ink">
                      {flag.key}
                    </span>
                  </Td>
                  <Td className="max-w-[380px]">
                    <p className="text-[12px] text-ink-soft">
                      <MixedValue text={describe(flag)} />
                    </p>
                  </Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={flag.enabled}
                        label={flag.key}
                        onChange={(next) => {
                          setBusy(flag.key);
                          save.mutate({ ...flag, enabled: next });
                        }}
                      />
                      <Badge tone={flag.enabled ? 'success' : 'neutral'}>
                        {flag.enabled ? t('admin.flags.on') : t('admin.flags.off')}
                      </Badge>
                      {flag.overridden ? <Badge tone="warning">{t('admin.flags.overridden')}</Badge> : null}
                    </div>
                  </Td>
                  <Td className="num whitespace-nowrap text-[11.5px] text-ink-soft">
                    {flag.updatedAt ? (
                      formatDateTime(flag.updatedAt, locale)
                    ) : (
                      <span className="text-ink-faint" title={t('admin.flags.never')}>
                        —
                      </span>
                    )}
                  </Td>
                  <Td>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!flag.overridden}
                      loading={busy === flag.key && reset.isPending}
                      onClick={() => reset.mutate(flag.key)}
                    >
                      <RotateCcw size={13} /> {t('admin.flags.reset')}
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <div className="p-6">
            <EmptyState icon={<Flag />} title={t('admin.flags.empty')} body={t('admin.flags.emptyHint')} />
          </div>
        )}
      </div>
    </div>
  );
}
