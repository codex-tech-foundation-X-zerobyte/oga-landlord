import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { Icon } from "./components/Icons";
import { LogoMark } from "./components/Logo";
import { PageTransitions } from "./components/PageTransitions";
import { Legal } from "./legal/Legal";
import { ThemeToggle } from "./components/ThemeToggle";
import { Stage } from "./components/Stage";
import { Details, Faq, Footer, HowItWorks, Marquee, Pricing, Privacy, Views } from "./components/Sections";
import { useReveal } from "./hooks/useReveal";

function Landing() {
  useReveal();
  return (
    <>
      <header className="top">
        <div className="wrap bar">
          <a className="logo" href="#top"><LogoMark size={40} />Oga Landlord</a>
          <nav aria-label="Main">
            <a href="#how">How it works</a>
            <a href="#details">Details</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
            <Link className="login" to="/login">Log in</Link>
            <ThemeToggle />
            <Link className="bt dark" to="/signup">Get started</Link>
          </nav>
        </div>
      </header>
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
                <Link className="bt gold" to="/signup">Create your free account <Icon name="arrow" size={18} /></Link>
                <Link className="bt ghost" to="/login">Log in</Link>
              </div>
              <ul className="proofs">
                <li><Icon name="check" size={16} />Free during beta</li>
                <li><Icon name="check" size={16} />Works on any phone</li>
                <li><Icon name="check" size={16} />Reminders ready for WhatsApp</li>
              </ul>
              <p className="meta"><i />Made in Enugu, Nigeria</p>
            </div>
            <Stage />
          </div>
        </section>
        <Marquee />
        <HowItWorks />
        <Details />
        <Views />
        <Pricing />
        <Faq />
        <section className="join" id="join">
          <div className="wrap panel rv">
            <div>
              <h2>Ready to stop <em>chasing rent?</em></h2>
              <p>Create a free account, add your first property and have your tenants and balances in one place today.</p>
            </div>
            <div className="ctas">
              <Link className="bt gold" to="/signup">Create your free account <Icon name="arrow" size={18} /></Link>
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
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Landing />} />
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
