import { ExternalLink } from 'lucide-react';
import { isEmail, linkHref, tgUrl } from '../../../shared/about';
import { imageUrl } from '../../../shared/media';
import Footer from '../../components/Footer';
import PageLoading from '../../components/PageLoading';
import { Button } from '../../components/ui/Button';
import { useAbout } from '../../lib/use-about';
import NotFound from '../NotFound';

/** Loyiha muallifi. Ma'lumotini admin panelda egasi yozadi; ko'rsatish o'chiq bo'lsa, bunday sahifa yo'q. */
export default function About() {
  const { about, failed, retry } = useAbout();
  if (!failed && about === undefined) return <PageLoading />;
  if (!failed && !about) return <NotFound />;
  const out = { target: '_blank', rel: 'noreferrer' };
  return (
    <div className="flex min-h-page flex-col bg-page">
      <article className="mx-auto w-full max-w-[1240px] flex-1 px-[clamp(16px,3vw,40px)] pt-8 pb-16 md:pt-12">
        <h1 className="text-[clamp(32px,4.2vw,54px)] leading-[1.06] font-extrabold tracking-[-0.028em] text-balance">Loyiha haqida</h1>
        {!about ? (
          <div role="alert" className="mt-8 text-[17px] text-ink-2">
            <p>Ma'lumot kelmadi. Internetni tekshirib, qayta urinib ko'ring.</p>
            <Button size="sm" variant="outline" className="mt-4" onClick={retry}>Qayta urinish</Button>
          </div>
        ) : (
          <div className="mt-8 flex max-w-[820px] flex-col gap-6 sm:flex-row sm:gap-9">
            {about.photo && <img src={imageUrl(about.photo.file)} width={about.photo.w} height={about.photo.h} alt={about.name} className="size-40 shrink-0 rounded-card border border-line object-cover sm:size-52" />}
            <div className="min-w-0">
              <h2 className="text-[26px] leading-snug font-extrabold break-words text-ink">{about.name}</h2>
              <p className="mt-3 text-[17px] leading-relaxed break-words whitespace-pre-line text-ink-2">{about.bio}</p>
              {(about.telegram || about.channel) && (
                <div className="mt-6 flex flex-wrap gap-3">
                  {about.telegram && <Button size="sm" href={tgUrl(about.telegram)} {...out}>Yozish</Button>}
                  {about.channel && <Button size="sm" variant="outline" href={tgUrl(about.channel)} {...out}>Kanal</Button>}
                </div>
              )}
              {about.links.length > 0 && (
                <ul className="mt-4 flex flex-wrap gap-x-6">
                  {about.links.map((l, i) => (
                    <li key={i} className="min-w-0">
                      <a href={linkHref(l.url)} {...out} className="flex min-h-11 items-center gap-2 font-semibold break-words text-link underline underline-offset-3">{l.label}{!isEmail(l.url) && <ExternalLink className="size-4 shrink-0" aria-hidden="true" />}</a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </article>
      <Footer />
    </div>
  );
}
