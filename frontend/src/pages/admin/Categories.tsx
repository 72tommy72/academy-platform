
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderTree, Pencil, Plus, Trash2 } from 'lucide-react';
import { administration, type AdminCategory } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  MixedValue,
  Modal,
  Skeleton,
  Table,
  Td,
  Th,
  useToast,
} from '../../components/ui';
import { arNoun } from '../../lib/plural';
import { categoryLabel } from '../../lib/format';

export function AdminCategoriesPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [editing, setEditing] = useState<AdminCategory | null>(null);
  const [editName, setEditName] = useState('');
  const [editNameAr, setEditNameAr] = useState('');
  const [removing, setRemoving] = useState<AdminCategory | null>(null);

  const categories = useQuery({ queryKey: ['admin', 'categories'], queryFn: () => administration.categories() });

  const refresh = (message: string) => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'categories'] });
    void queryClient.invalidateQueries({ queryKey: ['categories'] });
    setEditing(null);
    setRemoving(null);
    setName('');
    setNameAr('');
    toast(message, 'success');
  };

  const create = useMutation({
    mutationFn: () => administration.createCategory({ name: name.trim(), nameAr: nameAr.trim() || undefined }),
    onSuccess: () => refresh(t('admin.categories.saved')),
  });
  const rename = useMutation({
    mutationFn: () => administration.updateCategory(editing!.id, { name: editName.trim(), nameAr: editNameAr.trim() }),
    onSuccess: () => refresh(t('admin.categories.saved')),
  });
  const remove = useMutation({
    mutationFn: () => administration.removeCategory(removing!.id),
    onSuccess: () => refresh(t('admin.categories.removed')),
  });

  const rows = categories.data ?? [];

  return (
    <div className="animate-fade-up space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold">{t('admin.categories.title')}</h1>
          <p className="num text-[12.5px] text-ink-mute">{t('common.results', { count: rows.length, noun: arNoun(rows.length, 'result') })}</p>
        </div>
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim().length > 1) create.mutate();
          }}
        >
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('admin.categories.newPlaceholder')}
            className="!w-56 !py-2 !text-[12.5px]"
          />
          <Input
            value={nameAr}
            onChange={(event) => setNameAr(event.target.value)}
            placeholder={t('admin.categories.nameAr')}
            dir="rtl"
            className="!w-56 !py-2 !text-[12.5px]"
          />
          <Button disabled={name.trim().length < 2} loading={create.isPending}>
            <Plus size={14} /> {t('admin.categories.add')}
          </Button>
        </form>
      </div>

      <div className="card overflow-hidden">
        {categories.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : categories.isError ? (
          <div className="p-4">
            <ErrorState message={t('common.error')} onRetry={() => categories.refetch()} />
          </div>
        ) : rows.length ? (
          <Table>
            <thead>
              <tr>
                <Th>{t('admin.categories.name')}</Th>
                <Th>{t('admin.categories.courses')}</Th>
                <Th className="text-end">{t('admin.users.actions')}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((category) => (
                <tr key={category.id}>
                  <Td className="text-[12.5px] text-ink">
                    <MixedValue text={categoryLabel(category, locale)} />
                    {category.nameAr ? (
                      <p className="text-[11px] text-ink-faint">
                        <MixedValue text={locale === 'ar' ? category.name : category.nameAr} />
                      </p>
                    ) : null}
                  </Td>
                  <Td>
                    <Badge tone="neutral">
                      {t('admin.categories.count', { count: category.coursesCount ?? 0, noun: arNoun(category.coursesCount ?? 0, 'course') })}
                    </Badge>
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEditing(category);
                          setEditName(category.name);
                          setEditNameAr(category.nameAr ?? '');
                        }}
                      >
                        <Pencil size={13} /> {t('admin.categories.rename')}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setRemoving(category)}>
                        <Trash2 size={13} /> {t('admin.categories.remove')}
                      </Button>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <div className="p-6">
            <EmptyState icon={<FolderTree />} title={t('admin.categories.empty')} body={t('admin.categories.emptyHint')} />
          </div>
        )}
      </div>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={t('admin.categories.rename')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button disabled={editName.trim().length < 2} loading={rename.isPending} onClick={() => rename.mutate()}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <Field label={t('admin.categories.name')}>
          <Input value={editName} onChange={(event) => setEditName(event.target.value)} />
        </Field>
        <Field label={t('admin.categories.nameAr')}>
          <Input dir="rtl" value={editNameAr} onChange={(event) => setEditNameAr(event.target.value)} />
        </Field>
      </Modal>

      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t('admin.categories.remove')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
              {t('admin.categories.remove')}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">{t('admin.categories.removeNote')}</p>
      </Modal>
    </div>
  );
}
