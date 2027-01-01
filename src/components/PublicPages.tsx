import { useEffect, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { LogoMark } from "./Logo";
import {
  ComparePlans, ConversationsSplit, CtaBand, Faq, FeatureGrid, Footer, HowItWorks,
  LedgerSplit, MessagesSplit, Pricing, Steps, TickList, Trust, Views,
} from "./Sections";
import { HOW_FAQ, PRICING_FAQ } from "../content";
import { LAUNCH_DATE, Seo, type SeoProps } from "../seo";
import { useReveal } from "../hooks/useReveal";

/* Approved preview nav, exactly: Home / Features / Pricing / How it works,
   then Sign in + Get started. No About, no Support, no second "Log in".
   On phones the links move to the preview's pill subnav under the header. */
const NAV = [
  { name: "Home", path: "/" },
  { name: "Features", path: "/features" },
  { name: "Pricing", path: "/pricing" },
  { name: "How it works", path: "/how-it-works" },
] as const;

export function SiteHeader() {
  return (
    <>
      <header className="cl-nav">
        <Link className="cl-wordmark" to="/" aria-label="Oga Landlord home">
          <LogoMark size={34} />
          Oga Landlord
        </Link>
        <nav aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.path} to={n.path} end={n.path === "/"} className={({ isActive }) => (isActive ? "cl-on" : undefined)}>
              {n.name}
            </NavLink>
          ))}
        </nav>
        <div className="cl-grow" />
        <Link className="cl-btn cl-btn-ghost cl-btn-sm cl-nav-signin" to="/login">Sign in</Link>
        <Link className="cl-btn cl-btn-primary cl-btn-sm" to="/signup">Get started</Link>
      </header>
      <div className="cl-subnav" aria-label="Main">
        {NAV.map((n) => (
          <NavLink key={n.path} to={n.path} end={n.path === "/"} className={({ isActive }) => (isActive ? "cl-on" : undefined)}>
            {n.name}
          </NavLink>
        ))}
      </div>
    </>
  );
}

function Shell({ seo, heading, lede, children }: {
  seo: SeoProps;
  heading: ReactNode;
  lede: string;
  children: ReactNode;
}) {
  useReveal();
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <>
      <Seo {...seo} />
      <SiteHeader />
      <main className="cl-main">
        <div className="cl-subhero">
          <h1>{heading}</h1>
          <p>{lede}</p>
        </div>
        {children}
      </main>
      <Footer />
    </>
  );
}

export function FeaturesPage() {
  return (
    <Shell
      seo={{
        title: "Oga Landlord Features | Rent Tracking, Receipts & Reminders",
        description: "Oga Landlord features for Nigerian landlords: track flats and tenancies, record rent payments, issue receipts and send friendly rent reminders. Launching 8 March 2027.",
        path: "/features",
        breadcrumb: "Features",
      }}
      heading={<>Everything rent needs, <em>nothing it doesn’t</em>.</>}
      lede="From the first property you add to the receipt your tenant downloads, Oga Landlord keeps the whole tenancy in one calm ledger."
    >
      <FeatureGrid />
      <ConversationsSplit />
      <CtaBand
        heading="See it on your own properties"
        body="Start with Basic at ₦10,000 a month, or Pro at ₦15,000 with agents and online rent."
        primary={{ label: "Get started", to: "/signup" }}
        secondary={{ label: "Compare plans", to: "/pricing" }}
      />
    </Shell>
  );
}

function AgentTenantSplits() {
  return (
    <>
      <section className="cl-sec">
        <div className="cl-split">
          <div>
            <h3>For agents &amp; caretakers</h3>
            <p className="cl-sub">
              You manage what the landlord assigns you — nothing more, nothing less — and every naira you collect is
              receipted in the landlord’s ledger.
            </p>
            <TickList
              points={[
                "See your assigned properties, units and tenants",
                "Record collections and issue receipts on the spot",
                "Message tenants about viewings and repairs",
                "Report vacancies and arrears to the landlord in-app",
              ]}
            />
          </div>
          <div className="cl-shot" role="img" aria-label="Sample agent view of an assigned property, with occupancy and arrears">
            <div className="cl-shot-bar" aria-hidden="true"><i /><i /><i /><span>Agent view · Sunrise Plaza</span></div>
            <div className="cl-shot-body">
              <div className="cl-shot-stats">
                <div><span>Assigned</span><b>1 property</b></div>
                <div><span>Occupied</span><b>5 of 6</b></div>
                <div><span>Arrears</span><b className="cl-brick">₦120,000</b></div>
              </div>
              <div className="cl-shot-row">
                <span className="cl-avatar" aria-hidden="true">IM</span>
                <span className="cl-grow"><b>Ibrahim Musa</b><small>Shop 4 · rent overdue</small></span>
                <span className="cl-chip cl-chip-brick">5 days</span>
              </div>
              <div className="cl-shot-row">
                <span className="cl-avatar" aria-hidden="true">S6</span>
                <span className="cl-grow"><b>Shop 6</b><small>Vacant · viewing Saturday, 11 am</small></span>
                <span className="cl-chip cl-chip-amber">Viewing set</span>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="cl-sec">
        <div className="cl-split">
          <div className="cl-shot" role="img" aria-label="Sample tenant view showing rent to pay and a past receipt">
            <div className="cl-shot-bar" aria-hidden="true"><i /><i /><i /><span>Tenant view · Flat 2, Palm Court</span></div>
            <div className="cl-shot-body">
              <p className="cl-shot-h">Rent to pay</p>
              <p className="cl-tenant-amt">₦450,000</p>
              <p className="cl-tenant-note">January to June 2027 · receipts and agreement on your page</p>
              <div className="cl-shot-row">
                <span className="cl-grow"><b>July – December 2026 rent</b><small>Receipt #1042</small></span>
                <span className="cl-chip cl-chip-green">Receipt</span>
              </div>
            </div>
          </div>
          <div>
            <h3>For tenants</h3>
            <p className="cl-sub">
              No more “oga, I don pay” arguments. Your page shows exactly what you owe, and your receipts prove what
              you have paid.
            </p>
            <TickList
              points={[
                "Pay online, or transfer and report it for confirmation",
                "Receipts and your agreement, always on your page",
                "Message your landlord or agent about anything",
                "Reminders before rent falls due — never a surprise",
              ]}
            />
            <Link className="cl-btn cl-btn-quiet" to="/join">See the tenant home →</Link>
          </div>
        </div>
      </section>
    </>
  );
}

export function HowItWorksPage() {
  return (
    <Shell
      seo={{
        title: "How Oga Landlord Works | Set Up in an Afternoon",
        description: "How Oga Landlord works: add your properties, invite tenants and agents, then collect, receipt and relax. Launching 8 March 2027.",
        path: "/how-it-works",
        breadcrumb: "How it works",
      }}
      heading={<>Set up once. The ledger <em>does the remembering</em>.</>}
      lede="Most landlords are running within an afternoon: properties in, tenants invited, first reminders scheduled."
    >
      <HowItWorks variant="page" />
      <AgentTenantSplits />
      <Faq items={HOW_FAQ} heading="Questions & answers" sub="Still deciding? These cover most of it." />
      <CtaBand
        heading="Your first property takes minutes"
        body="Add it today and invite your first tenant before the next rent falls due."
        primary={{ label: "Start managing rent", to: "/signup" }}
        secondary={{ label: "Explore features", to: "/features" }}
      />
    </Shell>
  );
}

export function PricingPage() {
  return (
    <Shell
      seo={{
        title: "Oga Landlord Pricing | Basic ₦10,000 & Pro ₦15,000 a Month",
        description: "Oga Landlord pricing in naira: free during beta, then Basic at ₦10,000 a month and Pro at ₦15,000 a month for Nigerian landlords. Launching 8 March 2027.",
        path: "/pricing",
        breadcrumb: "Pricing",
        offers: true,
      }}
      heading={<>One flat price for your <em>whole portfolio</em>.</>}
      lede="No per-tenant charges and no surprises. Yearly billing is eleven months for twelve — one month free, every year."
    >
      <Pricing hideHead variant="page" />
      <ComparePlans />
      <Faq items={PRICING_FAQ} heading="Pricing questions" sub="The details, plainly." />
      <CtaBand
        heading="Start with the plan that fits today"
        body="Basic for your first properties, Pro when the portfolio — and the team — grows."
        primary={{ label: "Get started", to: "/signup" }}
      />
    </Shell>
  );
}

/* About and Support stay reachable (footer / direct links) but are not in
   the preview nav. */
export function AboutPage() {
  return (
    <Shell
      seo={{
        title: "About Oga Landlord | Rent Management by Sephry Tech",
        description: "Oga Landlord is calm, respectful rent management for Nigerian landlords, built by Sephry Tech in Enugu. In beta now, launching 8 March 2027.",
        path: "/about",
        breadcrumb: "About",
      }}
      heading={<>Calm, respectful rent <em>management</em>.</>}
      lede={`Oga Landlord is built by Sephry Tech Corp, under ADITH, for landlords across Nigeria. It is in beta now and launches on ${LAUNCH_DATE}.`}
    >
      <section className="cl-sec">
        <div className="cl-narrow">
          <h3>Why Oga Landlord exists</h3>
          <p className="cl-sub">
            Annual rent, part payments, caution fees, agency fees and tenancy renewals usually live in a notebook and
            a long WhatsApp thread. Oga Landlord puts properties, tenants, balances and receipts in one place, and
            writes polite reminders so rent day never has to become an awkward phone call.
          </p>
          <p className="cl-sub">
            Landlords see their whole portfolio at a glance. Agents and caretakers see only the properties they are
            given. Tenants can see what is owed and download receipts. Each landlord only ever sees their own
            records, enforced by the database itself.
          </p>
          <p className="cl-sub">
            See the <Link className="cl-inline-link" to="/features">features</Link>, check{" "}
            <Link className="cl-inline-link" to="/pricing">pricing</Link>, or visit{" "}
            <Link className="cl-inline-link" to="/support">support</Link> if you need a hand.
          </p>
        </div>
      </section>
      <Views />
      <Trust />
    </Shell>
  );
}

export function SupportPage() {
  return (
    <Shell
      seo={{
        title: "Oga Landlord Support | Help & Frequently Asked Questions",
        description: "Oga Landlord support: answers on tenants, agents, privacy and pricing, plus how to reach Sephry Tech. Launching 8 March 2027.",
        path: "/support",
        breadcrumb: "Support",
      }}
      heading={<>Questions people <em>ask</em>.</>}
      lede="Straight answers to what landlords, agents and tenants ask us most, and how to reach us."
    >
      <Faq heading="Questions & answers" sub="Still deciding? These cover most of it." items={HOW_FAQ} />
      <section className="cl-sec">
        <h3>How it works</h3>
        <p className="cl-sub">Set up once. After that, the ledger does the remembering for you.</p>
        <Steps />
      </section>
      <LedgerSplit />
      <MessagesSplit />
    </Shell>
  );
}
