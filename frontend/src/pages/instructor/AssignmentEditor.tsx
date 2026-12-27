import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, FileText, Info, Paperclip, Trash2 } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { teaching } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, ErrorState, Field, Input, Skeleton, Textarea, useToast } from '../../components/ui';
import { arNoun } from '../../lib/plural';

function fileSize(bytes?: number) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AssignmentEditorPage() {
  const { courseId = '', lessonId = '' } = useParams();
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const resourceInput = useRef<HTMLInputElement>(null);

  const lesson = useQuery({ queryKey: ['lesson', 'edit', lessonId], queryFn: () => teaching.lesson(lessonId) });
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');

  useEffect(() => {
    const data = lesson.data;
    if (!data) return;
    setTitle(data.title);
    setInstructions(data.content ?? '');
  }, [lesson.data]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['lesson', 'edit', lessonId] });
    void queryClient.invalidateQueries({ queryKey: ['curriculum', courseId] });
    void queryClient.invalidateQueries({ queryKey: ['course', 'checklist', courseId] });
  };
  const fail = (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger');

  const save = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('title', title.trim());
      form.append('content', instructions);
      form.append('isFreePreview', String(lesson.data?.isFreePreview ?? false));
      return teaching.saveLesson(lessonId, form);
    },
    onSuccess: () => {
      refresh();
      toast(t('instructor.assignment.saved'), 'success');
    },
    onError: fail,
  });

  const addResource = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return teaching.addResource(lessonId, form);
    },
    onSuccess: () => {
      refresh();
      toast(t('instructor.lesson.resourceAdded'), 'success');
    },
    onError: fail,
  });

  const dropResource = useMutation({
    mutationFn: (resourceId: string) => teaching.removeResource(lessonId, resourceId),
    onSuccess: refresh,
    onError: fail,
  });

  if (lesson.isLoading) return <Skeleton className="h-80 w-full" />;
  if (lesson.isError || !lesson.data) {
    return <ErrorState message={t('common.error')} onRetry={() => lesson.refetch()} retryLabel={t('common.retry')} />;
  }
  const data = lesson.data;
  const instructionsOk = instructions.trim().length > 0;

  return (
    <div className="animate-fade-up mx-auto max-w-[1180px]">
      <Link to={`/instructor/courses/${courseId}/curriculum`} className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline">
        <ArrowRight size={13} className="rtl:rotate-180" /> {t('instructor.curriculum.title')}
      </Link>

      <div className="mt-1.5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold">{t('instructor.assignment.title')}</h1>
          <p dir="auto" className="text-[12px] text-ink-mute">{data.title}</p>
        </div>
        <Button loading={save.isPending} disabled={!title.trim()} onClick={() => save.mutate()}>
          {t('instructor.assignment.save')}
        </Button>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-3">
          <section className="card space-y-3 p-4">
            <Field label={t('instructor.assignment.lessonTitle')}>
              <Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} />
            </Field>
            <Field
              label={t('instructor.assignment.instructions')}
              hint={t('instructor.assignment.instructionsHint')}
              error={!instructionsOk ? t('instructor.assignment.instructionsRequired') : undefined}
            >
              <Textarea
                rows={Math.min(26, Math.max(9, instructions.split('\n').length + 2))}
                className="pb-4 leading-relaxed"
                placeholder={t('instructor.assignment.instructionsPlaceholder')}
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
              />
            </Field>
          </section>

          <section className="card p-4">
            <h2 className="mb-1 flex items-center gap-1.5 text-[14px] font-semibold">
              <Paperclip size={15} /> {t('instructor.assignment.attachments')}
            </h2>
            <p className="mb-2 text-[11.5px] text-ink-mute">{t('instructor.assignment.attachmentsHint')}</p>
            {data.resources?.length ? (
              <ul className="divide-y divide-surface-line">
                {data.resources.map((resource) => (
                  <li key={resource.id} className="flex items-center gap-2 py-2">
                    <FileText size={14} className="shrink-0 text-ink-faint" />
                    <a
                      href={resource.url}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 truncate text-[12.5px] text-ink hover:text-brand hover:underline"
                    >
                      {resource.fileName ?? resource.name ?? resource.url}
                    </a>
                    {resource.byteSize ?? resource.size ? (
                      <span className="num shrink-0 text-[11px] text-ink-faint">{fileSize(resource.byteSize ?? resource.size)}</span>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('instructor.lesson.removeResource')}
                      loading={dropResource.isPending && dropResource.variables === resource.id}
                      onClick={() => dropResource.mutate(resource.id)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-ink-mute">{t('instructor.assignment.noAttachments')}</p>
            )}
            <Button className="mt-2" variant="secondary" size="sm" loading={addResource.isPending} onClick={() => resourceInput.current?.click()}>
              <Paperclip size={14} /> {t('instructor.assignment.addAttachment')}
            </Button>
            <input
              ref={resourceInput}
              type="file"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) addResource.mutate(file);
                event.target.value = '';
              }}
            />
          </section>

          <div className="flex items-start gap-2 rounded-xl border border-brand/25 bg-brand/5 px-3.5 py-3 text-[12px] leading-relaxed text-ink-soft">
            <Info size={15} className="mt-0.5 shrink-0 text-brand" />
            <p>{t('instructor.assignment.handInInfo')}</p>
          </div>
        </div>

        <div className="space-y-3">
          <section className="card p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[13.5px] font-semibold">{t('instructor.assignment.preview')}</h2>
              <Badge tone="neutral">{t('lesson.type.assignment')}</Badge>
            </div>
            <p className="mb-2 text-[11px] text-ink-faint">{t('instructor.assignment.previewHint')}</p>
            <div className="rounded-xl border border-surface-line bg-surface/50 p-3">
              <p className="text-[13px] font-semibold text-ink">{title || t('instructor.assignment.untitled')}</p>
              {instructions.trim() ? (
                <div className="mt-1.5 space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
                  {instructions
                    .split(/\n{2,}/)
                    .slice(0, 5)
                    .map((block, index) => {
                      const heading = /^#{1,6}\s+/.test(block.trim());
                      return (
                        <p key={index} className={heading ? 'bidi-plain font-semibold text-ink' : 'bidi-plain'}>
                          {block.trim().replace(/^#{1,6}\s+/, '').replace(/^[-*]\s+/, '• ')}
                        </p>
                      );
                    })}
                  {instructions.length > 400 ? <p className="text-ink-faint">…</p> : null}
                </div>
              ) : (
                <p className="mt-1.5 text-[12px] text-ink-faint">{t('instructor.assignment.noInstructions')}</p>
              )}
              {data.resources?.length ? (
                <p className="mt-2 flex items-center gap-1 text-[11.5px] text-ink-mute">
                  <Paperclip size={12} /> {t('instructor.assignment.fileCount', { count: data.resources.length, noun: arNoun(data.resources.length, 'file') })}
                </p>
              ) : null}
              <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-surface-line pt-2.5">
                <span className="rounded-lg bg-white px-2 py-1 text-[11px] text-ink-mute ring-1 ring-surface-line">{t('instructor.assignment.handInText')}</span>
                <span className="rounded-lg bg-white px-2 py-1 text-[11px] text-ink-mute ring-1 ring-surface-line">{t('instructor.assignment.handInLink')}</span>
                <span className="rounded-lg bg-white px-2 py-1 text-[11px] text-ink-mute ring-1 ring-surface-line">{t('instructor.assignment.handInFile')}</span>
              </div>
            </div>
          </section>

          <section className="card p-4">
            <h2 className="mb-2 text-[13.5px] font-semibold">{t('instructor.assignment.readiness')}</h2>
            <ul className="space-y-1.5 text-[11.5px]">
              <li className="flex items-start gap-1.5">
                <Check size={13} className={title.trim() ? 'text-success' : 'text-danger'} />
                <span className={title.trim() ? 'text-ink-soft' : 'text-danger'}>{t('instructor.assignment.checkTitle')}</span>
              </li>
              <li className="flex items-start gap-1.5">
                <Check size={13} className={instructionsOk ? 'text-success' : 'text-danger'} />
                <span className={instructionsOk ? 'text-ink-soft' : 'text-danger'}>{t('instructor.assignment.checkInstructions')}</span>
              </li>
            </ul>
            <Link
              to={`/instructor/courses/${courseId}/submit`}
              className="mt-3 inline-block text-[12px] font-medium text-brand hover:underline"
            >
              {t('instructor.checklist.openPage')}
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}
