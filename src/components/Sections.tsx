import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { COMPARE, FAQ, FEATURES, HERO_POINTS, HOW_STEPS, LINKS, PLANS, STEPS, TRUST, VIEWS } from "../content";
import { Icon, type IconName } from "./Icons";
import { LogoMark } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";

/* Calm Ledger public sections, rebuilt to Samuel's approved preview
   (landing / features / pricing / how screens) screen for screen.
   All classes are cl- prefixed so the parent-owned calm.css override
   layer cannot restyle them back into the old layout. */

export function TickList({ points }: { points: readonly string[] }) {
  return (
    <ul className="cl-tick">
      {points.map((p) => (
        <li key={p}>
          <Icon name="check" size={16} />
          <span>{p}</span>
        </li>
      ))}
    </ul>
  );
}

function ShotBar({ label }: { label: string }) {
  return (
    <div className="cl-shot-bar" aria-hidden="true">
      <i />
      <i />
      <i />
      <span>{label}</span>
    </div>
  );
}

function ShotRow({
  initials, name, sub, chip, chipClass, right,
}: {
  initials: string;
  name: string;
  sub: string;
  chip?: string;
  chipClass?: string;
  right?: ReactNode;
}) {
  return (
    <div className="cl-shot-row">
      <span className="cl-avatar" aria-hidden="true">{initials}</span>
      <span className="cl-grow">
        <b>{name}</b>
        <small>{sub}</small>
      </span>
      {chip && <span className={`cl-chip ${chipClass ?? ""}`}>{chip}</span>}
      {right}
    </div>
  );
}

/** Preview hero: headline with brass-soft underline highlight (not italic),
    "Start managing rent" + "See pricing", the preview's 4 check points, and
    the browser-dots landlord-home panel with 3 stat tiles and avatar rows.
    Sample figures only, labelled for screen readers. */
export function Hero() {
  return (
    <section className="cl-hero">
      <div>
        <h1>
          Rent, without the <em>awkward calls</em>.
        </h1>
        <p className="cl-lead">
          Oga Landlord keeps your properties, tenants and rent in one calm ledger — who has paid, who is owing, and
          what is due next, without chasing anybody on the phone.
        </p>
        <div className="cl-hero-ctas">
          <Link className="cl-btn cl-btn-primary" to="/signup">Start managing rent</Link>
          <Link className="cl-btn cl-btn-ghost" to="/pricing">See pricing</Link>
        </div>
        <ul className="cl-hero-points">
          {HERO_POINTS.map((p) => (
            <li key={p}>
              <Icon name="check" size={16} />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="cl-shot" role="img" aria-label="Sample landlord home screen: collected, due soon and overdue totals, with tenants who are overdue or have paid">
        <ShotBar label="Landlord home" />
        <div className="cl-shot-body">
          <p className="cl-shot-h">Good evening</p>
          <div className="cl-shot-stats">
            <div><span>Collected</span><b className="cl-green">₦1,240,000</b></div>
            <div><span>Due soon</span><b className="cl-amber">₦255,000</b></div>
            <div><span>Overdue</span><b className="cl-brick">₦570,000</b></div>
          </div>
          <ShotRow initials="CO" name="Chiamaka Okafor" sub="Flat 2 · Palm Court, Enugu" chip="12 days overdue" chipClass="cl-chip-brick" />
          <ShotRow initials="IM" name="Ibrahim Musa" sub="Shop 4 · Sunrise Plaza, Awka" chip="5 days overdue" chipClass="cl-chip-brick" />
          <ShotRow initials="NA" name="Ngozi Anyanwu" sub="Flat 5 · Palm Court, Enugu" chip="Paid · receipt sent" chipClass="cl-chip-green" />
        </div>
      </div>
    </section>
  );
}

/** The scrolling ticker strip is not in the approved preview. Kept as a
    no-op export so existing imports keep working until they are removed. */
export function Marquee() {
  return null;
}

export function Steps({ steps = STEPS }: { steps?: readonly { n: string; title: string; body: string }[] }) {
  return (
    <div className="cl-steps">
      {steps.map((s) => (
        <div className="cl-step" key={s.n}>
          <span className="cl-step-n" aria-hidden="true">{s.n}</span>
          <h4>{s.title}</h4>
          <p>{s.body}</p>
        </div>
      ))}
    </div>
  );
}

export function HowItWorks({ variant = "landing" }: { variant?: "landing" | "page" }) {
  if (variant === "page") {
    return (
      <section className="cl-sec">
        <Steps steps={HOW_STEPS} />
      </section>
    );
  }
  return (
    <section className="cl-sec" id="how">
      <h3>How it works</h3>
      <p className="cl-sub">Set up once. After that, the ledger does the remembering for you.</p>
      <Steps />
    </section>
  );
}

export function Pricing({ hideHead = false, variant = "landing" }: { hideHead?: boolean; variant?: "landing" | "page" }) {
  const [yearly, setYearly] = useState(false);
  return (
    <section className="cl-sec" id="pricing">
      {!hideHead && (
        <>
          <h3>Pricing</h3>
          <p className="cl-sub">One flat price for your whole portfolio. Yearly billing is eleven months for twelve.</p>
        </>
      )}
      <div className="cl-price-toggle" role="group" aria-label="Billing period">
        <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>Monthly</button>
        <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>Yearly · one month free</button>
      </div>
      <div className="cl-plans">
        {PLANS.map((p) => (
          <article className={`cl-plan${p.featured ? " cl-plan-pro" : ""}`} key={p.name}>
            {p.featured && <span className="cl-pop">Most popular</span>}
            <h4>{p.name}</h4>
            <p className="cl-plan-for">{p.note}</p>
            <p>
              <span className="cl-price">{yearly ? p.yearlyPrice : p.price}</span>
              {p.period && <span className="cl-per"> {yearly ? "/ year" : p.period}</span>}
            </p>
            <p className="cl-yr-note">
              {yearly && p.name === "Basic" && "You save ₦10,000 a year"}
              {yearly && p.name === "Pro" && "You save ₦15,000 a year"}
            </p>
            <ul>
              {(variant === "landing" && p.name === "Basic"
                ? p.features.map((f) => (f === "Tenant pages and in-app messaging" ? "Tenant pages with payment details" : f))
                : p.features
              ).map((f) => (
                <li key={f}>
                  <Icon name="check" size={16} />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            <p className="cl-plan-limits">{p.limits}</p>
            {p.name === "Business" ? (
              <Link className="cl-btn cl-btn-ghost" to="/support">Contact admin</Link>
            ) : (
              <Link className={`cl-btn ${p.featured ? "cl-btn-primary" : "cl-btn-ghost"}`} to="/signup">
                Start with {p.name}
              </Link>
            )}
          </article>
        ))}
      </div>
      <p className="cl-price-foot">
        {variant === "page"
          ? "Tenants pay the Paystack transaction fee on online rent payments, so the full rent reaches you. Yearly billing is eleven months for twelve."
          : "Tenants pay the Paystack transaction fee on online rent payments, so the full rent reaches you."}
      </p>
      <p className="cl-beta-note">
        Free during beta — every new landlord account starts on the Beta plan at no charge. Paid plans open at
        launch, billed through Paystack, and nothing renews by itself.
      </p>
    </section>
  );
}

export function ComparePlans() {
  const cell = (v: boolean | string) =>
    v === true ? <span className="cl-yes" aria-label="Included">✓</span>
    : v === false ? <span className="cl-no" aria-label="Not included">—</span>
    : <span>{v}</span>;
  return (
    <section className="cl-sec cl-sec-tight">
      <h3>Compare the plans</h3>
      <p className="cl-sub">Everything a landlord needs is in Basic. Pro adds the people and payments layer.</p>
      <div className="cl-compare" role="table" aria-label="Plan comparison">
        <div className="cl-crow cl-crow-head" role="row">
          <span><b>What is included</b></span><span><b>Basic</b></span><span><b>Pro</b></span><span><b>Business</b></span>
        </div>
        {COMPARE.map((r) => (
          <div className="cl-crow" role="row" key={r.label}>
            <span>{r.label}</span>
            <span>{cell(r.basic)}</span>
            <span>{cell(r.pro)}</span>
            <span>{cell(r.business)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Preview landing split: ledger copy + "Needs attention" panel. */
export function LedgerSplit() {
  const amount = (value: string, note: string, cls: string) => (
    <span className="cl-shot-amt">
      <b>{value}</b>
      <small className={cls}>{note}</small>
    </span>
  );
  return (
    <section className="cl-sec">
      <div className="cl-split">
        <div>
          <h3>See who has paid, who is owing, and what is next</h3>
          <p className="cl-sub">
            Every property, unit and tenant sits in one ledger. Arrears surface on your home screen, oldest first, so
            you always know the one thing to do today.
          </p>
          <TickList
            points={[
              "Collected, due soon and overdue — in plain naira figures",
              "Part payments recorded against the exact charge",
              "Occupancy and vacancy per property, with a next action",
            ]}
          />
          <Link className="cl-btn cl-btn-quiet" to="/login">See the landlord home →</Link>
        </div>
        <div className="cl-shot" role="img" aria-label="Sample needs-attention list with overdue and due rent amounts">
          <ShotBar label="Needs attention" />
          <div className="cl-shot-body">
            <ShotRow initials="CO" name="Chiamaka Okafor" sub="Flat 2 · Palm Court, Enugu" right={amount("₦450,000", "12 days overdue", "cl-brick")} />
            <ShotRow initials="IM" name="Ibrahim Musa" sub="Shop 4 · Sunrise Plaza, Awka" right={amount("₦120,000", "5 days overdue", "cl-brick")} />
            <ShotRow initials="EO" name="Emeka Obi" sub="Flat 1 · Garden View, Enugu" right={amount("₦255,000", "Due 8 January", "cl-amber")} />
          </div>
        </div>
      </div>
    </section>
  );
}

/** Preview landing split: in-app messaging panel + copy. */
export function MessagesSplit() {
  return (
    <section className="cl-sec">
      <div className="cl-split">
        <div className="cl-shot" role="img" aria-label="Sample in-app message thread with a tenant, ending with a receipt sent">
          <ShotBar label="Messages · Chiamaka Okafor (Tenant)" />
          <div className="cl-shot-body cl-thread">
            <div className="cl-bubble cl-bubble-them">Good evening sir. I will complete the rent on Friday, please.</div>
            <div className="cl-bubble cl-bubble-me">
              No problem, Chiamaka. I have noted Friday. Your receipt will come here once it lands.
              <small>Delivered · 6:42 pm</small>
            </div>
            <div className="cl-sys-msg">Receipt #1187 sent to Chiamaka Okafor</div>
          </div>
        </div>
        <div>
          <h3>Talk to your people inside the app</h3>
          <p className="cl-sub">
            In-app messaging connects everybody properly: landlord to tenant, landlord to agent, and agent to tenant.
            Rent conversations stay with the rent records — not lost in a chat thread.
          </p>
          <TickList
            points={[
              "Reminders, receipts and agreements shared in the thread",
              "Role labels on every conversation, so nobody is guessing",
              "Viewing arrangements and maintenance talk, kept on record",
            ]}
          />
          <Link className="cl-btn cl-btn-quiet" to="/features">See Messages →</Link>
        </div>
      </div>
    </section>
  );
}

/** The two preview landing splits. Kept under the old export name too. */
export function Details() {
  return (
    <>
      <LedgerSplit />
      <MessagesSplit />
    </>
  );
}

export function FeatureGrid() {
  return (
    <section className="cl-sec" id="features">
      <div className="cl-feat-grid">
        {FEATURES.map((f) => (
          <article className="cl-card cl-feat" key={f.title}>
            <span className="cl-fic"><Icon name={f.icon as IconName} size={20} /></span>
            <h4>{f.title}</h4>
            <p>{f.body}</p>
            <TickList points={f.points} />
          </article>
        ))}
      </div>
    </section>
  );
}

/** Preview features-page split: three conversations, one roof. */
export function ConversationsSplit() {
  const role = (label: string, cls: string) => <span className={`cl-role ${cls}`}>{label}</span>;
  return (
    <section className="cl-sec">
      <div className="cl-split">
        <div>
          <h3>Three conversations, one roof</h3>
          <p className="cl-sub">
            Messaging is built for how renting actually works in Nigeria — the landlord, the agent on the ground, and
            the tenant in the house.
          </p>
          <ul className="cl-tick">
            <li><Icon name="check" size={16} /><span><b>Landlord ↔ Tenant</b> — rent, receipts and renewals, directly</span></li>
            <li><Icon name="check" size={16} /><span><b>Landlord ↔ Agent</b> — collections, vacancies and instructions</span></li>
            <li><Icon name="check" size={16} /><span><b>Agent ↔ Tenant</b> — viewings, repairs and day-to-day matters</span></li>
          </ul>
          <Link className="cl-btn cl-btn-primary cl-mt" to="/login">See Messages</Link>
        </div>
        <div className="cl-shot" role="img" aria-label="Sample message list with tenant and agent conversations">
          <ShotBar label="Messages" />
          <div className="cl-shot-body">
            <ShotRow initials="CO" name="Chiamaka Okafor" sub="“I will complete the rent on Friday”" right={role("Tenant", "cl-role-tenant")} />
            <ShotRow initials="BA" name="Blessing Adeyemi" sub="“Shop 6 viewing is set for Saturday”" right={role("Agent", "cl-role-agent")} />
            <ShotRow initials="IM" name="Ibrahim Musa" sub="Receipt #1179 sent" right={role("Tenant", "cl-role-tenant")} />
          </div>
        </div>
      </div>
    </section>
  );
}

export function Views() {
  return (
    <section className="cl-sec">
      <h3>Built for everybody in the house</h3>
      <p className="cl-sub">One account each, and everybody sees only their own page.</p>
      <div className="cl-who-grid">
        {VIEWS.map((v) => (
          <article className="cl-card cl-who" key={v.title}>
            <span className="cl-fic cl-fic-brass"><Icon name={v.icon as IconName} size={20} /></span>
            <h4>{v.title}</h4>
            <p>{v.body}</p>
            <TickList points={v.points} />
          </article>
        ))}
      </div>
    </section>
  );
}

export function Trust() {
  return (
    <section className="cl-sec">
      <h3>Your records, kept private and safe</h3>
      <p className="cl-sub">Rent money deserves serious handling.</p>
      <div className="cl-trust-grid">
        {TRUST.map((t) => (
          <article className="cl-card cl-feat" key={t.title}>
            <span className="cl-fic"><Icon name={t.icon as IconName} size={20} /></span>
            <h4>{t.title}</h4>
            <p>{t.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

export function Faq({
  items = FAQ,
  heading = "Questions people ask",
  sub = "Straight answers, before you sign up.",
}: {
  items?: readonly { q: string; a: string }[];
  heading?: string;
  sub?: string;
}) {
  return (
    <section className="cl-sec" id="faq">
      <h3>{heading}</h3>
      <p className="cl-sub">{sub}</p>
      <div className="cl-faq">
        {items.map((f) => (
          <details key={f.q}>
            <summary>{f.q}</summary>
            <p>{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function CtaBand({
  heading,
  body,
  primary,
  secondary,
}: {
  heading: string;
  body: string;
  primary: { label: string; to: string };
  secondary?: { label: string; to: string };
}) {
  return (
    <section className="cl-sec cl-sec-tight">
      <div className="cl-cta-band">
        <div className="cl-grow">
          <h3>{heading}</h3>
          <p>{body}</p>
        </div>
        <Link className="cl-btn cl-btn-brass" to={primary.to}>{primary.label}</Link>
        {secondary && (
          <Link className="cl-btn cl-btn-ghost cl-btn-on-indigo" to={secondary.to}>{secondary.label}</Link>
        )}
      </div>
    </section>
  );
}

/** Preview landing body, in preview order. App.tsx should render
    <Hero /> then <LandingBody /> between the header and footer. */
export function LandingBody() {
  return (
    <>
      <HowItWorks />
      <Pricing />
      <LedgerSplit />
      <MessagesSplit />
      <Views />
      <Trust />
      <Faq />
      <CtaBand
        heading="Put your rent in one calm ledger"
        body="Add your first property today. Your tenants, receipts, reminders and messages will finally live in one place."
        primary={{ label: "Start managing rent", to: "/signup" }}
        secondary={{ label: "See pricing", to: "/pricing" }}
      />
    </>
  );
}

/** Not a preview section; the privacy policy is linked from the footer.
    Kept as a no-op export so existing imports keep working. */
export function Privacy() {
  return null;
}

export function Footer() {
  return (
    <footer className="cl-foot">
      <div className="cl-foot-cols">
        <div>
          <Link className="cl-wordmark cl-wordmark-sm" to="/">
            <LogoMark size={28} />
            Oga Landlord
          </Link>
          <p className="cl-foot-blurb">
            The calm rent ledger for Nigerian landlords, agents and tenants. Properties, payments, receipts and
            messages in one place.
          </p>
          <p className="cl-foot-social">
            <a href={LINKS.x} target="_blank" rel="noopener noreferrer">X</a>
            <a href={LINKS.tiktok} target="_blank" rel="noopener noreferrer">TikTok</a>
            <a href={LINKS.whatsappChannel} target="_blank" rel="noopener noreferrer">WhatsApp</a>
          </p>
        </div>
        <div>
          <h5>Product</h5>
          <ul>
            <li><Link to="/features">Features</Link></li>
            <li><Link to="/pricing">Pricing</Link></li>
            <li><Link to="/how-it-works">How it works</Link></li>
            <li><Link to="/features">In-app messaging</Link></li>
            <li><Link to="/login">Ads</Link></li>
          </ul>
        </div>
        <div>
          <h5>Who it is for</h5>
          <ul>
            <li><Link to="/signup">Landlords</Link></li>
            <li><Link to="/how-it-works">Agents &amp; caretakers</Link></li>
            <li><Link to="/join">Tenants</Link></li>
            <li><Link to="/login">Sign in with Dex</Link></li>
          </ul>
        </div>
        <div>
          <h5>Support</h5>
          <ul>
            <li><Link to="/how-it-works">Questions &amp; answers</Link></li>
            <li><Link to="/support">Contact support</Link></li>
            <li><Link to="/privacy">Privacy</Link></li>
            <li><Link to="/terms">Terms</Link></li>
          </ul>
        </div>
      </div>
      <div className="cl-foot-base">
        <span>© 2027 Oga Landlord</span>
        <span>Built by Sephry Tech Corp, under ADITH</span>
        <span className="cl-foot-theme"><ThemeToggle /></span>
        <span className="cl-foot-tag">Rent, without the awkward calls.</span>
      </div>
    </footer>
  );
}
