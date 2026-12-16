import { Outlet, createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { PendingScreen } from "@/components/PendingScreen";
import { supabase } from "@/integrations/supabase/client";
import { canUseApp, fetchAccount, formatCountdown, trialLeft, type Account } from "@/lib/account";

// Client-only: the session lives in the browser. Everything under this layout needs a signed-in
// account that is approved or still inside its 48-hour trial; the database enforces the same rule
// on every row and image.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const account = await fetchAccount();
    if (!account) throw redirect({ to: "/auth" });
    return { account };
  },
  component: AccountGate,
});

function TrialBanner({ account }: { account: Account }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="trial-bar" role="status" data-testid="trial-bar">
      <span>
        ⏳ فترة تجريبية مجانية 48 ساعة — الوقت المتبقي:{" "}
        <strong dir="ltr" data-testid="trial-left">
          {formatCountdown(trialLeft(account))}
        </strong>
      </span>
      <span>حسابك بانتظار اعتماد المسؤول للاستمرار بعد انتهاء المدة.</span>
    </div>
  );
}

function AccountGate() {
  const { account } = Route.useRouteContext();
  const router = useRouter();
  const [, tick] = useState(0);
  const onTrial = account.status === "pending";
  const allowed = canUseApp(account.status, trialLeft(account));

  // Close the app the moment the trial runs out, and pick up the master's decision while it runs.
  useEffect(() => {
    if (!onTrial || !allowed) return;
    const recheck = () => tick((n) => n + 1);
    const clock = window.setInterval(recheck, 5000);
    const poll = window.setInterval(async () => {
      const { data } = await supabase
        .from("profiles")
        .select("status")
        .eq("id", account.userId)
        .maybeSingle();
      if (data && data.status !== account.status) void router.invalidate();
    }, 30000);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.clearInterval(clock);
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [onTrial, allowed, account.userId, account.status, router]);

  if (!allowed) return <PendingScreen account={account} />;
  return (
    <>
      {onTrial ? <TrialBanner account={account} /> : null}
      <Outlet />
    </>
  );
}
