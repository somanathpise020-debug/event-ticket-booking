import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

const projectRoot = process.cwd();

export default defineConfig({
    root: path.resolve(projectRoot, "frontend"),
    plugins: [react()],
    server: {
        proxy: {
            "/api": {
                target: "http://localhost:3000",
                changeOrigin: true
            }
        }
    },
    build: {
        outDir: path.resolve(projectRoot, "dist/frontend"),
        emptyOutDir: true
    }
});
