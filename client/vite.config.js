import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
    // The empty prefix loads every variable from .env, not only the VITE_ ones.
    // This file runs in Node (never in the browser), so API_PROXY_TARGET stays private.
    const env = loadEnv(mode, ".", "");

    return {
        plugins: [react(), tailwindcss()],
        server: {
            port: 5173,
            strictPort: true, // fail instead of silently moving to 5174: the API's CORS setting names this port
            proxy: {
                // The browser talks to this server, and this server forwards /api to the real API.
                "/api": {
                    target: env.API_PROXY_TARGET || "http://localhost:6000",
                    changeOrigin: true,
                },
            },
        },
    };
});