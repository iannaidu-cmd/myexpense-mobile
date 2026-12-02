// Deploy: npx supabase functions deploy annual-renewal-reminder --no-verify-jwt
//
// Sends the Consumer Protection Act s14(2)(c) expiry notice to annual Pro
// subscribers, 40 to 80 business days before their plan ends (promised in
// section 8 of the Terms of service). Called daily by pg_cron (see
// supabase/migrations/20261202150000_annual_renewal_reminder.sql), never by
// a user.
//
// Who gets it: paid profiles (not refunded, not purged) whose
// subscription_expires_at is inside the window. Only an annual plan can be:
// a monthly plan never ends more than about 23 business days away.
//
// Once per plan period: annual_renewal_notices has one row per
// (user_id, period_end). A failed send is recorded and retried on the next
// daily run while the window is still open.
//
// Mail goes out through the hello@myexpense.co.za mailbox over SMTP on port
// 465 (Supabase blocks 25 and 587). Secrets: SMTP_HOST, SMTP_PORT,
// SMTP_USER, SMTP_PASS, MAIL_FROM, RENEWAL_REMINDER_SECRET.
//
// Body options (all optional):
//   {}                       the daily run
//   {"dry_run": true}        list who is due, send nothing, record nothing
//   {"test_to": "a@b.c"}     send a sample notice to that address only
import { createClient } from "npm:@supabase/supabase-js";
import nodemailer from "npm:nodemailer@6.9.16";
import {
  buildNotice,
  businessDaysBetween,
  inNoticeWindow,
  saDate,
} from "../_shared/renewalReminder.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(
  async (req) => {
    const secret = Deno.env.get("RENEWAL_REMINDER_SECRET");
    const auth = req.headers.get("authorization") ?? "";
    if (!secret || auth !== `Bearer ${secret}`) return json({ error: "Unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const dryRun = body?.dry_run === true;
    const testTo: string | undefined = typeof body?.test_to === "string" ? body.test_to : undefined;

    const mailer = () =>
      nodemailer.createTransport({
        host: Deno.env.get("SMTP_HOST"),
        port: Number(Deno.env.get("SMTP_PORT") ?? 465),
        secure: true,
        auth: { user: Deno.env.get("SMTP_USER"), pass: Deno.env.get("SMTP_PASS") },
      });
    const from = Deno.env.get("MAIL_FROM") ?? "MyExpense <hello@myexpense.co.za>";
    const replyTo = "hello@myexpense.co.za";

    try {
      // Sample notice for checking delivery and wording. Uses the first date
      // 60 business days from today, so it reads like a real one.
      if (testTo) {
        const today = saDate(new Date());
        let planEnds = today;
        for (let d = 1; businessDaysBetween(today, planEnds) < 60; d++) {
          planEnds = saDate(new Date(Date.now() + d * 86_400_000));
        }
        const notice = buildNotice({ planEnds, willRenew: true, store: null, fullName: null });
        await mailer().sendMail({
          from, replyTo, to: testTo,
          subject: `[Test] ${notice.subject}`, text: notice.text, html: notice.html,
        });
        return json({ test_sent_to: testTo, plan_ends_in_sample: planEnds });
      }

      const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const today = saDate(new Date());

      const { data: profiles, error } = await supabase
        .from("profiles")
        .select("id, full_name, subscription_expires_at, subscription_store, subscription_will_renew")
        .in("subscription", ["pro", "business"])
        .is("refunded_at", null)
        .is("purged_at", null)
        .gt("subscription_expires_at", new Date().toISOString());
      if (error) throw new Error(error.message);

      const due = (profiles ?? [])
        .map((p) => ({ ...p, planEnds: saDate(p.subscription_expires_at) }))
        .filter((p) => inNoticeWindow(today, p.planEnds));

      const { data: already, error: sentError } = due.length
        ? await supabase
            .from("annual_renewal_notices")
            .select("user_id, period_end")
            .eq("status", "sent")
            .in("user_id", due.map((p) => p.id))
        : { data: [], error: null };
      if (sentError) throw new Error(sentError.message);
      const sent = new Set((already ?? []).map((r) => `${r.user_id}|${r.period_end}`));
      const toSend = due.filter((p) => !sent.has(`${p.id}|${p.planEnds}`));

      if (dryRun) {
        return json({
          today,
          due: due.length,
          would_send: toSend.map((p) => ({ user_id: p.id, plan_ends: p.planEnds })),
        });
      }

      const results = { sent: 0, failed: 0, skipped_no_email: 0 };
      const transport = toSend.length ? mailer() : null;
      for (const p of toSend) {
        const { data: userData } = await supabase.auth.admin.getUserById(p.id);
        const email = userData?.user?.email;
        if (!email) {
          results.skipped_no_email++;
          continue;
        }
        const notice = buildNotice({
          planEnds: p.planEnds,
          willRenew: p.subscription_will_renew,
          store: p.subscription_store,
          fullName: p.full_name,
        });
        let status: "sent" | "failed" = "sent";
        let errorText: string | null = null;
        try {
          await transport!.sendMail({ from, replyTo, to: email, subject: notice.subject, text: notice.text, html: notice.html });
          results.sent++;
        } catch (e) {
          status = "failed";
          errorText = e instanceof Error ? e.message : String(e);
          results.failed++;
        }
        const { error: logError } = await supabase.from("annual_renewal_notices").upsert(
          {
            user_id: p.id,
            period_end: p.planEnds,
            business_days_before: businessDaysBetween(today, p.planEnds),
            sent_to: email,
            status,
            error: errorText,
            sent_at: status === "sent" ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,period_end" },
        );
        if (logError) console.error("annual_renewal_notices write failed:", logError.message);
      }

      return json({ today, due: due.length, ...results });
    } catch (e) {
      console.error("annual-renewal-reminder error:", e);
      return json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  },
  { verifyJWT: false },
);
