// Deploy: npx supabase functions deploy company-team   (verify JWT on)
//
// Phase 2, part 4 (D2, D6). Called by the app with the signed-in person's
// session. Everything it reads or writes as that person goes through their
// own row security, so it can only do what they may do.
//
//   {"action": "invite", "company_id", "email", "role": "staff" | "admin"}
//     Adds the invite (company_members: owner only, seat limit checked by the
//     company_members_check_seats trigger) and emails the person to open
//     MyExpense and sign in with that email. They see the invite there.
//
//   {"action": "slip", "claim_id"}
//     A 5-minute link to a claim's slip photo, for the person who sent the
//     claim or the company's owner and admins (claims row security decides).
//     Storage policies are not changed: the link is signed here.
//
// Errors come back as {"error": "<code>"}; the app turns codes into words
// (services/teamService.ts TEAM_ERRORS).
//
// Mail goes out through the hello@myexpense.co.za mailbox over SMTP on port
// 465, as annual-renewal-reminder does. Secrets: SMTP_HOST, SMTP_PORT,
// SMTP_USER, SMTP_PASS, MAIL_FROM.
import { createClient } from "npm:@supabase/supabase-js";
import nodemailer from "npm:nodemailer@6.9.16";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inviteEmail(company: string, inviter: string, role: string) {
  const what = role === "admin"
    ? "log trips, send work costs to the company, and approve and pay back claims"
    : "log trips and send your work costs to the company to pay back";
  const text =
    `${inviter} invited you to join ${company} on MyExpense.\n\n` +
    `On the team you can ${what}. The company only sees the claims you send, and your trip log if you choose to share it. Your personal records stay private.\n\n` +
    `To say yes, open MyExpense and sign in with this email address. If you don't have the app yet, get it from the App Store or Google Play: https://myexpense.co.za\n\n` +
    `If you weren't expecting this, you can ignore this email.\n\nMyExpense`;
  const html =
    `<p>${escapeHtml(inviter)} invited you to join <b>${escapeHtml(company)}</b> on MyExpense.</p>` +
    `<p>On the team you can ${what}. The company only sees the claims you send, and your trip log if you choose to share it. Your personal records stay private.</p>` +
    `<p>To say yes, open MyExpense and sign in with this email address. If you don't have the app yet, get it from the App Store or Google Play: <a href="https://myexpense.co.za">myexpense.co.za</a></p>` +
    `<p>If you weren't expecting this, you can ignore this email.</p><p>MyExpense</p>`;
  return { subject: `${company} invited you to MyExpense`, text, html };
}

Deno.serve(async (req) => {
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "unauthorized" }, 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await asUser.auth.getUser();
  const user = userData?.user;
  if (userError || !user) return json({ error: "unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));

  try {
    if (body?.action === "invite") {
      const companyId = String(body.company_id ?? "");
      const email = String(body.email ?? "").trim().toLowerCase();
      const role = body.role === "admin" ? "admin" : "staff";
      if (!companyId || !EMAIL_RE.test(email) || email.length > 254) return json({ error: "bad_email" }, 400);
      if (email === (user.email ?? "").toLowerCase()) return json({ error: "own_email" }, 400);

      // Row security: only the owner can read the company and add the invite.
      const { data: company } = await asUser.from("companies").select("id, name, owner_id").eq("id", companyId).maybeSingle();
      if (!company || company.owner_id !== user.id) return json({ error: "not_allowed" }, 403);

      const { error: insertError } = await asUser.from("company_members").insert({
        company_id: companyId,
        invited_email: email,
        role,
        status: "invited",
        invited_by: user.id,
      });
      if (insertError) {
        if (insertError.message.includes("team_full")) return json({ error: "team_full" }, 409);
        if (insertError.code === "23505") return json({ error: "already_invited" }, 409);
        return json({ error: insertError.message }, 400);
      }

      const { data: profile } = await asUser.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
      const inviter = (profile?.full_name ?? "").trim() || "The owner";
      const mail = inviteEmail(company.name, inviter, role);
      let emailed = true;
      try {
        const transport = nodemailer.createTransport({
          host: Deno.env.get("SMTP_HOST"),
          port: Number(Deno.env.get("SMTP_PORT") ?? 465),
          secure: true,
          auth: { user: Deno.env.get("SMTP_USER"), pass: Deno.env.get("SMTP_PASS") },
        });
        await transport.sendMail({
          from: Deno.env.get("MAIL_FROM") ?? "MyExpense <hello@myexpense.co.za>",
          replyTo: "hello@myexpense.co.za",
          to: email,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        });
      } catch (e) {
        // The invite stands; they still see it when they sign in.
        console.error("invite email failed", e instanceof Error ? e.message : e);
        emailed = false;
      }
      return json({ ok: true, emailed });
    }

    if (body?.action === "slip") {
      const claimId = String(body.claim_id ?? "");
      // Row security: the sender, or the company's owner and admins.
      const { data: claim } = await asUser.from("claims").select("id, storage_path").eq("id", claimId).maybeSingle();
      if (!claim) return json({ error: "claim_not_found" }, 404);
      if (!claim.storage_path) return json({ url: null });
      const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
      const { data: signed, error: signError } = await admin.storage
        .from("receipts")
        .createSignedUrl(claim.storage_path, 300);
      if (signError) return json({ url: null });
      return json({ url: signed?.signedUrl ?? null });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "failed" }, 500);
  }
});
