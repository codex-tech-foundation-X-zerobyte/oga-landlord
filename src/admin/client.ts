import { createClient } from "@supabase/supabase-js";
import { installSessionRevive } from "../app/sessionRevive";

// The anon key is public by design. Access is decided by the database (row-level security),
// and the session lives in sessionStorage so it ends when the tab closes.
export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { storageKey: "ol-admin-auth", storage: window.sessionStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

installSessionRevive(supabase);
