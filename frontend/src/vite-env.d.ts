/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GRAVATAR_BASE_URL?: string;
  readonly VITE_GRAVATAR_DEFAULT_IMAGE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  __PLANTPAD_AUTH_ENABLED__?: boolean;
}
