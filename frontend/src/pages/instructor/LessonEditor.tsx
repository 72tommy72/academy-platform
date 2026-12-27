import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FileText, Paperclip, Trash2, Upload, Video } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { teaching } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, ErrorState, Field, Input, Skeleton, Switch, Textarea, useToast } from '../../components/ui';

function fileSize(bytes?: number) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LessonEditorPage() {
  const { courseId = '', lessonId = '' } = useParams();
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const videoInput = useRef<HTMLInputElement>(null);
  const resourceInput = useRef<HTMLInputElement>(null);

  const lesson = useQuery({ queryKey: ['lesson', 'edit', lessonId], queryFn: () => teaching.lesson(lessonId) });
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isFreePreview, setFreePreview] = useState(false);

  useEffect(() => {
    const data = lesson.data;
    if (!data) return;
    setTitle(data.title);
    setContent(data.content ?? '');
    setFreePreview(data.isFreePreview);
  }, [lesson.data]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['lesson', 'edit', lessonId] });
    void queryClient.invalidateQueries({ queryKey: ['curriculum', courseId] });
  };
  const fail = (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger');

  const save = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('title', title.trim());
      form.append('content', content);
      form.append('isFreePreview', String(isFreePreview));
      return teaching.saveLesson(lessonId, form);
    },
    onSuccess: () => {
      refresh();
      toast(t('instructor.lesson.saved'), 'success');
    },
    onError: fail,
  });

  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('video', file);
      return teaching.saveLesson(lessonId, form);
    },
    onSuccess: () => {
      refresh();
      toast(t('instructor.lesson.videoUploaded'), 'success');
    },
    onError: fail,
  });

  const removeVideo = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('removeVideo', 'true');
      return teaching.saveLesson(lessonId, form);
    },
    onSuccess: refresh,
    onError: fail,
  });

  const addResource = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return teaching.addResource(lessonId, form);
    },
    onSuccess: refresh,
    onError: fail,
  });

  const dropResource = useMutation({
    mutationFn: (resourceId: string) => teaching.removeResource(lessonId, resourceId),
    onSuccess: refresh,
    onError: fail,
  });

  if (lesson.isLoading) return <Skeleton className="h-72 w-full" />;
  if (lesson.isError || !lesson.data) {
    return <ErrorState message={t('common.error')} onRetry={() => lesson.refetch()} retryLabel={t('common.retry')} />;
  }

  const data = lesson.data;
  const playable = data.hlsUrl || data.videoUrl;

  return (
    <div className="animate-fade-up mx-auto max-w-[1080px]">
      <Link
        to={`/instructor/courses/${courseId}/curriculum`}
        className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline"
      >
        <ArrowRight size={13} className="rtl:rotate-180" /> {t('instructor.curriculum.title')}
      </Link>

      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <h1 className="text-[20px] font-bold">{t('instructor.lesson.title')}</h1>
        <Badge tone="neutral">{t(`lesson.type.${data.type}` as 'lesson.type.video')}</Badge>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_300px]">
        <div className="space-y-4">
          <section className="card p-4">
            <div className="space-y-3">
              <Field label={t('instructor.lesson.lessonTitle')}>
                <Input value={title} onChange={(event) => setTitle(event.target.value)} />
              </Field>
              <Field
                label={data.type === 'article' ? t('instructor.lesson.body') : t('instructor.lesson.notes')}
                hint={t('instructor.lesson.notesHint')}
              >
                <Textarea
                  rows={Math.min(30, Math.max(8, content.split('\n').length + 2))}
                  className="pb-4 leading-relaxed"
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                />
              </Field>
            </div>
          </section>

          {data.type === 'video' ? (
            <section className="card p-4">
              <h2 className="mb-3 flex items-center gap-1.5 text-[14px] font-semibold">
                <Video size={15} /> {t('instructor.lesson.video')}
              </h2>
              {playable ? (
                <div className="space-y-2.5">
                  <video
                    className="aspect-video w-full rounded-xl bg-black"
                    src={data.hlsUrl ?? data.videoUrl ?? undefined}
                    controls
                    playsInline
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" size="sm" loading={upload.isPending} onClick={() => videoInput.current?.click()}>
                      <Upload size={14} /> {t('instructor.lesson.replaceVideo')}
                    </Button>
                    <Button variant="ghost" size="sm" loading={removeVideo.isPending} onClick={() => removeVideo.mutate()}>
                      <Trash2 size={14} /> {t('instructor.lesson.removeVideo')}
                    </Button>
                    {data.hlsStatus ? (
                      <span className="text-[11px] text-ink-faint">
                        {t('instructor.lesson.processing')}: {data.hlsStatus}
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => videoInput.current?.click()}
                  className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-surface-line bg-surface/60 px-4 py-10 text-ink-mute transition hover:border-brand/40 hover:text-brand"
                >
                  <Upload size={22} />
                  <span className="text-[12.5px] font-medium">{upload.isPending ? t('instructor.lesson.uploading') : t('instructor.lesson.uploadHint')}</span>
                  <span className="text-[11px] text-ink-faint">{t('instructor.lesson.uploadFormats')}</span>
                </button>
              )}
              <input
                ref={videoInput}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) upload.mutate(file);
                  event.target.value = '';
                }}
              />
            </section>
          ) : null}

          <section className="card p-4">
            <h2 className="mb-2 flex items-center gap-1.5 text-[14px] font-semibold">
              <Paperclip size={15} /> {t('instructor.lesson.resources')}
            </h2>
            {data.resources?.length ? (
              <ul className="divide-y divide-surface-line">
                {data.resources.map((resource) => (
                  <li key={resource.id} className="flex items-center gap-2 py-2">
                    <FileText size={14} className="shrink-0 text-ink-faint" />
                    <a
                      href={resource.url}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 truncate text-[12.5px] text-ink hover:text-brand"
                    >
                      {resource.fileName ?? resource.name ?? resource.url}
                    </a>
                    <span className="num shrink-0 text-[11px] text-ink-faint">{fileSize(resource.byteSize ?? resource.size)}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={dropResource.isPending}
                      onClick={() => dropResource.mutate(resource.id)}
                      aria-label={t('instructor.curriculum.removeLesson')}
                    >
                      <Trash2 size={13} />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-ink-mute">{t('instructor.lesson.noResources')}</p>
            )}
            <div className="mt-2.5">
              <Button variant="secondary" size="sm" loading={addResource.isPending} onClick={() => resourceInput.current?.click()}>
                <Paperclip size={14} /> {t('instructor.lesson.addResource')}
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
            </div>
          </section>
        </div>

        <div className="space-y-4">
          <section className="card p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[13px] font-semibold">{t('instructor.curriculum.freePreview')}</p>
                <p className="mt-0.5 text-[11px] text-ink-mute">{t('instructor.lesson.freePreviewHint')}</p>
              </div>
              <Switch checked={isFreePreview} onChange={setFreePreview} label={t('instructor.curriculum.freePreview')} />
            </div>
          </section>

          {data.type === 'quiz' ? (
            <section className="card p-4">
              <p className="text-[13px] font-semibold">{t('instructor.quiz.title')}</p>
              <p className="mt-0.5 text-[11px] text-ink-mute">{t('instructor.lesson.quizHint')}</p>
              <Link to={`/instructor/courses/${courseId}/lessons/${lessonId}/quiz`} className="mt-2 inline-block">
                <Button variant="secondary" size="sm">
                  {t('instructor.quiz.open')}
                </Button>
              </Link>
            </section>
          ) : null}
          {data.type === 'assignment' ? (
            <section className="card p-4">
              <p className="text-[13px] font-semibold">{t('lesson.type.assignment')}</p>
              <p className="mt-0.5 text-[11px] text-ink-mute">{t('instructor.lesson.assignmentHint')}</p>
              <Link to={`/instructor/courses/${courseId}/lessons/${lessonId}/assignment`} className="mt-2 inline-block">
                <Button variant="secondary" size="sm">
                  {t('instructor.assignment.open')}
                </Button>
              </Link>
            </section>
          ) : null}

          <Button className="w-full" loading={save.isPending} disabled={title.trim().length < 2} onClick={() => save.mutate()}>
            {t('common.save')}
          </Button>
        </div>
      </div>
    </div>
  );
}
