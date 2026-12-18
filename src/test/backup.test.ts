import { describe, expect, it } from "vitest";

import { buildBackup, mergeImport, parseBackup, previewImport, zipEntries } from "@/lib/backup";
import type { SheinState } from "@/lib/cloud-sync";

const BASE64 = "data:image/webp;base64,AAAABBBBCCCCDDDD";
const state: SheinState = {
  fxRate: 412,
  usdRate: 3.83,
  displayCurrency: "SAR",
  notificationsEnabled: false,
  activityLogs: [{ id: "log_1", text: "تمت إضافة طلب" }],
  orders: [
    { id: "ord_1", customerName: "أم خالد", bundle: { paid: 100, remaining: 50 }, images: ["sb:u/a.webp", BASE64] },
    { id: "ord_2", customerName: "سارة", bundle: { paid: 20 }, images: [] },
  ],
  shipments: [{ id: "sh_1", tracking: "TRK-1", qty: 3, images: ["sb:u/s.jpg"] }],
};

describe("JSON backup", () => {
  it("carries photo references and never raw image data", () => {
    const backup = buildBackup(state, new Date("2026-12-19T00:00:00Z"));
    const text = JSON.stringify(backup);

    expect(text).not.toContain("base64");
    expect(backup.orders[0]?.images).toEqual(["sb:u/a.webp"]);
    expect(backup.shipments[0]?.images).toEqual(["sb:u/s.jpg"]);
  });

  it("keeps orders, amounts, exchange rates and the activity log", () => {
    const backup = buildBackup(state, new Date("2026-12-19T00:00:00Z"));

    expect(backup.orders).toHaveLength(2);
    expect(backup.orders[0]?.["bundle"]).toEqual({ paid: 100, remaining: 50 });
    expect(backup.fxRate).toBe(412);
    expect(backup.usdRate).toBe(3.83);
    expect(backup.activityLogs).toEqual(state.activityLogs);
  });
});

describe("importing a backup", () => {
  const file = parseBackup(
    JSON.stringify({
      orders: [
        { id: "ord_1", customerName: "أم خالد (معدّل)", bundle: { paid: 150 }, images: [] },
        { id: "ord_9", customerName: "جديدة" },
      ],
      shipments: [
        { id: "sh_other", tracking: "trk-1", qty: 9 },
        { id: "sh_2", tracking: "TRK-2" },
      ],
    }),
  );

  it("rejects a file that is not a backup", () => {
    expect(() => parseBackup("not json")).toThrow();
    expect(() => parseBackup(JSON.stringify({ hello: 1 }))).toThrow();
    expect(() => parseBackup(JSON.stringify([1, 2]))).toThrow();
  });

  it("previews how many records are new and how many repeat saved ones", () => {
    expect(previewImport(state, file)).toEqual({
      orders: { total: 2, fresh: 1, duplicate: 1 },
      shipments: { total: 2, fresh: 1, duplicate: 1 },
    });
  });

  it("skip mode adds only the new records and leaves saved ones untouched", () => {
    const result = mergeImport(state, file, "skip");

    expect(result).toMatchObject({ added: 2, updated: 0, skipped: 2 });
    expect(result.orders.map((o) => o.id).sort()).toEqual(["ord_1", "ord_2", "ord_9"]);
    expect(result.orders.find((o) => o.id === "ord_1")).toEqual(state.orders[0]);
    expect(result.shipments.map((s) => s.id).sort()).toEqual(["sh_1", "sh_2"]);
  });

  it("update mode replaces the repeated records without creating copies", () => {
    const result = mergeImport(state, file, "update");
    const updated = result.orders.find((o) => o.id === "ord_1");

    expect(result).toMatchObject({ added: 2, updated: 2, skipped: 0 });
    expect(result.orders).toHaveLength(3);
    expect(updated?.["customerName"]).toBe("أم خالد (معدّل)");
    expect(updated?.["bundle"]).toEqual({ paid: 150 });
    // The backup had no photos for it, so the saved photos stay.
    expect(updated?.images).toEqual(state.orders[0]?.images);
    // A shipment matched by tracking number keeps its saved id.
    expect(result.shipments.find((s) => s.id === "sh_1")?.["qty"]).toBe(9);
    expect(result.shipments.some((s) => s.id === "sh_other")).toBe(false);
  });

  it("importing the same file twice adds nothing the second time", () => {
    const once = mergeImport(state, file, "skip");
    const twice = mergeImport(once, file, "skip");

    expect(twice.added).toBe(0);
    expect(twice.orders).toHaveLength(once.orders.length);
    expect(twice.shipments).toHaveLength(once.shipments.length);
  });
});

describe("photo archive", () => {
  it("lists every photo once, in a folder per order or shipment", () => {
    const entries = zipEntries(state, (src) => (src.startsWith("sb:") ? src.slice(3) : undefined));

    expect(entries.map((e) => e.name)).toEqual([
      "الطلبات/أم خالد - ord_1/1.webp",
      "الطلبات/أم خالد - ord_1/2.webp",
      "الشحنات/TRK-1 - sh_1/1.jpg",
    ]);
  });
});
