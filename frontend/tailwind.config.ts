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
        // Semantic pairs (Phase 1). Prefer these over ad-hoc shades so every
        // state defines background AND foreground together. Existing color
        // names above remain supported during the gradual migration.
        background: "var(--color-background)",
        surface: {
          DEFAULT: "var(--color-surface)",
          muted: "var(--color-surface-muted)",
          sunken: "var(--color-surface-sunken)",
          raised: "var(--color-surface-raised)",
        },
        primary: {
          DEFAULT: "var(--color-primary)",
          hover: "var(--color-primary-hover)",
          pressed: "var(--color-primary-pressed)",
          selected: "var(--color-primary-selected)",
          soft: "var(--color-primary-soft)",
        },
        "on-primary": {
          DEFAULT: "var(--color-on-primary)",
          hover: "var(--color-on-primary-hover)",
          pressed: "var(--color-on-primary-pressed)",
          selected: "var(--color-on-primary-selected)",
          soft: "var(--color-on-primary-soft)",
        },
        success: {
          DEFAULT: "var(--color-success)",
          hover: "var(--color-success-hover)",
        },
        "on-success": "var(--color-on-success)",
        warning: {
          DEFAULT: "var(--color-warning)",
          soft: "var(--color-warning-soft)",
        },
        "on-warning": {
          DEFAULT: "var(--color-on-warning)",
          soft: "var(--color-on-warning-soft)",
        },
        danger: {
          DEFAULT: "var(--color-danger)",
          hover: "var(--color-danger-hover)",
          soft: "var(--color-danger-soft)",
        },
        "on-danger": {
          DEFAULT: "var(--color-on-danger)",
          hover: "var(--color-on-danger-hover)",
          soft: "var(--color-on-danger-soft)",
        },
        info: "var(--color-info)",
        "on-info": "var(--color-on-info)",
        sidebar: {
          DEFAULT: "var(--color-sidebar)",
          hover: "var(--color-sidebar-hover)",
          active: "var(--color-sidebar-active)",
          border: "var(--color-sidebar-border)",
        },
        "on-sidebar": {
          DEFAULT: "var(--color-on-sidebar)",
          muted: "var(--color-on-sidebar-muted)",
          hover: "var(--color-on-sidebar-hover)",
          active: "var(--color-on-sidebar-active)",
        },
        focus: "var(--color-focus)",
        "on-focus": "var(--color-on-focus)",
        selection: {
          DEFAULT: "var(--color-selection)",
          sidebar: "var(--color-selection-sidebar)",
        },
        "on-selection": {
          DEFAULT: "var(--color-on-selection)",
          sidebar: "var(--color-on-selection-sidebar)",
        },
        disabled: {
          bg: "var(--color-disabled-bg)",
          border: "var(--color-disabled-border)",
        },
        "on-disabled": "var(--color-on-disabled)",
        border: {
          DEFAULT: "var(--color-border)",
          strong: "var(--color-border-strong)",
        },
        muted: "var(--text-muted)",
      },
      fontSize: {
        page: ["var(--font-size-page)", { lineHeight: "var(--line-height-page)", fontWeight: "600" }],
        section: ["var(--font-size-section)", { lineHeight: "var(--line-height-section)", fontWeight: "600" }],
        body: ["var(--font-size-body)", { lineHeight: "var(--line-height-body)" }],
        sm: ["var(--font-size-sm)", { lineHeight: "var(--line-height-body)" }],
        caption: ["var(--font-size-caption)", { lineHeight: "var(--line-height-body)" }],
      },
      minHeight: {
        control: "var(--control-height)",
        "control-compact": "var(--control-height-compact)",
        "control-touch": "var(--control-height-touch)",
      },
      height: {
        control: "var(--control-height)",
        "control-compact": "var(--control-height-compact)",
        "control-touch": "var(--control-height-touch)",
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
