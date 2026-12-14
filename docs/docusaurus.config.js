// 🎯 Détection automatique du préfixe de langue/version injecté par Read the Docs
const rtdLanguage = process.env.READTHEDOCS_LANGUAGE || "fr";
const rtdVersion = process.env.READTHEDOCS_VERSION || "latest";

module.exports = {
  title: "MetalPedia",
  tagline: "Documentation",
  url: "https://metalpedia.readthedocs.io",
  baseUrl: `/${rtdLanguage}/${rtdVersion}/`,

  onBrokenLinks: "warn",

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
        },
      },
    ],
  ],

  // ✅ Configuration du plugin TypeDoc (options valides uniquement)
  plugins: [
    [
      "docusaurus-plugin-typedoc",
      {
        entryPoints: ["../src/lib/metal-api.ts"],
        tsconfig: "../tsconfig.json",
        out: "docs/api",
        
        // ✅ Options valides pour ignorer les erreurs TS du projet Next.js
        skipErrorChecking: true,
        excludeExternals: true,
        
        // ✅ Options de nettoyage
        excludePrivate: true,
        excludeProtected: true,
        excludeInternal: true,
        cleanOutputDir: true,
        
        // ✅ Plugin Markdown pour Docusaurus
        plugin: ["typedoc-plugin-markdown"],
        
        // ✅ Option valide (remplace hideInPageTOC)
        hidePageTitle: false,
        hideBreadcrumbs: false,
      },
    ],
  ],
};
