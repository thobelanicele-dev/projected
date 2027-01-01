import Link from "next/link";
import { Reveal } from "@/app/components/Reveal";
import { HowItWorksSteps } from "@/app/components/HowItWorksSteps";
import { PairsTicker } from "@/app/components/PairsTicker";
import { FaqAccordion } from "@/app/components/FaqAccordion";
import { NumberTicker } from "@/app/components/beui/number-ticker";
import { Magnetic } from "@/app/components/beui/magnetic";
import { TextReveal } from "@/app/components/beui/text-reveal";
import { ProductShowcase } from "@/app/components/ProductShowcase";

const DEMO_EMAIL = "hello@fxinsites.com";
const DEMO_LINK = `mailto:${DEMO_EMAIL}?subject=${encodeURIComponent("FxInsites demo request")}`;

const CAPABILITIES = [
  { value: 5, suffix: "", label: "safety checks run on every trade plan" },
  { value: 5, suffix: "", label: "simple calculators for safer position sizing" },
  { value: 5, suffix: "", label: "ready-made strategies to test" },
  { value: 2, suffix: "\u00A0yrs", label: "of real price history to practice with" },
  { value: 2, suffix: "", label: "ways trades land in your journal: planned or imported" },
];

const STEPS = [
  {
    n: "01",
    title: "Describe your trade idea",
    body: "What to trade, which way, where you'd get out. Plain English, no jargon.",
  },
  {
    n: "02",
    title: "We check it for you",
    body: "We flag anything risky (no exit plan, betting too much, ignoring the trend) and say why.",
  },
  {
    n: "03",
    title: "See how it actually went",
    body: "Log the result. We check it against the plan you made, not just your memory of it.",
  },
];

const FAQS = [
  {
    q: "Can I use FxInsites yet?",
    a: "Not yet. It's an early version that we're still building and testing. If you'd like to see it, email us and we'll show you a demo.",
  },
  {
    q: "Is this suitable if I have no trading experience?",
    a: "That's who we're building it for. The aim is for every field to explain itself in plain language, with no prior terminology assumed.",
  },
  {
    q: "Will I be able to import my existing trade history?",
    a: "Yes, the early version already does this. Export a CSV from your broker or platform, whichever one you use, and if it has standard columns like symbol, entry/exit price, and date, we'll parse it straight into your journal.",
  },
  {
    q: "Does the system generate trade signals?",
    a: "No. It checks the risk structure of an idea you supply; it doesn't predict direction.",
  },
  {
    q: "How are backtest results kept realistic?",
    a: "We run against real historical prices with spread/slippage costs deducted, not an idealized zero-cost simulation.",
  },
];

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-xs uppercase tracking-widest text-zinc-500">
      <span className="h-1 w-1 rounded-full bg-emerald-400" />
      {children}
    </p>
  );
}

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-black text-zinc-50 [font-family:'Helvetica_Neue',Helvetica,Arial,sans-serif]">
      {/* Nav */}
      <header className="sticky top-0 z-50 border-b border-zinc-900 bg-black/90 backdrop-blur">
        <div className="mx-auto grid h-16 w-full max-w-6xl grid-cols-[1fr_auto_1fr] items-center px-6">
          <span className="flex items-center gap-2 text-base font-medium tracking-tight text-zinc-100">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_1px_rgba(52,211,153,0.7)]" />
            FxInsites
          </span>
          <nav className="hidden items-center gap-8 text-sm text-zinc-500 md:flex">
            <a href="#how" className="hover:text-zinc-200">How it works</a>
            <a href="#features" className="hover:text-zinc-200">Tools</a>
            <a href="#demo" className="hover:text-zinc-200">Demo</a>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section className="hero-grid relative overflow-hidden px-6 pb-20 pt-20 text-center sm:pb-28 sm:pt-32">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="blob absolute left-1/2 top-[-160px] h-[460px] w-[460px] -translate-x-1/2 rounded-full bg-emerald-500/20 blur-[110px]" />
          <div
            className="blob absolute right-[10%] top-[80px] h-[280px] w-[280px] rounded-full bg-emerald-400/10 blur-[90px]"
            style={{ animationDelay: "-6s" }}
          />
        </div>

        <div className="relative z-10 mx-auto w-full max-w-4xl">
          {/* Four green beams that pulse in turn behind the headline (see globals.css). */}
          <div aria-hidden className="hero-beams">
            <span className="hero-core" />
            <span className="hero-beam hero-beam-up" />
            <span className="hero-beam hero-beam-right" />
            <span className="hero-beam hero-beam-down" />
            <span className="hero-beam hero-beam-left" />
          </div>
          <span aria-hidden className="hero-line-down" />
          <TextReveal
            as="h1"
            text={["Trade with a plan,", "not a guess."]}
            stagger={0.12}
            className="text-4xl font-medium leading-[1.15] tracking-tight text-zinc-50 sm:text-5xl"
          />
          <Reveal delay={600}>
            <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-zinc-400">
              We&apos;re building a tool that turns a trade idea in plain English into a clear
              plan, checks it for mistakes, and tracks how it actually plays out.
            </p>
          </Reveal>
          <Reveal delay={800}>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
              <Magnetic>
                <a
                  href={DEMO_LINK}
                  className="group block border border-zinc-100 bg-zinc-100 px-6 py-3 text-sm font-medium text-black transition-all duration-300 hover:bg-zinc-300 hover:shadow-[0_0_30px_-6px_rgba(52,211,153,0.6)]"
                >
                  Request a demo
                </a>
              </Magnetic>
              <a
                href="#how"
                className="border border-zinc-700 px-6 py-3 text-sm text-zinc-300 transition-all duration-300 hover:-translate-y-0.5 hover:border-zinc-500"
              >
                See how it works
              </a>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Capability strip */}
      <section className="border-y border-zinc-900">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-2 divide-x divide-y divide-zinc-900 sm:grid-cols-5 sm:divide-y-0">
          {CAPABILITIES.map((cap, i) => (
            <Reveal key={cap.label} delay={i * 80} className="px-6 py-8 text-center">
              <p className="text-2xl font-medium text-zinc-100">
                <NumberTicker value={cap.value} suffix={cap.suffix} duration={1.4} stagger={0.1} blur />
              </p>
              <p className="mt-1 text-xs leading-snug text-zinc-500">{cap.label}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <PairsTicker />

      {/* How it works */}
      <section id="how" className="mx-auto w-full max-w-6xl px-6 py-24">
        <Reveal>
          <Eyebrow>How it works</Eyebrow>
          <h2 className="mt-2 text-2xl font-medium tracking-tight text-zinc-50">
            The idea, in three steps
          </h2>
        </Reveal>
        <HowItWorksSteps steps={STEPS} />
      </section>

      {/* The five tools, all on screen at once */}
      <section id="features" className="mx-auto w-full max-w-6xl border-t border-zinc-900 px-6 py-24">
        <Reveal>
          <Eyebrow>What we&apos;re building</Eyebrow>
          <h2 className="mt-2 text-2xl font-medium tracking-tight text-zinc-50">
            Five tools that work together
          </h2>
          <p className="mt-2 max-w-lg text-sm text-zinc-500">
            A preview of the early version. Expect things to change as we build.
          </p>
        </Reveal>
        <Reveal delay={100}>
          <ProductShowcase />
        </Reveal>
      </section>

      {/* Early version announcement and demo request */}
      <section id="demo" className="relative overflow-hidden border-t border-zinc-900">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="blob absolute left-1/2 top-1/2 h-[380px] w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-500/10 blur-[110px]" />
        </div>
        <Reveal className="mx-auto flex w-full max-w-6xl flex-col items-center px-6 py-24 text-center">
          <Eyebrow>Where we are</Eyebrow>
          <h2 className="mt-2 text-2xl font-medium tracking-tight text-zinc-50">
            We&apos;re still building this
          </h2>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-zinc-400">
            FxInsites is an early working version, not a finished product.
          </p>
          <a
            href={DEMO_LINK}
            className="mt-8 border border-zinc-100 bg-zinc-100 px-7 py-3 text-sm font-medium text-black transition-all duration-300 hover:-translate-y-0.5 hover:bg-zinc-300 hover:shadow-[0_0_30px_-6px_rgba(52,211,153,0.6)]"
          >
            Request a demo
          </a>
          <p className="mt-4 text-sm text-zinc-500">{DEMO_EMAIL}</p>
        </Reveal>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto w-full max-w-3xl border-t border-zinc-900 px-6 py-24">
        <Reveal>
          <Eyebrow>FAQ</Eyebrow>
          <h2 className="mt-2 text-2xl font-medium tracking-tight text-zinc-50">
            Common questions
          </h2>
        </Reveal>
        <Reveal delay={100} className="mt-8">
          <FaqAccordion items={FAQS} />
        </Reveal>
      </section>

      {/* Footer */}
      <footer className="border-t border-zinc-900">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-4 px-6 py-10 sm:flex-row">
          <div className="flex items-center gap-5">
            <span className="text-sm font-medium text-zinc-300">FxInsites</span>
            <nav className="flex items-center gap-4 text-xs text-zinc-500">
              <Link href="/contact" className="hover:text-zinc-300">
                Contact
              </Link>
              <Link href="/blog" className="hover:text-zinc-300">
                Blog
              </Link>
              <Link href="/privacy" className="hover:text-zinc-300">
                Privacy
              </Link>
              <Link href="/terms" className="hover:text-zinc-300">
                Terms
              </Link>
              {/* Deliberately faint: only invited people can get in (see proxy.ts). */}
              <Link href="/login" className="whitespace-nowrap text-zinc-600 hover:text-zinc-300">
                Log in
              </Link>
            </nav>
          </div>
          <p className="max-w-md text-center text-xs text-zinc-600 sm:text-right">
            © {new Date().getFullYear()} FxInsites. Trading involves substantial risk of loss.
            This tool assists with trade planning and record-keeping. It does not provide
            financial advice or predict market direction.
          </p>
        </div>
      </footer>
    </div>
  );
}
