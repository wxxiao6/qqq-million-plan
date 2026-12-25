import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
  },
  resolve: {
    alias: {
      "@qmp/pc": path.resolve(__dirname, "apps/pc/src"),
      "@qmp/mobile": path.resolve(__dirname, "apps/mobile/src"),
      "@": path.resolve(__dirname, "src"),
    },
  },
});
