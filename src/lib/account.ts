import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

export type AccountStatus = "pending" | "approved" | "suspended";

export interface Account {
  userId: string;
  email: string;
  status: AccountStatus;
  isAdmin: boolean;
  approvalRequestedAt: string | null;
  trialStartedAt: string | null;
  /** Trial time left when the account was read, by the database clock, so the phone's clock cannot stretch it. */
  trialRemainingMs: number;
  /** performance.now() at that moment. */
  readAt: number;
}

export interface MerchantAccount {
  id: string;
  email: string;
  status: AccountStatus;
  approvalRequestedAt: string | null;
  trialStartedAt: string | null;
  createdAt: string;
  /** The master's private note about the account; "" when there is none. */
  note: string;
}

/** The master's search finds an account by its email or by the note written about it. */
export function matchesAccountSearch(
  m: Pick<MerchantAccount, "email" | "note">,
  search: string,
): boolean {
  const term = search.trim().toLowerCase();
  if (!term) return true;
  return m.email.toLowerCase().includes(term) || m.note.toLowerCase().includes(term);
}

/** A new account may use the app this long while it waits for the master's decision. */
export const TRIAL_HOURS = 48;
const TRIAL_MS = TRIAL_HOURS * 60 * 60 * 1000;

/** Milliseconds of trial left at `nowMs`; 0 once it is over or when it never began. */
export function trialRemainingMs(trialStartedAt: string | null, nowMs: number): number {
  if (!trialStartedAt) return 0;
  const started = Date.parse(trialStartedAt);
  if (Number.isNaN(started)) return 0;
  return Math.max(0, started + TRIAL_MS - nowMs);
}

/** Trial time left right now for the signed-in account. */
export function trialLeft(account: Account): number {
  return Math.max(0, account.trialRemainingMs - (performance.now() - account.readAt));
}

/** Whether the account may open the app: approved for good, or waiting and still inside its trial. */
export function canUseApp(status: AccountStatus, remainingMs: number): boolean {
  return status === "approved" || (status === "pending" && remainingMs > 0);
}

/** "47:59:08" */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** How the master's list describes an account. */
export function accountStateLabel(
  m: Pick<MerchantAccount, "status" | "trialStartedAt">,
  nowMs: number,
): string {
  if (m.status !== "pending") return STATUS_LABEL[m.status];
  if (!m.trialStartedAt) return "بانتظار الاعتماد - لم تبدأ التجربة بعد";
  const left = trialRemainingMs(m.trialStartedAt, nowMs);
  if (left <= 0) return "منتهية التجربة - بانتظار القرار";
  const hours = Math.floor(left / 3600000);
  const remaining = hours >= 1 ? `${hours} ساعة` : `${Math.max(1, Math.ceil(left / 60000))} دقيقة`;
  return `فترة تجريبية ${TRIAL_HOURS} ساعة - متبقي ${remaining}`;
}

const ACCOUNTS_PAGE = 1000;

function toStatus(value: string | null | undefined): AccountStatus {
  return value === "approved" || value === "suspended" ? value : "pending";
}

/** The signed-in account, or null when nobody is signed in. */
export async function fetchAccount(): Promise<Account | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const user = data.user;
  // Starts the trial on the first sign-in (once, on the database clock) and reports the database's time.
  const trial = await supabase.rpc("start_account_trial");
  if (trial.error) throw trial.error;
  const readAt = performance.now();
  const trialRow = trial.data[0];
  const trialStartedAt = trialRow?.started_at ?? null;
  const serverNow = trialRow ? Date.parse(trialRow.server_now) : Date.now();
  const [profile, role] = await Promise.all([
    supabase
      .from("profiles")
      .select("email, status, approval_requested_at")
      .eq("id", user.id)
      .maybeSingle(),
    supabase.rpc("has_role", { _user_id: user.id, _role: "admin" }),
  ]);
  if (profile.error) throw profile.error;
  if (role.error) throw role.error;
  const isAdmin = role.data === true;
  return {
    userId: user.id,
    email: profile.data?.email ?? user.email ?? "",
    status: isAdmin ? "approved" : toStatus(profile.data?.status),
    isAdmin,
    approvalRequestedAt: profile.data?.approval_requested_at ?? null,
    trialStartedAt,
    trialRemainingMs: trialRemainingMs(trialStartedAt, serverNow),
    readAt,
  };
}

/** Every registered account, however many there are. Only the admin gets more than her own row back. */
export const accountsQuery = queryOptions({
  queryKey: ["accounts"],
  queryFn: async (): Promise<MerchantAccount[]> => {
    const accounts: MerchantAccount[] = [];
    // The database hands back at most 1000 rows per request, so read page after page until done.
    for (let from = 0; ; from += ACCOUNTS_PAGE) {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, email, status, approval_requested_at, trial_started_at, created_at")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, from + ACCOUNTS_PAGE - 1);
      if (error) throw error;
      for (const row of data) {
        accounts.push({
          id: row.id,
          email: row.email,
          status: toStatus(row.status),
          approvalRequestedAt: row.approval_requested_at,
          trialStartedAt: row.trial_started_at,
          createdAt: row.created_at,
          note: "",
        });
      }
      if (data.length < ACCOUNTS_PAGE) break;
    }
    // Notes sit in their own table that only the admin can read.
    const notes = new Map<string, string>();
    for (let from = 0; ; from += ACCOUNTS_PAGE) {
      const { data, error } = await supabase
        .from("account_notes")
        .select("user_id, note")
        .order("user_id")
        .range(from, from + ACCOUNTS_PAGE - 1);
      if (error) throw error;
      for (const row of data) notes.set(row.user_id, row.note);
      if (data.length < ACCOUNTS_PAGE) break;
    }
    for (const a of accounts) a.note = notes.get(a.id) ?? "";
    return accounts;
  },
});

/** How many accounts are waiting for approval, without downloading the whole list. */
export const pendingCountQuery = queryOptions({
  queryKey: ["accounts", "pending-count"],
  queryFn: async (): Promise<number> => {
    const { count, error } = await supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending");
    if (error) throw error;
    return count ?? 0;
  },
});

export const STATUS_LABEL: Record<AccountStatus, string> = {
  pending: "بانتظار الاعتماد",
  approved: "معتمد",
  suspended: "موقوف",
};

/** Why an account may not be deleted, or null when the deletion is allowed. Only the admin deletes, and never an admin account. */
export function deletionRefusal(input: {
  callerIsAdmin: boolean;
  callerId: string;
  targetId: string;
  targetIsAdmin: boolean;
}): string | null {
  if (!input.callerIsAdmin) return "only the admin can delete accounts";
  if (input.callerId === input.targetId || input.targetIsAdmin) {
    return "the admin account cannot be deleted";
  }
  return null;
}
