/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  readonly VITE_DEX_ENABLED?: string;
  readonly VITE_DEX_ISSUER?: string;
  readonly VITE_DEX_CLIENT_ID?: string;
  readonly VITE_DEX_REDIRECT_URI?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
