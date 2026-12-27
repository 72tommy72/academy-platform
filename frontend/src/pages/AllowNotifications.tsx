import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, BookOpen, MessageSquare } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { Button } from '../components/ui';

export function AllowNotificationsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);

  const examples = [
    { icon: BellRing, title: t('allowNotif.example1Title'), body: t('allowNotif.example1Body'), tone: 'bg-brand-soft text-brand' },
    { icon: MessageSquare, title: t('allowNotif.example2Title'), body: t('allowNotif.example2Body'), tone: 'bg-accent-soft text-warning' },
    { icon: BookOpen, title: t('allowNotif.example3Title'), body: t('allowNotif.example3Body'), tone: 'bg-success-soft text-success' },
  ];

  const ask = async () => {
    setAsking(true);
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        await Notification.requestPermission();
      }
    } finally {
      setAsking(false);
      navigate('/notifications');
    }
  };

  return (
    <div className="animate-fade-up mx-auto max-w-[460px]">
      <div className="flex flex-col items-center pt-4 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-brand-soft text-brand">
          <Bell size={28} />
        </span>
        <h1 className="mt-3 text-[21px] leading-tight">{t('allowNotif.title')}</h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-ink-mute">{t('allowNotif.subtitle')}</p>
      </div>

      <div className="mt-5 space-y-2">
        {examples.map((item) => (
          <div key={item.title} className="card flex items-start gap-3 p-3.5">
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${item.tone}`}>
              <item.icon size={16} />
            </span>
            <div className="min-w-0">
              <p dir="auto" className="text-[12.5px] font-semibold text-ink">{item.title}</p>
              <p dir="auto" className="text-[11.5px] leading-snug text-ink-mute">{item.body}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-5 space-y-2">
        <Button fullWidth size="lg" loading={asking} onClick={() => void ask()}>
          {t('allowNotif.allow')}
        </Button>
        <Button fullWidth variant="ghost" onClick={() => navigate(-1)}>
          {t('allowNotif.notNow')}
        </Button>
        <p className="pt-1 text-center text-[11px] leading-relaxed text-ink-faint">{t('allowNotif.hint')}</p>
      </div>
    </div>
  );
}
