import type { Metadata } from "next";
import { LegalPageLayout, LegalSection } from "@/app/components/LegalPageLayout";

export const metadata: Metadata = {
  title: "Privacy Policy | FxInsites",
};

export default function PrivacyPage() {
  return (
    <LegalPageLayout title="Privacy Policy" updated="December 22, 2026">
      <LegalSection title="Overview">
        <p>
          FxInsites (&quot;we&quot;, &quot;us&quot;) is a trade planning, backtesting, and journaling
          tool. This page explains, in plain language, what information we collect, why we collect
          it, and what stays entirely on your own device.
        </p>
      </LegalSection>

      <LegalSection title="Information we collect">
        <p>
          <strong className="text-zinc-200">Account information:</strong> your email address,
          username, and password. Your password is stored as a salted hash; we never store it, and
          can never see it, in plain text.
        </p>
        <p>
          <strong className="text-zinc-200">Trade plan inputs:</strong> when you use the planner, the
          instrument, direction, entry/stop/target details, risk percentage, and any chart screenshot
          you attach are sent to our AI provider to generate your plan. The result itself is not saved
          to your account; like the rest of your journal, it&apos;s kept only in your browser&apos;s
          local storage (see below).
        </p>
        <p>
          <strong className="text-zinc-200">IP address:</strong> used briefly to apply rate limits
          (e.g. login attempts, AI plan requests) so no single user can overload the service. It
          is kept for a short time in our database, and old records are cleared automatically.
        </p>
        <p>
          <strong className="text-zinc-200">Payment information:</strong> if you subscribe to a paid
          plan, your payment is handled entirely by Paystack. FxInsites never receives or stores your
          card number or bank details, only your subscription tier and status.
        </p>
      </LegalSection>

      <LegalSection title="Behaviour Guard">
        <p>
          The Behaviour Guard is optional. If you use it, we store what it needs to watch over you even
          when FxInsites is closed: the rules you set, the trades it checks (what was traded, the size,
          the times, and the profit or loss), when it stepped in and why, and any breaks. It&apos;s
          separate from your trade journal, which still stays on your device. The guard may email you when
          it steps in. All of it is deleted when you delete your account.
        </p>
      </LegalSection>

      <LegalSection title="What stays on your device only">
        <p>
          Your trade journal, saved plan drafts, plan checklists, risk-calculator inputs, and your
          profile picture (if you set one) are stored in your browser&apos;s local storage, never sent to or stored on our servers.
          Clearing your browser data, or switching device or browser, will not carry this information
          over, since we never had a copy of it.
        </p>
      </LegalSection>

      <LegalSection title="How we use your information">
        <ul className="list-disc space-y-2 pl-5">
          <li>To create, secure, and manage your account.</li>
          <li>
            To generate your trade plans and check them against risk-management rules, using
            Anthropic&apos;s Claude AI: your submitted idea and any attached chart image is sent to
            Anthropic for this purpose.
          </li>
          <li>To send account-related emails (verification, password reset) via Resend.</li>
          <li>To process payments via Paystack, if you subscribe to a paid plan.</li>
          <li>
            To fetch live prices, historical price ranges, and economic-calendar data from Twelvedata
            and Financial Modeling Prep, only the instrument symbol or a date range is sent to these
            providers, never anything that identifies you.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Cookies">
        <p>
          We use one essential cookie to keep you logged in. We don&apos;t use advertising or
          cross-site tracking cookies of any kind. The website analytics described below don&apos;t
          use cookies either; see that section for how they work instead.
        </p>
      </LegalSection>

      <LegalSection title="Usage statistics">
        <p>
          We keep an anonymous daily count of how often each tool (planner, risk calculator,
          backtest, journal, dashboard) is opened, so we know whether the product is actually
          being used. This is just a running number per tool per day; it&apos;s never linked to
          your account, your email, or any other identifying information, and it&apos;s separate
          from the essential login cookie above.
        </p>
      </LegalSection>

      <LegalSection title="Website analytics">
        <p>
          We use Vercel Web Analytics to see basic visit information: which pages are viewed,
          what site referred you here, your approximate location (country/region, not exact),
          and your general device type. It doesn&apos;t use cookies, doesn&apos;t store your IP
          address, and can&apos;t track you across other websites. Vercel identifies a visit using
          a temporary hash that&apos;s automatically discarded after 24 hours, so there&apos;s no
          persistent profile of you or your visits over time.
        </p>
      </LegalSection>

      <LegalSection title="Data retention and deletion">
        <p>
          We keep your account information for as long as your account is active. You can delete
          your account and everything tied to it yourself at any time from Account settings, or
          request deletion by emailing{" "}
          <a href="mailto:support.fxinsites@gmail.com" className="text-sky-400 hover:text-sky-300">
            support.fxinsites@gmail.com
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection title="Your rights">
        <p>
          Depending on where you live, you may have rights to access, correct, or delete your
          personal information, for example under South Africa&apos;s Protection of Personal
          Information Act (POPIA), or the EU/UK GDPR if it applies to you. Contact us at{" "}
          <a href="mailto:support.fxinsites@gmail.com" className="text-sky-400 hover:text-sky-300">
            support.fxinsites@gmail.com
          </a>{" "}
          to exercise these rights.
        </p>
      </LegalSection>

      <LegalSection title="Security">
        <p>
          Passwords are stored using a salted hash, never in plain text, and all traffic to and from
          FxInsites is encrypted (HTTPS).
        </p>
      </LegalSection>

      <LegalSection title="Changes to this policy">
        <p>
          We may update this policy from time to time. Changes will be posted on this page with an
          updated date at the top.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Questions about this policy? Email{" "}
          <a href="mailto:support.fxinsites@gmail.com" className="text-sky-400 hover:text-sky-300">
            support.fxinsites@gmail.com
          </a>
          .
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
