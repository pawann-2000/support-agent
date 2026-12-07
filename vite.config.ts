import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";

// beUI components are copied from its registry and updated with `shadcn add --overwrite`, so they
// stay as published; `tsc -b` in the client build still type-checks them.
const BEUI_SOURCE = [
  "client/src/components/agents/**",
  "client/src/components/motion/**",
  "client/src/lib/**",
];

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: { ignorePatterns: BEUI_SOURCE },
  lint: {
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: [...cloudflare.ignorePatterns, ...BEUI_SOURCE],
    options: { typeCheck: true },
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "no-console": ["error", { allow: ["error"] }],
      "typescript/no-non-null-assertion": "off",
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    overrides: [
      {
        // The API server logs startup and warnings; the eval runner reports to the terminal.
        files: ["server/src/**", "server/evals/**"],
        rules: { "no-console": ["error", { allow: ["info", "warn", "error"] }] },
      },
      {
        // supertest types response bodies as `any`; assertions on them are the point of the tests.
        files: ["server/test/**"],
        rules: {
          "typescript/no-unsafe-assignment": "off",
          "typescript/no-unsafe-call": "off",
          "typescript/no-unsafe-member-access": "off",
          "typescript/no-unsafe-argument": "off",
        },
      },
    ],
  },
  run: {
    cache: true,
  },
});
