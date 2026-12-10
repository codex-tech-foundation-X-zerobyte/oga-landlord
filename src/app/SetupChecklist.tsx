import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icons";
import { supabase } from "./supabase";
import { Bar } from "./ui";

type Table = "properties" | "units" | "tenants" | "payments";

async function count(table: Table): Promise<number> {
  const { count: n, error } = await supabase.from(table).select("id", { count: "exact", head: true });
  if (error) throw error;
  return n ?? 0;
}

/** The five-minute setup list. It lives in Settings and disappears once every step is done. */
export function SetupChecklist() {
  const [n, setN] = useState<Record<Table, number> | null>(null);
  useEffect(() => {
    let on = true;
    Promise.all([count("properties"), count("units"), count("tenants"), count("payments")])
      .then(([properties, units, tenants, payments]) => on && setN({ properties, units, tenants, payments }))
      .catch(() => undefined);
    return () => { on = false; };
  }, []);
  if (!n) return null;
  const steps = [
    { done: n.properties > 0, label: "Add your first property", hint: "Name and address", to: "/app/properties", icon: "building" as const },
    { done: n.units > 0, label: "Add the flats or rooms in it", hint: "With the yearly rent", to: "/app/properties", icon: "door" as const },
    { done: n.tenants > 0, label: "Add a tenant and their lease", hint: "Or import a spreadsheet", to: "/app/people/new", icon: "users" as const },
    { done: n.payments > 0, label: "Record a rent payment", hint: "And send the receipt", to: "/app/money", icon: "receipt" as const },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  return (
    <section className="card setup" aria-label="Get started">
      <div className="head"><div><h2 className="nomt">Get started</h2><p className="muted">{done} of {steps.length} done. It takes about five minutes.</p></div></div>
      <Bar percent={(done / steps.length) * 100} label="Setup progress" />
      <ol>
        {steps.map((s) => (
          <li key={s.label} className={s.done ? "done" : ""}>
            <Link to={s.to}>
              <span className="tick" aria-hidden="true">{s.done && <Icon name="check" size={16} />}</span>
              <span>{s.label}<small className="muted block">{s.hint}</small></span>
              {!s.done && <Icon name="arrow" size={18} />}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
