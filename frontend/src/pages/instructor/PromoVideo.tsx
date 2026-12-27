import { useState } from 'react';
import { Film, Play } from 'lucide-react';
import { useI18n } from '../../lib/i18n';
import { Button, Modal } from '../../components/ui';

export type PromoLesson = {
  id: string;
  title: string;
  section: string;
  isFreePreview: boolean;
  durationSeconds: number | null;
  videoUrl?: string | null;
};

function duration(seconds: number | null) {
  if (!seconds) return null;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function PromoVideoCard({
  lessons,
  selected,
  onChange,
}: {
  lessons: PromoLesson[];
  selected: string | null;
  onChange: (id: string | null) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string | null>(selected);

  const freePreviews = lessons.filter((lesson) => lesson.isFreePreview);
  const current = lessons.find((lesson) => lesson.id === selected) ?? null;
  const preview = freePreviews.find((lesson) => lesson.id === pick) ?? freePreviews[0] ?? null;



  return (
    <>
      <section className="card p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold text-ink">{t('promo.title')}</h2>
            <p className="mt-1 text-[11.5px] leading-5 text-ink-mute">{t('promo.hint')}</p>
          </div>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/10 text-brand">
            <Film size={16} />
          </span>
        </div>

        {current ? (
          <div className="mt-3 flex items-center gap-3 rounded-xl bg-surface-soft p-2">
            <span className="relative grid h-12 w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-ink/5">
              <Play size={16} className="text-ink-faint" />
            </span>
            <span className="min-w-0">
              <span dir="auto" className="block truncate text-[12.5px] font-medium text-ink">{current.title}</span>
              <span className="block text-[11px] text-ink-mute">{current.section}</span>
            </span>
          </div>
        ) : (
          <p className="mt-3 rounded-xl bg-surface-soft px-3 py-2.5 text-[11.5px] leading-5 text-ink-mute">
            {freePreviews.length ? t('promo.none') : t('promo.emptyState')}
          </p>
        )}

        <div className="mt-3 flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={!freePreviews.length}
            onClick={() => {
              setPick(selected);
              setOpen(true);
            }}
          >
            {t('promo.choose')}
          </Button>
          {current ? (
            <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
              {t('promo.remove')}
            </Button>
          ) : null}
        </div>
      </section>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('promo.modalTitle')}
        wide
        footer={
          <div className="flex items-center justify-between gap-2">
            {current ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
              >
                {t('promo.remove')}
              </Button>
            ) : (
              <span />
            )}
            <span className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                size="sm"
                disabled={!pick}
                onClick={() => {
                  onChange(pick);
                  setOpen(false);
                }}
              >
                {t('promo.use')}
              </Button>
            </span>
          </div>
        }
      >
        {freePreviews.length ? (
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_260px]">
            <ul className="max-h-[320px] space-y-1 overflow-y-auto pe-1">
              {freePreviews.map((lesson) => (
                <li key={lesson.id}>
                  <label
                    className={`flex cursor-pointer items-center gap-3 rounded-xl border px-2.5 py-2 ${
                      pick === lesson.id ? 'border-brand bg-brand/5' : 'border-surface-line'
                    }`}
                  >
                    <input
                      type="radio"
                      name="promo-lesson"
                      checked={pick === lesson.id}
                      onChange={() => setPick(lesson.id)}
                      className="accent-brand"
                    />
                    <span className="relative grid h-10 w-16 shrink-0 place-items-center rounded-md bg-ink/5">
                      <Play size={14} className="text-ink-faint" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span dir="auto" className="block truncate text-[12.5px] font-medium text-ink">{lesson.title}</span>
                      <span className="block text-[11px] text-ink-mute">
                        {lesson.section}
                        {duration(lesson.durationSeconds) ? ` · ${duration(lesson.durationSeconds)}` : ''}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>

            <div className="rounded-xl bg-surface-soft p-3">
              <p className="text-[11.5px] font-semibold text-ink">{t('promo.preview')}</p>
              <div className="mt-2 grid h-32 place-items-center rounded-lg bg-ink/5 px-3 text-center text-[11px] leading-5 text-ink-mute">
                {t('promo.previewOnPage')}
              </div>
              <p dir="auto" className="mt-2 text-[11.5px] font-medium text-ink">{preview?.title}</p>
              <p className="text-[11px] text-ink-mute">
                {preview?.section}
                {duration(preview?.durationSeconds ?? null) ? ` · ${duration(preview?.durationSeconds ?? null)}` : ''}
              </p>
            </div>
          </div>
        ) : (
          <p className="rounded-xl bg-surface-soft px-3 py-3 text-[12px] leading-6 text-ink-soft">{t('promo.emptyState')}</p>
        )}
      </Modal>
    </>
  );
}
