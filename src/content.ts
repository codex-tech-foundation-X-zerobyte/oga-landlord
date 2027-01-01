/* Public-page copy, matching Samuel's approved Calm Ledger preview
   (1 January 2027) word for word where the preview has words. Real plan
   limits and the beta note are kept alongside the preview copy so the
   page never promises more than the product gives. */

export const HERO_POINTS = [
  "Receipts issued the moment rent is confirmed",
  "Polite reminders sent before rent falls due",
  "Agents and caretakers see only what you allow",
  "Message tenants and agents inside the app — no number hunting",
] as const;

/* Landing-page steps (preview landing screen). */
export const STEPS = [
  { n: "1", title: "Add your properties", body: "Enter each property and its units — flats, shops, duplexes — with the rent for each one." },
  { n: "2", title: "Invite your tenants", body: "Tenants get their own page showing what they owe, when it is due, and how to pay." },
  { n: "3", title: "Collect and relax", body: "Payments are recorded, receipts go out, and arrears are flagged before they become arguments." },
] as const;

/* How-it-works page steps (preview how screen). */
export const HOW_STEPS = [
  { n: "1", title: "Add your properties", body: "Enter each property and its units — flats, shops, duplexes — with the rent and due dates for each one." },
  { n: "2", title: "Invite tenants and agents", body: "Tenants get their own page; agents get only the properties you assign. Everybody signs in securely, with Dex or email." },
  { n: "3", title: "Collect, receipt, relax", body: "Rent is paid online or recorded from transfer and cash. Receipts go out, arrears are flagged, and messages stay on record." },
] as const;

export const FEATURES = [
  {
    icon: "chart", title: "Rent tracking",
    body: "Collected, due soon and overdue across every property — updated the moment a payment is confirmed.",
    points: ["Charges per unit, with part payments", "Arrears oldest-first, with days overdue", "Monthly collection bar and history"],
  },
  {
    icon: "receipt", title: "Receipts, issued properly",
    body: "Every confirmed payment produces a numbered receipt for the tenant and a permanent record for you.",
    points: ["Sent to the tenant automatically", "Caution fees and service charges too", "Full payment history per tenant"],
  },
  {
    icon: "bell", title: "Polite reminders",
    body: "Tenants are reminded before rent falls due and followed up after — firmly, without you making the awkward call.",
    points: ["Before the due date, then on arrears", "One-tap remind from your home screen", "Scheduled reminders you can see"],
  },
  {
    icon: "file", title: "Agreements on file",
    body: "Tenancy agreements live with the tenancy, where both sides can find them when a question comes up.",
    points: ["Lease dates and renewal tracking", "Tenant sees their own agreement", "No more searching old chat threads"],
  },
  {
    icon: "users", title: "Agents & caretakers",
    body: "Invite the people who manage for you and assign them only their properties. Remove access whenever you like.",
    points: ["Limited, revocable access (Pro)", "Collections recorded against the agent", "Landlord sees everything, always"],
  },
  {
    icon: "home", title: "A proper tenant portal",
    body: "Each tenant gets their own page: what they owe, when it is due, how to pay, and every receipt they have earned.",
    points: ["Pay online or report a transfer", "Copyable bank details and reference", "Calm “nothing due” state when paid up"],
  },
  {
    icon: "chat", title: "In-app messaging",
    body: "Landlord to tenant, landlord to agent, agent to tenant — conversations stay with the rent records.",
    points: ["Role labels on every thread", "Receipts and reminders shared in-thread", "Viewing and maintenance talk on record"],
  },
  {
    icon: "wallet", title: "Online rent, paid in full",
    body: "Tenants pay by card or transfer through Paystack and cover the transaction fee themselves.",
    points: ["Landlord receives the full rent", "Payout to your verified bank account", "Cash and transfer still recorded easily"],
  },
] as const;

export const VIEWS = [
  {
    icon: "building", title: "Landlords",
    body: "Run flats, shops and duplexes from your phone, whether you live beside the property or abroad.",
    points: ["Arrears and collection reports", "Online rent, paid in full to you", "Agents with limited, revocable access"],
  },
  {
    icon: "users", title: "Agents & caretakers",
    body: "Manage the properties assigned to you, record what you collect, and report back without a notebook.",
    points: ["Only your assigned properties", "Message tenants and the landlord", "Every collection receipted"],
  },
  {
    icon: "key", title: "Tenants",
    body: "Know exactly what you owe, when it is due, and keep every receipt and agreement in one place.",
    points: ["Pay online or by transfer", "Receipts the moment rent is confirmed", "Message your landlord or agent"],
  },
] as const;

export const TRUST = [
  { icon: "shield", title: "Private by account", body: "Your properties and tenants are visible only to you and the people you invite. Tenants see their own tenancy, nothing else." },
  { icon: "wallet", title: "Payments through Paystack", body: "Online rent is processed by Paystack. The tenant pays the transaction fee, so the full rent reaches the landlord." },
  { icon: "key", title: "Protected sign-in", body: "Sign in with Dex or email, with a human check on every login to keep bots and guessing attacks out." },
] as const;

export interface Plan {
  name: string;
  price: string;
  yearlyPrice: string;
  period: string;
  note: string;
  /** Real unit/agent/storage limits from the plans table, shown as a small line. */
  limits: string;
  features: readonly string[];
  featured?: boolean;
}

// Keep in step with the plans table (Admin > Plans). A year costs 11 months.
export const PLANS: readonly Plan[] = [
  {
    name: "Basic", price: "₦10,000", yearlyPrice: "₦110,000", period: "/ month",
    note: "For a landlord with one or two properties.",
    limits: "Up to 10 units · 1 agent · 250 MB of photos and videos",
    features: ["Properties, units and tenant records", "Rent charges, part payments and receipts", "Due-date and arrears reminders", "Tenant pages and in-app messaging"],
  },
  {
    name: "Pro", price: "₦15,000", yearlyPrice: "₦165,000", period: "/ month",
    note: "For growing portfolios with help on the ground.",
    limits: "Up to 30 units · up to 5 agents · 1 GB of photos and videos",
    features: ["Everything in Basic", "Agents and caretakers with limited access", "Arrears and collection reports", "Online rent payment for tenants"],
    featured: true,
  },
  {
    name: "Business", price: "Custom", yearlyPrice: "Custom", period: "",
    note: "For estates and property managers at scale.",
    limits: "Up to 100 units · up to 20 agents · 5 GB of photos and videos",
    features: ["Everything in Pro", "Larger unit and team limits, agreed with you", "Priority support from the Oga Landlord team", "Help moving your existing records in"],
  },
];

/* Plan comparison rows (preview pricing screen). true = included. */
export const COMPARE: readonly { label: string; basic: boolean | string; pro: boolean | string; business: boolean | string }[] = [
  { label: "Properties, units, tenants & leases", basic: true, pro: true, business: true },
  { label: "Rent charges, part payments & receipts", basic: true, pro: true, business: true },
  { label: "Reminders before and after due dates", basic: true, pro: true, business: true },
  { label: "Tenant pages & in-app messaging", basic: true, pro: true, business: true },
  { label: "Agreements stored with each tenancy", basic: true, pro: true, business: true },
  { label: "Agents & caretakers, limited access", basic: false, pro: true, business: true },
  { label: "Online rent — tenant pays the Paystack fee", basic: false, pro: true, business: true },
  { label: "Arrears & collection reports", basic: false, pro: true, business: true },
  { label: "Larger unit & team limits", basic: false, pro: false, business: "Agreed with you" },
  { label: "Priority support & records migration help", basic: false, pro: false, business: true },
];

/* Landing-page questions (preview landing screen). */
export const FAQ = [
  { q: "Do my tenants need to pay for Oga Landlord?", a: "No. The landlord subscribes; tenants get their page free. When a tenant pays rent online, they pay the Paystack transaction fee on top, so the landlord receives the full rent." },
  { q: "Can my agent or caretaker use it with me?", a: "Yes, on the Pro plan. You invite them, assign the properties they manage, and they see only those. You can remove their access at any time." },
  { q: "What if a tenant pays by bank transfer or cash?", a: "Record it in two taps, or let the tenant report the transfer for you to confirm. Either way, a receipt is issued and the balance updates." },
  { q: "Can I message tenants inside the app?", a: "Yes. Landlords, agents and tenants message each other in Oga Landlord, with receipts and reminders shared right inside the conversation." },
  { q: "How does yearly billing work?", a: "Yearly is eleven times the monthly price — you get twelve months and pay for eleven. Basic is ₦110,000 a year, Pro is ₦165,000 a year." },
] as const;

/* Pricing-page questions (preview pricing screen). */
export const PRICING_FAQ = [
  { q: "How is yearly pricing worked out?", a: "Yearly is exactly eleven times the monthly price: Basic ₦10,000 × 11 = ₦110,000 a year, Pro ₦15,000 × 11 = ₦165,000 a year. You get twelve months and pay for eleven." },
  { q: "Who pays the Paystack fee on online rent?", a: "The tenant does. It is added on top of the rent at checkout, so the landlord receives the full rent amount, settled to their verified bank account." },
  { q: "Do tenants or agents pay anything?", a: "No. Only the landlord subscribes. Tenants and invited agents use their pages free." },
  { q: "What does Business cost?", a: "Business is arranged with the admin, based on your unit count and team size. Contact the admin and we will agree a price with you directly." },
  { q: "Can I change plans later?", a: "Yes. Move from Basic to Pro when you add agents or want online rent; your properties, tenants and history come with you." },
] as const;

/* How-it-works page questions (preview how screen). */
export const HOW_FAQ = [
  { q: "I manage properties from abroad. Will this work for me?", a: "Yes — that is one of the best uses. Your agent records collections on the ground, tenants pay online into your verified account, and you watch the ledger from anywhere." },
  { q: "What happens to my existing records?", a: "Add properties and tenants as they stand today, with paid-up-to dates. On the Business plan, the team helps you move existing records in." },
  { q: "Is my tenants' information private?", a: "Yes. A tenant sees only their own tenancy. An agent sees only assigned properties. Nobody sees another landlord's records." },
  { q: "Who is behind Oga Landlord?", a: "Oga Landlord is built by Sephry Tech Corp, under ADITH — the same team behind Zerøbyte Business and Gradeva." },
] as const;

export const LINKS = {
  whatsappChannel: "https://whatsapp.com/channel/0029Vb7uHKPLo4hdqdtZL72f",
  x: "https://x.com/sephrytech",
  tiktok: "https://www.tiktok.com/@sephrytech",
} as const;
