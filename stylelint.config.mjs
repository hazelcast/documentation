export default {
  extends: ["stylelint-config-standard"],
  rules: {
    // CSS modules syntax, as in the Management Center and Cloud configs
    "selector-pseudo-class-no-unknown": [
      true,
      { ignorePseudoClasses: ["global", "local", "export", "import", "external"] },
    ],
    // The rule wants kebab-case. Turned off because CSS modules here use camelCase (`codeBlock`)
    // and we override third-party classes from Infima, DocSearch and @hazelcast/ui
    // e.g. (`navbar__link`, `DocSearch-Modal`)
    "selector-class-pattern": null,
  },
};
