import { CompanyTaxBreaks } from "@/components/CompanyTaxBreaks";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { isEnabled } from "@/lib/featureFlags";
import {
  FOREIGN_EMPLOYMENT_MIN_DAYS,
  FOREIGN_EMPLOYMENT_MIN_STRETCH,
  FOREIGN_INCOME_EXEMPTION,
  SBC_BRACKETS,
  TFSA_ANNUAL_CAP,
} from "@/lib/taxRules";
import { SARS_STEP_ROWS, breakGroups, type TaxBreakRow } from "@/lib/taxBreaks";
import { salesSummary, turnoverStatusLabel, type PersonalTurnoverAnswers } from "@/lib/turnoverPersonal";
import { incomeService } from "@/services/incomeService";
import { profileService } from "@/services/profileService";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany, useSideRole } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const fmtR = (n: number) =>
  `R ${n.toLocaleString("en-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

function Card({
  icon,
  title,
  subtitle,
  appliesToMe,
  children,
}: {
  icon: string;
  title: string;
  subtitle: string;
  appliesToMe: boolean;
  children: React.ReactNode;
}) {
  return (
    <View
      style={{
        backgroundColor: colour.white,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colour.borderLight,
        marginBottom: space.md,
        overflow: "hidden",
      }}
    >
      {/* Header */}
      <View style={{ flexDirection: "row", alignItems: "center", padding: space.md, gap: space.md }}>
        <View style={{
          width: 40, height: 40, borderRadius: 12,
          backgroundColor: "transparent",
          alignItems: "center", justifyContent: "center", flexShrink: 0,
        }}>
          <IconSymbol name={icon as any} size={18} color={colour.accentDeep} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: "700", color: colour.text }}>{title}</Text>
          <Text style={{ fontSize: 11, color: colour.textSub, marginTop: 1 }}>{subtitle}</Text>
        </View>
        <View style={{
          borderWidth: 1,
          borderColor: colour.border,
          borderRadius: radius.pill,
          paddingHorizontal: 8, paddingVertical: 3,
        }}>
          <Text style={{
            fontSize: 10, fontWeight: "700",
            color: appliesToMe ? colour.text : colour.textSub,
          }}>
            {appliesToMe ? "May apply" : "Unlikely to apply"}
          </Text>
        </View>
      </View>

      {/* Body */}
      <View style={{ borderTopWidth: 1, borderTopColor: colour.borderLight, padding: space.md }}>
        {children}
      </View>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={{
      backgroundColor: colour.noir, borderRadius: radius.sm,
      padding: space.md, marginTop: space.sm,
      flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    }}>
      <Text style={{ fontSize: 12, color: colour.onNoir2, flex: 1, marginRight: 8 }}>{label}</Text>
      <Text style={{ fontSize: 13, fontWeight: "800", color: colour.primary }}>{value}</Text>
    </View>
  );
}

function Note({ text }: { text: string }) {
  return (
    <View style={{
      backgroundColor: colour.white, borderWidth: 1, borderColor: colour.border,
      borderRadius: radius.note,
      padding: space.sm, marginTop: space.sm,
      flexDirection: "row", gap: space.xs, alignItems: "flex-start",
    }}>
      <IconSymbol name="info.circle.fill" size={13} color={colour.primary} style={{ marginTop: 1 } as any} />
      <Text style={{ flex: 1, fontSize: 12, color: colour.text, lineHeight: 17 }}>{text}</Text>
    </View>
  );
}

// ─── Phase 2: Tax breaks by role ──────────────────────────────────────────────
// Each group sees only the breaks that are theirs, in plain language with no
// section numbers. Live builds keep the screen below unchanged.
const P = ({ children }: { children: string }) => (
  <Text style={{ fontSize: 13, color: colour.text, lineHeight: 20 }}>{children}</Text>
);

function EquipmentCard({ forCompany }: { forCompany: boolean }) {
  return (
    <Card icon="laptopcomputer" title="Write off big equipment faster" subtitle="New machinery for manufacturing" appliesToMe={false}>
      <P>
        {`If ${forCompany ? "the company buys" : "you buy"} new machinery for a manufacturing process, SARS lets ${forCompany ? "it" : "you"} deduct most of the cost in the first year, instead of spreading it over many years.`}
      </P>
      <Fact label="Year 1 deduction" value="40% of cost" />
      <Note text={forCompany
        ? "Only for machinery used in manufacturing, not office computers or furniture. Those are claimed as wear and tear."
        : "Only for factory and industrial machinery, not laptops, desks or office gear. Most freelancers won't qualify."} />
    </Card>
  );
}

function SavingsCard() {
  return (
    <Card icon="dollarsign.circle.fill" title="Tax-free savings account" subtitle="Save and grow money without tax" appliesToMe>
      <P>Everything a tax-free savings account earns, like interest, dividends and growth, is free of tax.</P>
      <Fact label="Most you can put in per year" value={fmtR(TFSA_ANNUAL_CAP)} />
      <View style={{ marginTop: space.sm, gap: space.xs }}>
        <Note text={`Putting in more than ${fmtR(TFSA_ANNUAL_CAP)} in a tax year costs a 40% penalty on the extra.`} />
        <Note text="Unlike a retirement annuity, what you put in doesn't lower your tax. The benefit is that what it earns is tax-free." />
      </View>
    </Card>
  );
}

function RoleTaxBreaks({ role }: { role: "employee" | "employer" | "self_employed" }) {
  const intro =
    role === "employee"
      ? "SARS offers a few special tax breaks. These are the ones that can apply to you as an employee."
      : role === "employer"
        ? "SARS offers a few special tax breaks for companies. These are the ones that can apply to your business."
        : "SARS offers a few special tax breaks. These are the ones that can apply to you as a self-employed person.";
  return (
    <>
      <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 20, marginBottom: space.lg }}>{intro}</Text>
      {role === "employee" && (
        <>
          <Card icon="globe" title="Working abroad tax break" subtitle="Pay for work done outside South Africa" appliesToMe>
            <P>
              {`If you work outside South Africa for more than ${FOREIGN_EMPLOYMENT_MIN_DAYS} full days in any 12 months, with more than ${FOREIGN_EMPLOYMENT_MIN_STRETCH} of them in a row, the pay for that work can be tax-free here.`}
            </P>
            <Fact label="Tax-free up to" value={fmtR(FOREIGN_INCOME_EXEMPTION)} />
            <Note text="Check if you qualify under Deductions, then Working abroad." />
          </Card>
          <SavingsCard />
        </>
      )}
      {role === "self_employed" && (
        <>
          <EquipmentCard forCompany={false} />
          <SavingsCard />
        </>
      )}
      {role === "employer" && (
        <>
          <Card icon="building.2.fill" title="Lower tax rates for small companies" subtitle="Small business corporation" appliesToMe>
            <P>Small companies (Pty Ltd or CC) with income under R20 million can pay less tax on their profit, starting at 0% on the first part.</P>
            <Fact label={`First ${fmtR(SBC_BRACKETS[0].limit)} of profit`} value="0% tax" />
            <Note text="Every shareholder must be a person, not another company, and the company mustn't hold shares in other companies, with a few exceptions." />
          </Card>
          <EquipmentCard forCompany />
        </>
      )}
      <View style={{
        backgroundColor: colour.noir, borderRadius: radius.md,
        padding: space.md, flexDirection: "row", gap: space.sm, alignItems: "flex-start",
      }}>
        <IconSymbol name="person.fill" size={16} color={colour.primary} style={{ marginTop: 1 } as any} />
        <Text style={{ flex: 1, fontSize: 12, color: colour.onNoir2, lineHeight: 18 }}>
          Not sure if any of these apply to you? A registered tax practitioner can check your situation.
        </Text>
      </View>
    </>
  );
}

// ─── Phase 2, brief phase 6 (F1): every tax break in two groups ──────────────
// Business first for freelancers and sole proprietors, personal first for
// employees. Only the turnover tax check has a status; the others open an
// explanation (app/tax-break.tsx).
function BreakRow({ row, status, last, onPress }: { row: Pick<TaxBreakRow, "icon" | "title" | "sub">; status?: string; last: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      style={{
        flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 14,
        borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight,
      }}
    >
      <IconSymbol name={row.icon as any} size={18} color={colour.accentDeep} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{row.title}</Text>
        <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>{row.sub}</Text>
      </View>
      {status ? (
        <View style={{ borderWidth: 1, borderColor: colour.border, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3 }}>
          <Text style={{ fontSize: 10.5, fontWeight: "700", color: colour.textSub }}>{status}</Text>
        </View>
      ) : (
        <IconSymbol name="chevron.right" size={14} color={colour.textHint} />
      )}
    </TouchableOpacity>
  );
}

function GroupedTaxBreaks({ role }: { role: "employee" | "employer" | "self_employed" }) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const activeTaxYear = useExpenseStore((s) => s.activeTaxYear);
  const [turnoverStatus, setTurnoverStatus] = useState<string | undefined>(undefined);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      let live = true;
      Promise.all([profileService.getProfile(user.id), incomeService.getIncome(user.id, activeTaxYear)])
        .then(([p, rows]) => {
          if (!live) return;
          setTurnoverStatus(
            turnoverStatusLabel(
              p?.turnover_tax_answers as Partial<PersonalTurnoverAnswers> | null,
              p?.turnover_tax_registered_on,
              salesSummary(rows).sales,
            ),
          );
        })
        .catch(() => {});
      return () => { live = false; };
    }, [user, activeTaxYear]),
  );

  return (
    <>
      <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 20, marginBottom: space.lg }}>
        Tax breaks that may apply to you, explained simply.
      </Text>
      {breakGroups(role).map((g) => (
        <View key={g.title} style={{ marginBottom: space.lg }}>
          <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginBottom: space.xs }}>{g.title}</Text>
          <View style={{
            backgroundColor: colour.white, borderRadius: radius.md, borderWidth: 1, borderColor: colour.borderLight,
            paddingHorizontal: space.md,
          }}>
            {g.rows.map((r, i) => (
              <BreakRow
                key={r.id}
                row={r}
                last={i === g.rows.length - 1}
                status={r.id === "turnover" ? turnoverStatus ?? "Not checked yet" : undefined}
                onPress={() =>
                  router.push((r.id === "turnover" ? "/turnover-check" : `/tax-break?id=${r.id}`) as any)
                }
              />
            ))}
          </View>
        </View>
      ))}
      <View style={{ marginBottom: space.lg }}>
        <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginBottom: space.xs }}>Your records</Text>
        <View style={{
          backgroundColor: colour.white, borderRadius: radius.md, borderWidth: 1, borderColor: colour.borderLight,
          paddingHorizontal: space.md,
        }}>
          <BreakRow
            row={{ icon: "house.fill", title: "Money from a property", sub: "Rent you earn, less what the property costs" }}
            last
            onPress={() => router.push("/rental-properties" as any)}
          />
        </View>
      </View>
      <View style={{ marginBottom: space.lg }}>
        <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginBottom: space.xs }}>Steps to take with SARS</Text>
        <View style={{
          backgroundColor: colour.white, borderRadius: radius.md, borderWidth: 1, borderColor: colour.borderLight,
          paddingHorizontal: space.md,
        }}>
          {SARS_STEP_ROWS.map((r, i) => (
            <BreakRow
              key={r.id}
              row={r}
              last={i === SARS_STEP_ROWS.length - 1}
              onPress={() => router.push(`/sars-guide?id=${r.id}` as any)}
            />
          ))}
        </View>
      </View>
    </>
  );
}

export default function GovernmentConcessionsScreen() {
  const earningType = useAuthStore((s) => s.earningType);
  const side = useSideRole();
  // C6: with a company open, its own tax breaks and their results.
  const company = useActiveCompany();
  if (company) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Tax breaks to check" subtitle={company.name} showBack />
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}
          showsVerticalScrollIndicator={false}
        >
          <CompanyTaxBreaks company={company} />
        </ScrollView>
        <MXTabBar />
      </SafeAreaView>
    );
  }
  if (isEnabled("phase2_breaks")) {
    const role = side === "employee" || side === "employer" ? side : "self_employed";
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Tax breaks" showBack />
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}
          showsVerticalScrollIndicator={false}
        >
          <GroupedTaxBreaks role={role} />
        </ScrollView>
        <MXTabBar />
      </SafeAreaView>
    );
  }
  if (isEnabled("phase2_roles")) {
    const role = earningType === "employee" || earningType === "employer" ? earningType : "self_employed";
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader
          title="Tax breaks"
          subtitle={role === "employee" ? "For employees" : role === "employer" ? "For employers" : "For the self-employed"}
          showBack
        />
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}
          showsVerticalScrollIndicator={false}
        >
          <RoleTaxBreaks role={role} />
        </ScrollView>
        <MXTabBar />
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader
        title="Government concessions"
        subtitle="Tax breaks explained simply"
        showBack
      />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 20, marginBottom: space.lg }}>
          SARS offers a few special tax breaks. Here's what each one means in plain English, and whether it's likely to affect you as a freelancer.
        </Text>

        {/* S12C */}
        <Card
          icon="laptopcomputer"
          title="Write off big equipment faster"
          subtitle="For factories and heavy machinery"
          appliesToMe={false}
        >
          <Text style={{ fontSize: 13, color: colour.text, lineHeight: 20 }}>
            If you buy heavy machinery for a manufacturing process, SARS lets you deduct most of the cost in the first year, instead of spreading it out over many years.
          </Text>
          <Fact label="Year 1 deduction" value="40% of cost" />
          <Note text="This is for factories and industrial equipment, not laptops, desks, or office gear. Most freelancers won't qualify." />
        </Card>

        {/* SBC */}
        <Card
          icon="building.2.fill"
          title="Lower tax rates for small companies"
          subtitle="For small Pty Ltd companies and CCs"
          appliesToMe={false}
        >
          <Text style={{ fontSize: 13, color: colour.text, lineHeight: 20 }}>
            Small registered companies (PTY Ltd or CC) with income under R20 million pay tax at lower rates than individuals, starting at 0% on the first portion of profit.
          </Text>
          <Fact label={`First ${fmtR(SBC_BRACKETS[0].limit)} of profit`} value="0% tax" />
          <Note text="This only applies to registered companies, not sole proprietors. If you're freelancing as an individual, you're already on the correct individual tax table." />
        </Card>

        {/* S10(1)(o) */}
        <Card
          icon="globe"
          title="Working abroad tax break"
          subtitle="For people employed by a foreign company"
          appliesToMe={false}
        >
          <Text style={{ fontSize: 13, color: colour.text, lineHeight: 20 }}>
            If you're employed by a foreign company and spend more than 183 days outside South Africa in a year, up to R1.25 million of that income is tax-free in SA.
          </Text>
          <Fact label="Tax-free exemption limit" value={fmtR(FOREIGN_INCOME_EXEMPTION)} />
          <Note text="This only applies if you're physically working abroad for a foreign employer for most of the year. Freelancers based in SA don't qualify, nor does self-employed income." />
        </Card>

        {/* TFSA */}
        <Card
          icon="dollarsign.circle.fill"
          title="Tax-free savings account (TFSA)"
          subtitle="Save and grow money completely tax-free"
          appliesToMe
        >
          <Text style={{ fontSize: 13, color: colour.text, lineHeight: 20 }}>
            A TFSA is a savings account where all growth (interest, dividends and investment gains) is completely tax-free. You don't pay a cent of tax on what you earn inside it.
          </Text>
          <Fact label="Maximum you can put in per year" value={fmtR(TFSA_ANNUAL_CAP)} />
          <View style={{ marginTop: space.sm, gap: space.xs }}>
            <Note text={`Going over ${fmtR(TFSA_ANNUAL_CAP)} in a tax year triggers a 40% penalty on the excess. SARS is strict about this.`} />
            <Note text="Unlike a retirement annuity, TFSA contributions are not a tax deduction. The benefit is on the growth, not the contribution. Don't log it as a business expense." />
          </View>
        </Card>

        {/* Footer note */}
        <View style={{
          backgroundColor: colour.noir, borderRadius: radius.md,
          padding: space.md, flexDirection: "row", gap: space.sm, alignItems: "flex-start",
        }}>
          <IconSymbol name="person.fill.checkmark" size={16} color={colour.primary} style={{ marginTop: 1 } as any} />
          <Text style={{ flex: 1, fontSize: 12, color: colour.onNoir2, lineHeight: 18 }}>
            Not sure if any of these apply to you? A registered SARS tax practitioner can check your situation in under an hour. It's usually worth it.
          </Text>
        </View>
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
