import js from "@eslint/js";
import tseslint from "typescript-eslint";

const outer = (names) => names.map((name) => ({ group: [name] }));

export default tseslint.config(
  { ignores: ["dist", "coverage", "old", "node_modules", "src-tauri", "src/infra/ipc/generated"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["react", "react-dom", "react/*", "@tauri-apps/*", "three", "zustand"], message: "domain/ must stay pure." },
            { group: ["**/infra/**", "**/state/**", "**/services/**", "**/features/**"], message: "domain/ cannot depend on outer layers." },
          ],
        },
      ],
    },
  },
  {
    files: ["src/features/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            ...outer(["@tauri-apps/*", "onnxruntime-web"]),
            { group: ["**/infra/**"], message: "features/ must go through state or services." },
          ],
        },
      ],
    },
  },
);
