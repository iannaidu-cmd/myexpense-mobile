import { showNotice } from "@/components/NoticeHost";
﻿import { InfoBanner } from "@/components/InfoBanner";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { SuccessModal } from "@/components/SuccessModal";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { displayDateToISO, formatDateInputDDMMYYYY, isoToDisplayDate } from "@/lib/dateInput";
import { validateDateOfBirth } from "@/lib/validation";
import { medicalSchemeFeesCredit } from "@/lib/itr12Summary";
import { WORK_TYPES } from "@/lib/workType";
import { isEnabled } from "@/lib/featureFlags";
import { useVehicleStore } from "@/stores/vehicleStore";
import { profileService } from "@/services/profileService";
import { useSideRole } from "@/stores/companyStore";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space, typography } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { safeBack } from "@/lib/navigation";
// ─── Profile Screen ────────────────────────────────────────────────────────────
// Dedicated "My Profile" screen showing and editing user details.
// Accessible from Settings → My Profile.
// ─────────────────────────────────────────────────────────────────────────────

export default function ProfileScreen() {
  const router = useRouter();
  const { user, earningType, hasSideIncome } = useAuthStore();
  // Phase 2: each role sees only its own fields. Employees have no trading
  // name or VAT unless they earn on the side; "How do you work?" is for the
  // self-employed only (How you earn on the Me tab sets the role).
  const phase2 = isEnabled("phase2_roles");
  // An owner paid a salary by their company is an employee here too.
  const side = useSideRole();
  const showBusiness = !(phase2 && (earningType === "employee" || side === "employee")) || (isEnabled("phase2_employee") && hasSideIncome);
  const showWorkType = !phase2 || earningType === "self_employed";
  const workTypeChoices = phase2 ? WORK_TYPES.filter((w) => w.id !== "employed") : WORK_TYPES;
  const { activeTaxYear, expenses, loadExpenses } = useExpenseStore();
  const [loading, setLoading] = useState(true);
  // Taken once per visit; the age preview only needs day-level accuracy.
  const [now] = useState(() => Date.now());
  const [saving, setSaving] = useState(false);
  const [successVisible, setSuccessVisible] = useState(false);

  // Profile fields
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState(user?.email ?? "");
  const [businessName, setBusinessName] = useState("");
  const [phone, setPhone] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [subscription, setSubscription] = useState("free");

  // Tax profile (persisted to Supabase profiles — shared with the Tax
  // Liability module's inputs screen, see app/tax-liability-inputs.tsx)
  const [dateOfBirth, setDateOfBirth] = useState(""); // "DD/MM/YYYY" display
  const [taxDependants, setTaxDependants] = useState(0);
  const [taxDisability, setTaxDisability] = useState(false);
  const [taxMedMonthly, setTaxMedMonthly] = useState("");
  const [vatRegistered, setVatRegistered] = useState(false);
  const [workType, setWorkType] = useState("");
  const [savedWorkType, setSavedWorkType] = useState("");

  useEffect(() => {
    if (!user) return; // the spinner only shows with a user (see render)
    // Logged medical aid expenses count as contributions for the credit preview.
    loadExpenses(user.id, activeTaxYear);
    profileService
      .getProfile(user.id)
      .then((p) => {
        if (p) {
          setFullName(p.full_name ?? "");
          setBusinessName(p.business_name ?? "");
          setPhone(p.phone ?? "");
          setTaxNumber(p.tax_number ?? "");
          setSubscription(p.subscription ?? "free");
          setDateOfBirth(p.date_of_birth ? isoToDisplayDate(p.date_of_birth) : "");
          setTaxDependants(p.medical_aid_dependants ?? 0);
          setTaxDisability(p.has_disability ?? false);
          setTaxMedMonthly(p.medical_aid_monthly ? String(p.medical_aid_monthly) : "");
          setVatRegistered(p.vat_registered ?? false);
          setWorkType(p.work_type ?? "");
          setSavedWorkType(p.work_type ?? "");
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [user, activeTaxYear, loadExpenses]);

  const handleSave = async () => {
    if (!user) return;

    if (dateOfBirth) {
      const dobError = validateDateOfBirth(displayDateToISO(dateOfBirth));
      if (dobError) {
        showNotice({ title: "Check your date of birth", message: dobError });
        return;
      }
    }

    setSaving(true);
    try {
      await profileService.updateProfile(user.id, {
        full_name: fullName.trim(),
        business_name: businessName.trim(),
        phone: phone.trim(),
        tax_number: taxNumber.trim(),
        date_of_birth: dateOfBirth ? displayDateToISO(dateOfBirth) : null,
        medical_aid_monthly: parseFloat(taxMedMonthly) || null,
        medical_aid_dependants: taxDependants,
        has_disability: taxDisability,
        ...(workType ? { work_type: workType } : {}),
      });
      if (workType) useAuthStore.setState({ needsProfileSetup: false });
      // Work type decides whether vehicle wear & tear can be claimed
      // (lib/workType.ts), so recompute it, same as Profile setup does.
      if (workType && workType !== savedWorkType) {
        setSavedWorkType(workType);
        useVehicleStore.getState().syncWearAndTear(user.id, activeTaxYear);
      }
      setSuccessVisible(true);
    } catch {
      showNotice({ title: "Couldn't save your profile", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  const initials =
    fullName
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2) ||
    (email[0]?.toUpperCase() ?? "?");

  const planLabel =
    subscription === "pro"
      ? "Pro Plan"
      : subscription === "business"
        ? "Business Plan"
        : "Free Plan";

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colour.background }}
    >
      <StatusBar barStyle="dark-content" />

      <MXHeader
        title="My profile"
        subtitle="Manage your personal details"
        showBack
        backLabel="Settings"
        onBack={() => safeBack(router)}
        right={
          <TouchableOpacity
            onPress={handleSave}
            disabled={saving}
            style={{
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.pill,
              paddingHorizontal: space.md,
              paddingVertical: space.xs,
            }}
          >
            {saving ? (
              <ActivityIndicator color={colour.white} size="small" />
            ) : (
              <Text style={{ ...typography.labelS, color: colour.text }}>
                Save
              </Text>
            )}
          </TouchableOpacity>
        }
      />

      {/* ── White card ── */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: colour.background,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            overflow: "hidden",
          }}
        >
          {loading && user ? (
            <View
              style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <ActivityIndicator color={colour.primary} />
            </View>
          ) : (
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: space.lg }}
            >
              {/* Avatar */}
              <View style={{ alignItems: "center", marginBottom: space.xl }}>
                <View
                  style={{
                    width: 80,
                    height: 80,
                    borderRadius: 40,
                    backgroundColor: colour.primary,
                    alignItems: "center",
                    justifyContent: "center",
                    marginBottom: space.sm,
                  }}
                >
                  <Text style={{ ...typography.h1, color: colour.white }}>
                    {initials}
                  </Text>
                </View>
                <View
                  style={{
                    backgroundColor: colour.white,
                    borderWidth: 1,
                    borderColor: colour.border,
                    borderRadius: radius.pill,
                    paddingHorizontal: space.md,
                    paddingVertical: 4,
                  }}
                >
                  <Text
                    style={{ ...typography.captionM, color: colour.primary }}
                  >
                    {planLabel}
                  </Text>
                </View>
              </View>

              {/* Form fields */}
              <View
                style={{
                  backgroundColor: colour.white,
                  borderRadius: radius.lg,
                  borderWidth: 1,
                  borderColor: colour.borderLight,
                  overflow: "hidden",
                  marginBottom: space.md,
                }}
              >
                {[
                  {
                    label: "Full Name",
                    value: fullName,
                    setter: setFullName,
                    placeholder: "Your name and surname",
                    editable: true,
                  },
                  {
                    label: "Email Address",
                    value: email,
                    setter: setEmail,
                    placeholder: "",
                    editable: false,
                  },
                  {
                    label: "Business / Trading Name",
                    value: businessName,
                    setter: setBusinessName,
                    placeholder: "Optional",
                    editable: true,
                  },
                  {
                    label: "Phone Number",
                    value: phone,
                    setter: setPhone,
                    placeholder: "e.g. 082 123 4567",
                    editable: true,
                  },
                  {
                    label: "SARS Tax Number",
                    value: taxNumber,
                    setter: setTaxNumber,
                    placeholder: "e.g. 1234567890",
                    editable: true,
                  },
                ].filter((f) => showBusiness || f.label !== "Business / Trading Name").map((field, idx, arr) => (
                  <View
                    key={field.label}
                    style={{
                      padding: space.md,
                      borderBottomWidth: idx < arr.length - 1 ? 1 : 0,
                      borderBottomColor: colour.borderLight,
                    }}
                  >
                    <Text
                      style={{
                        ...typography.captionM,
                        color: colour.textHint,
                        letterSpacing: 0.5,
                        marginBottom: 4,
                      }}
                    >
                      {field.label}
                    </Text>
                    <TextInput
                      value={field.value}
                      onChangeText={field.editable ? field.setter : undefined}
                      placeholder={field.placeholder}
                      placeholderTextColor={colour.textHint}
                      editable={field.editable}
                      style={{
                        ...typography.bodyM,
                        color: field.editable ? colour.text : colour.textSub,
                        paddingVertical: 4,
                      }}
                      autoCapitalize={
                        field.label === "Email Address" ? "none" : "words"
                      }
                      keyboardType={
                        field.label === "Phone Number"
                          ? "phone-pad"
                          : field.label === "SARS Tax Number"
                            ? "numeric"
                            : "default"
                      }
                    />
                  </View>
                ))}
              </View>

              {/* ── Tax profile section ────────────────────────────────── */}
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "700",
                  color: colour.textSub,
                  letterSpacing: 0.8,
                  marginBottom: space.sm,
                  marginTop: space.lg,
                }}
              >
                TAX PROFILE
              </Text>
              <View
                style={{
                  backgroundColor: colour.white,
                  borderRadius: radius.lg,
                  borderWidth: 1,
                  borderColor: colour.borderLight,
                  overflow: "hidden",
                  marginBottom: space.md,
                }}
              >
                {/* Work type */}
                {showWorkType && (
                <View
                  style={{
                    padding: space.md,
                    borderBottomWidth: 1,
                    borderBottomColor: colour.borderLight,
                  }}
                >
                  <Text style={{ ...typography.captionM, color: colour.textHint, letterSpacing: 0.5, marginBottom: space.sm }}>
                    How do you work?
                  </Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                    {workTypeChoices.map((wt) => (
                      <TouchableOpacity
                        key={wt.id}
                        onPress={() => setWorkType(wt.id)}
                        style={{
                          paddingVertical: 8,
                          paddingHorizontal: space.md,
                          borderRadius: radius.pill,
                          borderWidth: 1.5,
                          borderColor: workType === wt.id ? colour.text : colour.borderLight,
                          backgroundColor: workType === wt.id ? colour.text : colour.white,
                        }}
                      >
                        <Text
                          style={{
                            ...typography.fchipText,
                            color: workType === wt.id ? colour.white : colour.textSub,
                          }}
                        >
                          {wt.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Text style={{ ...typography.hintText, color: colour.textSub, marginTop: 6 }}>
                    Decides whether you can claim your vehicle costs
                  </Text>
                </View>
                )}

                {/* Date of birth */}
                <View
                  style={{
                    padding: space.md,
                    borderBottomWidth: 1,
                    borderBottomColor: colour.borderLight,
                  }}
                >
                  <Text style={{ ...typography.captionM, color: colour.textHint, letterSpacing: 0.5, marginBottom: 4 }}>
                    Date of birth
                  </Text>
                  <TextInput
                    value={dateOfBirth}
                    onChangeText={(t) => setDateOfBirth(formatDateInputDDMMYYYY(t))}
                    placeholder="DD/MM/YYYY"
                    placeholderTextColor={colour.textHint}
                    keyboardType="number-pad"
                    style={{ ...typography.bodyM, color: colour.text, paddingVertical: 4 }}
                  />
                  <Text style={{ fontSize: 11, color: colour.textSub, marginTop: 4 }}>
                    Used to apply the correct SARS age-based tax rebate
                  </Text>
                </View>

                {/* Medical aid dependants */}
                <View
                  style={{
                    padding: space.md,
                    borderBottomWidth: 1,
                    borderBottomColor: colour.borderLight,
                  }}
                >
                  <Text style={{ ...typography.captionM, color: colour.textHint, letterSpacing: 0.5, marginBottom: space.sm }}>
                    Medical aid dependants (excluding yourself)
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                    <TouchableOpacity
                      onPress={() => setTaxDependants((v) => Math.max(0, v - 1))}
                      style={{
                        width: 36, height: 36, borderRadius: 18,
                        backgroundColor: colour.surface2,
                        alignItems: "center", justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 20, color: colour.text, lineHeight: 24 }}>−</Text>
                    </TouchableOpacity>
                    <Text style={{ fontSize: 20, fontWeight: "700", color: colour.text, minWidth: 28, textAlign: "center" }}>
                      {taxDependants}
                    </Text>
                    <TouchableOpacity
                      onPress={() => setTaxDependants((v) => Math.min(10, v + 1))}
                      style={{
                        width: 36, height: 36, borderRadius: 18,
                        backgroundColor: colour.surface2,
                        alignItems: "center", justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 20, color: colour.text, lineHeight: 24 }}>+</Text>
                    </TouchableOpacity>
                    <Text style={{ fontSize: 12, color: colour.textSub, flex: 1 }}>
                      {taxDependants === 0 ? "just yourself" : taxDependants === 1 ? "1 dependant" : `${taxDependants} dependants`}
                    </Text>
                  </View>
                </View>

                {/* Disability */}
                <View
                  style={{
                    padding: space.md,
                    borderBottomWidth: 1,
                    borderBottomColor: colour.borderLight,
                  }}
                >
                  <Text style={{ ...typography.captionM, color: colour.textHint, letterSpacing: 0.5, marginBottom: space.sm }}>
                    Disability (you or a dependant)
                  </Text>
                  <View style={{ flexDirection: "row", gap: space.sm }}>
                    {[
                      { label: "No disability", value: false },
                      { label: "Yes — disability", value: true },
                    ].map((opt) => (
                      <TouchableOpacity
                        key={String(opt.value)}
                        onPress={() => setTaxDisability(opt.value)}
                        style={{
                          flex: 1,
                          paddingVertical: 10,
                          borderRadius: radius.md,
                          borderWidth: 1.5,
                          borderColor: taxDisability === opt.value ? colour.text : colour.borderLight,
                          backgroundColor: taxDisability === opt.value ? colour.text : colour.white,
                          alignItems: "center",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "600",
                            color: taxDisability === opt.value ? colour.white : colour.textSub,
                          }}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                {/* Medical aid monthly contributions */}
                <View
                  style={{
                    padding: space.md,
                    borderBottomWidth: 1,
                    borderBottomColor: colour.borderLight,
                  }}
                >
                  <Text style={{ ...typography.captionM, color: colour.textHint, letterSpacing: 0.5, marginBottom: 4 }}>
                    Monthly medical aid contribution (R)
                  </Text>
                  <TextInput
                    value={taxMedMonthly}
                    onChangeText={setTaxMedMonthly}
                    placeholder="0"
                    placeholderTextColor={colour.textHint}
                    keyboardType="decimal-pad"
                    style={{ ...typography.bodyM, color: colour.text, paddingVertical: 4 }}
                  />
                  <Text style={{ fontSize: 11, color: colour.textSub, marginTop: 4 }}>
                    What you pay your medical aid each month
                  </Text>
                </View>

                {/* VAT registration, moved to its own VAT area */}
                {showBusiness && (
                <TouchableOpacity
                  onPress={() => router.push("/vat-summary" as any)}
                  style={{
                    padding: space.md,
                    flexDirection: "row",
                    alignItems: "center",
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ ...typography.captionM, color: colour.textHint, letterSpacing: 0.5, marginBottom: 4 }}>
                      VAT
                    </Text>
                    <Text style={{ ...typography.bodyM, color: colour.text }}>
                      {vatRegistered ? "VAT registered" : "Not VAT registered"}
                    </Text>
                  </View>
                  <IconSymbol name="chevron.right" size={16} color={colour.textHint} />
                </TouchableOpacity>
                )}
              </View>

              {/* Live credit preview */}
              {(() => {
                const credit = medicalSchemeFeesCredit(expenses, parseFloat(taxMedMonthly) || 0, taxDependants, activeTaxYear);
                const dobIso = dateOfBirth ? displayDateToISO(dateOfBirth) : null;
                const age = dobIso && !validateDateOfBirth(dobIso)
                  ? Math.floor((now - new Date(dobIso).getTime()) / (365.25 * 24 * 60 * 60 * 1000))
                  : 0;
                return (
                  <View
                    style={{
                      backgroundColor: colour.noir,
                      borderRadius: radius.md,
                      padding: space.md,
                      marginBottom: space.md,
                    }}
                  >
                    <Text style={{ fontSize: 11, color: colour.onNoir2, marginBottom: space.sm }}>
                      ESTIMATED MEDICAL TAX CREDIT · {activeTaxYear}
                    </Text>
                    <Text style={{ fontSize: 26, fontWeight: "800", color: colour.onNoir, letterSpacing: -0.5, marginBottom: 2 }}>
                      {`R ${credit.toLocaleString("en-ZA")}`}
                      <Text style={{ fontSize: 13, fontWeight: "400", color: colour.onNoir2 }}> /year</Text>
                    </Text>
                    <Text style={{ fontSize: 11, color: colour.onNoir2, marginBottom: 6 }}>
                      {credit === 0
                        ? "You only get this credit if you pay a medical aid. Add your monthly amount above."
                        : taxDependants === 0
                        ? "Main member only"
                        : taxDependants === 1
                          ? "Main member + 1 dependant"
                          : `Main member + ${taxDependants} dependants`}
                    </Text>
                    {taxDisability && (
                      <View style={{ backgroundColor: colour.primary, borderRadius: radius.sm, padding: space.sm, marginTop: 4 }}>
                        <Text style={{ fontSize: 11, fontWeight: "600", color: colour.white }}>
                          Disability: qualifying out-of-pocket medical expenses are fully deductible (no 7.5% floor). Attach ITR-DD from SARS.
                        </Text>
                      </View>
                    )}
                    {age >= 65 && (
                      <View style={{ backgroundColor: "rgba(255,255,255,0.08)", borderRadius: radius.sm, padding: space.sm, marginTop: 4 }}>
                        <Text style={{ fontSize: 11, color: colour.onNoir2 }}>
                          Age 65+: excess medical expenses are fully deductible without the 7.5% threshold.
                        </Text>
                      </View>
                    )}
                  </View>
                );
              })()}

              <InfoBanner
                icon="info.circle.fill"
                body="These details are used to compute your medical tax credit and estimated tax liability in the Tax Summary screen."
                style={{ marginBottom: space.md }}
              />

              <Text
                style={{
                  ...typography.bodyXS,
                  color: colour.textHint,
                  textAlign: "center",
                  marginBottom: space.xxxl,
                }}
              >
                Your data is protected under POPIA. We never share your personal
                information.
              </Text>
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
      <MXTabBar />

      <SuccessModal
        visible={successVisible}
        title="Profile saved"
        message="Your profile has been updated."
        primaryLabel="Done"
        onPrimary={() => setSuccessVisible(false)}
      />
    </SafeAreaView>
  );
}
