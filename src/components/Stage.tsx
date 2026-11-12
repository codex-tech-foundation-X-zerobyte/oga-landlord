import { useEffect, useState } from "react";

const START = 4_250_000;
const END = 4_850_000;

export function Stage() {
  const [paid, setPaid] = useState(false);
  const [amount, setAmount] = useState(START);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPaid(true);
      setAmount(END);
      return;
    }
    let raf = 0;
    const timer = window.setTimeout(() => {
      setPaid(true);
      const t0 = performance.now();
      const tick = (now: number) => {
        const p = Math.min((now - t0) / 1600, 1);
        setAmount(Math.round(START + (END - START) * (1 - Math.pow(1 - p, 3))));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, 3600);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className="stage">
      <svg className="house" viewBox="0 0 480 600" aria-hidden="true">
        <path pathLength="1" d="M40 330 L240 190 L440 330" />
        <path pathLength="1" d="M70 310 V520 H410 V310" />
        <path pathLength="1" d="M20 520 H460" />
        <rect pathLength="1" x="95" y="360" width="60" height="70" />
        <rect pathLength="1" x="325" y="360" width="60" height="70" />
        <path pathLength="1" d="M215 520 V420 H265 V520" />
        <path pathLength="1" d="M95 395 H155 M125 360 V430 M325 395 H385 M355 360 V430" />
        <path pathLength="1" d="M20 520 V480 M50 520 V490 M430 520 V490 M460 520 V480" />
        <path pathLength="1" d="M300 230 V190 H330 V250" />
      </svg>
      <div className="phone-wrap">
        <div className="phone" role="img" aria-label="Sample screen of the Oga Landlord app">
          <div className="scr">
            <small>Oga Landlord</small>
            <div className="hi">Good morning, Mr. Okeke</div>
            <div className="cd">
              <small>Collected this month</small>
              <b>₦{amount.toLocaleString("en-NG")}</b>
              <div className="pb"><i className={paid ? "w78" : "w68"} /></div>
            </div>
            <div className="rows">
              <div className="rw"><div>Flat 1 · Mrs. Okafor<small>Annual rent</small></div><span className="st paid">Paid</span></div>
              <div className="rw">
                <div>Flat 2 · Mr. Eze<small>{paid ? "Paid today · ₦600,000" : "Due 30 Nov"}</small></div>
                <span className={`st ${paid ? "paid" : "due"}`}>{paid ? "Paid" : "Due soon"}</span>
              </div>
              <div className="rw"><div>Flat 4 · Mr. Bello<small>Awaiting payment</small></div><span className="st pen">Send reminder</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
