import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Hourly check, so the admin is alerted even when nobody has the admin page open.
export const Route = createFileRoute("/api/public/jobs/storage-check")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;
        const body = z
          .object({ kind: z.literal("storage-check") })
          .safeParse(await request.json().catch(() => null));
        if (!body.success) return new Response("Invalid request", { status: 400 });
        try {
          const { runStorageCheck } = await import("@/lib/storage-monitor.server");
          await runStorageCheck();
          return Response.json({ success: true });
        } catch (error) {
          console.error("Storage check failed", error);
          return new Response("Storage check failed", { status: 500 });
        }
      },
    },
  },
});
