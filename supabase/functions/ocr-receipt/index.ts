import Anthropic from "npm:@anthropic-ai/sdk";
// Single source of truth for category names + disambiguation hints — do not
// hardcode a second copy of the category list here. See constants/categories.ts
// for why this matters: three drifted copies of this list previously caused
// the OCR prompt to offer a stale, wrongly-named "Telephone & Cell" category
// with no fibre/ADSL/ISP keywords, so connectivity bills were consistently
// miscategorised as Software & Subscriptions.
import { CATEGORIES } from "../../../constants/categories.ts";

const CATEGORY_GUIDE = CATEGORIES.map(
  (c) => `- ${c.label}: ${c.examples}`,
).join("\n");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

Deno.serve(
  async (req) => {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    try {
      const { imageBase64 } = await req.json();

      if (!imageBase64) {
        return new Response(JSON.stringify({ error: "No image provided" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const client = new Anthropic({
        apiKey: Deno.env.get("ANTHROPIC_API_KEY"),
      });

      // claude-opus-4-5 retires on 22 Jan 2027. Claude Opus 5.5 always
      // thinks, so max_tokens must leave room for thinking as well as the JSON,
      // and low effort keeps a scan quick. Refusals are rare on receipts, but
      // "default" fallbacks retry a declined request on another model inside
      // the same call instead of failing the scan.
      const response = await client.beta.messages.create({
        model: "claude-opus-5-5",
        max_tokens: 16000,
        output_config: { effort: "low" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: "image/jpeg",
                  data: imageBase64,
                },
              },
              {
                type: "text",
                text: `You are a South African tax receipt OCR assistant. Extract the following fields from this receipt image and respond ONLY with a JSON object, no markdown, no explanation:
{
  "vendor": "business name on the receipt",
  "amount": "total amount as a number string e.g. 1250.00",
  "date": "date in YYYY-MM-DD format",
  "vatAmount": "VAT amount as number string if shown, else null",
  "category": "the single best-matching category label, exactly as written below",
  "notes": "brief description of what was purchased"
}

Categories (label: keywords to match against the receipt):
${CATEGORY_GUIDE}

Match on keywords, not just the category name — e.g. a fibre, ADSL, WiFi, or
ISP bill (Vodacom, MTN, Telkom, Cell C, RSAWeb, etc.) is "Telephone & Internet",
never "Software & Subscriptions" (that category is for apps/SaaS tools only,
not connectivity bills). If nothing matches, use "Personal / Other".

If you cannot determine a value, use null.`,
              },
            ],
          },
        ],
      });

      if (response.stop_reason === "refusal") {
        return new Response(JSON.stringify({ error: "Receipt could not be read" }), {
          status: 422,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Thinking blocks come before the answer, so find the text block
      // rather than assuming it is first.
      const textBlock = response.content.find((b) => b.type === "text");
      const text = textBlock && textBlock.type === "text" ? textBlock.text : "{}";
      const clean = text.replace(/```json|```/g, "").trim();
      const extracted = JSON.parse(clean);

      return new Response(JSON.stringify(extracted), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: e.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  },
  { verifyJWT: true },
);
