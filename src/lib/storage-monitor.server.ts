import { supabaseAdmin } from "@/integrations/supabase/client.server";

import {
  buildWebhookPayload,
  crossedThreshold,
  limitBytes,
  postWebhook,
  usagePercent,
  type StorageUsage,
} from "./storage-monitor";

/**
 * Measures storage, and when a level is reached records one alert per level per 24 hours
 * (the database function refuses a repeat) and notifies the outside address once for it.
 */
export async function runStorageCheck(): Promise<StorageUsage & { webhookUrl: string }> {
  const [settings, usage] = await Promise.all([
    supabaseAdmin.from("storage_monitor_settings").select("limit_gb, webhook_url").maybeSingle(),
    supabaseAdmin.rpc("storage_usage"),
  ]);
  if (settings.error) throw settings.error;
  if (usage.error) throw usage.error;

  const row = usage.data[0];
  const imageBytes = Number(row?.image_bytes ?? 0);
  const dataBytes = Number(row?.data_bytes ?? 0);
  const limitGb = Number(settings.data?.limit_gb ?? 1);
  const webhookUrl = settings.data?.webhook_url ?? "";
  const usedBytes = imageBytes + dataBytes;
  const limit = limitBytes(limitGb);
  const percent = usagePercent(usedBytes, limitGb);

  const threshold = crossedThreshold(percent);
  if (threshold !== null) {
    const recorded = await supabaseAdmin.rpc("record_storage_alert", {
      _threshold: threshold,
      _percent: percent,
      _used_bytes: usedBytes,
      _limit_bytes: limit,
    });
    if (recorded.error) throw recorded.error;
    if (recorded.data && webhookUrl) {
      const status = await postWebhook(webhookUrl, buildWebhookPayload(threshold, percent, usedBytes, limit));
      const saved = await supabaseAdmin
        .from("storage_alerts")
        .update({ webhook_status: status })
        .eq("id", recorded.data);
      if (saved.error) console.error("Storage alert status not saved", saved.error.message);
    }
  }

  return {
    imageBytes,
    imageCount: Number(row?.image_count ?? 0),
    dataBytes,
    usedBytes,
    limitGb,
    limitBytes: limit,
    percent,
    webhookUrl,
  };
}
