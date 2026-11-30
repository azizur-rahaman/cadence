import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "var(--color-brand)",
          hover: "var(--color-brand-hover)",
          pressed: "var(--color-brand-pressed)",
          subtle: "var(--color-brand-subtle)",
          "subtle-hover": "var(--color-brand-subtle-hover)",
        },
        // Semantic aliases kept compatible with existing utility classes
        primary: {
          DEFAULT: "var(--color-brand)",
          hover: "var(--color-brand-hover)",
          foreground: "var(--text-inverse)",
        },
        text: {
          DEFAULT: "var(--text)",
          subtle: "var(--text-subtle)",
          subtlest: "var(--text-subtlest)",
          disabled: "var(--text-disabled)",
          inverse: "var(--text-inverse)",
        },
        link: "var(--link)",
        foreground: "var(--text)",
        background: "var(--surface-sunken)",
        surface: {
          DEFAULT: "var(--surface)",
          sunken: "var(--surface-sunken)",
          hovered: "var(--surface-hovered)",
          pressed: "var(--surface-pressed)",
          secondary: "var(--surface-hovered)",
        },
        neutral: {
          alpha: "var(--neutral-alpha)",
          "alpha-hover": "var(--neutral-alpha-hover)",
        },
        border: {
          DEFAULT: "var(--border)",
          input: "var(--border-input)",
          focused: "var(--border-focused)",
          strong: "var(--border-input)",
        },
        success: {
          DEFAULT: "var(--success)",
          hover: "var(--success-hover)",
          bg: "var(--success-bg)",
          lozenge: "var(--success-lozenge)",
          text: "var(--success-text)",
        },
        warning: {
          DEFAULT: "var(--warning)",
          bg: "var(--warning-bg)",
          lozenge: "var(--warning-lozenge)",
          text: "var(--warning-text)",
        },
        danger: {
          DEFAULT: "var(--danger)",
          hover: "var(--danger-hover)",
          bg: "var(--danger-bg)",
          lozenge: "var(--danger-lozenge)",
          text: "var(--danger-text)",
        },
        info: {
          DEFAULT: "var(--info)",
          bg: "var(--info-bg)",
          lozenge: "var(--info-lozenge)",
          text: "var(--info-text)",
        },
        discovery: {
          DEFAULT: "var(--discovery)",
          bg: "var(--discovery-bg)",
          text: "var(--discovery-text)",
        },
        teal: {
          DEFAULT: "var(--teal)",
          bg: "var(--teal-bg)",
          text: "var(--teal-text)",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans-ads)"],
        mono: ["var(--font-mono-ads)"],
      },
      borderRadius: {
        xs: "var(--radius-xs)",
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-md)",
      },
      boxShadow: {
        card: "var(--shadow-card)",
        raised: "var(--shadow-raised)",
        overlay: "var(--shadow-overlay)",
      },
      spacing: {
        header: "var(--header-height)",
        sidebar: "var(--sidebar-width)",
      },
    },
  },
  plugins: [],
};

export default config;
