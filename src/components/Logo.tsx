/** Calm Ledger mark, exactly as the approved preview: a deep-indigo tile
    (34px, 9px radius at nav size) with a brass home line drawing.
    Drawn as SVG so it stays sharp at every size. No violet, no lavender. */
export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg
      className="mark-img"
      width={size}
      height={size}
      viewBox="0 0 34 34"
      role="img"
      aria-label="Oga Landlord"
    >
      <rect width="34" height="34" rx="9" fill="#25215E" />
      <path
        d="M8.5 16.2 17 8.8l8.5 7.4M11 14.6V25h12V14.6M14.8 25v-5.4h4.4V25"
        fill="none"
        stroke="#E9C979"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Large lockup (mark + wordmark) in indigo/brass, replacing the old
    violet crest artwork. `size` is the overall width in px. */
export function LogoCrest({ size = 220, className = "" }: { size?: number; className?: string }) {
  const mark = Math.round(size * 0.24);
  return (
    <span
      className={`cl-crest ${className}`.trim()}
      role="img"
      aria-label="Oga Landlord"
      style={{ width: size, maxWidth: "100%" }}
    >
      <LogoMark size={mark} />
      <span className="cl-crest-word" style={{ fontSize: Math.round(size * 0.135) }}>
        Oga Landlord
      </span>
    </span>
  );
}
