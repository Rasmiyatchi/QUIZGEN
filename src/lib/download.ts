/** Eksport faylini serverdan (sessiya bilan) olib, brauzerda saqlaydi. Paywall (402) alohida qaytariladi. */
export type ExportFormat = 'txt' | 'docx' | 'xlsx' | 'json';

export interface DownloadResult {
  ok: boolean;
  paywall?: boolean;
  message?: string;
}

export async function downloadExport(
  authFetch: (url: string, init?: RequestInit) => Promise<Response>,
  quizId: string,
  format: ExportFormat,
  fallbackName = 'test'
): Promise<DownloadResult> {
  try {
    const res = await authFetch(`/api/quizzes/${encodeURIComponent(quizId)}/export?format=${format}`);
    if (res.status === 402) {
      const d = await res.json().catch(() => ({}));
      return { ok: false, paywall: true, message: d.error };
    }
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      return { ok: false, message: d.error || String(res.status) };
    }
    const cd = res.headers.get('content-disposition') || '';
    const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1];
    const name = star ? decodeURIComponent(star) : `${fallbackName}.${format}`;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, message: e?.message };
  }
}
