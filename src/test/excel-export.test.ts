import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import type { SheinState } from "@/lib/cloud-sync";
import {
  ORDER_HEADERS,
  SHIPMENT_HEADERS,
  buildExcelTables,
  excelFileName,
  fillWorkbook,
} from "@/lib/excel-export";

const BASE64 = "data:image/webp;base64,AAAABBBBCCCCDDDD";
const state: SheinState = {
  fxRate: 412,
  usdRate: 3.83,
  displayCurrency: "SAR",
  notificationsEnabled: false,
  activityLogs: [],
  orders: [
    {
      id: "ord_1",
      customerName: "أم خالد",
      customerPhone: "771234567",
      orderDate: "2026-12-01",
      expectedDate: "2026-12-20",
      notes: "واتساب",
      images: [BASE64, BASE64],
      bundle: { tracking: "TRK-1", qty: 3, currency: "SAR", paid: 1000.5, remaining: 250, shipping: 20, description: "فساتين" },
    },
    {
      id: "ord_2",
      customerName: "سارة",
      bundle: { qty: 2, currency: "SAR", paid: 100, remaining: 0, shipping: 5 },
    },
    {
      id: "ord_3",
      customerName: "منى",
      images: [BASE64],
      bundle: { qty: 4, currency: "YER", paid: 0, remaining: 50000, shipping: 1000 },
    },
  ],
  shipments: [
    { id: "sh_1", tracking: "trk-1", qty: 3, status: "في الطريق", images: [BASE64, BASE64, BASE64] },
    { id: "sh_2", tracking: "OTHER", qty: 1, status: "وصلت" },
  ],
};
const now = new Date(2026, 11, 19, 1, 33);

describe("Excel export", () => {
  const tables = buildExcelTables(state, now);

  it("lists the order columns in the requested order, with total = paid + remaining", () => {
    expect(ORDER_HEADERS).toHaveLength(15);
    expect(tables.orders[0]).toEqual([
      "ord_1", "أم خالد", "771234567", "2026-12-01", "2026-12-20", "مدفوع جزئياً", "SAR",
      1000.5, 250, 20, 1250.5, "TRK-1", 3, "فساتين — واتساب", 2,
    ]);
  });

  it("replaces photos with their count and never writes image data", () => {
    expect(tables.orders.map((r) => r[14])).toEqual([2, 0, 1]);
    expect(tables.shipments.map((r) => r[5])).toEqual([3, 0]);
    expect(JSON.stringify(tables)).not.toContain("base64");
  });

  it("links a shipment to the order with the same tracking number", () => {
    expect(SHIPMENT_HEADERS).toHaveLength(6);
    expect(tables.shipments[0]).toEqual(["sh_1", "ord_1", "أم خالد", "في الطريق", 3, 3]);
    expect(tables.shipments[1]).toEqual(["sh_2", "", "", "وصلت", 1, 0]);
  });

  it("sums each currency on its own, without converting", () => {
    expect(tables.summary.map((r) => r.slice(1))).toEqual([
      [2, 5, 1100.5, 250, 25],
      [1, 4, 0, 50000, 1000],
      [0, 0, 0, 0, 0],
    ]);
    expect(tables.rates[0]).toEqual(["1 ريال سعودي = ريال يمني", 412]);
    expect(tables.rates[1]).toEqual(["1 دولار أمريكي = ريال سعودي", 3.83]);
    expect(tables.rates[3]).toEqual(["تاريخ التصدير", "2026-12-19 01:33"]);
  });

  it("names the file by the export date", () => {
    expect(excelFileName(now)).toBe("shein-orders-2026-12-19.xlsx");
  });

  it("writes three right-to-left sheets with a frozen header row", async () => {
    const buffer = await fillWorkbook(new ExcelJS.Workbook(), state, now).xlsx.writeBuffer();
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer);
    expect(book.worksheets.map((s) => s.name)).toEqual(["الطلبات", "الشحنات", "الملخص"]);
    for (const sheet of book.worksheets) {
      expect(sheet.views[0]).toMatchObject({ rightToLeft: true, state: "frozen", ySplit: 1 });
      expect(sheet.getRow(1).getCell(1).font?.bold).toBe(true);
    }
    const orders = book.getWorksheet("الطلبات");
    expect(orders?.getRow(2).getCell(8).numFmt).toBe("#,##0.##");
    expect(orders?.getRow(2).getCell(8).value).toBe(1000.5);
  });
});
