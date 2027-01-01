import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiBaseUrl = env.VITE_API_BASE_URL || "/api/v1";
  const apiTarget = /^(https?:)?\/\//i.test(apiBaseUrl)
    ? apiBaseUrl.replace(/\/api\/v1\/?$/, "")
    : apiBaseUrl.startsWith("/")
      ? process.env.API_PROXY_TARGET || "http://localhost:3000"
      : apiBaseUrl.replace(/\/api\/v1\/?$/, "");

  return {
    plugins: [react()],
    server: {
      host: "0.0.0.0",
      port: 5173,
      proxy: {
        "/api": {
          target: apiTarget,
          changeOrigin: true,
          secure: false,
        },
      },
    },
    preview: {
      host: "0.0.0.0",
      port: 4173,
      allowedHosts: ["mohamed-lab"],
      proxy: {
        "/api": {
          target: apiTarget,
          changeOrigin: true,
          secure: false,
        },
      },
    },
    build: {
      outDir: "dist",
    },
  };
});
