/// <reference types="vite/client" />

/** Replaced at build time by vite.config.ts; identifies one deployed build. */
declare const __BUILD_ID__: string;

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}
