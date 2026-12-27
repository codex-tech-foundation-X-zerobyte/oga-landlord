import { Link } from "react-router-dom";
import { FAQ, LINKS, MARQUEE, PLANS, STATES, STEPS, VIEWS } from "../content";
import { Icon } from "./Icons";
import { LogoCrest } from "./Logo";

export function Marquee() {
  const items = [...MARQUEE, ...MARQUEE];
  return (
    <div className="strip" aria-hidden="true">
      <div>{items.map((t, i) => <span key={i}>{t}</span>)}</div>
    </div>
  );
}

export function HowItWorks() {
  return (
    <section className="sec" id="how">
      <div className="wrap">
        <div className="hd rv">
          <p className="eyebrow">How it works</p>
          <h2>From notebook to <em>calm</em> in an afternoon.</h2>
        </div>
        <ol className="steps">
          {STEPS.map((s) => (
            <li className="step rv" key={s.n}>
              <span className="ic"><Icon name={s.icon} size={24} /></span>
              <b>Step {s.n}</b><h3>{s.title}</h3><p>{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function Details() {
  return (
    <section className="sec nt" id="details">
      <div className="wrap">
        <div className="hd rv">
          <p className="eyebrow">The details</p>
          <h2>The small things, <em>done properly.</em></h2>
          <p className="sub">Receipts, reminders and agreements that make you look as professional as your property deserves.</p>
        </div>
        <div className="docs">
          <article className="doc rv">
            <div className="paper receipt" role="img" aria-label="Sample receipt for ₦600,000, marked paid">
              <div className="t">Receipt No. 0042</div>
              <div><span>Received from</span>Mr. Eze</div>
              <div><span>Property</span>Flat 2, Ogui Road, Enugu</div>
              <div><span>Amount</span>₦600,000</div>
              <div><span>Balance</span>₦0</div>
              <div><span>Date</span>12 Nov 2026</div>
              <div className="stamp">PAID</div>
            </div>
            <h3>Receipts in one tap</h3>
            <p>Clean, numbered receipts your tenants can keep.</p>
          </article>
          <article className="doc rv">
            <div className="paper" role="img" aria-label="Sample friendly reminder message and tenant reply">
              <div className="bubble">Good morning, Mr. Eze. A friendly reminder that your rent of ₦600,000 for Flat 2 is due on 30 November. Thank you for being a great tenant.</div>
              <div className="bubble me">Good morning sir, payment will be made on Friday. Thank you.</div>
            </div>
            <h3>Polite by default</h3>
            <p>Reminders sound respectful, and you can edit the wording any time.</p>
          </article>
          <article className="doc rv">
            <div className="paper agree" role="img" aria-label="Sample tenancy agreement with a state selector">
              <div className="t">Tenancy Agreement</div>
              <div className="chips">
                {STATES.map((s, i) => <span key={s} className={i === 0 ? "on" : ""}>{s}</span>)}
                <span>+31 more</span>
              </div>
              <div className="lines"><i /><i /><i /><i /><i /><i /></div>
            </div>
            <h3>Agreements for your state <span className="soon">Coming soon</span></h3>
            <p>Choose your state, edit the terms and download.</p>
          </article>
        </div>
      </div>
    </section>
  );
}

export function Views() {
  return (
    <section className="sec nt">
      <div className="wrap">
        <div className="hd rv">
          <p className="eyebrow">One platform</p>
          <h2>Everyone sees <em>what they need.</em></h2>
        </div>
        <div className="views rv">
          {VIEWS.map((v) => (
            <div key={v.title}>
              <span className="ic"><Icon name={v.icon} size={24} /></span>
              <h3>{v.title}{v.soon && <span className="soon">Coming soon</span>}</h3>
              <p>{v.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Pricing() {
  return (
    <section className="sec nt" id="pricing">
      <div className="wrap">
        <div className="hd rv">
          <p className="eyebrow">Pricing</p>
          <h2>Free to start. Simple, in <em>naira.</em></h2>
        </div>
        <div className="beta rv">
          <span className="ic"><Icon name="sparkle" size={22} /></span>
          <div>
            <b>Free while we’re in beta</b>
            <p>Every new landlord account starts on the Beta plan, with up to 50 units and 5 agents, at no charge. Paid plans come later and will be billed securely through Paystack.</p>
          </div>
          <Link className="bt dark" to="/signup">Start free</Link>
        </div>
        <p className="sub plansub rv">Planned paid plans, prices still being finalised. A year costs 11 months:</p>
        <div className="plans rv">
          {PLANS.map((p) => (
            <div className={`plan${p.featured ? " f" : ""}`} key={p.name}>
              {p.featured && <span className="flag">Most popular</span>}
              <h3>{p.name}</h3>
              <div className="n">{p.price}<small>{p.period ? ` ${p.period}` : ""}</small></div>
              <div className="k">{p.note}</div>
              <ul>{p.features.map((f) => <li key={f}><Icon name="check" size={16} />{f}</li>)}</ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Faq() {
  return (
    <section className="sec nt" id="faq">
      <div className="wrap faqgrid">
        <div className="faqintro rv">
          <p className="eyebrow">Questions</p>
          <h2>Good to <em>know.</em></h2>
          <p className="lead">Short answers to what landlords, agents and tenants ask us most.</p>
          <div className="faqhelp">
            <b>Still have a question?</b>
            <p>Reach us on any Sephry Tech channel and we will reply.</p>
            <div className="faqlinks">
              <a href={LINKS.x} target="_blank" rel="noopener noreferrer">X</a>
              <a href={LINKS.tiktok} target="_blank" rel="noopener noreferrer">TikTok</a>
              <a href={LINKS.whatsappChannel} target="_blank" rel="noopener noreferrer">WhatsApp</a>
            </div>
          </div>
        </div>
        <div className="faqlist rv">
          {FAQ.map((f, i) => (
            <details key={f.q} className="faqitem" name="faq">
              <summary><span className="faqnum">{i + 1}</span><span className="faqq">{f.q}</span><span className="faqplus" aria-hidden="true" /></summary>
              <div className="faqa"><p>{f.a}</p></div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Privacy() {
  return (
    <section className="sec nt" id="privacy">
      <div className="wrap narrow">
        <h2 className="small">Privacy notice</h2>
        <p>When you create an account we collect your name, email address and, if you give it, your phone number, and whether you are a landlord, agent or tenant. As a landlord you also add properties, tenants and payments, which are yours.</p>
        <p>We use this information only to run Oga Landlord for you. We don’t sell your details. Each landlord can see only their own records, plus whatever they choose to share with an agent they connect. Your data is stored securely and is not visible to the public.</p>
        <p>You can ask us to remove your account and your data at any time through any of the Sephry Tech channels listed below.</p>
        <p><Link to="/privacy">Read the full privacy policy</Link> · <Link to="/terms">Terms and conditions</Link></p>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap fgrid">
        <div><LogoCrest size={132} className="footcrest" /><p>Calm, respectful rent management for Nigerian landlords. Made in Enugu.</p></div>
        <div><b>Product</b><Link to="/features">Features</Link><Link to="/pricing">Pricing</Link><Link to="/about">About</Link><Link to="/support">Support</Link></div>
        <div><b>Account</b><Link to="/signup">Create account</Link><Link to="/login">Log in</Link><Link to="/support">FAQ &amp; support</Link><Link to="/privacy">Privacy policy</Link></div>
        <div>
          <b>Follow Sephry Tech</b>
          <a href={LINKS.x} target="_blank" rel="noopener noreferrer">X (Twitter)</a>
          <a href={LINKS.tiktok} target="_blank" rel="noopener noreferrer">TikTok</a>
          <a href={LINKS.whatsappChannel} target="_blank" rel="noopener noreferrer">WhatsApp channel</a>
        </div>
      </div>
      <div className="wrap cp"><span>© 2026 Oga Landlord</span><span className="legalnav"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/cookies">Cookies</Link><Link to="/copyright">Copyright</Link></span><span>Made in Enugu, Nigeria</span></div>
    </footer>
  );
}
