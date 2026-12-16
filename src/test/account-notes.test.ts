import { describe, expect, it } from "vitest";

import { matchesAccountSearch } from "@/lib/account";

const account = { email: "Om.Hitham.1993@gmail.com", note: "أم هيثم - صنعاء 777123456" };

describe("master's account search", () => {
  it("finds an account by part of its email, whatever the letter case", () => {
    expect(matchesAccountSearch(account, "om.hitham")).toBe(true);
    expect(matchesAccountSearch(account, "someone-else")).toBe(false);
  });

  it("finds an account by a word in its note", () => {
    expect(matchesAccountSearch(account, "صنعاء")).toBe(true);
    expect(matchesAccountSearch(account, " 777123 ")).toBe(true);
    expect(matchesAccountSearch({ email: "a@b.com", note: "" }, "صنعاء")).toBe(false);
  });

  it("shows every account when the search is empty", () => {
    expect(matchesAccountSearch(account, "  ")).toBe(true);
  });
});
