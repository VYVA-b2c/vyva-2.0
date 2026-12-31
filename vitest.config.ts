import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

const rootDir = __dirname;
const clientSetupFile = path.resolve(rootDir, "src/test/setup.ts").replace(/\\/g, "/");

const serverProjects = process.env.DATABASE_URL
  ? [
      {
        extends: true,
        test: {
          name: "server",
          environment: "node",
          include: ["server/**/*.test.ts"],
        },
      },
    ]
  : [];

// Brain Coach tests that need no database, and therefore run in CI, where
// DATABASE_URL is unset and the `server` project above does not exist.
//
// Everything outside this list is invisible to CI: 232 of the 235
// `server/**/*.test.ts` files only run when DATABASE_URL is set. That is a
// much larger gap than this list fixes and is not addressed here — but a new
// guard that lands outside it does not run at all, which is how a check comes
// to claim coverage it does not have. Anything added here must pass with no
// database reachable.
const databaseFreeBrainCoachProjects = !process.env.DATABASE_URL
  ? [{
      extends: true,
      test: {
        name: "brain-coach-core",
        environment: "node",
        include: [
          "server/routes/consoleHandoff.test.ts",
          "server/memory/callerBrief.test.ts",
          "server/memory/concierge.test.ts",
          "server/lib/brainCoach/qa.test.ts",
          "server/lib/brainCoach/replenish.test.ts",
          "server/lib/brainCoach/consoleWording.test.ts",
          "server/lib/brainCoach/spokenCalls.test.ts",
          "server/lib/brainCoach/core/**/*.test.ts",
          // Asserts that the activity's `scoring_type` metadata is not what
          // gates serving — a string and tracked-tree check, no connection.
          "server/lib/brainCoach/voiceScorerContract.test.ts",
          // Fake-pool coverage for the voice session release and scoring
          // contract. It never opens a database connection.
          "server/lib/brainCoach/voiceSessions.test.ts",
          // Fake-pool coverage for the shared Touch persistence contract,
          // including server-owned step duration. It opens no connection.
          "server/lib/brainCoach/storage/postgresStorage.test.ts",
          // The practice programme allowlist: which Studio voice programmes a
          // pilot member may launch, and that an unlisted one is refused. Route
          // tests, but supertest-only with the profile lookup and the session
          // start both mocked, so no connection is opened. It is here rather
          // than in the `server` project because that project is built only
          // when DATABASE_URL is set, which CI does not do — a gate CI never
          // runs is decoration.
          "server/routes/brainCoachPractice.test.ts",
          // Signed shared-provider route coverage, including the boundary that
          // participation-only Voice content may be prepared but never scored.
          // The pool and engine storage are fully mocked.
          "server/routes/sharedCoach.test.ts",
          "server/routes/vyvaHealthWhatsAppQa.test.ts",
          "server/routes/vyvaHealthScheduledLive.test.ts",
          "server/lib/brainCoachWhatsAppRoutes.test.ts",
          "server/routes/vyvaHealthPrivateCalling.test.ts",
          // Mocked manual messaging tests run without any provider or database access.
          "server/__tests__/marketingWhatsapp.test.ts",
          "server/services/vyvaHealthInbound.test.ts",
          // A failed scam, home or wound check must never read as "Safe" or
          // "Minor". Model and database are mocked.
          "server/routes/scamCheck.test.ts",
          "server/routes/scanFailures.test.ts",
          "server/routes/vyvaHealthWebhook.test.ts",
          // Personal Advisor tool credentials, bridge and refusals, plus the migration check.
          // Storage and provider are mocked; the PostgreSQL cases run in their own CI step.
          "server/routes/personalAdvisorTools.test.ts",
          "server/routes/personalAdvisor.postgres.test.ts",
        ],
      },
    }]
  : [];

export default defineConfig({
  root: rootDir,
  plugins: [react()],
  test: {
    globals: true,
    pool: "threads",
    testTimeout: 60_000,
    projects: [
      {
        extends: true,
        test: {
          name: "client",
          environment: "jsdom",
          setupFiles: [clientSetupFile],
          include: ["src/**/*.{test,spec}.{ts,tsx}"],
        },
      },
      {
        extends: true,
        test: {
          name: "shared",
          environment: "node",
          include: ["shared/**/*.test.ts", "migrations/**/*.test.ts", "scripts/**/*.test.ts"],
        },
      },
      ...serverProjects,
      ...databaseFreeBrainCoachProjects,
      ...(!process.env.DATABASE_URL ? [{
        extends: true,
        test: {
          name: "scheduled-app-checkins",
          environment: "node",
          include: ["server/routes/scheduledCheckins.test.ts"],
        },
      }] : []),
      ...(!process.env.DATABASE_URL ? [{
        extends: true,
        test: {
          name: "module-choice",
          environment: "node",
          include: ["server/routes/modules.test.ts"],
        },
      }] : []),
      ...(!process.env.DATABASE_URL ? [{
        extends: true,
        test: {
          name: "extraordinary-journeys",
          environment: "node",
          include: ["server/routes/extraordinaryJourneys.test.ts"],
        },
      }] : []),
      ...(!process.env.DATABASE_URL ? [{
        extends: true,
        test: {
          name: "account-audit",
          environment: "node",
          include: ["server/lib/accountAudit*.test.ts", "server/routes/accountAudit.test.ts"],
        },
      }] : []),
    ],
  },
  resolve: {
    alias: { "@": path.resolve(rootDir, "./src") },
  },
});
