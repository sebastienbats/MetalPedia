// 🎯 Détection automatique du préfixe de langue/version injecté par Read the Docs
// - READTHEDOCS_LANGUAGE : "fr", "en", etc. (défini dans les paramètres RTD)
// - READTHEDOCS_VERSION : "latest", "stable", etc.
const rtdLanguage = process.env.READTHEDOCS_LANGUAGE || "fr";
const rtdVersion = process.env.READTHEDOCS_VERSION || "latest";

module.exports = {
  title: "MetalPedia",
  tagline: "Documentation",
  url: "https://metalpedia.readthedocs.io",
  
  // ✅ baseUrl dynamique : s'adapte automatiquement à la langue configurée sur RTD
  // Résultat local : "/fr/latest/"
  // Résultat si tu passes en anglais sur RTD : "/en/latest/"
  baseUrl: `/${rtdLanguage}/${rtdVersion}/`,

  onBrokenLinks: "warn",

  // ✅ Correction du warning de dépréciation (Docusaurus v4)
  markdown: {
    hooks: {
      onBrokenMarkdownLinks: "warn",
    },
  },

  presets: [
    [
      "classic",
      {
        docs: {
          path: "docs",
          routeBasePath: "/",
          sidebarId: "docsSidebar", // ✅ AJOUT : Utilise la sidebar personnalisée de sidebars.js
        },
      },
    ],
  ],

  // ✅ Configuration du plugin TypeDoc
  plugins: [
    [
      "docusaurus-plugin-typedoc",
      {
        entryPoints: ["../src/lib/metal-api.ts"],
        tsconfig: "../tsconfig.json",
        out: "docs/api",
        sidebar: {
          categoryLabel: "API Reference",
          position: 2,
        },
        excludePrivate: true,
        excludeProtected: true,
        excludeInternal: true,
        cleanOutputDir: true,
      },
    ],
  ],
};
