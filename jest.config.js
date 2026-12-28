const nextJest = require("next/jest");

// Run every test in a zone away from UTC. In UTC, reading a backend time as
// local time looks the same as reading it as UTC, so that mistake could not
// be caught. Workers start after this line and inherit it.
process.env.TZ = "Asia/Kolkata";

const createJestConfig = nextJest({
  // Path to your Next.js app, used to load next.config.ts and .env files
  dir: "./",
});

/** @type {import('jest').Config} */
const config = {
  testEnvironment: "jsdom",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  coverageProvider: "v8",
  collectCoverageFrom: [
    "src/**/*.{ts,tsx}",
    "!src/**/*.d.ts",
    "!src/app/**",
    // Re-include the STT/TTS evaluation list pages: they have dedicated
    // component tests (src/app/[org]/{stt,tts}/__tests__/page.test.tsx)
    // rendering the job-list rows, so they belong in component coverage even
    // though the rest of src/app is E2E-only.
    "src/app/[[]org[]]/stt/page.tsx",
    "src/app/[[]org[]]/tts/page.tsx",
    // Same for the invite page: it has its own component test
    // (src/app/invite/[token]/__tests__/page.test.tsx) covering every state
    // it can be in, and it is not reachable from any E2E run, since joining
    // needs a real invite link.
    "src/app/invite/[[]token[]]/page.tsx",
    // And the simulation page: its component test covers creating the setup
    // and saving changes to it, which no E2E run edits.
    "src/app/[[]org[]]/simulations/[[]uuid[]]/page.tsx",
    "!src/instrumentation*.ts",
    "!src/middleware.ts",
    // NextAuth v5 config — providers, callbacks, and the backend token
    // exchange only run inside the Auth.js runtime, not jsdom. Like
    // middleware.ts above, it can't be executed under Jest so it only ever
    // shows as 0% and skews the denominator.
    "!src/auth.ts",
    "!src/**/__tests__/**",
    // Pure type module (no runtime exports) — can't be executed, so it only
    // ever shows as 0% and skews the denominator.
    "!src/components/eval-details/ttsEvalTypes.ts",
    // Data Extraction tab is temporarily disabled — its only render site in
    // AgentDetail.tsx is commented out (extraction UI removed, #230). Excluded
    // while dead so we don't chase coverage on a hidden feature; re-add here
    // when the tab is turned back on.
    "!src/components/agent-tabs/DataExtractionTabContent.tsx",
  ],
  // Component-level coverage lands in coverage/component/ (kept separate from
  // the Playwright E2E coverage in coverage/e2e/). `lcov` also writes an HTML
  // report at coverage/component/lcov-report/index.html.
  coverageDirectory: "<rootDir>/coverage/component",
  coverageReporters: ["text", "lcov", "json-summary"],
  testMatch: [
    "**/__tests__/**/*.{ts,tsx}",
    "**/*.{test,spec}.{ts,tsx}",
  ],
  // Playwright specs live in e2e/ and are run by `npm run test:e2e`, not Jest.
  testPathIgnorePatterns: [
    "<rootDir>/node_modules/",
    "<rootDir>/e2e/",
    "<rootDir>/.claude/",
    // The sitemap and robots checks have their own CI job, so one unfiled page
    // shows as a single red cross that names the cause rather than two. Set
    // only there; running the tests any other way still includes them.
    ...(process.env.SKIP_SEO_TESTS
      ? ["<rootDir>/src/app/__tests__/seo.test.ts"]
      : []),
  ],
};

module.exports = createJestConfig(config);
