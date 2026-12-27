import { useEffect } from "react";
import { Link } from "react-router-dom";
import { LogoMark } from "../components/Logo";
import { Footer } from "../components/Sections";
import { ThemeToggle } from "../components/ThemeToggle";
import { DOCS, UPDATED, type Block, type Doc } from "./content";
import { Seo } from "../seo";

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => (Array.isArray(b)
        ? <ul key={i}>{b.map((li) => <li key={li}>{li}</li>)}</ul>
        : <p key={i}>{b}</p>))}
    </>
  );
}

/** One of the four legal pages. They share this layout. */
export function Legal({ slug }: { slug: Doc["slug"] }) {
  const doc = DOCS[slug];
  useEffect(() => { window.scrollTo(0, 0); }, [doc.title]);
  return (
    <div className="legal">
      <Seo
        title={`${doc.title} | Oga Landlord`}
        description={`${doc.title} for Oga Landlord, rent tracking for Nigerian landlords by Sephry Tech. In beta now, launching 8 March 2027.`}
        path={`/${doc.slug}`}
        breadcrumb={doc.title}
      />
      <header className="lg-top">
        <div className="wrap">
          <Link className="logo" to="/"><LogoMark size={36} /> Oga Landlord</Link>
          <span className="lg-actions"><Link className="lg-back" to="/">← Back to home</Link><ThemeToggle /></span>
        </div>
      </header>
      <section className="lg-hero">
        <div className="wrap">
          <p className="eyebrow">Legal</p>
          <h1>{doc.title}</h1>
          <p className="lead">{doc.intro}</p>
          <p className="lg-meta">Last updated {UPDATED}</p>
        </div>
      </section>
      <nav className="wrap lg-switch" aria-label="Legal pages">
        {Object.values(DOCS).map((d) => (
          <Link key={d.slug} to={`/${d.slug}`} className={d.slug === slug ? "on" : ""} aria-current={d.slug === slug ? "page" : undefined}>{d.nav}</Link>
        ))}
      </nav>
      <div className="wrap lg-body">
        <aside className="lg-toc" aria-label="On this page">
          <b>On this page</b>
          {doc.sections.map((s, i) => <a key={s.id} href={`#${s.id}`}><span>{i + 1}</span>{s.title}</a>)}
        </aside>
        <article className="lg-doc">
          {doc.sections.map((s, i) => (
            <section key={s.id} id={s.id} className="lg-card">
              <h2><span>{i + 1}</span>{s.title}</h2>
              <Blocks blocks={s.body} />
              {s.table && (
                <div className="lg-table"><table>
                  <thead><tr>{s.table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                  <tbody>{s.table.rows.map((r) => <tr key={r[0]}>{r.map((c) => <td key={c}>{c}</td>)}</tr>)}</tbody>
                </table></div>
              )}
            </section>
          ))}
        </article>
      </div>
      <Footer />
    </div>
  );
}
