import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { isValidWebhookUrl, type StorageReport } from "./storage-monitor";

/** Storage figures, the alert log and the monitor's settings: for the admin only. */
export const getStorageReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StorageReport> => {
    const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (role.error) throw role.error;
    if (role.data !== true) throw new Error("Not allowed");

    const { runStorageCheck } = await import("./storage-monitor.server");
    const usage = await runStorageCheck();
    const alerts = await context.supabase
      .from("storage_alerts")
      .select("id, threshold, percent, used_bytes, limit_bytes, webhook_status, created_at")
      .order("created_at", { ascending: false })
      .limit(20);
    if (alerts.error) throw alerts.error;

    return {
      ...usage,
      alerts: alerts.data.map((a) => ({
        id: a.id,
        threshold: a.threshold,
        percent: Number(a.percent),
        usedBytes: Number(a.used_bytes),
        limitBytes: Number(a.limit_bytes),
        webhookStatus: a.webhook_status,
        createdAt: a.created_at,
      })),
    };
  });

export const saveStorageSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        limitGb: z.number().positive().max(100000),
        webhookUrl: z.string().trim().max(2000).refine(isValidWebhookUrl),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (role.error) throw role.error;
    if (role.data !== true) throw new Error("Not allowed");

    // Written as the caller, so the admin-only table rule applies as well.
    const { error } = await context.supabase.from("storage_monitor_settings").upsert({
      id: true,
      limit_gb: data.limitGb,
      webhook_url: data.webhookUrl,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
    return { ok: true };
  });
