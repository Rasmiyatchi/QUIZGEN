import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { 
  Search, BookOpen, Bookmark, BookmarkCheck, GitFork, Share2, 
  Flag, PlayCircle, Layers, FolderPlus, Folder, Trash2, 
  Sparkles, Flame, Eye, CheckCircle2, AlertTriangle, X, 
  Copy, ExternalLink, Filter, TrendingUp, Clock, Compass
} from 'lucide-react';
import { cn } from '../lib/utils';
import { FOLDER_COLORS } from '../lib/folder-colors';
import { loginPath } from '../lib/return-to';

export interface LibraryQuiz {
  id: string;
  title: string;
  category: string;
  visibility: 'public' | 'private' | 'unlisted';
  status: string;
  slug?: string;
  user_id?: string;
  total_questions?: number;
  views_count?: number;
  is_featured?: number;
  author_name?: string;
  author_username?: string;
  created_at?: string;
  saved_at?: string;
  folder_id?: string;
  folder_name?: string;
  is_saved?: boolean;
  /** Javobi hali belgilanmagan savollar (faqat o'z testlarida) */
  review_count?: number;
  score?: number;
  percentage?: number;
  completed_at?: string;
}

export interface LibraryFolder {
  id: string;
  name: string;
  color?: string;
  created_at: string;
}

const CATEGORIES = [
  'Barchasi',
  'Umumiy',
  'Tibbiyot',
  'Iqtisodiyot',
  'Axborot texnologiyalari',
  'Huquq',
  'Tillar',
  'Aniq fanlar',
  'Ijtimoiy fanlar'
];

/** Urinishlar ro'yxatidan testlar ro'yxati: har bir test bir marta, avval tugallanmaganlari. */
function recentQuizzes(inProgress: any[], completed: any[]): LibraryQuiz[] {
  const byQuiz = new Map<string, LibraryQuiz>();
  for (const a of [...inProgress, ...completed]) {
    if (!a.quiz_title || byQuiz.has(a.quiz_id)) continue; // o'chirilgan test yoki takroriy urinish
    const done = a.status !== 'in_progress';
    byQuiz.set(a.quiz_id, {
      id: a.quiz_id,
      title: a.quiz_title,
      category: done ? 'Yechilgan' : 'Davom etmoqda',
      visibility: 'private',
      status: a.status,
      total_questions: a.total,
      ...(done ? { score: a.score, percentage: a.percentage, completed_at: a.completed_at } : {}),
    });
  }
  return [...byQuiz.values()];
}

type LibraryTab = 'public' | 'mine' | 'saved' | 'recent';

export default function Library() {
  const { user, loading: authLoading, authFetch } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Mehmon faqat ommaviy testlarni ko'radi. Boshqa bo'lim yoki saqlash so'ralsa, kirib shu joyga qaytadi.
  const [wantedTab, setWantedTab] = useState<LibraryTab>(() => {
    const tab = searchParams.get('tab') as LibraryTab;
    return ['mine', 'saved', 'recent'].includes(tab) ? tab : 'public';
  });
  const activeTab: LibraryTab = user ? wantedTab : 'public';
  const setActiveTab = (tab: LibraryTab) => {
    if (!user && tab !== 'public') navigate(loginPath(`/library?tab=${tab}`));
    else setWantedTab(tab);
  };
  const needLogin = (): boolean => {
    if (user) return false;
    navigate(loginPath('/library'));
    return true;
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Barchasi');
  const [sortBy, setSortBy] = useState<'newest' | 'popular' | 'questions'>('popular');

  // Data
  const [quizzes, setQuizzes] = useState<LibraryQuiz[]>([]);
  const [featuredQuizzes, setFeaturedQuizzes] = useState<LibraryQuiz[]>([]);
  const [folders, setFolders] = useState<LibraryFolder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [savedQuizIds, setSavedQuizIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  // Modals & Feedback
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [shareModalQuiz, setShareModalQuiz] = useState<LibraryQuiz | null>(null);
  const [reportModalQuiz, setReportModalQuiz] = useState<LibraryQuiz | null>(null);
  const [reportReason, setReportReason] = useState('incorrect_answers');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  // Folder creation modal
  const [showFolderModal, setShowFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderColor, setNewFolderColor] = useState(FOLDER_COLORS[0].value);
  const [creatingFolder, setCreatingFolder] = useState(false);

  function showToast(text: string, type: 'success' | 'error' | 'info' = 'success') {
    setToastMessage({ text, type });
    setTimeout(() => {
      setToastMessage(prev => prev?.text === text ? null : prev);
    }, 3500);
  }

  // Yuklash
  useEffect(() => {
    if (!authLoading) loadData();
  }, [activeTab, selectedCategory, sortBy, selectedFolderId, authLoading, user?.uid]);

  // Qidiruv uchun debounce
  useEffect(() => {
    if (authLoading) return;
    const timer = setTimeout(() => {
      loadData();
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  async function loadData() {
    setLoading(true);
    try {
      if (activeTab === 'public') {
        const params = new URLSearchParams();
        if (searchQuery.trim()) params.append('q', searchQuery.trim());
        if (selectedCategory !== 'Barchasi') params.append('category', selectedCategory);
        params.append('sort', sortBy);

        const [publicRes, featuredRes] = await Promise.all([
          authFetch(`/api/library/public?${params.toString()}`),
          authFetch('/api/library/featured')
        ]);

        if (publicRes.ok) {
          const pData = await publicRes.json();
          setQuizzes(pData.quizzes || []);
        }
        if (featuredRes.ok) {
          const fData = await featuredRes.json();
          setFeaturedQuizzes(fData.featured || []);
        }
      } else if (activeTab === 'mine') {
        const res = await authFetch('/api/library/mine');
        if (res.ok) {
          const data = await res.json();
          let list = data.quizzes || [];
          if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            list = list.filter((item: LibraryQuiz) => 
              item.title.toLowerCase().includes(q) || 
              (item.category && item.category.toLowerCase().includes(q))
            );
          }
          if (selectedCategory !== 'Barchasi') {
            list = list.filter((item: LibraryQuiz) => item.category === selectedCategory);
          }
          setQuizzes(list);
        }
      } else if (activeTab === 'saved') {
        const [savedRes, foldersRes] = await Promise.all([
          authFetch(`/api/library/saved${selectedFolderId ? `?folder_id=${selectedFolderId}` : ''}`),
          authFetch('/api/library/folders')
        ]);

        if (savedRes.ok) {
          const data = await savedRes.json();
          let list = data.saved || [];
          if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            list = list.filter((item: LibraryQuiz) => 
              item.title.toLowerCase().includes(q) || 
              (item.category && item.category.toLowerCase().includes(q))
            );
          }
          setQuizzes(list);
          const savedIds = new Set<string>(list.map((q: LibraryQuiz) => q.id));
          setSavedQuizIds(savedIds);
        }

        if (foldersRes.ok) {
          const fData = await foldersRes.json();
          setFolders(fData.folders || []);
        }
      } else if (activeTab === 'recent') {
        const res = await authFetch('/api/library/recent');
        if (res.ok) {
          const data = await res.json();
          let list = recentQuizzes(data.inProgress || [], data.recentCompleted || []);
          if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            list = list.filter((item: LibraryQuiz) => 
              item.title.toLowerCase().includes(q)
            );
          }
          setQuizzes(list);
        }
      }

      // Saqlangan testlar ro'yxatini belgilab olish
      if (user && activeTab !== 'saved') {
        try {
          const sRes = await authFetch('/api/library/saved');
          if (sRes.ok) {
            const sData = await sRes.json();
            const sIds = new Set<string>((sData.saved || []).map((q: any) => q.id));
            setSavedQuizIds(sIds);
          }
        } catch (_) {}
      }
    } catch (err: any) {
      console.warn("Library load error:", err);
      showToast("Ma'lumotlarni yuklashda xatolik yuz berdi", 'error');
    } finally {
      setLoading(false);
    }
  }

  // Saqlash yoki olib tashlash
  async function toggleSaveQuiz(quiz: LibraryQuiz) {
    if (needLogin()) return;
    const isCurrentlySaved = savedQuizIds.has(quiz.id);
    try {
      if (isCurrentlySaved) {
        const res = await authFetch(`/api/library/saved/${quiz.id}`, { method: 'DELETE' });
        if (res.ok) {
          setSavedQuizIds(prev => {
            const next = new Set(prev);
            next.delete(quiz.id);
            return next;
          });
          if (activeTab === 'saved') {
            setQuizzes(prev => prev.filter(q => q.id !== quiz.id));
          }
          showToast("Kutubxonadan olib tashlandi", 'info');
        } else {
          showToast("Olib tashlashda xatolik", 'error');
        }
      } else {
        const res = await authFetch(`/api/library/saved/${quiz.id}`, { method: 'POST' });
        const data = await res.json();
        if (res.ok && data.success) {
          setSavedQuizIds(prev => new Set(prev).add(quiz.id));
          showToast("Kutubxonaga saqlandi", 'success');
        } else {
          showToast(data.error || "Saqlashda xatolik yuz berdi", 'error');
        }
      }
    } catch (err: any) {
      showToast("Server bilan aloqa uzildi", 'error');
    }
  }

  // Nusxa olish (Fork)
  async function handleForkQuiz(quiz: LibraryQuiz) {
    if (needLogin()) return;
    try {
      const res = await authFetch(`/api/quizzes/${quiz.id}/fork`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast(`"${quiz.title}" nusxasi shaxsiy bazangizga saqlandi`, 'success');
        if (data.quiz?.id) {
          setTimeout(() => {
            navigate(`/editor/${data.quiz.id}`);
          }, 800);
        }
      } else {
        showToast(data.error || "Nusxa olishda xatolik", 'error');
      }
    } catch (err: any) {
      showToast("Server xatosi", 'error');
    }
  }

  // O'z testini kutubxonaga qo'shish yoki undan olish (havolasi ishlayveradi)
  async function toggleInLibrary(quiz: LibraryQuiz) {
    const visibility = quiz.visibility === 'public' ? 'unlisted' : 'public';
    try {
      const res = await authFetch(`/api/quizzes/${quiz.id}/settings`, { method: 'PATCH', body: JSON.stringify({ visibility }) });
      const data = await res.json();
      if (!res.ok) return showToast(data.error || "O'zgartirib bo'lmadi", 'error');
      setQuizzes((prev) => prev.map((q) => (q.id === quiz.id ? { ...q, visibility } : q)));
      showToast(visibility === 'public' ? "Test kutubxonaga qo'shildi" : "Test kutubxonadan olindi, havolasi ishlaydi", 'success');
    } catch {
      showToast("Server bilan aloqa uzildi", 'error');
    }
  }

  // Shikoyat yuborish
  async function submitReport() {
    if (!reportModalQuiz) return;
    setSubmittingReport(true);
    try {
      const res = await authFetch(`/api/quizzes/${reportModalQuiz.id}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: reportReason,
          details: reportDetails
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast("Shikoyatingiz qabul qilindi. Moderatsiya ko'rib chiqadi.", 'info');
        setReportModalQuiz(null);
        setReportDetails('');
      } else {
        showToast(data.error || "Shikoyat yuborishda xatolik", 'error');
      }
    } catch (err: any) {
      showToast("Server xatosi", 'error');
    } finally {
      setSubmittingReport(false);
    }
  }

  // Jild yaratish
  async function handleCreateFolder() {
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    try {
      const res = await authFetch('/api/library/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newFolderName.trim(),
          color: newFolderColor
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFolders(prev => [data.folder, ...prev]);
        setShowFolderModal(false);
        setNewFolderName('');
        showToast("Yangi jild yaratildi", 'success');
      } else {
        showToast(data.error || "Jild yaratib bo'lmadi", 'error');
      }
    } catch (err: any) {
      showToast("Server xatosi", 'error');
    } finally {
      setCreatingFolder(false);
    }
  }

  // Ulashish havolasini nusxalash
  function copyShareLink(quiz: LibraryQuiz) {
    const slug = quiz.slug || quiz.id;
    const url = `${window.location.origin}/q/${slug}`;
    navigator.clipboard.writeText(url);
    showToast("Havola nusxalandi", 'success');
  }

  function getTelegramShareUrl(quiz: LibraryQuiz) {
    const slug = quiz.slug || quiz.id;
    const url = `${window.location.origin}/q/${slug}`;
    const text = `QUIZGEN test: "${quiz.title}"\nSavollar: ${quiz.total_questions || 0} ta\nBu yerda yeching:`;
    return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Toast Bildirishnoma */}
      {toastMessage && (
        <div className={cn(
          "fixed top-20 right-4 z-50 flex items-center gap-2 px-4 py-3 rounded-btn border text-sm font-bold transition-colors",
          toastMessage.type === 'success' && "bg-green-soft border-green-line/40 text-green",
          toastMessage.type === 'error' && "bg-red-soft border-red-line/40 text-red",
          toastMessage.type === 'info' && "bg-pen-soft border-pen/30 text-link"
        )}>
          {toastMessage.type === 'success' && <CheckCircle2 className="w-4 h-4 text-green" />}
          {toastMessage.type === 'error' && <AlertTriangle className="w-4 h-4 text-red" />}
          {toastMessage.type === 'info' && <Sparkles className="w-4 h-4 text-link" />}
          <span>{toastMessage.text}</span>
          <button onClick={() => setToastMessage(null)} className="ml-2 hover:opacity-75">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sarlavha & Intro */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-btn bg-pen text-on-pen">
              <Compass className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-ink tracking-tight flex items-center gap-2">
                Test Kutubxonasi
              </h1>
              <p className="text-sm sm:text-base text-ink-3">
                Talabalar qo'shgan testlar. Fan yoki mavzu bo'yicha qidiring.
              </p>
            </div>
          </div>
        </div>

        {/* Tablar */}
        <div className="flex max-w-full items-center gap-1.5 overflow-x-auto no-scrollbar p-1 rounded-btn bg-paper border border-line">
          <button
            onClick={() => { setActiveTab('public'); setSelectedFolderId(null); }}
            className={cn(
              "flex shrink-0 items-center gap-2 whitespace-nowrap px-3 py-1.5 rounded-xl text-sm font-bold transition-colors min-h-11",
              activeTab === 'public' 
                ? "bg-pen text-on-pen" 
                : "text-ink-3 hover:text-ink"
            )}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Ommaviy</span>
          </button>
          <button
            onClick={() => { setActiveTab('saved'); setSelectedFolderId(null); }}
            className={cn(
              "flex shrink-0 items-center gap-2 whitespace-nowrap px-3 py-1.5 rounded-xl text-sm font-bold transition-colors min-h-11",
              activeTab === 'saved' 
                ? "bg-pen text-on-pen" 
                : "text-ink-3 hover:text-ink"
            )}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Saqlanganlar</span>
          </button>
          <button
            onClick={() => { setActiveTab('mine'); setSelectedFolderId(null); }}
            className={cn(
              "flex shrink-0 items-center gap-2 whitespace-nowrap px-3 py-1.5 rounded-xl text-sm font-bold transition-colors min-h-11",
              activeTab === 'mine' 
                ? "bg-pen text-on-pen" 
                : "text-ink-3 hover:text-ink"
            )}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Mening testlarim</span>
          </button>
          <button
            onClick={() => { setActiveTab('recent'); setSelectedFolderId(null); }}
            className={cn(
              "flex shrink-0 items-center gap-2 whitespace-nowrap px-3 py-1.5 rounded-xl text-sm font-bold transition-colors min-h-11",
              activeTab === 'recent' 
                ? "bg-pen text-on-pen" 
                : "text-ink-3 hover:text-ink"
            )}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Yaqinda</span>
          </button>
        </div>
      </div>

      {/* Featured Banner (faqat Ommaviy bo'limda va birinchi ochilishda) */}
      {activeTab === 'public' && featuredQuizzes.length > 0 && !searchQuery && (
        <div className="p-4 sm:p-5 rounded-card bg-pen-soft border border-pen/30 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-3">
            <span className="p-1 rounded-lg bg-marker-soft text-ink">
              <Sparkles className="w-4 h-4 fill-current" />
            </span>
            <span className="text-sm font-bold text-ink">
              Tavsiya etilgan testlar (Featured)
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {featuredQuizzes.map(quiz => (
              <div 
                key={quiz.id}
                className="p-3.5 rounded-btn bg-paper border border-line hover:border-pen transition-colors flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-sm font-bold px-2 py-0.5 rounded-full bg-pen-soft text-link border border-pen/30">
                      {quiz.category || 'Umumiy'}
                    </span>
                    <span className="text-sm text-ink-3 flex items-center gap-1">
                      <Eye className="w-3 h-3" /> {quiz.views_count || 0}
                    </span>
                  </div>
                  <h3 className="font-extrabold text-sm text-ink line-clamp-1">
                    {quiz.title}
                  </h3>
                  <p className="text-sm text-ink-3 mt-0.5">
                    {quiz.total_questions || 0} ta savol • {quiz.author_name || 'HEMIS'}
                  </p>
                </div>
                <div className="flex items-center gap-2 mt-3 pt-2 border-t border-line">
                  <button
                    onClick={() => navigate(`/quiz/${quiz.id}`)}
                    className="flex-1 py-1.5 px-3 rounded-xl bg-pen hover:opacity-90 text-on-pen font-bold text-sm flex items-center justify-center gap-1.5 transition-colors min-h-11"
                  >
                    <PlayCircle className="w-3.5 h-3.5" />
                    <span>Boshlash</span>
                  </button>
                  <button
                    onClick={() => toggleSaveQuiz(quiz)}
                    className={cn(
                      "p-1.5 rounded-xl border transition-colors",
                      savedQuizIds.has(quiz.id)
                        ? "bg-marker-soft border-marker text-ink"
                        : "bg-paper border-line text-ink-3 hover:text-ink"
                    )}
                    title="Saqlash"
                  >
                    {savedQuizIds.has(quiz.id) ? (
                      <BookmarkCheck className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <Bookmark className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter va Qidiruv Qatori */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Test nomi yoki fan bo'yicha qidiruv..."
            className="w-full bg-paper border border-line rounded-btn pl-10 pr-4 py-2.5 text-sm text-ink placeholder:text-ink-3 focus:border-pen"
          />
        </div>

        {/* Saralash & Kategoriyalar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0">
          {activeTab === 'public' && (
            <select
              value={sortBy}
              onChange={(e: any) => setSortBy(e.target.value)}
              className="bg-paper border border-line rounded-btn px-3 py-2.5 text-sm font-bold text-ink-2 focus:border-pen"
            >
              <option value="popular">Ko'p ko'rilgan</option>
              <option value="newest">Yangi qo'shilgan</option>
              <option value="questions">Ko'p savolli</option>
            </select>
          )}

          {activeTab === 'saved' && (
            <button
              onClick={() => setShowFolderModal(true)}
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-btn bg-pen-soft border border-pen/30 text-link hover:bg-pen-soft text-sm font-bold whitespace-nowrap transition-colors min-h-11"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Yangi Jild</span>
            </button>
          )}
        </div>
      </div>

      {/* Jildlar (faqat Saqlanganlar tabida) */}
      {activeTab === 'saved' && folders.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar">
          <button
            onClick={() => setSelectedFolderId(null)}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-bold border transition-colors whitespace-nowrap min-h-11",
              selectedFolderId === null
                ? "bg-pen-soft border-pen text-link"
                : "bg-paper border-line text-ink-3 hover:text-ink"
            )}
          >
            <Folder className="w-3.5 h-3.5" />
            <span>Barchasi ({folders.length})</span>
          </button>
          {folders.map(f => (
            <button
              key={f.id}
              onClick={() => setSelectedFolderId(f.id)}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-bold border transition-colors whitespace-nowrap min-h-11",
                selectedFolderId === f.id
                  ? "bg-pen-soft border-pen text-link"
                  : "bg-paper border-line text-ink-3 hover:text-ink"
              )}
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: f.color || FOLDER_COLORS[0].value }}></span>
              <span>{f.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* Kategoriya Pillari (Ommaviy va Mening testlarim tabida) */}
      {(activeTab === 'public' || activeTab === 'mine') && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2 no-scrollbar">
          {CATEGORIES.map(cat => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={cn(
                "px-3 py-1 rounded-xl text-sm font-bold whitespace-nowrap border transition-colors min-h-11",
                selectedCategory === cat
                  ? "bg-pen text-on-pen border-pen"
                  : "bg-paper border-line text-ink-3 hover:text-ink"
              )}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Ro'yxat / Grid */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-ink-3">
          <div className="w-8 h-8 rounded-full border-2 border-pen border-t-transparent animate-spin"></div>
          <span className="text-sm font-bold">Kutubxona yuklanmoqda...</span>
        </div>
      ) : quizzes.length === 0 ? (
        <div className="py-20 flex flex-col items-center justify-center text-center p-6 rounded-card bg-paper border border-line">
          <div className="p-4 rounded-card bg-pen-soft text-link mb-3">
            <BookOpen className="w-8 h-8" />
          </div>
          <h3 className="text-base font-extrabold text-ink mb-1">
            {activeTab === 'saved' ? "Hech qanday test saqlanmagan" : "Mos testlar topilmadi"}
          </h3>
          <p className="text-sm text-ink-3 max-w-sm mb-4">
            {activeTab === 'saved'
              ? "Ommaviy kutubxonadan o'zingizga ma'qul testlarni belgilab, shu yerda saqlang."
              : "Qidiruv so'zini o'zgartirib ko'ring yoki boshqa kategoriyani tanlang."}
          </p>
          {activeTab === 'saved' && (
            <button
              onClick={() => setActiveTab('public')}
              className="px-4 py-2 rounded-btn bg-pen text-on-pen font-bold text-sm hover:opacity-90 transition-colors min-h-11"
            >
              Ommaviy Kutubxonaga o'tish
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {quizzes.map(quiz => {
            const isSaved = savedQuizIds.has(quiz.id) || quiz.is_saved;
            const isOwner = quiz.user_id === user?.uid;

            return (
              <div
                key={quiz.id}
                className="p-4 rounded-card bg-paper border border-line hover:border-pen transition-colors flex flex-col justify-between group relative overflow-hidden"
              >
                <div>
                  {/* Badge & Info */}
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-sm font-bold px-2.5 py-0.5 rounded-full bg-pen-soft text-link border border-pen/30">
                      {quiz.category || 'Umumiy'}
                    </span>
                    <div className="flex items-center gap-2 text-sm text-ink-3">
                      <span className="flex items-center gap-1">
                        <Eye className="w-3 h-3" /> {quiz.views_count || 0}
                      </span>
                    </div>
                  </div>

                  {/* Title */}
                  <h3 className="font-extrabold text-ink text-base leading-snug line-clamp-2 group-hover:text-link transition-colors">
                    {quiz.title}
                  </h3>

                  {/* Author & Stats */}
                  <div className="mt-2 text-sm text-ink-3 flex items-center justify-between">
                    <span>
                      {quiz.total_questions || 0} ta savol
                    </span>
                    <span className="text-sm text-ink-3 truncate max-w-[140px]">
                      {quiz.author_name ? `Muallif: ${quiz.author_name}` : 'HEMIS'}
                    </span>
                  </div>

                  {activeTab === 'mine' && Boolean(quiz.review_count) && (
                    <Link to={`/create?review=${quiz.id}`} className="mt-2.5 block p-2 rounded-xl bg-marker-soft border border-marker text-sm font-bold text-ink hover:text-ink">
                      {quiz.review_count} ta savolning javobini belgilang
                    </Link>
                  )}
                  {activeTab === 'mine' && Boolean(quiz.total_questions) && (
                    <button onClick={() => toggleInLibrary(quiz)} className="mt-2.5 w-full p-2 rounded-xl bg-paper border border-line text-sm font-bold text-ink-2 hover:text-ink">
                      {quiz.visibility === 'public' ? 'Kutubxonadan olish' : "Kutubxonaga qo'shish"}
                    </button>
                  )}

                  {/* Agar recent bo'lsa oxirgi ball */}
                  {quiz.percentage !== undefined && (
                    <div className="mt-2.5 p-2 rounded-xl bg-paper border border-line flex items-center justify-between text-sm font-bold">
                      <span className="text-ink-3">Oxirgi natija:</span>
                      <span className={cn(
                        quiz.percentage >= 70 ? "text-green" : "text-ink"
                      )}>
                        {quiz.percentage}% ({quiz.score}/{quiz.total_questions})
                      </span>
                    </div>
                  )}
                </div>

                {/* Tugmalar paneli */}
                <div className="mt-4 pt-3 border-t border-line flex items-center gap-1.5">
                  <button
                    onClick={() => navigate(`/quiz/${quiz.id}`)}
                    className="flex-1 py-2 px-3 rounded-xl bg-pen hover:opacity-90 text-on-pen font-extrabold text-sm flex items-center justify-center gap-1.5 transition-colors min-h-11"
                  >
                    <PlayCircle className="w-4 h-4" />
                    <span>Yechish</span>
                  </button>

                  <button
                    onClick={() => navigate(`/flashcards/${quiz.id}`)}
                    className="p-2 rounded-xl bg-paper border border-line hover:border-pen text-ink-2 hover:text-ink transition-colors"
                    title="Flashcardlar"
                  >
                    <Layers className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => toggleSaveQuiz(quiz)}
                    className={cn(
                      "p-2 rounded-xl border transition-colors",
                      isSaved
                        ? "bg-marker-soft border-marker text-ink"
                        : "bg-paper border-line text-ink-3 hover:text-ink"
                    )}
                    title={isSaved ? "Saqlanganlardan o'chirish" : "Kutubxonaga saqlash"}
                  >
                    {isSaved ? (
                      <BookmarkCheck className="w-4 h-4 fill-current" />
                    ) : (
                      <Bookmark className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    onClick={() => handleForkQuiz(quiz)}
                    className="p-2 rounded-xl bg-paper border border-line hover:border-pen text-ink-3 hover:text-ink transition-colors"
                    title="Shaxsiy nusxa olish (Fork)"
                  >
                    <GitFork className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => setShareModalQuiz(quiz)}
                    className="p-2 rounded-xl bg-paper border border-line hover:border-pen text-ink-3 hover:text-ink transition-colors"
                    title="Ulashish"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => { if (!needLogin()) setReportModalQuiz(quiz); }}
                    className="p-2 rounded-xl bg-paper border border-line hover:border-red-line text-ink-3 hover:text-red transition-colors"
                    title="Shikoyat qilish"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Ulashish Modali */}
      {shareModalQuiz && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="w-full max-w-md p-6 rounded-card bg-paper border border-line relative">
            <button
              onClick={() => setShareModalQuiz(null)}
              className="absolute top-4 right-4 text-ink-3 hover:text-ink"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-3 mb-4">
              <div className="p-3 rounded-btn bg-pen-soft text-link border border-pen/30">
                <Share2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-ink">Testni ulashish</h3>
                <p className="text-sm text-ink-3 line-clamp-1">{shareModalQuiz.title}</p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-sm font-bold text-ink-3 block mb-1">To'g'ridan-to'g'ri havola:</label>
                <div className="flex items-center gap-2 p-2.5 rounded-btn bg-paper border border-line">
                  <input
                    type="text"
                    readOnly
                    value={`${window.location.origin}/q/${shareModalQuiz.slug || shareModalQuiz.id}`}
                    className="bg-transparent text-sm text-ink-2 flex-1"
                  />
                  <button
                    onClick={() => copyShareLink(shareModalQuiz)}
                    className="px-3 py-1 rounded-xl bg-pen hover:opacity-90 text-on-pen text-sm font-bold flex items-center gap-1 transition-colors min-h-11"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Nusxa</span>
                  </button>
                </div>
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <a
                  href={getTelegramShareUrl(shareModalQuiz)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 px-4 rounded-btn bg-pen hover:opacity-90 text-on-pen font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-11"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Telegram orqali do'stlarga yuborish</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Shikoyat qilish Modali */}
      {reportModalQuiz && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="w-full max-w-md p-6 rounded-card bg-paper border border-line relative">
            <button
              onClick={() => setReportModalQuiz(null)}
              className="absolute top-4 right-4 text-ink-3 hover:text-ink"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-3 mb-4">
              <div className="p-3 rounded-btn bg-red-soft text-red border border-red-line/40">
                <Flag className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-ink">Test ustidan shikoyat</h3>
                <p className="text-sm text-ink-3 line-clamp-1">{reportModalQuiz.title}</p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-sm font-bold text-ink-3 block mb-1.5">Sababni tanlang:</label>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full bg-paper border border-line rounded-btn px-3 py-2.5 text-sm font-bold text-ink focus:border-pen"
                >
                  <option value="incorrect_answers">Noto'g'ri kalitlar yoki javoblar</option>
                  <option value="offensive_content">Nomaqbul yoki haqoratomuz mazmun</option>
                  <option value="copyright">Mualliflik huquqining buzilishi</option>
                  <option value="spam">Spam yoki keraksiz fayl</option>
                  <option value="other">Boshqa sabab</option>
                </select>
              </div>

              <div>
                <label className="text-sm font-bold text-ink-3 block mb-1.5">Izoh (ixtiyoriy):</label>
                <textarea
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Qaysi savolda xatolik borligini batafsil yozishingiz mumkin..."
                  rows={3}
                  className="w-full bg-paper border border-line rounded-btn p-3 text-sm text-ink placeholder:text-ink-3 focus:border-pen"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReportModalQuiz(null)}
                  className="px-4 py-2 rounded-xl text-sm font-bold text-ink-3 hover:text-ink min-h-11"
                >
                  Bekor qilish
                </button>
                <button
                  type="button"
                  disabled={submittingReport}
                  onClick={submitReport}
                  className="px-5 py-2 rounded-xl bg-red-solid hover:opacity-90 text-on-pen font-bold text-sm transition-colors disabled:opacity-50 min-h-11"
                >
                  {submittingReport ? "Yuborilmoqda..." : "Shikoyatni yuborish"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Yangi Jild Modali */}
      {showFolderModal && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="w-full max-w-sm p-6 rounded-card bg-paper border border-line relative">
            <button
              onClick={() => setShowFolderModal(false)}
              className="absolute top-4 right-4 text-ink-3 hover:text-ink"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-3 mb-4">
              <div className="p-3 rounded-btn bg-pen-soft text-link border border-pen/30">
                <FolderPlus className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-ink">Yangi Jild Yaratish</h3>
                <p className="text-sm text-ink-3">Testlarni saralab saqlash uchun</p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-sm font-bold text-ink-3 block mb-1">Jild nomi:</label>
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Masalan: Anatomiya yakuniy"
                  className="w-full bg-paper border border-line rounded-btn px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-3 focus:border-pen"
                />
              </div>

              <div>
                <label className="text-sm font-bold text-ink-3 block mb-1">Rang tanlang:</label>
                <div className="flex items-center gap-2">
                  {FOLDER_COLORS.map(({ value: color, name }) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setNewFolderColor(color)}
                      aria-label={name}
                      aria-pressed={newFolderColor === color}
                      className={cn(
                        "w-11 h-11 rounded-full border-4 border-paper",
                        newFolderColor === color && "ring-2 ring-ink"
                      )}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFolderModal(false)}
                  className="px-4 py-2 rounded-xl text-sm font-bold text-ink-3 hover:text-ink min-h-11"
                >
                  Bekor qilish
                </button>
                <button
                  type="button"
                  disabled={creatingFolder || !newFolderName.trim()}
                  onClick={handleCreateFolder}
                  className="px-5 py-2 rounded-xl bg-pen hover:opacity-90 text-on-pen font-bold text-sm transition-colors disabled:opacity-50 min-h-11"
                >
                  {creatingFolder ? "Yaratilmoqda..." : "Yaratish"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

