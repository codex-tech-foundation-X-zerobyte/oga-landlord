export const MARQUEE = ["Annual rent", "Part payments", "Caution fee", "Agency fee", "Legal fee", "Caretakers", "Tenancy renewals", "Receipts", "Reminders"] as const;

export const STEPS = [
  { n: "01", icon: "building", title: "Add your property", body: "Buildings, flats and rent amounts. Already have a spreadsheet? Import it and your tenants appear in minutes." },
  { n: "02", icon: "wallet", title: "Record rent as it comes", body: "Full or part payments, caution fees and balances. Every naira is logged and every payment gets a receipt." },
  { n: "03", icon: "bell", title: "Let reminders do the talking", body: "Friendly, well-worded messages ready to send on WhatsApp or email, and in-app messaging between you, your tenants and your agents. No confrontation, no awkward phone calls." },
] as const;

export const FEATURES = [
  { icon: "building", title: "Properties and units", body: "Every building, flat and room in one register, with occupancy, vacant units and arrears visible at a glance." },
  { icon: "wallet", title: "Rent tracking", body: "Annual rent, part payments, caution, agency and legal fees. Balances are always current, charge by charge." },
  { icon: "receipt", title: "Receipts in one tap", body: "Clean, numbered receipts for every payment, ready to send to your tenant or download as a PDF." },
  { icon: "bell", title: "Polite reminders", body: "Respectful reminder wording written for you, ready for WhatsApp or email. Edit the words any time." },
  { icon: "chat", title: "In-app messaging", body: "Message your tenants and agents inside Oga Landlord, and let agents and tenants reach each other too. Every conversation stays with the tenancy." },
  { icon: "users", title: "Agents and caretakers", body: "Connect an agent with a Connect ID and choose exactly which properties they see and what they can do. Pause or remove them any time." },
  { icon: "phone", title: "Tenant portal", body: "Tenants see what is owed, how to pay, their receipts and their agreement, all in one place on any phone." },
  { icon: "file", title: "Agreements", body: "Keep each tenancy agreement with the lease it belongs to, so the signed terms are never lost in a drawer." },
  { icon: "shield", title: "Private by design", body: "Each landlord only ever sees their own properties, tenants and payments. The database itself enforces this, not just the app." },
] as const;

export const VIEWS = [
  { icon: "home", title: "Landlords", soon: false, body: "Your whole portfolio at a glance: who has paid, what is coming, who needs a reminder and what needs attention first." },
  { icon: "users", title: "Agents", soon: false, body: "Connect an agent or caretaker with a Connect ID and choose exactly which properties they see and what they can do." },
  { icon: "phone", title: "Tenants", soon: false, body: "See what is owed, how to pay, download receipts, read your agreement and message your landlord, all in one place." },
] as const;

export interface Plan {
  name: string;
  price: string;
  yearlyPrice: string;
  period: string;
  note: string;
  features: readonly string[];
  featured?: boolean;
}

// Keep in step with the plans table (Admin > Plans). A year costs 11 months.
export const PLANS: readonly Plan[] = [
  { name: "Basic", price: "₦10,000", yearlyPrice: "₦110,000", period: "/month", note: "Just getting started", features: ["Up to 10 units", "1 agent", "Rent tracking and receipts", "Reminders and in-app messaging", "250 MB of photos and videos"] },
  { name: "Pro", price: "₦15,000", yearlyPrice: "₦165,000", period: "/month", note: "A growing portfolio", features: ["Up to 30 units", "Up to 5 agents", "Tenant portal", "Rent tracking and receipts", "Reminders and in-app messaging", "1 GB of photos and videos"], featured: true },
  { name: "Business", price: "Let’s talk", yearlyPrice: "Let’s talk", period: "", note: "Contact the admin", features: ["Up to 100 units", "Up to 20 agents", "Tenant portal", "Rent tracking and receipts", "Reminders and in-app messaging", "5 GB of photos and videos"] },
];

export const FAQ = [
  { q: "Do my tenants need to download anything?", a: "No. You send reminders and receipts from the app in one tap, by WhatsApp or email, and tenants don’t need an account. Plans with the tenant portal also let you invite them to see their rent and receipts." },
  { q: "Can I message my tenants and agents in the app?", a: "Yes. In-app messaging connects landlords with their tenants, landlords with their agents, and agents with the tenants on the properties they manage. Conversations only open where a real tenancy or agent relationship exists." },
  { q: "Can tenants pay rent online?", a: "Where a landlord switches on online rent, tenants can pay in the portal through Paystack. The tenant pays the Paystack fee on top, so the landlord receives the full rent. Landlords who prefer bank transfer can keep that instead, and tenants upload their proof for confirmation." },
  { q: "Can I bring my spreadsheet?", a: "Yes. Download the template, fill in your properties and tenants, and import up to 300 rows at a time. Rows with a problem are listed in plain words so you can fix them." },
  { q: "Does it work outside Enugu?", a: "Yes. You choose the state for each property, anywhere in Nigeria. State-specific agreement templates are being prepared with legal review." },
  { q: "Can my agent or caretaker use it?", a: "Yes. Agents create their own free account and connect with your Connect ID. You choose which properties they see and what they can do, such as recording payments, and you can pause or remove them any time." },
  { q: "Is my data private?", a: "Each landlord only ever sees their own properties, tenants and payments. The database itself enforces this, not just the app." },
  { q: "How much does it cost?", a: "It’s free right now: every new account starts on the Beta plan. Paid plans are Basic at ₦10,000 a month and Pro at ₦15,000 a month, or a year for the price of 11 months, through Paystack when they open. Nothing renews by itself." },
  { q: "When does it open?", a: "Oga Landlord is in beta now and launches on 8 March 2027. You can create a free beta account today and add your first property in a couple of minutes." },
] as const;

export const STATES = ["Enugu", "Lagos", "FCT Abuja", "Anambra", "Rivers"] as const;

export const LINKS = {
  whatsappChannel: "https://whatsapp.com/channel/0029Vb7uHKPLo4hdqdtZL72f",
  x: "https://x.com/sephrytech",
  tiktok: "https://www.tiktok.com/@sephrytech",
} as const;
