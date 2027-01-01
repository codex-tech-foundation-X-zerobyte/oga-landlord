import { useEffect } from "react";

export const SITE_URL = "https://oga-landlord-kremz.vercel.app";
export const SITE_NAME = "Oga Landlord";
export const LAUNCH_DATE = "8 March 2027";

export const NAV = [
  { name: "Features", path: "/features" },
  { name: "How it works", path: "/how-it-works" },
  { name: "Pricing", path: "/pricing" },
  { name: "About", path: "/about" },
  { name: "Support", path: "/support" },
] as const;

function setMeta(selector: string, value: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement("meta");
    const [, key, val] = selector.match(/\[([^=]+)="([^"]+)"\]/) ?? [];
    if (key && val) el.setAttribute(key, val);
    document.head.appendChild(el);
  }
  el.setAttribute("content", value);
}

export interface SeoProps {
  title: string;
  description: string;
  path: string;
  breadcrumb?: string;
  noindex?: boolean;
  /** Include the planned Basic/Pro offers (pricing page only). */
  offers?: boolean;
}

/** Per-page title, description, canonical, Open Graph and structured data.
 *  The home page's static tags live in index.html for crawlers that do not run
 *  JavaScript; this keeps every public route distinct once the app loads. */
export function Seo({ title, description, path, breadcrumb, noindex, offers }: SeoProps) {
  useEffect(() => {
    const url = `${SITE_URL}${path === "/" ? "/" : path}`;
    document.title = title;
    setMeta('meta[name="description"]', description);
    setMeta('meta[name="robots"]', noindex ? "noindex, follow" : "index, follow");
    setMeta('meta[property="og:title"]', title);
    setMeta('meta[property="og:description"]', description);
    setMeta('meta[property="og:url"]', url);
    setMeta('meta[property="og:type"]', "website");
    setMeta('meta[property="og:site_name"]', SITE_NAME);
    setMeta('meta[property="og:image"]', `${SITE_URL}/og-image.png`);
    setMeta('meta[name="twitter:card"]', "summary_large_image");
    setMeta('meta[name="twitter:title"]', title);
    setMeta('meta[name="twitter:description"]', description);
    setMeta('meta[name="twitter:image"]', `${SITE_URL}/og-image.png`);
    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = url;

    const software: Record<string, unknown> = {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#software`,
      name: SITE_NAME,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: `${SITE_URL}/`,
      description:
        "Rent tracking for Nigerian landlords: properties, tenants, payments, receipts and friendly rent reminders. In beta, launching 8 March 2027.",
      publisher: { "@id": `${SITE_URL}/#organization` },
    };
    if (offers) {
      software.offers = [
        { "@type": "Offer", name: "Basic", price: "10000", priceCurrency: "NGN", availability: "https://schema.org/PreOrder" },
        { "@type": "Offer", name: "Pro", price: "15000", priceCurrency: "NGN", availability: "https://schema.org/PreOrder" },
      ];
    }
    const graph: Record<string, unknown>[] = [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: "Sephry Tech",
        url: SITE_URL,
        logo: `${SITE_URL}/icon-512.png`,
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        publisher: { "@id": `${SITE_URL}/#organization` },
        inLanguage: "en-NG",
      },
      {
        "@type": "WebPage",
        "@id": `${url}#webpage`,
        url,
        name: title,
        description,
        isPartOf: { "@id": `${SITE_URL}/#website` },
        about: { "@id": `${SITE_URL}/#software` },
        inLanguage: "en-NG",
      },
      software,
      {
        "@type": "SiteNavigationElement",
        "@id": `${SITE_URL}/#navigation`,
        name: NAV.map((n) => n.name),
        url: NAV.map((n) => `${SITE_URL}${n.path}`),
      },
    ];
    if (breadcrumb) {
      graph.push({
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name: breadcrumb, item: url },
        ],
      });
    }
    let script = document.head.querySelector<HTMLScriptElement>('script[data-seo="oga-landlord"]');
    if (!script) {
      script = document.createElement("script");
      script.type = "application/ld+json";
      script.dataset.seo = "oga-landlord";
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify({ "@context": "https://schema.org", "@graph": graph });
  }, [title, description, path, breadcrumb, noindex, offers]);
  return null;
}
