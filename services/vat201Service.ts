// ─── VAT201 worksheet download (Phase 2, L5) ──────────────────────────────────
// Shares lib/vat201.ts as a PDF (expo-print), as the other downloads do.
// Company VAT screen (C12) only.
// ─────────────────────────────────────────────────────────────────────────────

import { vat201HTML, type Vat201Input } from "@/lib/vat201";
import { colour } from "@/tokens";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

export async function shareVat201PDF(input: Vat201Input): Promise<void> {
  const html = vat201HTML(input, { text: colour.text, textSub: colour.textSub, border: colour.border });
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing is not available on this device.");
  }
  await Sharing.shareAsync(uri, {
    mimeType: "application/pdf",
    dialogTitle: `VAT201 worksheet ${input.period.end.slice(0, 7)}`,
    UTI: "com.adobe.pdf",
  });
}
