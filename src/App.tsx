import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { PageTransitions } from "./components/PageTransitions";
import { Legal } from "./legal/Legal";
import { Footer, Hero, LandingBody } from "./components/Sections";
import { useReveal } from "./hooks/useReveal";
import { UpdatePrompt } from "./components/UpdatePrompt";
import { Seo } from "./seo";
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
      <main className="cl-main" id="top">
        <Hero />
        <LandingBody />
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
