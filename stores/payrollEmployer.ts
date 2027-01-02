// Whose payroll the payroll screens show (SARS coverage, sole proprietor
// payroll). With a company open: the company's. With no company open, a
// person who works for themselves runs their own payroll under their own
// PAYE number (phase2_breaks). Anyone else: none.
import { isEnabled } from "@/lib/featureFlags";
import { profileService } from "@/services/profileService";
import type { EmployerKey } from "@/services/payrollService";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany, useSideRole } from "@/stores/companyStore";
import { useEffect, useMemo, useState } from "react";

export interface PayrollEmployer {
  kind: "company" | "person";
  /** Pass to payrollService and teamService.etiEmployees. Stable between renders. */
  key: EmployerKey;
  /** The name on downloads: the company's, or the person's business or own name. */
  name: string;
}

export function usePayrollEmployer(): PayrollEmployer | null {
  const company = useActiveCompany();
  const side = useSideRole();
  const userId = useAuthStore((s) => s.user?.id);
  const [name, setName] = useState("");
  const personKey = useMemo(() => (userId ? { userId } : null), [userId]);
  const person = !company && !!personKey && side === "self_employed" && isEnabled("phase2_breaks");

  useEffect(() => {
    if (!person || !userId) return;
    let live = true;
    profileService
      .getProfile(userId)
      .then((p) => live && setName(p?.business_name?.trim() || p?.full_name?.trim() || ""))
      .catch(() => {});
    return () => { live = false; };
  }, [person, userId]);

  return useMemo(() => {
    if (company) return { kind: "company", key: company.id, name: company.name };
    if (person && personKey) return { kind: "person", key: personKey, name: name || "My business" };
    return null;
  }, [company, person, personKey, name]);
}
