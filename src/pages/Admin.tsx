import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { X, 
  Users, Crown, ShieldAlert, DollarSign, BookOpen, Award, 
  Search, Plus, CheckCircle2, XCircle, Clock, RefreshCw, 
  Send, AlertTriangle, ArrowRight, Eye, ShieldCheck, FileText, Ban,
  Radio, Tag, Download, Trash2, Flag, UserCheck, Megaphone, Check
} from 'lucide-react';
import { dayText } from '../lib/format';
import { cn } from '../lib/utils';
import PlansPanel from '../components/admin/PlansPanel';
import UsagePanel from '../components/admin/UsagePanel';
import { REASONS } from '../components/library/shared';
import OrderReview, { type AdminOrder } from '../components/admin/OrderReview';

const ORDER_STATUS: Record<string, string> = {
  pending: "To'lov kutilmoqda",
  pending_review: 'Chek tekshirilmoqda',
  completed: "To'langan",
  cancelled: 'Bekor qilingan',
  refunded: 'Qaytarilgan',
};

/** "copyright: izoh" → "Mualliflik huquqi buzilgan: izoh" */
const reasonText = (reason: string) => {
  const [id] = reason.split(':');
  const label = REASONS.find(([r]) => r === id)?.[1];
  return label ? label + reason.slice(id.length) : reason;
};

const BROADCAST_STATUS: Record<string, string> = { sending: 'Yuborilmoqda', completed: 'Tugadi', interrupted: "To'xtagan" };

type AdminTab = 'dashboard' | 'users' | 'moderation' | 'broadcast' | 'promos' | 'subscriptions' | 'orders' | 'plans' | 'audit';

export default function Admin() {
  const { user, authFetch } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [stats, setStats] = useState<any>(null);
  const [loadingStats, setLoadingStats] = useState(true);

  // Foydalanuvchilar holati
  const [userList, setUserList] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Obuna berish modali
  const [selectedUserForGrant, setSelectedUserForGrant] = useState<any>(null);
  const [grantPlan, setGrantPlan] = useState<'start' | 'pro' | 'master'>('pro');
  const [grantDays, setGrantDays] = useState(30);
  const [grantReason, setGrantReason] = useState('Admin tomonidan taqdim etildi');
  const [notifyUser, setNotifyUser] = useState(true);
  const [grantLoading, setGrantLoading] = useState(false);

  // Ommaviy obuna (Bulk Grant) modali
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkUsersText, setBulkUsersText] = useState('');
  const [bulkPlan, setBulkPlan] = useState<'start' | 'pro' | 'master'>('pro');
  const [bulkDays, setBulkDays] = useState(30);
  const [bulkReason, setBulkReason] = useState('Universitet/guruh uchun ommaviy obuna');
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkResult, setBulkResult] = useState<any>(null);

  // Ban/Unban modali
  const [banUserTarget, setBanUserTarget] = useState<any>(null);
  const [banReason, setBanReason] = useState('Qoidalarni buzganlik uchun');
  const [banLoading, setBanLoading] = useState(false);

  // Moderatsiya (Reports) holati
  const [reportsList, setReportsList] = useState<any[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);

  // Xabarnoma (Broadcasts) holati
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastSegment, setBroadcastSegment] = useState<'all' | 'pro' | 'free'>('all');
  const [broadcastsHistory, setBroadcastsHistory] = useState<any[]>([]);
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  // Promokodlar holati
  const [promoCodesList, setPromoCodesList] = useState<any[]>([]);
  const [newPromoCode, setNewPromoCode] = useState('');
  const [newPromoType, setNewPromoType] = useState<'percent' | 'fixed' | 'free_days'>('percent');
  const [newPromoValue, setNewPromoValue] = useState<number>(20);
  const [newPromoPlan, setNewPromoPlan] = useState('');
  const [newPromoMaxUses, setNewPromoMaxUses] = useState<number>(100);
  const [newPromoDays, setNewPromoDays] = useState<number>(30);
  const [showPromoModal, setShowPromoModal] = useState(false);

  // Obunalar, Buyurtmalar va Audit ro'yxati
  const [subscriptionsList, setSubscriptionsList] = useState<any[]>([]);
  const [ordersList, setOrdersList] = useState<AdminOrder[]>([]);
  const [reviewOrder, setReviewOrder] = useState<AdminOrder | null>(null);
  const [auditLogsList, setAuditLogsList] = useState<any[]>([]);
  const [loadingTable, setLoadingTable] = useState(false);

  // Obuna bekor qilish tasdiqlash modali
  const [confirmCancelUser, setConfirmCancelUser] = useState<{ id: string; name: string } | null>(null);
  const [cancelLoading, setCancelLoading] = useState(false);

  // Bildirishnomalar
  const [actionSuccessMsg, setActionSuccessMsg] = useState('');
  const [actionErrorMsg, setActionErrorMsg] = useState('');

  // Ruxsat tekshiruvi: faqat admin va superadmin
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';

  useEffect(() => {
    if (!isAdmin) return;
    loadStats();
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    if (activeTab === 'users') loadUsers();
    if (activeTab === 'moderation') loadReports();
    if (activeTab === 'broadcast') loadBroadcasts();
    if (activeTab === 'promos') loadPromos();
    if (activeTab === 'subscriptions') loadSubscriptions();
    if (activeTab === 'orders') loadOrders();
    if (activeTab === 'audit') loadAuditLogs();
  }, [activeTab, isAdmin]);

  // Xabarnoma fonda ketadi: tugaguncha tarix yangilanib turadi
  const sendingNow = broadcastsHistory.some((b) => b.status === 'sending');
  useEffect(() => {
    if (activeTab !== 'broadcast' || !sendingNow) return;
    const timer = setInterval(loadBroadcasts, 3000);
    return () => clearInterval(timer);
  }, [activeTab, sendingNow]);

  const loadStats = async () => {
    setLoadingStats(true);
    try {
      const res = await authFetch('/api/admin/stats');
      if (res.ok) {
        const data = await res.json();
        setStats(data.stats);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingStats(false);
    }
  };

  const loadUsers = async () => {
    setLoadingUsers(true);
    try {
      const res = await authFetch(`/api/admin/users?q=${encodeURIComponent(searchQuery)}`);
      if (res.ok) {
        const data = await res.json();
        setUserList(data.users || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingUsers(false);
    }
  };

  const loadReports = async () => {
    setLoadingReports(true);
    try {
      const res = await authFetch('/api/admin/reports');
      if (res.ok) {
        const data = await res.json();
        setReportsList(data.reports || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingReports(false);
    }
  };

  const loadBroadcasts = async () => {
    try {
      const res = await authFetch('/api/admin/broadcasts');
      if (res.ok) {
        const data = await res.json();
        setBroadcastsHistory(data.broadcasts || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const loadPromos = async () => {
    try {
      const res = await authFetch('/api/admin/promo-codes');
      if (res.ok) {
        const data = await res.json();
        setPromoCodesList(data.promos || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const loadSubscriptions = async () => {
    setLoadingTable(true);
    try {
      const res = await authFetch('/api/admin/subscriptions');
      if (res.ok) {
        const data = await res.json();
        setSubscriptionsList(data.subscriptions || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingTable(false);
    }
  };

  const loadOrders = async () => {
    setLoadingTable(true);
    try {
      const res = await authFetch('/api/admin/orders');
      if (res.ok) {
        const data = await res.json();
        setOrdersList(data.orders || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingTable(false);
    }
  };

  const loadAuditLogs = async () => {
    setLoadingTable(true);
    try {
      const res = await authFetch('/api/admin/audit');
      if (res.ok) {
        const data = await res.json();
        setAuditLogsList(data.logs || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingTable(false);
    }
  };

  // Obuna berish
  const handleGrantSubscription = async () => {
    if (!selectedUserForGrant) return;
    setGrantLoading(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');

    try {
      const res = await authFetch(`/api/admin/users/${selectedUserForGrant.id}/subscription`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan: grantPlan,
          durationDays: grantDays,
          reason: grantReason,
          notifyUser
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Obuna berishda xatolik");

      setActionSuccessMsg(`Foydalanuvchi ${selectedUserForGrant.first_name} ga ${grantPlan.toUpperCase()} tarifi (${grantDays} kun) berildi!`);
      setSelectedUserForGrant(null);
      loadUsers();
      loadStats();
    } catch (err: any) {
      setActionErrorMsg(err.message);
    } finally {
      setGrantLoading(false);
    }
  };

  // Ommaviy obuna (Bulk Grant)
  const handleBulkGrant = async () => {
    const rawList = bulkUsersText.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
    if (rawList.length === 0) {
      setActionErrorMsg("Kamida bitta foydalanuvchi kiriting.");
      return;
    }

    setBulkLoading(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');
    try {
      const res = await authFetch('/api/admin/subscriptions/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          users: rawList,
          plan: bulkPlan,
          durationDays: bulkDays,
          reason: bulkReason
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setBulkResult(data);
        setActionSuccessMsg(`Ommaviy obuna: ${data.successCount} ta foydalanuvchiga muvaffaqiyatli berildi!`);
        loadUsers();
        loadStats();
      } else {
        setActionErrorMsg(data.error || "Ommaviy obuna xatosi");
      }
    } catch (err: any) {
      setActionErrorMsg(err.message);
    } finally {
      setBulkLoading(false);
    }
  };

  // Foydalanuvchini bloklash / blokdan chiqarish
  const handleBanSubmit = async () => {
    if (!banUserTarget) return;
    setBanLoading(true);
    try {
      const isAlreadyBanned = Boolean(banUserTarget.is_banned);
      const endpoint = isAlreadyBanned ? `/api/admin/users/${banUserTarget.id}/unban` : `/api/admin/users/${banUserTarget.id}/ban`;
      const res = await authFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: banReason })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setActionSuccessMsg(isAlreadyBanned ? "Foydalanuvchi blokdan chiqarildi." : "Foydalanuvchi bloklandi.");
        setBanUserTarget(null);
        loadUsers();
      } else {
        setActionErrorMsg(data.error || "Amalni bajarib bo'lmadi.");
      }
    } catch (err: any) {
      setActionErrorMsg(err.message);
    } finally {
      setBanLoading(false);
    }
  };

  // Moderatsiya shikoyatini hal qilish
  const handleResolveReport = async (reportId: string, action: 'dismiss' | 'hide' | 'delete') => {
    try {
      const res = await authFetch(`/api/admin/reports/${reportId}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action })
      });
      if (res.ok) {
        setActionSuccessMsg(`Shikoyat ko'rib chiqildi (${action}).`);
        loadReports();
      }
    } catch (err: any) {
      setActionErrorMsg(err.message);
    }
  };

  // Xabarnoma yuborish
  const handleSendBroadcast = async () => {
    if (!broadcastMessage.trim()) return;
    setSendingBroadcast(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');
    try {
      const res = await authFetch('/api/admin/broadcasts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: broadcastMessage.trim(),
          segment: broadcastSegment
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setActionSuccessMsg(`Yuborish boshlandi: ${data.broadcast.total_count} ta foydalanuvchi. Natijasi tarixda yangilanib turadi.`);
        setBroadcastMessage('');
        loadBroadcasts();
      } else {
        setActionErrorMsg(data.error || "Xabarnoma yuborishda xatolik.");
      }
    } catch (err: any) {
      setActionErrorMsg(err.message);
    } finally {
      setSendingBroadcast(false);
    }
  };

  // Promokod yaratish
  const handleCreatePromo = async () => {
    if (!newPromoCode.trim()) return;
    try {
      const res = await authFetch('/api/admin/promo-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: newPromoCode.trim(),
          type: newPromoType,
          value: newPromoValue,
          planId: newPromoPlan || undefined,
          maxUses: newPromoMaxUses,
          expiresDays: newPromoDays
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setActionSuccessMsg(`Promokod ${data.promo.code} yaratildi!`);
        setShowPromoModal(false);
        setNewPromoCode('');
        loadPromos();
      } else {
        setActionErrorMsg(data.error || "Promokod yaratib bo'lmadi.");
      }
    } catch (err: any) {
      setActionErrorMsg(err.message);
    }
  };

  // Promokod o'chirish
  const handleDeletePromo = async (id: string) => {
    try {
      const res = await authFetch(`/api/admin/promo-codes/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setActionSuccessMsg("Promokod o'chirildi.");
        loadPromos();
      }
    } catch (err: any) {
      setActionErrorMsg(err.message);
    }
  };

  // CSV yuklab olish
  const downloadCsv = (path: string, filename: string) => {
    const link = document.createElement('a');
    link.href = path;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center">
        <div className="bg-paper border rounded-card p-8 border-red-line/40">
          <ShieldAlert className="w-16 h-16 text-red mx-auto mb-4" />
          <h2 className="text-2xl font-extrabold text-ink mb-2">Kirish Rad Etildi</h2>
          <p className="text-xs text-ink-3 mb-6">
            Ushbu sahifa faqat QUIZGEN tizim administratorlari uchun mo'ljallangan.
          </p>
          <button
            onClick={() => navigate('/')}
            className="w-full py-3.5 bg-desk hover:bg-pen-soft text-ink rounded-xl text-xs font-bold"
          >
            Bosh sahifaga qaytish
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-app text-ink py-6 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* Yuqori Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full bg-red-soft text-red text-xs font-bold border border-red-line/40">
                ADMINISTRATION v2
              </span>
              <span className="text-xs text-ink-3 font-bold">QUIZGEN Platformasi</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
              Boshqaruv va Moderatsiya Markazi
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => downloadCsv('/api/admin/export/users.csv', 'users.csv')}
              className="flex items-center gap-1.5 px-3 py-2 bg-paper hover:bg-pen-soft border border-line rounded-xl text-xs font-bold text-ink-2 transition-colors"
              title="Foydalanuvchilar bazasini CSV yuklash"
            >
              <Download className="w-3.5 h-3.5 text-link" />
              <span>Users CSV</span>
            </button>

            <button
              onClick={() => downloadCsv('/api/admin/export/quizzes.csv', 'quizzes.csv')}
              className="flex items-center gap-1.5 px-3 py-2 bg-paper hover:bg-pen-soft border border-line rounded-xl text-xs font-bold text-ink-2 transition-colors"
              title="Testlar bazasini CSV yuklash"
            >
              <Download className="w-3.5 h-3.5 text-link" />
              <span>Quizzes CSV</span>
            </button>

            <button
              onClick={() => {
                loadStats();
                if (activeTab === 'users') loadUsers();
                if (activeTab === 'moderation') loadReports();
                if (activeTab === 'broadcast') loadBroadcasts();
                if (activeTab === 'promos') loadPromos();
                if (activeTab === 'subscriptions') loadSubscriptions();
                if (activeTab === 'orders') loadOrders();
                if (activeTab === 'audit') loadAuditLogs();
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-paper hover:bg-pen-soft border border-line rounded-xl text-xs font-bold text-ink-2 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Yangilash</span>
            </button>
          </div>
        </div>

        {/* Action alerts */}
        {actionSuccessMsg && (
          <div className="p-4 rounded-btn bg-green-soft border border-green-line/40 text-green text-xs font-bold flex items-center justify-between">
            <span>{actionSuccessMsg}</span>
            <button aria-label="Yopish" className="w-11 h-11 -my-2 flex items-center justify-center" onClick={() => setActionSuccessMsg('')}><X className="w-4 h-4" /></button>
          </div>
        )}
        {actionErrorMsg && (
          <div className="p-4 rounded-btn bg-red-soft border border-red-line/40 text-red text-xs font-bold flex items-center justify-between">
            <span>{actionErrorMsg}</span>
            <button aria-label="Yopish" className="w-11 h-11 -my-2 flex items-center justify-center" onClick={() => setActionErrorMsg('')}><X className="w-4 h-4" /></button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 p-1 bg-paper border border-line rounded-btn overflow-x-auto no-scrollbar">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap",
              activeTab === 'dashboard' ? "bg-pen text-on-pen" : "text-ink-3 hover:text-ink"
            )}
          >
            <Award className="w-4 h-4" /> <span>Dashboard</span>
          </button>

          <button
            onClick={() => setActiveTab('users')}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap",
              activeTab === 'users' ? "bg-pen text-on-pen" : "text-ink-3 hover:text-ink"
            )}
          >
            <Users className="w-4 h-4" /> <span>Foydalanuvchilar</span>
          </button>

          <button
            onClick={() => setActiveTab('moderation')}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap",
              activeTab === 'moderation' ? "bg-pen text-on-pen" : "text-ink-3 hover:text-ink"
            )}
          >
            <Flag className="w-4 h-4" /> <span>Moderatsiya</span>
            {reportsList.filter(r => r.report_status === 'pending').length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-red-solid text-on-pen text-xs">
                {reportsList.filter(r => r.report_status === 'pending').length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('broadcast')}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap",
              activeTab === 'broadcast' ? "bg-pen text-on-pen" : "text-ink-3 hover:text-ink"
            )}
          >
            <Megaphone className="w-4 h-4" /> <span>Xabarnoma</span>
          </button>

          <button
            onClick={() => setActiveTab('promos')}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap",
              activeTab === 'promos' ? "bg-pen text-on-pen" : "text-ink-3 hover:text-ink"
            )}
          >
            <Tag className="w-4 h-4" /> <span>Promokodlar</span>
          </button>

          <button
            onClick={() => setActiveTab('subscriptions')}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap",
              activeTab === 'subscriptions' ? "bg-pen text-on-pen" : "text-ink-3 hover:text-ink"
            )}
          >
            <Crown className="w-4 h-4" /> <span>Obunalar</span>
          </button>

          <button
            onClick={() => setActiveTab('orders')}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap",
              activeTab === 'orders' ? "bg-pen text-on-pen" : "text-ink-3 hover:text-ink"
            )}
          >
            <DollarSign className="w-4 h-4" /> <span>Buyurtmalar</span>
          </button>

          <button
            onClick={() => setActiveTab('plans')}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap",
              activeTab === 'plans' ? "bg-pen text-on-pen" : "text-ink-3 hover:text-ink"
            )}
          >
            <Crown className="w-4 h-4" /> <span>Tariflar &amp; AI</span>
          </button>

          <button
            onClick={() => setActiveTab('audit')}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap",
              activeTab === 'audit' ? "bg-pen text-on-pen" : "text-ink-3 hover:text-ink"
            )}
          >
            <FileText className="w-4 h-4" /> <span>Audit Jurnali</span>
          </button>
        </div>

        {/* Tab: TARIFLAR & AI */}
        {activeTab === 'plans' && (
          <PlansPanel
            authFetch={authFetch}
            notify={(kind, text) => {
              if (kind === 'success') { setActionSuccessMsg(text); setTimeout(() => setActionSuccessMsg(''), 3000); }
              else { setActionErrorMsg(text); setTimeout(() => setActionErrorMsg(''), 4000); }
            }}
          />
        )}

        {/* Tab 1: DASHBOARD */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div className="p-4 rounded-card bg-paper border border-line">
                <span className="text-xs text-ink-3 font-bold block mb-1">Foydalanuvchilar</span>
                <span className="text-2xl font-extrabold text-ink">{stats?.totalUsers || 0}</span>
              </div>
              <div className="p-4 rounded-card bg-paper border border-line">
                <span className="text-xs text-ink-3 font-bold block mb-1">Yaratilgan testlar</span>
                <span className="text-2xl font-extrabold text-link">{stats?.totalQuizzes || 0}</span>
              </div>
              <div className="p-4 rounded-card bg-paper border border-line">
                <span className="text-xs text-ink-3 font-bold block mb-1">Urinishlar</span>
                <span className="text-2xl font-extrabold text-link">{stats?.totalAttempts || 0}</span>
              </div>
              <div className="p-4 rounded-card bg-paper border border-line">
                <span className="text-xs text-ink-3 font-bold block mb-1">Buyurtmalar</span>
                <span className="text-2xl font-extrabold text-green">{stats?.totalOrders || 0}</span>
              </div>
              <div className="p-4 rounded-card bg-paper border border-line col-span-2 md:col-span-1">
                <span className="text-xs text-ink-3 font-bold block mb-1">Jami Tushum</span>
                <span className="text-2xl font-extrabold text-ink">{(stats?.totalRevenue || 0).toLocaleString()} so'm</span>
                {stats?.totalStars > 0 && <span className="block text-xs text-ink-2">va {stats.totalStars.toLocaleString()} Stars</span>}
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-4 rounded-card bg-paper border border-line">
                <span className="text-xs text-ink-3 font-bold block mb-1">Yangi foydalanuvchi (bugun / 7 kun / 30 kun)</span>
                <span className="text-lg font-extrabold text-ink">{stats?.newUsersToday || 0} / {stats?.newUsers7d || 0} / {stats?.newUsers30d || 0}</span>
              </div>
              <div className="p-4 rounded-card bg-paper border border-line">
                <span className="text-xs text-ink-3 font-bold block mb-1">Daromad (bugun / 7 kun / 30 kun)</span>
                <span className="text-lg font-extrabold text-ink">{(stats?.revenueToday || 0).toLocaleString()} / {(stats?.revenue7d || 0).toLocaleString()} / {(stats?.revenue30d || 0).toLocaleString()}</span>
              </div>
              <div className="p-4 rounded-card bg-paper border border-line">
                <span className="text-xs text-ink-3 font-bold block mb-1">AI sarfi (bugun / 7 kun)</span>
                <span className="text-lg font-extrabold text-link">{stats?.aiUsageToday || 0} / {stats?.aiUsage7d || 0}</span>
              </div>
              <div className="p-4 rounded-card bg-paper border border-line">
                <span className="text-xs text-ink-3 font-bold block mb-1">Kutilayotgan chek / shikoyat</span>
                <span className="text-lg font-extrabold text-green">{stats?.pendingOrders || 0} / {stats?.openReports || 0}</span>
              </div>
            </div>

            <UsagePanel authFetch={authFetch} />

            {/* Faol Obunalar Bo'linishi */}
            <div className="p-6 rounded-card bg-paper border border-line">
              <h3 className="text-sm font-bold text-ink mb-4">
                Faol Obunalar Bo'linishi
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-btn bg-paper border border-line flex items-center justify-between">
                  <div>
                    <span className="text-xs text-ink-3 block font-bold">Talaba Start</span>
                    <span className="text-xl font-extrabold text-ink">{stats?.activeSubscriptions?.start || 0} ta</span>
                  </div>
                </div>
                <div className="p-4 rounded-btn bg-paper border border-line flex items-center justify-between">
                  <div>
                    <span className="text-xs text-link block font-bold">Sessiya Pro</span>
                    <span className="text-xl font-extrabold text-link">{stats?.activeSubscriptions?.pro || 0} ta</span>
                  </div>
                </div>
                <div className="p-4 rounded-btn bg-paper border border-line flex items-center justify-between">
                  <div>
                    <span className="text-xs text-ink block font-bold">Grand Master</span>
                    <span className="text-xl font-extrabold text-ink">{stats?.activeSubscriptions?.master || 0} ta</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: FOYDALANUVCHILAR */}
        {activeTab === 'users' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadUsers()}
                  placeholder="ID, @username yoki ism bo'yicha qidirish..."
                  className="w-full bg-paper border border-line rounded-btn pl-10 pr-4 py-2.5 text-xs text-ink placeholder:text-ink-3 focus:border-pen"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={loadUsers}
                  className="px-4 py-2.5 rounded-btn bg-pen hover:opacity-90 text-on-pen font-bold text-xs transition-colors"
                >
                  Qidirish
                </button>
                <button
                  onClick={() => setShowBulkModal(true)}
                  className="px-4 py-2.5 rounded-btn bg-pen text-on-pen font-bold text-xs flex items-center gap-1.5 transition-colors"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Ommaviy obuna (Bulk)</span>
                </button>
              </div>
            </div>

            {loadingUsers ? (
              <div className="py-20 text-center text-ink-3 text-xs">Foydalanuvchilar yuklanmoqda...</div>
            ) : (
              <div className="overflow-x-auto rounded-card border border-line bg-paper">
                <table className="w-full text-left text-xs">
                  <thead className="bg-paper border-b border-line text-ink-3 font-bold text-xs">
                    <tr>
                      <th className="p-3.5">Foydalanuvchi</th>
                      <th className="p-3.5">Telegram ID</th>
                      <th className="p-3.5">Tarif</th>
                      <th className="p-3.5">Holati</th>
                      <th className="p-3.5 text-right">Amallar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line text-ink-2">
                    {userList.map(u => (
                      <tr key={u.id} className="hover:bg-pen-soft">
                        <td className="p-3.5 font-bold text-ink">
                          <div className="flex items-center gap-2">
                            <span>{u.first_name || 'Noma\'lum'}</span>
                            {u.username && <span className="text-link text-xs">@{u.username}</span>}
                          </div>
                        </td>
                        <td className="p-3.5 font-mono text-xs text-ink-3">{u.id}</td>
                        <td className="p-3.5">
                          <span className={cn(
                            "px-2 py-0.5 rounded-md text-xs font-bold",
                            u.subscription_plan === 'master' ? "bg-marker-soft text-ink border border-marker" :
                            u.subscription_plan === 'pro' ? "bg-pen-soft text-link border border-pen/30" :
                            u.subscription_plan === 'start' ? "bg-pen-soft text-link border border-pen/30" :
                            "bg-desk text-ink-3"
                          )}>
                            {u.subscription_plan || 'free'}
                          </span>
                        </td>
                        <td className="p-3.5">
                          {u.is_banned ? (
                            <span className="text-red font-bold text-xs bg-red-soft px-2 py-0.5 rounded-full border border-red-line/40">
                              Bloklangan
                            </span>
                          ) : (
                            <span className="text-green font-bold text-xs bg-green-soft px-2 py-0.5 rounded-full border border-green-line/40">
                              Faol
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 text-right space-x-1.5">
                          <button
                            onClick={() => setSelectedUserForGrant(u)}
                            className="px-2.5 py-1 rounded-xl bg-pen-soft hover:bg-pen-soft text-link border border-pen/30 font-bold text-xs"
                          >
                            Obuna berish
                          </button>
                          <button
                            onClick={() => setBanUserTarget(u)}
                            className={cn(
                              "px-2.5 py-1 rounded-xl border font-bold text-xs",
                              u.is_banned 
                                ? "bg-green-soft text-green border-green-line/40" 
                                : "bg-red-soft text-red border-red-line/40"
                            )}
                          >
                            {u.is_banned ? "Unban" : "Ban"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: MODERATSIYA (Shikoyatlar navbati) */}
        {activeTab === 'moderation' && (
          <div className="space-y-4">
            <h3 className="text-base font-extrabold text-ink">Shikoyat qilingan testlar navbati</h3>
            {reportsList.length === 0 ? (
              <div className="py-20 text-center text-ink-3 text-xs">
                Hozirda hech qanday shikoyat yo'q.
              </div>
            ) : (
              <div className="space-y-3">
                {reportsList.map(rep => (
                  <div key={rep.report_id} className="p-4 rounded-btn bg-paper border border-line flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-red-soft text-red text-xs font-bold break-words">
                          {reasonText(rep.reason)}
                        </span>
                        <span className="text-xs text-ink-3">{dayText(rep.reported_at)}</span>
                        <span className="text-xs font-bold text-ink">{rep.report_status !== 'pending' ? "ko'rib chiqilgan" : rep.quiz_status === 'hidden_by_admin' ? 'yashirilgan' : rep.unlisted ? `${rep.reporters} kishi shikoyat qildi, kutubxonadan yashirildi` : `${rep.reporters} kishi shikoyat qildi`}</span>
                      </div>
                      <h4 className="font-extrabold text-ink text-sm">{rep.quiz_title || `Quiz ID: ${rep.quiz_id}`}</h4>
                      <p className="text-xs text-ink-3">
                        Muallif: {rep.author_name || rep.author_id} • Shikoyatchi: {rep.reporter_id}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleResolveReport(rep.report_id, 'dismiss')}
                        className="px-3 py-1.5 rounded-xl bg-paper hover:bg-pen-soft text-ink-2 text-xs font-bold border border-line"
                      >
                        Rad etish (Asossiz)
                      </button>
                      <button
                        onClick={() => handleResolveReport(rep.report_id, 'hide')}
                        className="px-3 py-1.5 rounded-xl bg-marker-soft hover:bg-marker-soft text-ink text-xs font-bold border border-marker"
                      >
                        Yashirish (Hide)
                      </button>
                      <button
                        onClick={() => handleResolveReport(rep.report_id, 'delete')}
                        className="px-3 py-1.5 rounded-xl bg-red-soft hover:bg-red-soft text-red text-xs font-bold border border-red-line/40"
                      >
                        O'chirish (Delete)
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: XABARNOMA (Broadcast) */}
        {activeTab === 'broadcast' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-6 rounded-card bg-paper border border-line space-y-4">
              <h3 className="text-base font-extrabold text-ink flex items-center gap-2">
                <Megaphone className="w-5 h-5 text-link" />
                <span>Yangi Xabarnoma Yuborish</span>
              </h3>

              <div>
                <label className="text-xs font-bold text-ink-2 block mb-1">Auditoriya Segmenti:</label>
                <select
                  value={broadcastSegment}
                  onChange={(e: any) => setBroadcastSegment(e.target.value)}
                  className="w-full bg-paper border border-line rounded-btn px-3.5 py-2.5 text-xs text-ink font-bold"
                >
                  <option value="all">Barcha foydalanuvchilar (All)</option>
                  <option value="pro">Faqat Pro va Master obunachilar</option>
                  <option value="free">Faqat Bepul foydalanuvchilar</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-ink-2 block mb-1">Xabar Matni:</label>
                <textarea
                  value={broadcastMessage}
                  onChange={(e) => setBroadcastMessage(e.target.value)}
                  placeholder="Hurmatli talabalar! QUIZGEN da yangi imkoniyatlar..."
                  rows={6}
                  className="w-full bg-paper border border-line rounded-btn p-3 text-xs text-ink placeholder:text-ink-3 focus:border-pen"
                />
                <span className="text-xs text-ink-3 text-right block mt-1">
                  {broadcastMessage.length} ta belgi
                </span>
              </div>

              <button
                disabled={sendingBroadcast || !broadcastMessage.trim()}
                onClick={handleSendBroadcast}
                className="w-full py-3 rounded-btn bg-pen hover:opacity-90 disabled:opacity-50 text-on-pen font-extrabold text-xs transition-colors flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>{sendingBroadcast ? "Yuborilmoqda..." : "Xabarnomani Yuborish"}</span>
              </button>
            </div>

            {/* Tarix */}
            <div className="p-6 rounded-card bg-paper border border-line space-y-4">
              <h3 className="text-base font-extrabold text-ink">Yuborilgan Xabarnomalar Tarixi</h3>
              {broadcastsHistory.length === 0 ? (
                <p className="text-xs text-ink-3">Hozircha xabarnomalar yuborilmagan.</p>
              ) : (
                <div className="space-y-3">
                  {broadcastsHistory.map(b => (
                    <div key={b.id} className="p-3 rounded-btn bg-paper border border-line space-y-1">
                      <div className="flex items-center justify-between text-xs text-ink-3">
                        <span className="font-bold text-link">Segment: {b.segment}</span>
                        <span>{new Date(b.created_at).toLocaleDateString()}</span>
                      </div>
                      <p className="text-xs text-ink font-medium line-clamp-2">{b.message}</p>
                      <span className="text-xs text-ink-2 font-bold block">
                        {BROADCAST_STATUS[b.status] || b.status}. Yetdi: {b.sent_count} / {b.total_count}{b.failed_count ? `, yetmadi: ${b.failed_count}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 5: PROMOKODLAR */}
        {activeTab === 'promos' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-ink">Promokodlar Boshqaruvi</h3>
              <button
                onClick={() => setShowPromoModal(true)}
                className="px-4 py-2 rounded-btn bg-pen hover:opacity-90 text-on-pen font-bold text-xs flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Yangi Promokod</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {promoCodesList.map(pr => (
                <div key={pr.id} className="p-4 rounded-btn bg-paper border border-line flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-mono font-bold text-sm text-link bg-pen-soft px-2 py-0.5 rounded border border-pen/30">
                        {pr.code}
                      </span>
                      <button
                        onClick={() => handleDeletePromo(pr.id)}
                        className="text-ink-3 hover:text-red"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs text-ink-2 font-bold">
                      {pr.type === 'percent' ? `${pr.value}% chegirma` : pr.type === 'fixed' ? `${pr.value.toLocaleString()} so'm chegirma` : `+${pr.value} kun bepul`}
                    </p>
                    <p className="text-xs text-ink-3 mt-1">
                      Ishlatildi: {pr.current_uses} / {pr.max_uses} ta
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 6: OBUNALAR */}
        {activeTab === 'subscriptions' && (
          <div className="rounded-card border border-line bg-paper overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-paper border-b border-line text-ink-3 font-bold text-xs">
                <tr>
                  <th className="p-3.5">Foydalanuvchi</th>
                  <th className="p-3.5">Tarif</th>
                  <th className="p-3.5">Holati</th>
                  <th className="p-3.5">Boshlangan</th>
                  <th className="p-3.5">Tugash vaqti</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-ink-2">
                {subscriptionsList.map(s => (
                  <tr key={s.id}>
                    <td className="p-3.5 font-bold text-ink">{s.first_name || s.user_id}</td>
                    <td className="p-3.5 font-bold text-link">{s.plan_id}</td>
                    <td className="p-3.5 font-bold text-green">{s.status}</td>
                    <td className="p-3.5 text-ink-3">{new Date(s.starts_at).toLocaleDateString()}</td>
                    <td className="p-3.5 text-ink-3">{new Date(s.expires_at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 7: BUYURTMALAR */}
        {activeTab === 'orders' && (
          <div className="rounded-card border border-line bg-paper overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-paper border-b border-line text-ink-3 font-bold text-xs">
                <tr>
                  <th className="p-3.5">Buyurtma ID</th>
                  <th className="p-3.5">Foydalanuvchi</th>
                  <th className="p-3.5">Tarif</th>
                  <th className="p-3.5">Summa</th>
                  <th className="p-3.5">Holati</th>
                  <th className="p-3.5">Vaqti</th>
                  <th className="p-3.5">Chek</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-ink-2">
                {ordersList.length === 0 && (
                  <tr><td colSpan={7} className="p-6 text-center text-ink-3">{loadingTable ? 'Yuklanmoqda...' : "Buyurtmalar yo'q."}</td></tr>
                )}
                {ordersList.map(o => (
                  <tr key={o.id}>
                    <td className="p-3.5 font-mono text-xs text-ink-3">{o.id}</td>
                    <td className="p-3.5 font-bold text-ink">{o.first_name || o.user_id}</td>
                    <td className="p-3.5 font-bold text-link">{o.plan}</td>
                    <td className="p-3.5 font-bold text-ink">{o.payment_method === 'stars' ? `${o.stars_amount} Stars` : `${(o.amount || 0).toLocaleString()} so'm`}</td>
                    <td className="p-3.5 font-bold">{ORDER_STATUS[o.status] || o.status}</td>
                    <td className="p-3.5 text-ink-3">{o.created_at}</td>
                    <td className="p-3.5">
                      {o.status === 'pending_review' ? (
                        <button
                          type="button"
                          onClick={() => setReviewOrder(o)}
                          className="min-h-11 px-3 rounded-xl bg-pen text-on-pen font-bold whitespace-nowrap"
                        >
                          Tekshirish
                        </button>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {reviewOrder && (
          <OrderReview
            order={reviewOrder}
            onClose={() => setReviewOrder(null)}
            onDone={(message) => {
              setReviewOrder(null);
              setActionErrorMsg('');
              setActionSuccessMsg(message);
              loadOrders();
              loadStats();
            }}
          />
        )}

        {/* Tab 8: AUDIT JURNALI */}
        {activeTab === 'audit' && (
          <div className="rounded-card border border-line bg-paper overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-paper border-b border-line text-ink-3 font-bold text-xs">
                <tr>
                  <th className="p-3.5">Admin ID</th>
                  <th className="p-3.5">Amal</th>
                  <th className="p-3.5">Nishon</th>
                  <th className="p-3.5">Tafsilotlar</th>
                  <th className="p-3.5">Vaqt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-ink-2">
                {auditLogsList.map(a => (
                  <tr key={a.id}>
                    <td className="p-3.5 font-mono text-xs text-ink-3">{a.actor_id}</td>
                    <td className="p-3.5 font-bold text-link">{a.action}</td>
                    <td className="p-3.5 font-mono text-xs">{a.target_id}</td>
                    <td className="p-3.5 text-ink-3 text-xs">{JSON.stringify(a.details)}</td>
                    <td className="p-3.5 text-ink-3 text-xs">{a.created_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Ommaviy obuna (Bulk Grant) modali */}
        {showBulkModal && (
          <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
            <div className="w-full max-w-lg p-6 rounded-card bg-paper border border-line relative space-y-4">
              <button
                onClick={() => { setShowBulkModal(false); setBulkResult(null); }}
                aria-label="Yopish"
                className="absolute top-2 right-2 w-11 h-11 flex items-center justify-center text-ink-3 hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
              <h3 className="text-lg font-extrabold text-ink">Ommaviy Obuna Taqdim Etish (Bulk)</h3>
              <p className="text-xs text-ink-3">
                Guruh yoki talabalar ro'yxatiga bir vaqtning o'zida obuna berish
              </p>

              <div>
                <label className="text-xs font-bold text-ink-2 block mb-1">
                  Telegram ID yoki @usernamelar (har bir qatorda bittadan yoki vergul bilan):
                </label>
                <textarea
                  value={bulkUsersText}
                  onChange={(e) => setBulkUsersText(e.target.value)}
                  placeholder="123456789&#10;987654321&#10;@alisher_talaba"
                  rows={5}
                  className="w-full bg-paper border border-line rounded-btn p-3 text-xs font-mono text-ink placeholder:text-ink-3 focus:border-pen"
                />
                <label className="mt-2 inline-flex items-center gap-2 text-xs font-bold text-link cursor-pointer">
                  <Download className="w-3 h-3" /> CSV fayldan yuklash (1-ustun: ID yoki @username)
                  <input
                    type="file"
                    accept=".csv,text/csv,text/plain"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const text = await f.text();
                      const ids = text.split(/\r?\n/).map(l => l.split(/[,;\t]/)[0].trim().replace(/^"|"$/g, ''))
                        .filter(v => v && !/^(id|user_?id|username|telegram_?id)$/i.test(v));
                      setBulkUsersText(ids.join('\n'));
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-ink-2 block mb-1">Tarif:</label>
                  <select
                    value={bulkPlan}
                    onChange={(e: any) => setBulkPlan(e.target.value)}
                    className="w-full bg-paper border border-line rounded-btn px-3 py-2 text-xs text-ink font-bold"
                  >
                    <option value="start">Talaba Start</option>
                    <option value="pro">Sessiya Pro</option>
                    <option value="master">Grand Master</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-ink-2 block mb-1">Kun soni:</label>
                  <input
                    type="number"
                    value={bulkDays}
                    onChange={(e) => setBulkDays(parseInt(e.target.value) || 30)}
                    className="w-full bg-paper border border-line rounded-btn px-3 py-2 text-xs text-ink font-bold"
                  />
                </div>
              </div>

              <button
                disabled={bulkLoading || !bulkUsersText.trim()}
                onClick={handleBulkGrant}
                className="w-full py-3 rounded-btn bg-pen disabled:opacity-50 text-on-pen font-bold text-xs transition-colors"
              >
                {bulkLoading ? "Bajarilmoqda..." : "Tasdiqlash va Berish"}
              </button>
            </div>
          </div>
        )}

        {/* Ban / Unban modali */}
        {banUserTarget && (
          <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
            <div className="w-full max-w-sm p-6 rounded-card bg-paper border border-line relative space-y-4">
              <button
                onClick={() => setBanUserTarget(null)}
                aria-label="Yopish"
                className="absolute top-2 right-2 w-11 h-11 flex items-center justify-center text-ink-3 hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
              <h3 className="text-lg font-extrabold text-ink">
                {banUserTarget.is_banned ? "Blokdan chiqarish" : "Foydalanuvchini bloklash"}
              </h3>
              <p className="text-xs text-ink-3">
                Foydalanuvchi: <b className="text-ink">{banUserTarget.first_name}</b> ({banUserTarget.id})
              </p>

              {!banUserTarget.is_banned && (
                <div>
                  <label className="text-xs font-bold text-ink-2 block mb-1">Sabab:</label>
                  <input
                    type="text"
                    value={banReason}
                    onChange={(e) => setBanReason(e.target.value)}
                    placeholder="Qoidabuzarlik sababi..."
                    className="w-full bg-paper border border-line rounded-btn px-3 py-2 text-xs text-ink"
                  />
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setBanUserTarget(null)}
                  className="flex-1 py-2.5 rounded-xl bg-desk hover:bg-pen-soft text-xs font-bold text-ink-2"
                >
                  Bekor qilish
                </button>
                <button
                  type="button"
                  disabled={banLoading}
                  onClick={handleBanSubmit}
                  className={cn(
                    "flex-1 py-2.5 rounded-xl font-bold text-xs text-ink",
                    banUserTarget.is_banned ? "bg-green-solid hover:opacity-90" : "bg-red-line hover:opacity-90"
                  )}
                >
                  {banLoading ? "Bajarilmoqda..." : banUserTarget.is_banned ? "Blokdan chiqarish" : "Bloklash"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Obuna berish modali */}
        {selectedUserForGrant && (
          <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
            <div className="w-full max-w-md p-6 rounded-card bg-paper border border-line relative space-y-4">
              <button
                onClick={() => setSelectedUserForGrant(null)}
                aria-label="Yopish"
                className="absolute top-2 right-2 w-11 h-11 flex items-center justify-center text-ink-3 hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
              <h3 className="text-lg font-extrabold text-ink">Obuna Berish</h3>
              <p className="text-xs text-ink-3">
                Foydalanuvchi: <b className="text-ink">{selectedUserForGrant.first_name}</b> ({selectedUserForGrant.id})
              </p>

              <div>
                <label className="text-xs font-bold text-ink-2 block mb-1">Tarif:</label>
                <select
                  value={grantPlan}
                  onChange={(e: any) => setGrantPlan(e.target.value)}
                  className="w-full bg-paper border border-line rounded-btn px-3 py-2 text-xs text-ink font-bold"
                >
                  <option value="start">Talaba Start</option>
                  <option value="pro">Sessiya Pro</option>
                  <option value="master">Grand Master</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-ink-2 block mb-1">Kun soni:</label>
                <input
                  type="number"
                  value={grantDays}
                  onChange={(e) => setGrantDays(parseInt(e.target.value) || 30)}
                  className="w-full bg-paper border border-line rounded-btn px-3 py-2 text-xs text-ink font-bold"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-ink-2 block mb-1">Sabab:</label>
                <input
                  type="text"
                  value={grantReason}
                  onChange={(e) => setGrantReason(e.target.value)}
                  className="w-full bg-paper border border-line rounded-btn px-3 py-2 text-xs text-ink"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="notify"
                  checked={notifyUser}
                  onChange={(e) => setNotifyUser(e.target.checked)}
                  className="w-4 h-4 text-link rounded"
                />
                <label htmlFor="notify" className="text-xs text-ink-2 font-bold cursor-pointer">
                  Foydalanuvchiga Telegramda xabar yuborish
                </label>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedUserForGrant(null)}
                  className="flex-1 py-2.5 rounded-xl bg-desk hover:bg-pen-soft text-xs font-bold text-ink-2"
                >
                  Bekor qilish
                </button>
                <button
                  type="button"
                  disabled={grantLoading}
                  onClick={handleGrantSubscription}
                  className="flex-1 py-2.5 rounded-xl bg-pen hover:opacity-90 text-on-pen font-bold text-xs"
                >
                  {grantLoading ? "Berilmoqda..." : "Berish"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Promokod yaratish modali */}
        {showPromoModal && (
          <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
            <div className="w-full max-w-sm p-6 rounded-card bg-paper border border-line relative space-y-4">
              <button
                onClick={() => setShowPromoModal(false)}
                aria-label="Yopish"
                className="absolute top-2 right-2 w-11 h-11 flex items-center justify-center text-ink-3 hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
              <h3 className="text-lg font-extrabold text-ink">Yangi Promokod</h3>

              <div>
                <label className="text-xs font-bold text-ink-2 block mb-1">Kod:</label>
                <input
                  type="text"
                  value={newPromoCode}
                  onChange={(e) => setNewPromoCode(e.target.value.toUpperCase())}
                  placeholder="TALABA2026"
                  className="w-full bg-paper border border-line rounded-btn px-3 py-2 text-xs font-mono text-ink"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold text-ink-2 block mb-1">Turi:</label>
                  <select
                    value={newPromoType}
                    onChange={(e: any) => setNewPromoType(e.target.value)}
                    className="w-full bg-paper border border-line rounded-btn px-3 py-2 text-xs text-ink font-bold"
                  >
                    <option value="percent">Foiz (%)</option>
                    <option value="fixed">Aniq summa (so'm)</option>
                    <option value="free_days">Bonus kunlar</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-ink-2 block mb-1">Qiymat:</label>
                  <input
                    type="number"
                    value={newPromoValue}
                    onChange={(e) => setNewPromoValue(Number(e.target.value))}
                    className="w-full bg-paper border border-line rounded-btn px-3 py-2 text-xs text-ink font-bold"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleCreatePromo}
                disabled={!newPromoCode.trim()}
                className="w-full py-2.5 rounded-xl bg-pen hover:opacity-90 disabled:opacity-50 text-on-pen font-bold text-xs transition-colors"
              >
                Yaratish
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
