import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { Icon } from "./components/Icons";
import { PageTransitions } from "./components/PageTransitions";
import { Legal } from "./legal/Legal";
import { Stage } from "./components/Stage";
import { Details, Faq, FeatureGrid, Footer, HowItWorks, Marquee, Pricing, Privacy, Trust, Views } from "./components/Sections";
import { useReveal } from "./hooks/useReveal";
import { UpdatePrompt } from "./components/UpdatePrompt";
import { LAUNCH_DATE, Seo } from "./seo";
import { AboutPage, FeaturesPage, HowItWorksPage, PricingPage, SiteHeader, SupportPage } from "./components/PublicPages";

function Landing() {
  useReveal();
  return (
    <>
      <Seo
        title="Oga Landlord | Rent Tracking for Nigerian Landlords"
        description="Oga Landlord helps Nigerian landlords track rent, send friendly reminders and keep tenancy records in order. In beta now, launching 8 March 2027."
        path="/"
      />
      <SiteHeader />
      <main id="top">
        <section className="hero">
          <div className="wrap herogrid">
            <div>
              <p className="eyebrow">For landlords across Nigeria</p>
              <h1>Rent, without the <em>awkward calls.</em></h1>
              <p className="lead">
                Oga Landlord tracks every flat, payment and tenancy, and writes the friendly reminders for you. You stay
                organised. Your tenants stay respected.
              </p>
              <div className="cta">
                <Link className="bt dark" to="/signup">Create your free account <Icon name="arrow" size={18} /></Link>
                <Link className="bt ghost" to="/login">Log in</Link>
              </div>
              <ul className="proofs">
                <li><Icon name="check" size={16} />Free during beta</li>
                <li><Icon name="check" size={16} />Works on any phone</li>
                <li><Icon name="check" size={16} />Reminders ready for WhatsApp</li>
              </ul>
              <p className="meta"><i />Made in Enugu, Nigeria · Launching {LAUNCH_DATE}</p>
            </div>
            <Stage />
          </div>
        </section>
        <Marquee />
        <HowItWorks />
        <FeatureGrid />
        <Details />
        <Views />
        <Trust />
        <Pricing />
        <Faq />
        <section className="join" id="join">
          <div className="wrap panel rv">
            <div>
              <h2>Ready to stop <em>chasing rent?</em></h2>
              <p>Create a free account, add your first property and have your tenants and balances in one place today.</p>
            </div>
            <div className="ctas">
              <Link className="bt dark" to="/signup">Create your free account <Icon name="arrow" size={18} /></Link>
              <Link className="bt ghost" to="/login">I already have an account</Link>
            </div>
          </div>
        </section>
        <Privacy />
      </main>
      <Footer />
    </>
  );
}

// Each part is loaded only where it is used, so visitors never download admin or app code.
const AdminApp = lazy(() => import("./admin/AdminApp"));
const AppRoutes = lazy(() => import("./app/AppRoutes"));

export function App() {
  return (
    <BrowserRouter>
      <PageTransitions />
      <UpdatePrompt />
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/features" element={<FeaturesPage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/support" element={<SupportPage />} />
          <Route path="/privacy" element={<Legal slug="privacy" />} />
          <Route path="/terms" element={<Legal slug="terms" />} />
          <Route path="/cookies" element={<Legal slug="cookies" />} />
          <Route path="/copyright" element={<Legal slug="copyright" />} />
          <Route path="/admin/*" element={<AdminApp />} />
          <Route path="/*" element={<AppRoutes />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
