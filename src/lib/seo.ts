/**
 * v5/F1.9 — Qidiruv tizimlari va havola ko'rinishi (Telegram, ijtimoiy tarmoqlar).
 *
 * SPA'da sarlavhani JavaScript qo'yadi, lekin havolani ko'rsatuvchi botlar JavaScript ishlatmaydi. Shuning uchun
 * server index.html dagi `<!--seo-->…<!--/seo-->` blokini sahifaga mos teglar bilan almashtirib beradi.
 *
 * Testdan kelgan har qanday matn `escapeHtml` dan o'tadi. Yopiq testning nomi bu yerda ham ko'rinmaydi.
 * Sayt manzili faqat APP_URL dan olinadi.
 */
import type express from 'express';
import { getPublicQuizLinks, getQuizCard } from './db.ts';
import { getAbout } from './about.ts';
import { canViewQuiz } from './access.ts';
import { env } from './env.ts';
import { getSection, listSections, sectionPath } from './places.ts';
import { escapeHtml } from './security.ts';

export const SITE_TITLE = 'QUIZGEN: HEMIS testlarini yechib, imtihonga tayyorlaning';
export const SITE_DESCRIPTION =
  "HEMIS test faylini yuklang va uni imtihon ko'rinishida yeching. Saytda, Telegram botda va Mini App'da ishlaydi. Fayl yuklash va yechish bepul.";
export const OG_IMAGE = '/og.png';

export interface PageMeta {
  title: string;
  description: string;
  /** Kanonik yo'l; null — sahifa qidiruvga chiqmaydi */
  canonical: string | null;
}

const PUBLIC_PAGES: Record<string, { title: string; description: string }> = {
  '/': { title: SITE_TITLE, description: SITE_DESCRIPTION },
  '/library': {
    title: 'Testlar kutubxonasi | QUIZGEN',
    description: "Talabalar qo'shgan HEMIS testlari: fan va mavzu bo'yicha qidiring, imtihon ko'rinishida yeching.",
  },
  '/pricing': { title: 'Tariflar | QUIZGEN', description: "HEMIS fayl yuklash va test yechish bepul. AI test, kartochkalar va muharrir uchun tariflar." },
  '/oferta': { title: 'Ommaviy oferta | QUIZGEN', description: 'QUIZGEN xizmatidan foydalanish shartlari.' },
  '/privacy': { title: 'Maxfiylik siyosati | QUIZGEN', description: "QUIZGEN qanday ma'lumotlarni saqlashi va nima uchun ishlatishi." },
  '/refund': { title: "To'lovni qaytarish | QUIZGEN", description: "To'lovni qaytarish shartlari va ariza berish tartibi." },
  '/contacts': { title: 'Aloqa | QUIZGEN', description: "QUIZGEN bilan bog'lanish." },
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Sahifa uchun sarlavha, tavsif va kanonik manzil (matnlar hali escape qilinmagan). */
export function pageMeta(pathname: string): PageMeta {
  const path = pathname.replace(/\/+$/, '') || '/';
  const page = PUBLIC_PAGES[path];
  if (page) return { ...page, canonical: path };

  // Admin ko'rsatishni yoqmagan bo'lsa, bunday sahifa yo'q
  const about = path === '/about' && getAbout();
  if (about) return { title: 'Loyiha haqida | QUIZGEN', description: clip(`${about.name}. ${about.bio.replace(/\s+/g, ' ')}`, 160), canonical: path };

  const at = /^\/library\/([\w-]{2,80})\/([\w-]{1,80})$/.exec(path);
  const section = at && getSection(at[1], at[2]);
  if (section) {
    const { otm, fan, tests } = section;
    return {
      title: `${fan.name} testlari: ${clip(otm.short || otm.name, 60)} | QUIZGEN`,
      description: `${otm.name}, ${fan.name} fanidan ${tests} ta test. Imtihon ko'rinishida yeching va natijangizni ko'ring.`,
      canonical: sectionPath(section),
    };
  }

  const slug = /^\/q\/([\w-]{3,100})$/.exec(path)?.[1];
  const quiz = slug ? getQuizCard(slug) : null;
  if (quiz && canViewQuiz(quiz, null)) {
    const count = `${quiz.total_questions || 0} ta savol`;
    return {
      title: `${clip(quiz.title, 90)} (${count}) | QUIZGEN`,
      description: `${quiz.category || 'Umumiy'}, ${count}. Testni imtihon ko'rinishida yeching va natijangizni ko'ring.`,
      // Havola orqali ochiladigan test ulashilganda nomi ko'rinadi, lekin qidiruvga chiqmaydi
      canonical: quiz.visibility === 'public' ? `/q/${quiz.slug || quiz.id}` : null,
    };
  }
  return { title: SITE_TITLE, description: SITE_DESCRIPTION, canonical: null };
}

export function renderMetaTags(meta: PageMeta, baseUrl = env.APP_URL): string {
  const base = baseUrl.replace(/\/+$/, '');
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const url = meta.canonical ? escapeHtml(`${base}${meta.canonical}`) : null;
  const image = escapeHtml(`${base}${OG_IMAGE}`);
  return [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    url ? `<link rel="canonical" href="${url}" />` : '<meta name="robots" content="noindex" />',
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="QUIZGEN" />',
    '<meta property="og:locale" content="uz_UZ" />',
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    ...(url ? [`<meta property="og:url" content="${url}" />`] : []),
    `<meta property="og:image" content="${image}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta name="twitter:card" content="summary_large_image" />',
  ].join('\n    ');
}

const SEO_BLOCK = /<!--seo-->[\s\S]*?<!--\/seo-->/;

export function injectMeta(html: string, pathname: string): string {
  // Funksiya bilan almashtiriladi: test nomidagi "$&" kabi belgilar maxsus ma'no olmasin
  return html.replace(SEO_BLOCK, () => renderMetaTags(pageMeta(pathname)));
}

export function robotsTxt(baseUrl = env.APP_URL): string {
  return [
    'User-agent: *',
    'Disallow: /api/',
    'Disallow: /admin',
    'Disallow: /profile',
    'Disallow: /history',
    '',
    `Sitemap: ${baseUrl.replace(/\/+$/, '')}/sitemap.xml`,
    '',
  ].join('\n');
}

/** Ochiq sahifalar va kutubxonadagi testlar. Havola orqali ochiladigan va yopiq testlar kirmaydi. */
export function sitemapXml(baseUrl = env.APP_URL): string {
  const base = baseUrl.replace(/\/+$/, '');
  const urls = [
    ...[...Object.keys(PUBLIC_PAGES), ...(getAbout() ? ['/about'] : [])].map((p) => ({ loc: `${base}${p}`, lastmod: '' })),
    ...listSections().map((s) => ({ loc: `${base}${sectionPath(s)}`, lastmod: '' })),
    ...getPublicQuizLinks(10_000).map((q) => ({ loc: `${base}/q/${q.slug || q.id}`, lastmod: String(q.created_at || '').slice(0, 10) })),
  ];
  const body = urls
    .map((u) => `  <url><loc>${escapeHtml(u.loc)}</loc>${/^\d{4}-\d{2}-\d{2}$/.test(u.lastmod) ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function mountSeo(app: express.Express): void {
  app.get('/robots.txt', (_req, res) => { res.type('text/plain').send(robotsTxt()); });
  app.get('/sitemap.xml', (_req, res) => { res.type('application/xml').send(sitemapXml()); });
}
