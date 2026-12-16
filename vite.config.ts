import { defineConfig, type Plugin } from "vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import fs from "node:fs";

const host = process.env.TAURI_DEV_HOST;

type CspMap = Record<string, string | string[]>;

function devContentSecurityPolicy(port: number): string | undefined {
  const conf = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "src-tauri/tauri.conf.json"), "utf8"));
  const csp: string | CspMap | null | undefined = conf.app?.security?.devCsp ?? conf.app?.security?.csp;
  if (!csp) return undefined;
  if (typeof csp === "string") return csp;
  const directives: Record<string, string[]> = {};
  for (const [name, sources] of Object.entries(csp)) {
    directives[name] = Array.isArray(sources) ? [...sources] : sources.split(/\s+/).filter(Boolean);
  }
  const connect = (directives["connect-src"] ??= ["'self'"]);
  for (const origin of [`ws://localhost:${port}`, `ws://127.0.0.1:${port}`]) {
    if (!connect.includes(origin)) connect.push(origin);
  }
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

function devCspPlugin(): Plugin {
  return {
    name: "nyxs-dev-csp",
    apply: "serve",
    configureServer(server) {
      // Read on every request, not once at start-up: a dev server left running kept serving the
      // old policy after tauri.conf.json changed (it blocked the video player's iframe).
      server.middlewares.use((_req, res, next) => {
        const csp = devContentSecurityPolicy(server.config.server.port ?? 1420);
        if (csp) res.setHeader("Content-Security-Policy", csp);
        next();
      });
    },
  };
}

/** Served by the dev server and loaded before the app's modules (see devResiliencePlugin). */
const DEV_BOOT_PATH = "/@nyxs/dev-boot.js";

/** A start-up module that fails to load leaves the window on the splash, as nothing retries it:
 *  reload, at most three times a minute so a real error still shows. */
const DEV_BOOT_SCRIPT = `(() => {
  const KEY = "nyxs.devBootReloads";
  addEventListener("error", (event) => {
    const el = event.target;
    if (!(el instanceof HTMLScriptElement) || el.type !== "module") return;
    let state = { n: 0, first: Date.now() };
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (saved && Date.now() - saved.first < 60000) state = saved;
      if (state.n >= 3) return;
      sessionStorage.setItem(KEY, JSON.stringify({ n: state.n + 1, first: state.first }));
    } catch {
      return;
    }
    console.warn("[nyxs dev] a start-up module failed to load; reloading");
    setTimeout(() => location.reload(), 500);
  }, true);
})();
`;

/**
 * Dev only. Some Windows machines drop a share of new loopback connections (a packet-capture
 * driver on loopback does it), and the window then fails to load a module with
 * ERR_CONNECTION_TIMED_OUT. Node closes idle connections after 5 s, so the window kept opening
 * new ones: keep them open for two minutes instead, and reload when a start-up module still fails.
 */
function devResiliencePlugin(): Plugin {
  return {
    name: "nyxs-dev-resilience",
    apply: "serve",
    configureServer(server) {
      const http = server.httpServer;
      if (http && "keepAliveTimeout" in http) {
        http.keepAliveTimeout = 120_000;
        http.headersTimeout = 125_000;
      }
      server.middlewares.use((req, res, next) => {
        if (req.url !== DEV_BOOT_PATH) return next();
        res.setHeader("Content-Type", "text/javascript");
        res.end(DEV_BOOT_SCRIPT);
      });
    },
    transformIndexHtml() {
      return [{ tag: "script", attrs: { src: DEV_BOOT_PATH }, injectTo: "head-prepend" }];
    },
  };
}

const PAGE_SCRIPT = "?page-script";

/**
 * `import code from "./x.ts?page-script"`: x.ts and everything it imports, bundled into one
 * script, as a string, for Nyxs to run in a webview's page, where the app's modules can't load
 * (the YouTube Music engine, src/lib/music/youtubeEngine/page.ts). Names are kept: youtubei.js
 * looks its parser classes up by name.
 */
function pageScriptPlugin(): Plugin {
  return {
    name: "nyxs-page-script",
    enforce: "pre",
    async load(id) {
      if (!id.endsWith(PAGE_SCRIPT)) return null;
      const { build } = await import("rolldown");
      const out = await build({
        input: id.slice(0, -PAGE_SCRIPT.length),
        platform: "browser",
        write: false,
        logLevel: "warn",
        output: { format: "iife", minify: true, keepNames: true },
      });
      const chunk = out.output[0];
      for (const file of chunk.moduleIds) {
        if (path.isAbsolute(file) && !file.includes("node_modules")) this.addWatchFile(file);
      }
      return `export default ${JSON.stringify(chunk.code)};`;
    },
  };
}

/** KaTeX's stylesheet lists each font in three formats; the webview only ever reads woff2. Without
 *  this the installer carried 40 font files nobody loads. */
function katexFontsPlugin(): Plugin {
  return {
    name: "nyxs-katex-fonts",
    enforce: "pre",
    transform(code, id) {
      if (!/katex(\.min)?\.css/.test(id)) return null;
      return { code: code.replace(/,\s*url\([^)]+\.(?:woff|ttf)\)\s*format\("[^"]+"\)/g, ""), map: null };
    },
  };
}

export default defineConfig({
  // The React Compiler memoizes components and hooks in the build, so a streaming tick only
  // re-renders what its data reaches. Opt a file out with "use no memo" if it misbehaves.
  // Build only: Babel runs on Vite's main thread, and in dev it blocked the server for seconds
  // per file, long enough for Windows to drop the window's new connections
  // (ERR_CONNECTION_TIMED_OUT) and for Settings or Plugins to take seconds to open. App.tsx
  // opts out already, so it skips Babel altogether.
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()], exclude: [/[\\/]src[\\/]App\.tsx$/] }).then((plugin) => ({
      ...plugin,
      apply: "build" as const,
    })),
    tailwindcss(),
    pageScriptPlugin(),
    katexFontsPlugin(),
    devCspPlugin(),
    devResiliencePlugin(),
  ],
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(import.meta.dirname, "./src") },
      // The `ai` package's fallback provider, which Nyxs never uses: see the stub.
      { find: "@ai-sdk/gateway", replacement: path.resolve(import.meta.dirname, "./src/lib/aiGatewayStub.ts") },
      // Zod 3, which only @ai-sdk/provider-utils imports, for the names of its schema kinds.
      { find: /^zod\/v3$/, replacement: path.resolve(import.meta.dirname, "./src/lib/zodV3Stub.ts") },
    ],
  },
  build: {
    // The quick-prompt window has its own page, so it doesn't load the whole app.
    rolldownOptions: {
      input: {
        main: path.resolve(import.meta.dirname, "index.html"),
        quick: path.resolve(import.meta.dirname, "quick.html"),
      },
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: {
      ignored: [
        "**/src-tauri/**",
        "**/node_modules/**",
        "**/plugins/marketplaces/**",
        "**/plugins/cache/**",
        "**/.git/**",
      ],
    },
  },
});
