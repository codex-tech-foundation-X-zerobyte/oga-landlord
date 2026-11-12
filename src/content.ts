export const MARQUEE = ["Annual rent", "Part payments", "Caution fee", "Agency fee", "Legal fee", "Caretakers", "Tenancy renewals"] as const;

export const STEPS = [
  { n: "01", title: "Add your property", body: "Buildings, flats and rent amounts. Already have a spreadsheet? Import it and your tenants appear in minutes." },
  { n: "02", title: "Record rent as it comes", body: "Full or part payments, caution fees and balances. Every naira is logged and every payment gets a receipt." },
  { n: "03", title: "Let reminders do the talking", body: "Friendly, well-worded messages go out before rent is due. No confrontation, no awkward phone calls." },
] as const;

export const VIEWS = [
  { title: "Landlords", body: "Your whole portfolio at a glance: who has paid, what is coming and what needs attention." },
  { title: "Agents", body: "Manage properties for several landlords, each with access only to what they’ve been given." },
  { title: "Tenants", body: "See balance and receipts, and report a problem, all in one place." },
] as const;

export interface Plan {
  name: string;
  price: string;
  period: string;
  note: string;
  features: readonly string[];
  featured?: boolean;
}

export const PLANS: readonly Plan[] = [
  { name: "Starter", price: "₦7,500", period: "/month", note: "Just getting started", features: ["Properties and tenants", "Rent tracking", "Receipts and reminders"] },
  { name: "Growth", price: "₦15,000", period: "/month", note: "A growing portfolio", features: ["Everything in Starter", "Agent access", "Tenant portal"], featured: true },
  { name: "Portfolio", price: "₦25,000", period: "/month", note: "A serious portfolio", features: ["Everything in Growth", "More units and agents", "Priority support"] },
  { name: "Team", price: "Let’s talk", period: "", note: "Agencies and estates", features: ["Custom setup", "Dedicated onboarding", "Multiple admins"] },
];

export const FAQ = [
  { q: "Do my tenants need to download anything?", a: "No. Reminders and receipts reach them by WhatsApp or email. A tenant portal is available on higher plans." },
  { q: "Does it work outside Enugu?", a: "Yes. Agreement templates cover every Nigerian state, and you choose yours." },
  { q: "Can my agent or caretaker use it?", a: "Yes. You decide which properties each person can see." },
  { q: "How do I pay for Oga Landlord?", a: "Plans are billed monthly and securely through Paystack." },
  { q: "When does it open?", a: "Soon. Join the waitlist and you’ll hear first." },
] as const;

export const STATES = ["Enugu", "Lagos", "FCT Abuja", "Anambra", "Rivers"] as const;

export const LINKS = {
  whatsappChannel: "https://whatsapp.com/channel/0029Vb7uHKPLo4hdqdtZL72f",
  x: "https://x.com/sephrytech",
  tiktok: "https://www.tiktok.com/@sephrytech",
} as const;
