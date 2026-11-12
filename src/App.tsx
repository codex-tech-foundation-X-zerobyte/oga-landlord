import { lazy, Suspense } from "react";
import { WaitlistForm } from "./components/WaitlistForm";
import { Stage } from "./components/Stage";
import { Details, Faq, Footer, HowItWorks, Marquee, Pricing, Privacy, Views } from "./components/Sections";
import { useReveal } from "./hooks/useReveal";

function Landing() {
  useReveal();
  return (
    <>
      <header className="top">
        <div className="wrap bar">
          <a className="logo" href="#top">Oga Landlord</a>
          <nav aria-label="Main">
            <a href="#how">How it works</a>
            <a href="#details">Details</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
            <a className="bt dark" href="#join">Join waitlist</a>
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
                Oga Landlord tracks every flat, payment and tenancy, and sends friendly reminders on your behalf. You stay
                organised. Your tenants stay respected.
              </p>
              <div className="cta">
                <a className="bt dark" href="#join">Join the waitlist →</a>
                <a className="bt" href="#how">See how it works</a>
              </div>
              <p className="meta"><i />Made in Enugu · Agreements for all 36 states and the FCT</p>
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
              <h2>Be first <em>through the door.</em></h2>
              <p>Join the waitlist for early access and launch updates. We’ll message you when Oga Landlord opens.</p>
            </div>
            <WaitlistForm />
          </div>
        </section>
        <Privacy />
      </main>
      <Footer />
    </>
  );
}

// The admin page is loaded only on /admin, so visitors never download the admin code.
const AdminApp = lazy(() => import("./admin/AdminApp"));

export function App() {
  const isAdmin = window.location.pathname.replace(/\/+$/, "") === "/admin";
  if (isAdmin) {
    return (
      <Suspense fallback={null}>
        <AdminApp />
      </Suspense>
    );
  }
  return <Landing />;
}
