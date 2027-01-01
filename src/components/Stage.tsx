/** Straight-on sample of the landlord home screen, in the Calm Ledger design.
    Sample figures only — labelled as a sample for screen readers. */
export function Stage() {
  return (
    <div className="stage">
      <div className="phone-wrap">
        <div className="phone" role="img" aria-label="Sample landlord home screen showing rent collected this month and tenants who have paid or are due">
          <div className="scr">
            <small>Oga Landlord · Sample</small>
            <div className="hi">Good morning, Mr. Okeke</div>
            <div className="cd">
              <small>Collected this month</small>
              <b>₦4,850,000</b>
              <div className="pb"><i className="w78" /></div>
              <small>78% of the rent due this month is paid</small>
            </div>
            <div className="rows">
              <div className="rw"><div>Flat 1 · Mrs. Okafor<small>Annual rent</small></div><span className="st paid">Paid</span></div>
              <div className="rw"><div>Flat 2 · Mr. Eze<small>Paid today · ₦600,000</small></div><span className="st paid">Paid</span></div>
              <div className="rw"><div>Flat 4 · Mr. Bello<small>Due 30 Nov</small></div><span className="st due">Due soon</span></div>
              <div className="rw"><div>Flat 5 · Miss Ada<small>Message sent in app</small></div><span className="st pen">Reminded</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
