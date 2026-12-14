module.exports = {
  title: "MetalPedia",
  tagline: "Documentation",
  url: "https://metalpedia.readthedocs.io",
  baseUrl: "/",
  onBrokenLinks: "warn",
  onBrokenMarkdownLinks: "warn",  // ← clé
  presets: [
    [
      "classic",
      {
        docs: {
          path: "docs",
          routeBasePath: "/",
          homepage: "intro",
        },
      },
    ],
  ],
};   