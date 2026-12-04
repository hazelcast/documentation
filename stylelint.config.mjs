export default {
  extends: ["stylelint-config-recommended"],
  rules: {
    // CSS modules syntax, as in the Management Center and Cloud configs
    "selector-pseudo-class-no-unknown": [
      true,
      { ignorePseudoClasses: ["global", "local", "export", "import", "external"] },
    ],
    // Turned off because overrides of Infima classes fail but are fine
    "no-descending-specificity": null,
  },
};
