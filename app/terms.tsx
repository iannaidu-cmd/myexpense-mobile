import { MXBackHeader } from "@/components/MXBackHeader";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { FREE_USE_LIMIT } from "@/constants/freeTier";
import { TermsKeyPoints } from "@/components/TermsKeyPoints";
import { COMPANY, TERMS_LAST_UPDATED } from "@/constants/legal";
import { colour, radius, space } from "@/tokens";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

// Terms of service. The version number and company details live in
// constants/legal.ts. Raise TERMS_VERSION there whenever this text changes in
// a way users must agree to, so everyone is asked to accept it again.

interface SectionProps {
  title: string;
  children: React.ReactNode;
}

function Section({ title, children }: SectionProps) {
  return (
    <View style={{ marginBottom: space.xl }}>
      <Text
        style={{
          fontSize: 16,
          fontWeight: "700",
          color: colour.text,
          marginBottom: space.sm,
        }}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

function Body({ children, style }: { children: React.ReactNode; style?: object }) {
  return (
    <Text style={[{ fontSize: 14, color: colour.textSub, lineHeight: 22 }, style]}>
      {children}
    </Text>
  );
}

function Sub({ children }: { children: React.ReactNode }) {
  return (
    <Text style={{ fontSize: 14, fontWeight: "700", color: colour.text, lineHeight: 22, marginTop: space.md }}>
      {children}
    </Text>
  );
}

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={{ flexDirection: "row", gap: space.sm, marginBottom: space.xs }}
    >
      <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 22 }}>
        •
      </Text>
      <Text
        style={{ flex: 1, fontSize: 14, color: colour.textSub, lineHeight: 22 }}
      >
        {children}
      </Text>
    </View>
  );
}

export default function TermsScreen() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colour.white }}>
      <MXBackHeader />

      <ScrollView
        contentContainerStyle={{
          padding: space.lg,
          paddingBottom: space["3xl"],
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* Display title */}
        <Text style={{
          fontSize: 34, fontWeight: "800", letterSpacing: -1.2,
          color: colour.text, marginBottom: 6, lineHeight: 40,
        }}>
          Terms of{"\n"}<Text style={{ color: colour.primary }}>service</Text>
        </Text>
        <Text style={{
          fontSize: 13, color: colour.textSub, marginBottom: space.md, lineHeight: 20,
        }}>
          App terms and conditions · South African law
        </Text>

        {/* Law chips */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs, marginBottom: space.xl }}>
          {["South African law", "Consumer Protection Act", "ECT Act"].map((chip) => (
            <View key={chip} style={{
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.pill,
              paddingHorizontal: 10,
              paddingVertical: 4,
            }}>
              <Text style={{ fontSize: 11, fontWeight: "600", color: colour.text }}>{chip}</Text>
            </View>
          ))}
        </View>

        {/* Intro */}
        <View
          style={{
            backgroundColor: colour.noir,
            borderRadius: radius.lg,
            padding: space.md,
            marginBottom: space.xl,
            flexDirection: "row",
            gap: space.sm,
            alignItems: "flex-start",
          }}
        >
          <View
            style={{
              backgroundColor: colour.primary,
              borderRadius: radius.sm,
              width: 32,
              height: 32,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <IconSymbol name="doc.text.fill" size={16} color={colour.onPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: colour.onNoir, marginBottom: 2 }}>
              Last updated: {TERMS_LAST_UPDATED}
            </Text>
            <Text style={{ fontSize: 12, color: colour.onNoir2, lineHeight: 18 }}>
              Please read these terms before you use MyExpense. You agree to them
              when you tick the box and continue in the app.
            </Text>
          </View>
        </View>

        <TermsKeyPoints />

        <Section title="1. About MyExpense">
          <Body>
            MyExpense is a mobile app for keeping expense, income and mileage
            records and preparing your SARS ITR12. It is supplied by{" "}
            {COMPANY.name}, a {COMPANY.legalStatus} with registration number{" "}
            {COMPANY.registrationNumber} ("we", "us"). The app is designed for
            sole proprietors, freelancers and independent contractors.
          </Body>
          <View style={{ marginTop: space.sm }}>
            <Bullet>Registered and physical address, also our address for legal notices: {COMPANY.address}</Bullet>
            <Bullet>Email: {COMPANY.supportEmail}</Bullet>
            {COMPANY.phone ? <Bullet>Phone: {COMPANY.phone}</Bullet> : null}
            <Bullet>Website: {COMPANY.website}</Bullet>
            {COMPANY.directors.length > 0 ? (
              <Bullet>Director{COMPANY.directors.length > 1 ? "s" : ""}: {COMPANY.directors.join(", ")}</Bullet>
            ) : null}
          </View>
        </Section>

        <Section title="2. Eligibility">
          <Body>
            You must be at least 18 years old and a tax resident of South Africa
            to use MyExpense. By using the app you confirm that you meet these
            requirements.
          </Body>
        </Section>

        <Section title="3. Your account">
          <Body style={{ marginBottom: space.sm }}>
            You are responsible for:
          </Body>
          <Bullet>Keeping your login details private</Bullet>
          <Bullet>All activity that happens under your account</Bullet>
          <Bullet>
            Telling us straight away at {COMPANY.supportEmail} if someone uses
            your account without your permission
          </Bullet>
          <Body>
            {"\n"}We may suspend or close accounts that break these terms. If we
            close an account with an active Pro subscription for a reason that
            is not your fault, we will refund the full months you have not used.
          </Body>
        </Section>

        <Section title="4. Permitted use">
          <Body>
            You may use MyExpense only for lawful tax and expense record keeping.
            You may not:
          </Body>
          <View style={{ marginTop: space.sm }}>
            <Bullet>Use the app for anything fraudulent or unlawful</Bullet>
            <Bullet>Try to reverse-engineer, decompile or modify the app</Bullet>
            <Bullet>Use automated tools to scrape or extract data</Bullet>
            <Bullet>Resell or sublicense access to the app</Bullet>
          </View>
        </Section>

        <Section title="5. Free plan and Pro">
          <Sub>Free plan</Sub>
          <Body>
            Every account gets {FREE_USE_LIMIT} free uses in total. Each receipt
            scan or upload, expense added by hand, mileage trip, bank import, tax
            report export or logbook export uses one. Free uses do not reset.
            When they run out, you need Pro to add new records or export. You
            can still open and view the records you already have. The free plan
            never turns into a paid plan on its own: you are only charged if you
            choose to buy Pro.
          </Body>
          <Sub>Pro</Sub>
          <Body>
            Pro removes the limit on uses. It is available as a monthly plan or
            an annual plan, at the prices shown in the app before you buy
            (currently R99.00 a month or R1,099.00 a year). {COMPANY.name} is
            not VAT registered, so no VAT is added. The annual plan is paid once
            a year in advance and costs less than twelve monthly payments. Pro
            is available as soon as your purchase goes through.
          </Body>
        </Section>

        <Section title="6. Free trials and promotional access">
          <Sub>Free trials</Sub>
          <Body>
            A plan may include a free trial through Google Play or the App
            Store. Before you start a trial, the subscription screen shows how
            long it lasts, the price you will pay afterwards and how to cancel.
            If you do not cancel before the trial ends, your subscription starts
            and Google Play or the App Store charges you automatically. On the
            App Store, cancel at least 24 hours before the trial ends.
          </Body>
          <Sub>Promotional access</Sub>
          <Body>
            We may give free Pro access for a limited time, for example when you
            sign up. When it ends, your account goes back to the free plan. It
            never becomes a paid subscription unless you buy one.
          </Body>
        </Section>

        <Section title="7. Payment, renewal and cancellation">
          <Body>
            You buy Pro through Google Play or the App Store, using the payment
            methods they accept. They process your payment, so we never see
            your card details. Your receipt comes from them and stays in your
            purchase history with them.{"\n\n"}
            Pro renews automatically at the end of each period (every month on
            the monthly plan, every year on the annual plan) until you cancel.
            You can cancel at any time in Google Play (Payments and
            subscriptions) or in your App Store settings. In the app, Me {">"}{" "}
            Subscription takes you there. Cancelling stops the next charge, and
            you keep Pro until the end of the period you have paid for.{"\n\n"}
            Deleting your MyExpense account does not cancel your subscription.
            Cancel it in Google Play or the App Store as well.
          </Body>
        </Section>

        <Section title="8. Your cancellation and refund rights">
          <Sub>Cooling-off period</Sub>
          <Body>
            Section 44 of the Electronic Communications and Transactions Act
            lets you cancel most online purchases within 7 days without giving
            a reason. Under section 42(2)(d) of that Act, this does not apply to
            a service that starts, with your consent, before the 7 days end.
            Pro starts as soon as you subscribe, and by subscribing you ask us
            to start it straight away. If your plan includes a free trial, you
            can cancel during the trial and you will not be charged.
          </Body>
          <Sub>Annual plan</Sub>
          <Body>
            Under section 14 of the Consumer Protection Act:
          </Body>
          <View style={{ marginTop: space.sm }}>
            <Bullet>
              You may cancel the annual plan at any time by giving us 20 business
              days' notice by email to {COMPANY.supportEmail}. We will refund the
              full months left after the notice period ends, with no
              cancellation penalty, and stop the plan renewing.
            </Bullet>
            <Bullet>
              Between 80 and 40 business days before your annual plan ends, we
              will email you to remind you of the end date, any changes if it
              renews, and your choices.
            </Bullet>
            <Bullet>
              If your annual plan renews and you did not want it to, email us
              and we will refund the full months you have not used.
            </Bullet>
          </View>
          <Sub>How refunds are paid</Sub>
          <Body>
            Where we can, we refund through Google Play. Apple does not let app
            developers refund App Store purchases, so for App Store purchases we
            pay refunds to you directly by EFT. You can also ask Google or Apple
            for a refund under their own policies. If a payment is refunded, Pro
            ends 7 days after the refund.{"\n\n"}
            Nothing in these terms takes away any right you have under the
            Consumer Protection Act or the Electronic Communications and
            Transactions Act.
          </Body>
        </Section>

        <Section title="9. Price changes">
          <Body>
            We will give you at least 30 days' notice before we change the price
            of Pro. Google Play and the App Store may also ask you to agree to a
            higher price before it applies. If you do not agree, you may cancel
            before the new price takes effect.
          </Body>
        </Section>

        <Section title="10. Tax information disclaimer">
          <Body>
            MyExpense provides tools to help you sort your expenses and prepare
            your ITR12. It is not professional tax advice. You remain
            responsible for the accuracy of what you submit to SARS. For complex
            tax matters, we recommend speaking to a registered tax practitioner.
          </Body>
        </Section>

        <Section title="11. Limitation of liability">
          <Body>
            To the extent South African law, including the Consumer Protection
            Act, allows, we are not liable for any indirect, incidental, special
            or consequential loss arising from your use of the app, including
            errors in tax calculations, data loss or SARS penalties. Our total
            liability for any claim arising from the app is limited to the total
            fees you paid us in the twelve months before the claim. Nothing in
            this section excludes or limits our liability for gross negligence,
            fraud, or any other liability that section 51 of the Consumer
            Protection Act, or any other law, does not allow us to exclude or
            limit.
          </Body>
        </Section>

        <Section title="12. Data and privacy">
          <Body>
            Our Privacy Policy also applies when you use MyExpense and forms part
            of these terms. We process your personal information in line with the
            Protection of Personal Information Act 4 of 2013 (POPIA).
          </Body>
        </Section>

        <Section title="13. Exporting your data and deleting your account">
          <Body>
            You can export your records from the app. On the free plan, each
            export uses one of your free uses. You can also email us at any time
            for a copy of your personal information. You can delete
            your account under Me {">"} Security {">"} Delete account. After you
            confirm, you have 30 days to export your data or cancel the
            deletion. Your expense and income transaction records are then kept
            for a further 5 years, as SARS record-keeping rules require, and
            everything else is deleted. See our Privacy Policy for details.
          </Body>
        </Section>

        <Section title="14. Intellectual property">
          <Body>
            The app, including its software, design, logos and text, belongs to{" "}
            {COMPANY.name} and is protected by South African and international
            intellectual property laws.
          </Body>
        </Section>

        <Section title="15. Complaints and disputes">
          <Body>
            If you have a complaint, please email us first at{" "}
            {COMPANY.supportEmail} so we can try to put it right. If we cannot
            resolve it, you may refer it to the Consumer Goods and Services
            Ombud (www.cgso.org.za) or the National Consumer Commission
            (www.thencc.org.za). You may also use any other remedy the Consumer
            Protection Act gives you.
          </Body>
        </Section>

        <Section title="16. Governing law">
          <Body>
            These terms are governed by the laws of the Republic of South Africa,
            and the courts of South Africa have jurisdiction over any dispute
            about them. If anything in these terms conflicts with the Consumer
            Protection Act or the Electronic Communications and Transactions
            Act, the Act applies.
          </Body>
        </Section>

        <Section title="17. Changes to these terms">
          <Body>
            When we change these terms, we will show you the new version in the
            app and ask you to accept it before you continue. If you have Pro and
            do not accept the new terms, you can cancel and we will refund the
            full months you have not used.
          </Body>
        </Section>

        <Section title="18. General">
          <Bullet>
            <Body style={{ color: colour.text }}>Severability: </Body>
            If any part of these terms is found to be unlawful or unenforceable,
            that part is removed and the rest still applies.
          </Bullet>
          <Bullet>
            <Body style={{ color: colour.text }}>Entire agreement: </Body>
            These terms and our Privacy Policy are the whole agreement between
            you and {COMPANY.name} about your use of the app.
          </Bullet>
          <Bullet>
            <Body style={{ color: colour.text }}>Transfer: </Body>
            You may not transfer your rights under these terms without our
            written consent. We may transfer these terms as part of a merger,
            acquisition or sale of the business, as long as your rights under
            them are not reduced.
          </Bullet>
          <Bullet>
            <Body style={{ color: colour.text }}>Keeping a copy: </Body>
            You can read these terms at any time in the app under Me {">"} Terms
            of service, and take a screenshot to keep a copy. Email us and we
            will send you a copy.
          </Bullet>
        </Section>

        <Section title="19. Contact us">
          <Body>
            {COMPANY.name} (Reg. No. {COMPANY.registrationNumber}){"\n"}
            {COMPANY.address}{"\n"}
            {COMPANY.supportEmail}
            {COMPANY.phone ? `\n${COMPANY.phone}` : ""}
          </Body>
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}
