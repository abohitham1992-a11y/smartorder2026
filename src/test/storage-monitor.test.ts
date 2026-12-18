import { describe, expect, it, vi } from "vitest";

import {
  buildWebhookPayload,
  crossedThreshold,
  isValidWebhookUrl,
  postWebhook,
  usagePercent,
} from "@/lib/storage-monitor";

const GB = 1024 ** 3;

describe("storage monitor", () => {
  it("measures usage as a percentage of the limit in gigabytes", () => {
    expect(usagePercent(GB / 2, 1)).toBe(50);
    expect(usagePercent(4 * GB, 5)).toBe(80);
    expect(usagePercent(0, 1)).toBe(0);
  });

  it("alerts at 80% and at 95%, and not below 80%", () => {
    expect(crossedThreshold(79.9)).toBeNull();
    expect(crossedThreshold(80)).toBe(80);
    expect(crossedThreshold(94.9)).toBe(80);
    expect(crossedThreshold(95)).toBe(95);
    expect(crossedThreshold(130)).toBe(95);
  });

  it("accepts only public https notification addresses", () => {
    expect(isValidWebhookUrl("")).toBe(true);
    expect(isValidWebhookUrl("https://hooks.example.com/abc")).toBe(true);
    expect(isValidWebhookUrl("http://hooks.example.com/abc")).toBe(false);
    expect(isValidWebhookUrl("https://localhost/x")).toBe(false);
    expect(isValidWebhookUrl("https://10.0.0.5/x")).toBe(false);
    expect(isValidWebhookUrl("not a url")).toBe(false);
  });

  it("sends the level, the percentage and what is left to the notification address", async () => {
    const payload = buildWebhookPayload(80, 85, 850, 1000);
    expect(payload).toMatchObject({ threshold: 80, percent: 85, used_bytes: 850, limit_bytes: 1000, remaining_bytes: 150 });

    const ok = vi.fn(async () => new Response("ok"));
    expect(await postWebhook("https://hooks.example.com/abc", payload, ok as unknown as typeof fetch)).toBe("sent");
    expect(ok).toHaveBeenCalledOnce();

    const down = vi.fn(async () => new Response("no", { status: 500 }));
    expect(await postWebhook("https://hooks.example.com/abc", payload, down as unknown as typeof fetch)).toBe("failed");
    expect(await postWebhook("http://insecure.example.com", payload, ok as unknown as typeof fetch)).toBe("failed");
  });
});
