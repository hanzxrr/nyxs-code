import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      // It lives in the video runtime, not here: a test of the player's parts says what it does with vi.mock.
      remotion: path.resolve(import.meta.dirname, "./src/lib/video/__tests__/noRemotion.ts"),
    },
  },
  test: {
    environment: "node",
    // Component tests (*.test.tsx) ask for jsdom with a `@vitest-environment jsdom` comment.
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    setupFiles: ["src/testSetup.ts"],
    globals: false,
  },
});
