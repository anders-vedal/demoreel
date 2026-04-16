import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    cli: "src/cli.ts",
    "e2e/index": "src/e2e/index.ts",
  },
  format: "esm",
  dts: true,
  sourcemap: true,
  clean: true,
  target: "node18",
});
