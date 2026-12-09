import crest from "../assets/crest.webp";
import crestMark from "../assets/crest-mark.webp";

/** The small crest used beside the name in headers (the wordmark itself is live text so it stays sharp and readable). */
export function LogoMark({ size = 40 }: { size?: number }) {
  return <img className="mark-img" src={crestMark} alt="" width={size} height={size} />;
}

/** The full crest, with its own "Oga Landlord" lettering. Use it big, where there is room to read it. */
export function LogoCrest({ size = 220, className = "" }: { size?: number; className?: string }) {
  return <img className={`crest ${className}`.trim()} src={crest} alt="Oga Landlord" width={size} height={size} />;
}
