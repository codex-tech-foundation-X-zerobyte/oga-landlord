export const MARQUEE = ["Annual rent", "Part payments", "Caution fee", "Agency fee", "Legal fee", "Caretakers", "Tenancy renewals"] as const;

export const STEPS = [
  { n: "01", icon: "building", title: "Add your property", body: "Buildings, flats and rent amounts. Already have a spreadsheet? Import it and your tenants appear in minutes." },
  { n: "02", icon: "wallet", title: "Record rent as it comes", body: "Full or part payments, caution fees and balances. Every naira is logged and every payment gets a receipt." },
  { n: "03", icon: "bell", title: "Let reminders do the talking", body: "Friendly, well-worded messages ready to send on WhatsApp or email. No confrontation, no awkward phone calls." },
] as const;

export const VIEWS = [
  { icon: "home", title: "Landlords", soon: false, body: "Your whole portfolio at a glance: who has paid, what is coming and what needs attention." },
  { icon: "users", title: "Agents", soon: false, body: "Connect an agent or caretaker with a Connect ID and choose exactly which properties they see and what they can do." },
  { icon: "phone", title: "Tenants", soon: false, body: "See what is owed, download receipts and find your landlord's contact and bank details, all in one place." },
] as const;

export interface Plan {
  name: string;
  price: string;
  period: string;
  note: string;
  features: readonly string[];
  featured?: boolean;
}

// Keep in step with the plans table (Admin > Plans). Limits come from migrations 0025 and 0027.
export const PLANS: readonly Plan[] = [
  { name: "Basic", price: "₦10,000", period: "/month", note: "Just getting started", features: ["Up to 10 units", "1 agent", "250 MB of photos and videos"] },
  { name: "Pro", price: "₦15,000", period: "/month", note: "A growing portfolio", features: ["Up to 30 units", "Up to 5 agents", "Tenant portal", "1 GB of photos and videos"], featured: true },
  { name: "Business", price: "Let’s talk", period: "", note: "Contact the admin", features: ["Up to 100 units", "Up to 20 agents", "Tenant portal", "5 GB of photos and videos"] },
];

export const FAQ = [
  { q: "Do my tenants need to download anything?", a: "No. You send reminders and receipts from the app in one tap, by WhatsApp or email, and tenants don’t need an account. Plans with the tenant portal also let you invite them to see their rent and receipts." },
  { q: "Can I bring my spreadsheet?", a: "Yes. Download the template, fill in your properties and tenants, and import up to 300 rows at a time. Rows with a problem are listed in plain words so you can fix them." },
  { q: "Does it work outside Enugu?", a: "Yes. You choose the state for each property. State-specific agreement templates are coming soon." },
  { q: "Can my agent or caretaker use it?", a: "Yes. Agents create their own free account and connect with your Connect ID. You choose which properties they see and what they can do, such as recording payments, and you can pause or remove them any time." },
  { q: "Is my data private?", a: "Each landlord only ever sees their own properties, tenants and payments. The database itself enforces this, not just the app." },
  { q: "How much does it cost?", a: "It’s free right now: every new account starts on the Beta plan. Paid plans can be bought for a month or a year through Paystack when they open, and nothing renews by itself." },
  { q: "When does it open?", a: "Oga Landlord is in beta now and launches on 8 March 2027. You can create a free beta account today and add your first property in a couple of minutes." },
] as const;

export const STATES = ["Enugu", "Lagos", "FCT Abuja", "Anambra", "Rivers"] as const;

export const LINKS = {
  whatsappChannel: "https://whatsapp.com/channel/0029Vb7uHKPLo4hdqdtZL72f",
  x: "https://x.com/sephrytech",
  tiktok: "https://www.tiktok.com/@sephrytech",
} as const;
