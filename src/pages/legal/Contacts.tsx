import { Link } from 'react-router-dom';
import { isEmail, linkHref, tgUrl } from '../../../shared/about';
import LegalPage from '../../components/LegalPage';
import PageLoading from '../../components/PageLoading';
import { useAbout } from '../../lib/use-about';
import { useAppConfig } from '../../lib/app-config';

/** Aloqa. Muallifning manzillari "Loyiha haqida" bo'limidan olinadi; u o'chiq bo'lsa, faqat bot va rasmiy pochta qoladi. */
export default function Contacts() {
  const bot = useAppConfig()?.telegramBotUsername || 'quizgenrobot';
  const { about, failed } = useAbout();
  if (about === undefined && !failed) return <PageLoading />;
  const mails = about?.links.filter((l) => isEmail(l.url)) ?? [];
  const links = about?.links.filter((l) => !isEmail(l.url)) ?? [];
  const out = { target: '_blank', rel: 'noreferrer' };
  return (
    <LegalPage title="Bog'lanish">
      <h2>Telegram</h2>
      <p><a href={`https://t.me/${bot}`} {...out}>@{bot}</a> — asosiy bot. Savol yuborish: /yordam, keyin «Savol yozish». Javob o'sha chatga keladi.</p>
      {about?.telegram && <p><a href={tgUrl(about.telegram)} {...out}>@{about.telegram}</a> — {about.name}, loyiha muallifi.</p>}
      {about?.channel && <p><a href={tgUrl(about.channel)} {...out}>{about.channel.startsWith('+') ? 'Kanalimiz' : `@${about.channel}`}</a> — kanal.</p>}
      <h2>Elektron pochta</h2>
      {mails.length ? mails.map((m, i) => <p key={i}><a href={linkHref(m.url)}>{m.url}</a>{!/pochta|mail/i.test(m.label) && ` — ${m.label}.`}</p>) : <p><a href="mailto:support@quizgen.uz">support@quizgen.uz</a> — rasmiy murojaatlar uchun.</p>}
      {links.length > 0 && <><h2>Boshqa havolalar</h2><ul>{links.map((l, i) => <li key={i}><a href={linkHref(l.url)} {...out}>{l.label}</a></li>)}</ul></>}
      <h2>Manzil</h2>
      <p>O'zbekiston Respublikasi, Toshkent shahri.</p>
      {about && <p><Link to="/about">Loyiha haqida</Link></p>}
    </LegalPage>
  );
}
