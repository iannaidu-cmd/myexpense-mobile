// ─── EMP201 worksheet download (Phase 2, L6) ──────────────────────────────────
// Shares lib/emp201.ts as a PDF (expo-print), as the employee tax pack does.
// ─────────────────────────────────────────────────────────────────────────────

import { emp201HTML, type Emp201Input } from "@/lib/emp201";
import { colour } from "@/tokens";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

export async function shareEmp201WorksheetPDF(input: Emp201Input): Promise<void> {
  const html = emp201HTML(input, { text: colour.text, textSub: colour.textSub, border: colour.border });
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing is not available on this device.");
  }
  const period = `${input.year}-${String(input.month).padStart(2, "0")}`;
  await Sharing.shareAsync(uri, {
    mimeType: "application/pdf",
    dialogTitle: `EMP201 worksheet ${period}`,
    UTI: "com.adobe.pdf",
  });
}
