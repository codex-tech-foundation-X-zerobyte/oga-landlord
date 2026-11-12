import { FAQ, LINKS, MARQUEE, PLANS, STATES, STEPS, VIEWS } from "../content";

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
              <b>{s.n}</b><h3>{s.title}</h3><p>{s.body}</p>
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
            <h3>Agreements for your state</h3>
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
          {VIEWS.map((v) => <div key={v.title}><h3>{v.title}</h3><p>{v.body}</p></div>)}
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
          <h2>Simple, in <em>naira.</em></h2>
          <p className="sub">Billed securely through Paystack. Plan details are being finalised.</p>
        </div>
        <div className="plans rv">
          {PLANS.map((p) => (
            <div className={`plan${p.featured ? " f" : ""}`} key={p.name}>
              <h3>{p.name}</h3>
              <div className="n">{p.price}<small>{p.period ? ` ${p.period}` : ""}</small></div>
              <div className="k">{p.note}</div>
              <ul>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
              <a className="bt" href="#join">Join waitlist</a>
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
      <div className="wrap">
        <div className="hd rv"><p className="eyebrow">Questions</p><h2>Good to <em>know.</em></h2></div>
        <div className="faq rv">
          {FAQ.map((f) => (
            <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>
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
        <p>When you join the waitlist we collect your name, WhatsApp number, whether you are a landlord, agent or tenant, and your email address if you choose to give it. We use them only to tell you about Oga Landlord and its launch. We don’t sell your details.</p>
        <p>To protect the form from abuse we also keep an anonymised code made from your internet address, not the address itself. Your details are stored securely and are not visible to the public.</p>
        <p>The form uses Cloudflare Turnstile to block automated sign-ups. See Cloudflare’s <a href="https://www.cloudflare.com/turnstile-privacy-policy/" target="_blank" rel="noopener noreferrer">Turnstile Privacy Addendum</a>.</p>
        <p>You can ask us to remove your details at any time by replying to any message we send you.</p>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap fgrid">
        <div><div className="logo">Oga Landlord</div><p>Calm, respectful rent management for Nigerian landlords, agents and tenants. Made in Enugu.</p></div>
        <div><b>Product</b><a href="#how">How it works</a><a href="#details">Details</a><a href="#pricing">Pricing</a></div>
        <div><b>Company</b><a href="#faq">FAQ</a><a href="#privacy">Privacy notice</a><a href="#join">Join waitlist</a></div>
        <div>
          <b>Follow Sephry Tech</b>
          <a href={LINKS.x} target="_blank" rel="noopener noreferrer">X (Twitter)</a>
          <a href={LINKS.tiktok} target="_blank" rel="noopener noreferrer">TikTok</a>
          <a href={LINKS.whatsappChannel} target="_blank" rel="noopener noreferrer">WhatsApp channel</a>
        </div>
      </div>
      <div className="wrap cp"><span>© 2026 Oga Landlord</span><span>Made in Enugu, Nigeria</span></div>
    </footer>
  );
}
