/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_LOCALE?: "es" | "en";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
