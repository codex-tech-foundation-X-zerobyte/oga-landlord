import { useEffect, useState } from "react";
import { supabase } from "../supabase";

/** What any signed-in person may know about how the service is running. */
export interface PublicSettings { beta_mode: boolean; admin_contact: string }
const DEFAULTS: PublicSettings = { beta_mode: true, admin_contact: "" };

export const parseSettings = (v: unknown): PublicSettings => {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { beta_mode: o.beta_mode === false ? false : true, admin_contact: typeof o.admin_contact === "string" ? o.admin_contact.slice(0, 200) : "" };
};

/** The settings, with the safe defaults (beta on, no contact line) until they arrive or if they cannot be loaded. */
export function usePublicSettings(): PublicSettings {
  const [s, setS] = useState<PublicSettings>(DEFAULTS);
  useEffect(() => {
    let live = true;
    void supabase.rpc("public_settings").then(({ data, error }) => { if (live && !error) setS(parseSettings(data)); });
    return () => { live = false; };
  }, []);
  return s;
}
