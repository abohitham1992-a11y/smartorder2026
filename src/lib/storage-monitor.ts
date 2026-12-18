// Rules of the admin's storage monitor. Client-safe: no database access here.

/** Usage levels (percent of the limit) that raise an alert, highest first. */
export const ALERT_THRESHOLDS = [95, 80] as const;
export const WARNING_PERCENT = 80;
export const CRITICAL_PERCENT = 95;
const GB = 1024 ** 3;

export function limitBytes(limitGb: number): number {
  return Math.round(limitGb * GB);
}

/** Share of the limit in use, rounded to one decimal. */
export function usagePercent(usedBytes: number, limitGb: number): number {
  const limit = limitBytes(limitGb);
  if (!(limit > 0)) return 0;
  return Math.round((usedBytes / limit) * 1000) / 10;
}

/** The highest alert level the usage has reached, or null below the first one. */
export function crossedThreshold(percent: number): number | null {
  return ALERT_THRESHOLDS.find((t) => percent >= t) ?? null;
}

export function formatBytes(bytes: number): string {
  const abs = Math.abs(bytes);
  const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (abs >= GB) return `${fmt(bytes / GB)} جيجابايت`;
  if (abs >= 1024 ** 2) return `${fmt(bytes / 1024 ** 2)} ميجابايت`;
  if (abs >= 1024) return `${fmt(bytes / 1024)} كيلوبايت`;
  return `${fmt(bytes)} بايت`;
}

/** Empty means "no outside notification". Otherwise a public https address. */
export function isValidWebhookUrl(value: string): boolean {
  if (value === "") return true;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return false;
    // Plain IP addresses are refused: the server must not be pointed at private networks.
    if (/^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return false;
    return host.includes(".");
  } catch {
    return false;
  }
}

export interface StorageAlertPayload {
  event: "storage.threshold";
  app: string;
  threshold: number;
  percent: number;
  used_bytes: number;
  limit_bytes: number;
  remaining_bytes: number;
  // The same sentence under the keys chat tools read, so the address can be a Slack or Discord hook.
  text: string;
  content: string;
}

export function buildWebhookPayload(threshold: number, percent: number, used: number, limit: number): StorageAlertPayload {
  const remaining = Math.max(0, limit - used);
  const message = `تنبيه تخزين — مدير طلبات شي إن: بلغ الاستخدام ${percent}% (عتبة ${threshold}%). المستخدم ${formatBytes(used)} من ${formatBytes(limit)}، المتبقي ${formatBytes(remaining)}.`;
  return {
    event: "storage.threshold",
    app: "مدير طلبات شي إن",
    threshold,
    percent,
    used_bytes: used,
    limit_bytes: limit,
    remaining_bytes: remaining,
    text: message,
    content: message,
  };
}

export async function postWebhook(
  url: string,
  payload: StorageAlertPayload,
  fetchImpl: typeof fetch = fetch,
): Promise<"sent" | "failed"> {
  if (!url || !isValidWebhookUrl(url)) return "failed";
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(3500),
    });
    return res.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

export interface StorageAlert {
  id: string;
  threshold: number;
  percent: number;
  usedBytes: number;
  limitBytes: number;
  webhookStatus: string;
  createdAt: string;
}

export interface StorageUsage {
  imageBytes: number;
  imageCount: number;
  dataBytes: number;
  usedBytes: number;
  limitGb: number;
  limitBytes: number;
  percent: number;
}

export interface StorageReport extends StorageUsage {
  webhookUrl: string;
  alerts: StorageAlert[];
}
