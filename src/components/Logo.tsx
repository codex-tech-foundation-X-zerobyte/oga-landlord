import crest from "../assets/crest.webp";

/** The Calm Ledger mark: a deep-indigo tile with a brass roofline and door.
    Drawn as SVG so it stays sharp at favicon size, where the detailed
    crest becomes illegible. */
export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <svg className="mark-img" width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Oga Landlord">
      <rect width="64" height="64" rx="14" fill="#25215e" />
      <path d="M12 30 32 13l20 17" fill="none" stroke="#d9a441" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19 28v20h26V28" fill="none" stroke="#faf7f0" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M28 48V37h8v11" fill="none" stroke="#d9a441" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The full crest, with its own "Oga Landlord" lettering. Use it big, where there is room to read it. */
export function LogoCrest({ size = 220, className = "" }: { size?: number; className?: string }) {
  return <img className={`crest ${className}`.trim()} src={crest} alt="Oga Landlord" width={size} height={size} />;
}
