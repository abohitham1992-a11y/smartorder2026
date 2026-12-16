import { describe, expect, it } from "vitest";

import { accountStateLabel, canUseApp, trialRemainingMs } from "@/lib/account";

const HOUR = 60 * 60 * 1000;
const START = "2026-12-16T10:00:00.000Z";
const startMs = Date.parse(START);

describe("48-hour trial", () => {
  it("lasts 48 hours from the moment it began", () => {
    expect(trialRemainingMs(START, startMs)).toBe(48 * HOUR);
    expect(trialRemainingMs(START, startMs + 47 * HOUR)).toBe(HOUR);
    expect(trialRemainingMs(START, startMs + 48 * HOUR)).toBe(0);
    expect(trialRemainingMs(START, startMs + 100 * HOUR)).toBe(0);
  });

  it("lets a waiting account in only while the trial runs", () => {
    expect(canUseApp("pending", HOUR)).toBe(true);
    expect(canUseApp("pending", 0)).toBe(false);
  });

  it("keeps an approved account open with no time limit", () => {
    expect(canUseApp("approved", 0)).toBe(true);
  });

  it("refuses a rejected account at once, even inside the 48 hours", () => {
    expect(canUseApp("suspended", 40 * HOUR)).toBe(false);
  });

  it("tells the master what is left, or that the trial is over", () => {
    const m = { status: "pending" as const, trialStartedAt: START };
    expect(accountStateLabel(m, startMs + 5 * HOUR)).toBe("فترة تجريبية 48 ساعة - متبقي 43 ساعة");
    expect(accountStateLabel(m, startMs + 49 * HOUR)).toBe("منتهية التجربة - بانتظار القرار");
  });
});
