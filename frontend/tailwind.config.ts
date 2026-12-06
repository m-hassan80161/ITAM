import type { Config } from "tailwindcss";

const shades = (token: string) => ({
  50: `var(--${token}-50)`,
  100: `var(--${token}-100)`,
  200: `var(--${token}-200)`,
  300: `var(--${token}-300)`,
  400: `var(--${token}-400)`,
  500: `var(--${token}-500)`,
  600: `var(--${token}-600)`,
  700: `var(--${token}-700)`,
  800: `var(--${token}-800)`,
  900: `var(--${token}-900)`,
  950: `var(--${token}-950)`,
});

const config: Config = {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        blue: shades("primary"),
        slate: shades("neutral"),
        green: shades("success"),
        amber: shades("warning"),
        red: shades("danger"),
        purple: shades("waiting"),
      },
      fontFamily: {
        sans: ["var(--font-family-sans)"],
      },
      borderRadius: {
        DEFAULT: "var(--radius-control)",
        md: "var(--radius-control)",
        lg: "var(--radius-card)",
        xl: "var(--radius-dialog)",
      },
      boxShadow: {
        DEFAULT: "var(--shadow-sm)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
        xl: "var(--shadow-xl)",
      },
    },
  },
  plugins: [],
};
export default config;
