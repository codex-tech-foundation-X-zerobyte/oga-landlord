import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { LogoMark } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";
import { Details, Faq, Footer, HowItWorks, Pricing, Views } from "./Sections";
import { LAUNCH_DATE, NAV, Seo, type SeoProps } from "../seo";
import { useReveal } from "../hooks/useReveal";

export function SiteHeader() {
  return (
    <header className="top">
      <div className="wrap bar">
        <Link className="logo" to="/"><LogoMark size={40} />Oga Landlord</Link>
        <nav aria-label="Main">
          {NAV.map((n) => <Link key={n.path} to={n.path}>{n.name}</Link>)}
          <Link className="login" to="/login">Log in</Link>
          <ThemeToggle />
          <Link className="bt dark" to="/signup">Get started</Link>
        </nav>
      </div>
    </header>
  );
}

function Shell({ seo, eyebrow, heading, lede, children }: {
  seo: SeoProps;
  eyebrow: string;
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
      <main>
        <section className="sec">
          <div className="wrap">
            <div className="hd">
              <p className="eyebrow">{eyebrow}</p>
              <h1>{heading}</h1>
              <p className="lead">{lede}</p>
            </div>
          </div>
        </section>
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
        description: "Oga Landlord features for Nigerian landlords: track flats and tenancies, record rent payments, issue receipts and send friendly WhatsApp rent reminders. Launching 8 March 2027.",
        path: "/features",
        breadcrumb: "Features",
      }}
      eyebrow="Features"
      heading={<>Rent, without the <em>awkward calls.</em></>}
      lede="Oga Landlord tracks every flat, payment and tenancy, and writes the friendly reminders for you. You stay organised. Your tenants stay respected."
    >
      <HowItWorks />
      <Details />
      <Views />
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
      eyebrow="Pricing"
      heading={<>Free to start. Simple, in <em>naira.</em></>}
      lede="Every new landlord account starts free on the Beta plan. Paid plans come at launch, billed securely through Paystack, and nothing renews by itself."
    >
      <Pricing />
      <Faq />
    </Shell>
  );
}

export function AboutPage() {
  return (
    <Shell
      seo={{
        title: "About Oga Landlord | Rent Management by Sephry Tech",
        description: "Oga Landlord is calm, respectful rent management for Nigerian landlords, built by Sephry Tech in Enugu. In beta now, launching 8 March 2027.",
        path: "/about",
        breadcrumb: "About",
      }}
      eyebrow="About Oga Landlord"
      heading={<>Calm, respectful rent <em>management.</em></>}
      lede={`Oga Landlord is built by Sephry Tech in Enugu, Nigeria, for landlords across Nigeria. It is in beta now and launches on ${LAUNCH_DATE}.`}
    >
      <section className="sec nt">
        <div className="wrap narrow">
          <h2 className="small">Why Oga Landlord exists</h2>
          <p>Annual rent, part payments, caution fees, agency fees and tenancy renewals usually live in a notebook and a long WhatsApp thread. Oga Landlord puts properties, tenants, balances and receipts in one place, and writes polite reminders so rent day never has to become an awkward phone call.</p>
          <p>Landlords see their whole portfolio at a glance. Agents and caretakers connect with a Connect ID and see only the properties they are given. Tenants can see what is owed and download receipts. Each landlord only ever sees their own records, enforced by the database itself.</p>
          <p>See the <Link to="/features">features</Link>, check <Link to="/pricing">pricing</Link>, or visit <Link to="/support">support</Link> if you need a hand.</p>
        </div>
      </section>
      <Views />
    </Shell>
  );
}

export function SupportPage() {
  return (
    <Shell
      seo={{
        title: "Oga Landlord Support | Help & Frequently Asked Questions",
        description: "Oga Landlord support: answers on tenants, spreadsheet import, agents, privacy and pricing, plus how to reach Sephry Tech. Launching 8 March 2027.",
        path: "/support",
        breadcrumb: "Support",
      }}
      eyebrow="Support"
      heading={<>Good to <em>know.</em></>}
      lede="Short answers to what landlords, agents and tenants ask us most, and how to reach us."
    >
      <Faq />
      <HowItWorks />
    </Shell>
  );
}
