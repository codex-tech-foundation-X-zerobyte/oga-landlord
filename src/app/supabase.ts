import { createClient } from "@supabase/supabase-js";
import { installSessionRevive } from "./sessionRevive";

// Public anon key by design. What a person can see or change is decided by the database rules.
// PKCE keeps email links (confirm, reset) safe from interception.
export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { storageKey: "ol-app-auth", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
});

installSessionRevive(supabase);
