import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "Segoe UI", "system-ui", "-apple-system", "sans-serif"],
        mono: ["JetBrains Mono", "Cascadia Code", "Consolas", "ui-monospace", "monospace"],
      },
      colors: {
        lab: {
          bg: "#070B14",
          surface: "#0D1322",
          border: "rgba(148, 163, 184, 0.14)",
        },
      },
      boxShadow: {
        glow: "0 0 40px -12px rgba(56, 189, 248, 0.25)",
      },
    },
  },
  plugins: [],
};

export default config;
