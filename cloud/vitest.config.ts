import { defineConfig } from "vitest/config";

export default defineConfig({
  // Match the Worker's Text module rule for the standalone landing page.
  plugins: [{
    name: "worker-html",
    enforce: "pre",
    transform(html, id) {
      if (id.endsWith(".html")) return `export default ${JSON.stringify(html)};`;
    },
  }],
  test: { include: ["test/unit/**/*.test.{ts,mjs}"] },
});
