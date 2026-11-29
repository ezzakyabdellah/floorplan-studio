import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const pkg = (rel: string) => fileURLToPath(new URL(`./node_modules/${rel}`, import.meta.url));

export default defineConfig({
  resolve: {
    // These packages ship CJS `main` files that require("three"), which Node 20 cannot do for three's
    // ESM build. Point them at their ES builds; vite then transforms them like app code.
    // (drei is mocked in 3D smoke tests: its dependency tree is CJS-heavy.)
    alias: [
      { find: /^@react-three\/fiber$/, replacement: pkg("@react-three/fiber/dist/react-three-fiber.esm.js") },
      { find: /^@react-three\/test-renderer$/, replacement: pkg("@react-three/test-renderer/dist/react-three-test-renderer.esm.js") },
    ],
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["src/**/*.onnx.test.ts"],
    server: { deps: { inline: [/@react-three[\\/](fiber|test-renderer)/] } },
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "json-summary", "lcov"],
      reportsDirectory: "./coverage",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/**/*.d.ts",
        "src/**/*.onnx.test.ts",
        "src/features/**",
        "src/app/**",
        "src/shared/**",
        "src/main.tsx",
        "src/types/**",
        "src/samples/**",
      ],
    },
  },
});
