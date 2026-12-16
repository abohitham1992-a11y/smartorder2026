import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Link,
  createFileRoute,
  redirect,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";

import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { BrandHeader } from "@/components/BrandHeader";
import { supabase } from "@/integrations/supabase/client";
import { deleteAccount } from "@/lib/account.functions";
import {
  accountStateLabel,
  accountsQuery,
  matchesAccountSearch,
  type AccountStatus,
  type MerchantAccount,
} from "@/lib/account";

const TITLE = "إدارة حسابات التاجرات وطلبات الاعتماد";
// Accounts drawn at a time; the list itself has no upper limit.
const PAGE_SIZE = 50;

export const Route = createFileRoute("/_authenticated/admin")({
  beforeLoad: ({ context }) => {
    if (!context.account.isAdmin) throw redirect({ to: "/" });
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(accountsQuery),
  head: () => ({
    meta: [
      { title: `${TITLE} — مدير طلبات شي إن` },
      { name: "description", content: "اعتماد أو إيقاف حسابات التاجرات" },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: "اعتماد أو إيقاف حسابات التاجرات" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPage,
  errorComponent: AdminError,
  notFoundComponent: () => <div className="account-loading">الصفحة غير موجودة</div>,
});

function AdminError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  console.error(error);
  return (
    <div className="account-loading">
      <p>تعذر تحميل قائمة الحسابات.</p>
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => {
          void router.invalidate();
          reset();
        }}
      >
        إعادة المحاولة
      </button>
    </div>
  );
}

const BADGE: Record<AccountStatus, string> = {
  pending: "badge b-partial",
  approved: "badge b-paid",
  suspended: "badge b-unpaid",
};

function formatDate(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" });
}

// Waiting accounts first, those that pressed "request approval" most recently on top.
function sortAccounts(list: MerchantAccount[]) {
  const rank: Record<AccountStatus, number> = { pending: 0, suspended: 1, approved: 2 };
  return [...list].sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      (b.approvalRequestedAt ?? "").localeCompare(a.approvalRequestedAt ?? "") ||
      b.createdAt.localeCompare(a.createdAt),
  );
}

function AdminPage() {
  const { account } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery({ ...accountsQuery, refetchInterval: 20000 });

  const setStatus = useMutation({
    mutationFn: async (input: { id: string; status: AccountStatus }) => {
      const { error } = await supabase.rpc("set_account_status", {
        _user_id: input.id,
        _status: input.status,
      });
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: accountsQuery.queryKey }),
  });

  const removeAccountFn = useServerFn(deleteAccount);
  const removeAccount = useMutation({
    mutationFn: (id: string) => removeAccountFn({ data: { id } }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: accountsQuery.queryKey }),
  });
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const saveNote = useMutation({
    mutationFn: async (input: { id: string; note: string }) => {
      const note = input.note.trim();
      const { error } = note
        ? await supabase
            .from("account_notes")
            .upsert({ user_id: input.id, note, updated_at: new Date().toISOString() })
        : await supabase.from("account_notes").delete().eq("user_id", input.id);
      if (error) throw error;
    },
    onSuccess: () => setEditing(null),
    onSettled: () => queryClient.invalidateQueries({ queryKey: accountsQuery.queryKey }),
  });
  const busy = setStatus.isPending || removeAccount.isPending || saveNote.isPending;

  const confirmDelete = (m: MerchantAccount) => {
    const ok = window.confirm(
      `هل تريد حذف الحساب ${m.email} نهائياً؟\n\nسيُحذف الإيميل وكل طلباته وشحناته وصوره، ولا يمكن التراجع. بعدها تستطيع صاحبته التسجيل من جديد بنفس الإيميل.`,
    );
    if (ok) removeAccount.mutate(m.id);
  };

  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE_SIZE);

  const merchants = sortAccounts(data.filter((a) => a.id !== account.userId));
  const waiting = merchants.filter((a) => a.status === "pending").length;
  const matching = merchants.filter((a) => matchesAccountSearch(a, search));
  const visible = matching.slice(0, shown);

  return (
    <div className="account-page wide">
      <div className="account-card">
        <BrandHeader />
        <h2 className="account-title">{TITLE}</h2>
        <p className="account-text">
          كل إيميل سجّل في التطبيق يظهر هنا مع حالته. الحساب الجديد يجرّب البرنامج 48 ساعة ثم يتوقف
          حتى تقبله. الاعتماد مرتبط بالإيميل وليس بالجهاز: بعد
          اعتماد الحساب مرة واحدة تدخل صاحبته من أي جوال.
        </p>
        <div className="account-row-actions">
          <Link to="/" className="btn btn-sm">
            العودة إلى الطلبات
          </Link>
          <span className="badge b-partial">بانتظار الاعتماد: {waiting}</span>
          <span className="badge b-neutral">كل الحسابات: {merchants.length}</span>
        </div>

        {setStatus.isError ? (
          <div className="account-note error" style={{ marginTop: 12 }}>
            تعذر تغيير حالة الحساب، حاول مرة أخرى.
          </div>
        ) : null}

        {removeAccount.isError ? (
          <div className="account-note error" style={{ marginTop: 12 }}>
            تعذر حذف الحساب، حاول مرة أخرى.
          </div>
        ) : null}
        {saveNote.isError ? (
          <div className="account-note error" style={{ marginTop: 12 }}>
            تعذر حفظ الملاحظة، حاول مرة أخرى.
          </div>
        ) : null}
        {removeAccount.isSuccess ? (
          <div className="account-note ok" style={{ marginTop: 12 }}>
            تم حذف الحساب. يمكن لصاحبته التسجيل من جديد بنفس الإيميل.
          </div>
        ) : null}

        {merchants.length > 0 ? (
          <div className="field" style={{ marginTop: 14 }}>
            <label htmlFor="accountSearch">بحث بالإيميل أو بالملاحظات</label>
            <input
              id="accountSearch"
              type="search"
              dir="auto"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setShown(PAGE_SIZE);
              }}
              placeholder="إيميل أو كلمة من الملاحظة"
            />
          </div>
        ) : null}

        {merchants.length === 0 ? (
          <div className="side-empty" style={{ marginTop: 14 }}>
            لا توجد حسابات تاجرات مسجلة بعد.
          </div>
        ) : matching.length === 0 ? (
          <div className="side-empty" style={{ marginTop: 14 }}>
            لا يوجد حساب بهذا الإيميل أو بهذه الملاحظة.
          </div>
        ) : (
          <div className="accounts-list">
            {visible.map((m) => (
              <div className="account-item" key={m.id} data-testid="account-item">
                <div className="account-item-email" dir="ltr">
                  {m.email}
                </div>
                <div className="account-row-actions">
                  <span className={BADGE[m.status]} data-testid="account-state">
                    {accountStateLabel(m, Date.now())}
                  </span>
                  {m.status !== "approved" && m.approvalRequestedAt ? (
                    <span className="badge b-sky">🔔 طلبت الاعتماد</span>
                  ) : null}
                </div>
                <div className="account-item-meta">
                  تاريخ التسجيل: {formatDate(m.createdAt)}
                  {m.trialStartedAt ? ` — بدء التجربة: ${formatDate(m.trialStartedAt)}` : ""}
                  {m.approvalRequestedAt ? ` — آخر طلب اعتماد: ${formatDate(m.approvalRequestedAt)}` : ""}
                </div>
                {m.note && editing?.id !== m.id ? (
                  <div className="account-item-note" dir="auto" data-testid="account-note">
                    📝 {m.note}
                  </div>
                ) : null}
                {editing?.id === m.id ? (
                  <div className="field">
                    <label htmlFor={`note-${m.id}`}>ملاحظات عن الحساب</label>
                    <textarea
                      id={`note-${m.id}`}
                      dir="auto"
                      rows={3}
                      maxLength={2000}
                      autoFocus
                      value={editing.text}
                      onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                      placeholder="مثال: اسم التاجرة، رقم جوالها، ما تم الاتفاق عليه…"
                    />
                    <div className="account-row-actions" style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={busy}
                        onClick={() => saveNote.mutate({ id: m.id, note: editing.text })}
                      >
                        {saveNote.isPending ? "جارٍ الحفظ…" : "حفظ الملاحظة"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={saveNote.isPending}
                        onClick={() => setEditing(null)}
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                ) : null}
                <div className="account-row-actions">
                  {m.status !== "approved" ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-emerald"
                      disabled={busy}
                      onClick={() => setStatus.mutate({ id: m.id, status: "approved" })}
                    >
                      قبول الحساب
                    </button>
                  ) : null}
                  {m.status !== "suspended" ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-rose"
                      disabled={busy}
                      onClick={() => setStatus.mutate({ id: m.id, status: "suspended" })}
                    >
                      رفض / إيقاف
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-sm btn-rose"
                    disabled={busy}
                    onClick={() => confirmDelete(m)}
                  >
                    {removeAccount.isPending && removeAccount.variables === m.id
                      ? "جارٍ الحذف…"
                      : "🗑️ حذف الإيميل"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-sky"
                    disabled={busy}
                    onClick={() => setEditing({ id: m.id, text: m.note })}
                  >
                    📝 ملاحظات
                  </button>
                </div>
              </div>
            ))}
            {matching.length > visible.length ? (
              <button type="button" className="btn" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                عرض المزيد ({matching.length - visible.length})
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
