import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { CRITICAL_PERCENT, WARNING_PERCENT, formatBytes, isValidWebhookUrl } from "@/lib/storage-monitor";
import { getStorageReport, saveStorageSettings } from "@/lib/storage-monitor.functions";

const QUERY_KEY = ["storage-report"];
const WEBHOOK_LABEL: Record<string, string> = {
  sent: "أُرسل الإشعار الخارجي",
  failed: "فشل إرسال الإشعار الخارجي",
  none: "بدون إشعار خارجي",
};

function formatDate(value: string) {
  return new Date(value).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" });
}

/** Storage monitor on the admin page. Only rendered there; the server refuses everyone else. */
export function StoragePanel() {
  const queryClient = useQueryClient();
  const fetchReport = useServerFn(getStorageReport);
  const saveSettings = useServerFn(saveStorageSettings);
  const report = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => fetchReport(),
    refetchInterval: 5 * 60 * 1000,
  });

  const [form, setForm] = useState<{ limitGb: string; webhookUrl: string } | null>(null);
  const save = useMutation({
    mutationFn: (input: { limitGb: number; webhookUrl: string }) => saveSettings({ data: input }),
    onSuccess: () => setForm(null),
    onSettled: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
  });

  const data = report.data;
  const limitValue = Number(form?.limitGb);
  const formValid = form !== null && limitValue > 0 && isValidWebhookUrl(form.webhookUrl.trim());

  return (
    <div className="account-card storage-panel" data-testid="storage-panel">
      <h2 className="account-title">مراقبة التخزين</h2>

      {report.isPending ? <p className="account-text">جاري حساب المساحة المستخدمة…</p> : null}
      {report.isError ? (
        <div className="account-note error">
          تعذر قراءة إحصائيات التخزين.{" "}
          <button type="button" className="account-link" onClick={() => void report.refetch()}>
            إعادة المحاولة
          </button>
        </div>
      ) : null}

      {data ? (
        <>
          {data.percent >= WARNING_PERCENT ? (
            <div
              role="alert"
              data-testid="storage-warning"
              className={`storage-banner ${data.percent >= CRITICAL_PERCENT ? "critical" : ""}`}
            >
              ⚠️ {data.percent >= CRITICAL_PERCENT ? "تحذير حرج" : "تحذير"}: التخزين وصل إلى{" "}
              <strong dir="ltr">{data.percent}%</strong> من الحد.{" "}
              {data.usedBytes >= data.limitBytes
                ? `تم تجاوز الحد بمقدار ${formatBytes(data.usedBytes - data.limitBytes)}.`
                : `المتبقي ${formatBytes(data.limitBytes - data.usedBytes)} من ${formatBytes(data.limitBytes)}.`}
            </div>
          ) : null}

          <div className="storage-bar" aria-hidden="true">
            <div
              className={`storage-bar-fill ${
                data.percent >= CRITICAL_PERCENT ? "critical" : data.percent >= WARNING_PERCENT ? "warning" : ""
              }`}
              style={{ width: `${Math.min(100, Math.max(1, data.percent))}%` }}
            />
          </div>
          <p className="account-text" data-testid="storage-summary">
            المستخدم <strong>{formatBytes(data.usedBytes)}</strong> من{" "}
            <strong>{formatBytes(data.limitBytes)}</strong> (<span dir="ltr">{data.percent}%</span>) — المتبقي{" "}
            {formatBytes(Math.max(0, data.limitBytes - data.usedBytes))}
          </p>
          <div className="account-row-actions">
            <span className="badge b-sky">
              الصور: {formatBytes(data.imageBytes)} ({data.imageCount} صورة)
            </span>
            <span className="badge b-neutral">بيانات الطلبات (تقدير): {formatBytes(data.dataBytes)}</span>
          </div>

          {form ? (
            <div className="storage-form">
              <div className="field">
                <label htmlFor="storageLimit">الحد الأقصى للتخزين (جيجابايت)</label>
                <input
                  id="storageLimit"
                  type="number"
                  inputMode="decimal"
                  min="0.001"
                  step="any"
                  dir="ltr"
                  value={form.limitGb}
                  onChange={(e) => setForm({ ...form, limitGb: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="storageWebhook">رابط الإشعار الخارجي Webhook (اختياري)</label>
                <input
                  id="storageWebhook"
                  type="url"
                  dir="ltr"
                  placeholder="https://"
                  value={form.webhookUrl}
                  onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })}
                />
              </div>
              <p className="account-item-meta">
                عند بلوغ 80% و95% يُرسل إشعار واحد إلى هذا الرابط لكل عتبة خلال 24 ساعة. يجب أن يبدأ الرابط بـ
                https.
              </p>
              {!formValid ? <div className="account-note error">أدخل حداً أكبر من صفر ورابطاً صحيحاً يبدأ بـ https.</div> : null}
              {save.isError ? <div className="account-note error">تعذر حفظ الإعدادات، حاول مرة أخرى.</div> : null}
              <div className="account-row-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!formValid || save.isPending}
                  onClick={() => save.mutate({ limitGb: limitValue, webhookUrl: form.webhookUrl.trim() })}
                >
                  {save.isPending ? "جارٍ الحفظ…" : "حفظ إعدادات التخزين"}
                </button>
                <button type="button" className="btn btn-sm" disabled={save.isPending} onClick={() => setForm(null)}>
                  إلغاء
                </button>
              </div>
            </div>
          ) : (
            <div className="account-row-actions" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  save.reset();
                  setForm({ limitGb: String(data.limitGb), webhookUrl: data.webhookUrl });
                }}
              >
                ⚙️ إعدادات التخزين
              </button>
              <span className="badge b-neutral">
                الإشعار الخارجي: {data.webhookUrl ? "مفعّل" : "غير مفعّل"}
              </span>
            </div>
          )}

          <h3 className="storage-subtitle">سجل التنبيهات</h3>
          {data.alerts.length === 0 ? (
            <div className="side-empty">لا توجد تنبيهات. يُسجَّل تنبيه عند بلوغ 80% ثم 95% من الحد.</div>
          ) : (
            <ul className="storage-alerts" data-testid="storage-alerts">
              {data.alerts.map((a) => (
                <li key={a.id} className="account-item">
                  <div className="account-row-actions">
                    <span className={a.threshold >= CRITICAL_PERCENT ? "badge b-unpaid" : "badge b-partial"}>
                      🔔 بلوغ {a.threshold}%
                    </span>
                    <span className="badge b-neutral">{WEBHOOK_LABEL[a.webhookStatus] ?? a.webhookStatus}</span>
                  </div>
                  <div className="account-item-meta">
                    {formatDate(a.createdAt)} — النسبة <span dir="ltr">{a.percent}%</span> ({formatBytes(a.usedBytes)} من{" "}
                    {formatBytes(a.limitBytes)})
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}
