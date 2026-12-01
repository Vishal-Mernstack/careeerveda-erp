import { readFile, readdir } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { nitro } from "nitro/vite";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";

async function findServerFnFiles(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await findServerFnFiles(path)));
      continue;
    }
    if (![".ts", ".tsx"].includes(extname(entry.name))) continue;
    const source = await readFile(path, "utf8");
    if (source.includes("createServerFn(")) files.push(path.replace(/\\/g, "/"));
  }
  return files;
}

/**
 * TanStack Start's dev server-function validator cannot recover when a cached
 * client requests an ID whose source file has not been compiled in this dev
 * session yet. Compiling those modules once at startup registers their IDs and
 * avoids the spurious "Invalid server function ID" 500 after a restart.
 */
function warmServerFunctions(): Plugin {
  return {
    name: "warm-server-functions",
    apply: "serve",
    async configureServer(server) {
      const files = await findServerFnFiles(resolve(server.config.root, "src"));
      const ssr =
        (
          server as unknown as {
            environments?: { ssr?: { transformRequest: (id: string) => Promise<unknown> } };
          }
        ).environments?.ssr ?? server;
      const warm = (id?: string) => {
        const targets = id ? [id.replace(/\\/g, "/")] : files;
        for (const target of targets) {
          void ssr.transformRequest(target).catch(() => {});
        }
      };

      if (server.httpServer?.listening) warm();
      else server.httpServer?.once("listening", () => warm());

      server.watcher.on("change", (id) => {
        if (files.includes(id.replace(/\\/g, "/"))) warm(id);
      });
    },
  };
}

export default defineConfig({
  server: { port: 8080 },
  resolve: { tsconfigPaths: true },
  plugins: [
    tailwindcss(),
    tanstackStart({
      router: {
        quoteStyle: "double",
        semicolons: true,
      },
    }),
    nitro(),
    viteReact(),
    warmServerFunctions(),
  ],
});
