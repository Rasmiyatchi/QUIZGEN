import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type Lang = 'uz' | 'ru';

/** Lug'at. Kalit topilmasa uz ga, u ham bo'lmasa kalitning o'ziga qaytadi. {n} kabi o'rinbosarlar qo'llab-quvvatlanadi. */
const DICT: Record<Lang, Record<string, string>> = {
  uz: {
    'common.back': 'Orqaga', 'common.next': 'Keyingi', 'common.save': 'Saqlash', 'common.cancel': 'Bekor qilish', 'common.publish': 'Nashr qilish',
    'common.loading': 'Yuklanmoqda…', 'common.error': 'Xatolik yuz berdi', 'common.close': 'Yopish', 'common.share': 'Ulashish', 'common.copy': 'Nusxa olish', 'common.copied': 'Nusxa olindi',
    'common.questions': '{n} ta savol', 'common.minutes': '{n} daq', 'common.unlimited': 'Cheklanmagan', 'common.remove': "O'chirish", 'common.start': 'Boshlash',
    'nav.create': 'Yaratish', 'nav.library': 'Kutubxona', 'nav.history': 'Tarix', 'nav.profile': 'Profil', 'nav.pricing': 'Tariflar', 'nav.home': 'Bosh sahifa', 'nav.homeShort': 'Bosh', 'nav.logout': 'Chiqish',
    'paywall.title': 'Pro imkoniyat', 'paywall.cta': "Tariflarni ko'rish", 'paywall.needPlan': '{plan} tarifi kerak', 'paywall.quota': 'Bugungi AI limit tugadi',
    'create.title': 'Test yaratish', 'create.step.source': 'Manba', 'create.step.review': 'Tekshirish', 'create.step.settings': 'Sozlamalar', 'create.step.done': 'Tayyor',
    'create.method.file': 'Fayl (.docx / .txt / .pdf)', 'create.method.text': 'Matn joylash', 'create.method.ai': 'AI orqali', 'create.method.manual': "Qo'lda (savol-savol)",
    'create.file.hint': 'HEMIS shablonidagi faylni tanlang yoki shu yerga tashlang', 'create.text.hint': 'Test matnini joylashtiring', 'create.ai.hint': 'Mavzu yoki matn kiriting',
    'create.ai.count': 'Savollar soni', 'create.ai.running': 'AI test tayyorlamoqda…', 'create.parse': "O'qish", 'create.report.read': "{n} ta savol o'qildi",
    'create.report.unsure': "{n} ta savolda to'g'ri javob aniqlanmadi. Ular quyida, javobini belgilang.", 'create.review.none': "Faylda to'g'ri javob belgilanmagan", 'create.review.multiple': "Faylda bir nechta javob belgilangan",
    'create.review.source': 'Fayldagi matn', 'create.review.later': "Belgilanmagan {n} ta savol saqlanadi, lekin testda chiqmaydi. Javobini keyin ham belgilashingiz mumkin.", 'create.review.title': 'Javoblarni belgilash',
    'create.review.empty': "Hamma savolning javobi belgilangan", 'create.review.left': 'Qoldi: {n}', 'create.review.fix': '{n} ta savolning javobini belgilash',
    'create.toLibrary': "Kutubxonaga qo'shish", 'create.inLibrary': "Kutubxonaga qo'shildi", 'create.toLibrary.hint': "Hozir testni faqat havolasi bor odamlar ochadi. Kutubxonaga qo'shsangiz, uni hamma qidirib topadi.",
    'create.review.hint': "To'g'ri javobni belgilang, savollarni tahrirlang yoki o'chiring",
    'create.addQuestion': "Savol qo'shish", 'create.name': 'Test nomi', 'create.category': 'Kategoriya', 'create.time': 'Vaqt (daqiqa, 0 = cheklanmagan)', 'create.visibility': "Ko'rinish",
    'vis.private': 'Yopiq — faqat men', 'vis.unlisted': 'Havola orqali', 'vis.public': 'Ommaviy — kutubxonada', 'create.published': 'Test nashr qilindi!', 'create.open': 'Testni ochish', 'create.openChat': 'Telegramda ulashish',
    'create.noQuestions': "Kamida bitta savol bo'lishi kerak", 'create.link': 'Havola',
    'cards.title': 'Flashcards', 'cards.due': 'Takrorlash: {n}', 'cards.new': 'Yangi: {n}', 'cards.learned': "O'zlashtirilgan: {n}", 'cards.flip': "Javobni ko'rish uchun bosing",
    'cards.again': 'Qayta', 'cards.hard': 'Qiyin', 'cards.good': 'Yaxshi', 'cards.easy': 'Oson', 'cards.done': 'Bugungi sessiya tugadi!', 'cards.next': 'Keyingi takrorlash: {when}',
    'cards.more': 'Yana sessiya', 'cards.empty': "Hozircha takrorlanadigan karta yo'q", 'cards.answer': "TO'G'RI JAVOB", 'cards.question': 'SAVOL',
    'editor.title': 'Test muharriri', 'editor.saving': 'Saqlanmoqda…', 'editor.saved': 'Saqlandi', 'editor.unsaved': "Saqlanmagan o'zgarishlar", 'editor.error': 'Saqlashda xatolik — qayta uriniladi',
    'export.title': 'Eksport', 'export.done': 'Fayl tayyor',
    'landing.badge': 'HEMIS va AI Test Platformasi', 'landing.h1a': 'HEMIS testlarini', 'landing.h1b': 'soniyalarda', 'landing.h1c': 'onlayn testga aylantiring',
    'landing.sub': "O'qituvchi bergan Word faylini yuklang — uni imtihon ko'rinishida yeching va xatolaringizni ko'ring.",
    'landing.cta': 'Telegram orqali boshlash', 'landing.library': 'Ommaviy Kutubxona', 'landing.login': 'Kirish', 'landing.plans': 'Tariflar',
    'landing.s1': 'Faylni yuklang', 'landing.s1d': 'HEMIS Word (.docx) yoki (.txt) faylini saytga yoki Telegram botga tashlang.',
    'landing.s2': 'Testga aylantiring', 'landing.s2d': "Aqlli parser to'g'ri kalitlarni avtomatik aniqlab, interaktiv imtihon tuzadi.",
    'landing.s3': "Yeching va o'rganing", 'landing.s3d': "O'rganish yoki imtihon rejimida yeching, faqat xatolar ustida qayta mashq qiling.",
    'lang.switch': 'Til', 'login.error': 'Telegram orqali kirishda xatolik', 'toast.paywall': 'Bu imkoniyat Pro tarifida',
  },
  ru: {
    'common.back': 'Назад', 'common.next': 'Далее', 'common.save': 'Сохранить', 'common.cancel': 'Отмена', 'common.publish': 'Опубликовать',
    'common.loading': 'Загрузка…', 'common.error': 'Произошла ошибка', 'common.close': 'Закрыть', 'common.share': 'Поделиться', 'common.copy': 'Копировать', 'common.copied': 'Скопировано',
    'common.questions': 'Вопросов: {n}', 'common.minutes': '{n} мин', 'common.unlimited': 'Без ограничений', 'common.remove': 'Удалить', 'common.start': 'Начать',
    'nav.create': 'Создать', 'nav.library': 'Библиотека', 'nav.history': 'История', 'nav.profile': 'Профиль', 'nav.pricing': 'Тарифы', 'nav.home': 'Главная', 'nav.homeShort': 'Главная', 'nav.logout': 'Выйти',
    'paywall.title': 'Про-возможность', 'paywall.cta': 'Смотреть тарифы', 'paywall.needPlan': 'Нужен тариф {plan}', 'paywall.quota': 'Дневной лимит AI исчерпан',
    'create.title': 'Создание теста', 'create.step.source': 'Источник', 'create.step.review': 'Проверка', 'create.step.settings': 'Настройки', 'create.step.done': 'Готово',
    'create.method.file': 'Файл (.docx / .txt / .pdf)', 'create.method.text': 'Вставить текст', 'create.method.ai': 'Через AI', 'create.method.manual': 'Вручную (по вопросам)',
    'create.file.hint': 'Выберите файл в формате HEMIS или перетащите сюда', 'create.text.hint': 'Вставьте текст теста', 'create.ai.hint': 'Введите тему или текст',
    'create.ai.count': 'Количество вопросов', 'create.ai.running': 'AI готовит тест…', 'create.parse': 'Прочитать', 'create.report.read': 'Прочитано вопросов: {n}',
    'create.report.unsure': 'В {n} вопросах правильный ответ не определён. Отметьте его ниже.', 'create.review.none': 'В файле не отмечен правильный ответ', 'create.review.multiple': 'В файле отмечено несколько ответов',
    'create.review.source': 'Текст из файла', 'create.review.later': 'Неотмеченные вопросы ({n}) сохранятся, но не попадут в тест. Ответ можно отметить позже.', 'create.review.title': 'Отметьте ответы',
    'create.review.empty': 'Ответы отмечены во всех вопросах', 'create.review.left': 'Осталось: {n}', 'create.review.fix': 'Отметить ответы: {n}',
    'create.toLibrary': 'Добавить в библиотеку', 'create.inLibrary': 'Добавлено в библиотеку', 'create.toLibrary.hint': 'Сейчас тест открывают только те, у кого есть ссылка. В библиотеке его сможет найти каждый.',
    'create.review.hint': 'Отметьте правильный ответ, отредактируйте или удалите вопросы',
    'create.addQuestion': 'Добавить вопрос', 'create.name': 'Название теста', 'create.category': 'Категория', 'create.time': 'Время (мин, 0 = без лимита)', 'create.visibility': 'Видимость',
    'vis.private': 'Закрытый — только я', 'vis.unlisted': 'По ссылке', 'vis.public': 'Публичный — в библиотеке', 'create.published': 'Тест опубликован!', 'create.open': 'Открыть тест', 'create.openChat': 'Поделиться в Telegram',
    'create.noQuestions': 'Нужен хотя бы один вопрос', 'create.link': 'Ссылка',
    'cards.title': 'Карточки', 'cards.due': 'К повторению: {n}', 'cards.new': 'Новые: {n}', 'cards.learned': 'Выучено: {n}', 'cards.flip': 'Нажмите, чтобы увидеть ответ',
    'cards.again': 'Снова', 'cards.hard': 'Трудно', 'cards.good': 'Хорошо', 'cards.easy': 'Легко', 'cards.done': 'Сессия на сегодня завершена!', 'cards.next': 'Следующее повторение: {when}',
    'cards.more': 'Ещё сессия', 'cards.empty': 'Пока нет карточек для повторения', 'cards.answer': 'ПРАВИЛЬНЫЙ ОТВЕТ', 'cards.question': 'ВОПРОС',
    'editor.title': 'Редактор теста', 'editor.saving': 'Сохранение…', 'editor.saved': 'Сохранено', 'editor.unsaved': 'Есть несохранённые изменения', 'editor.error': 'Ошибка сохранения — повторим',
    'export.title': 'Экспорт', 'export.done': 'Файл готов',
    'landing.badge': 'Платформа тестов HEMIS и AI', 'landing.h1a': 'Превращайте тесты HEMIS', 'landing.h1b': 'за секунды', 'landing.h1c': 'в онлайн-тест',
    'landing.sub': 'Загрузите Word-файл от преподавателя — решайте его как экзамен и смотрите свои ошибки.',
    'landing.cta': 'Начать через Telegram', 'landing.library': 'Публичная библиотека', 'landing.login': 'Войти', 'landing.plans': 'Тарифы',
    'landing.s1': 'Загрузите файл', 'landing.s1d': 'Отправьте Word (.docx) или (.txt) файл HEMIS на сайт или в Telegram-бот.',
    'landing.s2': 'Превратите в тест', 'landing.s2d': 'Умный парсер сам находит правильные ответы и собирает интерактивный экзамен.',
    'landing.s3': 'Решайте и учитесь', 'landing.s3d': 'Решайте в режиме обучения или экзамена, тренируйте только ошибки.',
    'lang.switch': 'Язык', 'login.error': 'Ошибка входа через Telegram', 'toast.paywall': 'Эта возможность — в тарифе Про',
  },
};

export function detectLang(): Lang {
  try {
    const saved = localStorage.getItem('lang');
    if (saved === 'uz' || saved === 'ru') return saved;
  } catch { /* localStorage yo'q */ }
  const tg = (window as any).Telegram?.WebApp?.initDataUnsafe?.user?.language_code as string | undefined;
  const nav = (typeof navigator !== 'undefined' ? navigator.language : '') || '';
  const code = (tg || nav).toLowerCase();
  return code.startsWith('ru') ? 'ru' : 'uz';
}

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let s = DICT[lang][key] ?? DICT.uz[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  return s;
}

interface I18nApi { lang: Lang; setLang: (l: Lang) => void; t: (key: string, vars?: Record<string, string | number>) => string }
const I18nContext = createContext<I18nApi>({ lang: 'uz', setLang: () => {}, t: (k) => k });

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => detectLang());
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem('lang', l); } catch { /* ignore */ }
  }, []);
  const value = useMemo<I18nApi>(() => ({ lang, setLang, t: (k, v) => translate(lang, k, v) }), [lang, setLang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
export const dictionaries = DICT;
