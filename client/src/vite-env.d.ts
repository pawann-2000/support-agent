/// <reference types="vite/client" />

// beUI reads this for dev-only warnings; Vite replaces it with a string literal in dev and build.
declare const process: { env: { NODE_ENV: string } };
