import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-expect-error type error without @types/node package
import process from "node:process";

const host = process.env.TAURI_DEV_HOST;

/**
 * ArchLang lazily imports a few optional packages (a test-only geometry oracle and its PNG/PDF exporters) inside
 * try/catch blocks. The dev server's import analysis fails on a specifier it cannot resolve, even for a dynamic
 * import, and the production bundler would otherwise try to bundle a native `.node` binary. This app only compiles
 * and reads plans, so those paths never run: resolve them to a stub that throws when (and only if) it is evaluated,
 * which ArchLang's own try/catch already expects from a missing package.
 */
const ARCHLANG_OPTIONAL = ["clipper2-wasm", "@resvg/resvg-js", "pdfkit", "@chanmeng666/archlang-font-cjk"];
const STUB_PREFIX = "\0archlang-optional:";

function archlangOptionalModules(): Plugin {
  return {
    name: "archlang-optional-modules",
    enforce: "pre",
    resolveId(id) {
      return ARCHLANG_OPTIONAL.includes(id) ? `${STUB_PREFIX}${id}` : null;
    },
    load(id) {
      if (!id.startsWith(STUB_PREFIX)) return null;
      return `throw new Error(${JSON.stringify(`${id.slice(STUB_PREFIX.length)} is not bundled with FloorPlan Studio`)});`;
    },
  };
}

export default defineConfig(() => ({
  plugins: [archlangOptionalModules(), react(), tailwindcss()],

  clearScreen: false,
  optimizeDeps: {
    // ArchLang is served as-is (its optional imports are stubbed above); pre-bundling would try to bundle them.
    exclude: ["onnxruntime-web", "onnxruntime-web/wasm", "@chanmeng666/archlang"],
  },
  worker: {
    format: "es",
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
}));
