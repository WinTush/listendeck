import { defineConfig } from "vite";
import { resolve } from "path";

export default defineConfig({
  build: {
    minify: true,
    cssMinify: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        charts: resolve(__dirname, "charts/index.html"),
        chartsResult: resolve(__dirname, "charts/result.html"),
        yearInMusic: resolve(__dirname, "year-in-music/index.html"),
        yearInMusicResult: resolve(__dirname, "year-in-music/result.html"),
        yearInMusicGroup: resolve(__dirname, "year-in-music/group.html"),
        match: resolve(__dirname, "match/index.html"),
        matchResult: resolve(__dirname, "match/result.html"),
        lyrics: resolve(__dirname, "lyrics/index.html"),
        lyricsResult: resolve(__dirname, "lyrics/result.html"),
        cards: resolve(__dirname, "cards/index.html"),
        cardsResult: resolve(__dirname, "cards/result.html"),
        credits: resolve(__dirname, "credits/index.html"),
        privacy: resolve(__dirname, "privacy.html"),
        terms: resolve(__dirname, "terms.html"),
      },
    },
  },
  server: {
    proxy: {
      // Caching server: run `npm run dev:api` alongside `npm run dev`.
      "/api/v1": {
        target: `http://localhost:${process.env.API_PORT || 8787}`,
      },
      "/api/deezer": {
        target: "https://api.deezer.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/deezer/, ""),
      },
    },
    port: 5173,
    strictPort: true,
  },
});
