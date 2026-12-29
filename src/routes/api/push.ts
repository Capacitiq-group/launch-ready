import { createHash, timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import webpush from "web-push";
import { z } from "zod";

// Called only by the database (see the notifications_push trigger). The caller
// sends the recipient's subscriptions, so no database key is needed here.
const bodySchema = z.object({
  title: z.string(),
  body: z.string(),
  tag: z.string(),
  url: z.string().startsWith("/"),
  subscriptions: z.array(
    z.object({
      endpoint: z.string().url().startsWith("https://"),
      keys: z.object({ p256dh: z.string(), auth: z.string() }),
    }),
  ),
});

const digest = (value: string) => createHash("sha256").update(value).digest();

export const Route = createFileRoute("/api/push")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["PUSH_WEBHOOK_SECRET"];
        const given = request.headers.get("x-push-secret") ?? "";
        if (!secret || !timingSafeEqual(digest(given), digest(secret))) {
          return Response.json({ code: "unauthorized" }, { status: 401 });
        }

        const publicKey = process.env["VITE_VAPID_PUBLIC_KEY"];
        const privateKey = process.env["VAPID_PRIVATE_KEY"];
        const subject = process.env["VAPID_SUBJECT"];
        if (!publicKey || !privateKey || !subject) {
          return Response.json({ code: "vapid_missing" }, { status: 500 });
        }

        const parsed = bodySchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return Response.json({ code: "invalid_body" }, { status: 400 });

        const { subscriptions, ...message } = parsed.data;
        webpush.setVapidDetails(subject, publicKey, privateKey);
        const results = await Promise.allSettled(
          subscriptions.map((s) => webpush.sendNotification(s, JSON.stringify(message))),
        );
        for (const r of results) {
          if (r.status === "rejected") console.error("push failed", r.reason?.statusCode, r.reason?.body);
        }
        return Response.json({ sent: results.filter((r) => r.status === "fulfilled").length });
      },
    },
  },
});
