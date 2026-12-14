const tokensOnly = "Use a colour token from src/style/tokens.css";

/** @type {import('stylelint').Config} */
export default {
	root: true,
	cache: true,
	fix: false,
	extends: ["stylelint-config-standard-scss", "stylelint-config-prettier-scss"],
	plugins: ["stylelint-scss", "stylelint-prettier"],
	overrides: [
		{ files: ["**/*.scss"], customSyntax: "postcss-scss" },
		{
			// The one place for colours
			files: ["src/style/tokens.css"],
			rules: {
				"color-no-hex": null,
				"function-disallowed-list": null,
				"color-hex-length": "long",
			},
		},
	],
	defaultSeverity: "warning",
	rules: {
		// Raw colours only in style/tokens.css (ADR 0036): hex, named and functional ones.
		"color-no-hex": [true, { message: tokensOnly }],
		"color-named": ["never", { message: tokensOnly }],
		"function-disallowed-list": [
			[/^(rgb|hsl)a?$/i, /^(hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|device-cmyk)$/i],
			{ message: tokensOnly },
		],
		"selector-class-pattern": [
			"^([a-z]+[a-z0-9]*)(-[-]?[a-z0-9]*)*$", // BEM: "^([a-zA-Z]*)(__[-a-z]+)?(--[-a-z]+)?$"
			{ message: "Expected class selector to be kebab-case (double hyphens allowed)" },
		],
		"custom-property-pattern": [
			"^([a-z]+[a-z0-9]*)(-[-]?[a-z0-9]+)*$",
			{ message: "Expected custom property name to be kebab-case (double hyphens allowed)" },
		],
		"scss/dollar-variable-pattern": [
			"^([-_]?[a-z]+[a-z0-9]*)(-[-]?[a-z0-9]+)*$",
			{ message: "Expected dollar variable to be kebab-case (double hyphens allowed)" },
		],
		"declaration-empty-line-before": null,
		"custom-property-empty-line-before": null,
		"scss/dollar-variable-empty-line-before": null,
		"scss/double-slash-comment-empty-line-before": null,
		"media-feature-range-notation": null,
		"comment-no-empty": null,
		"scss/comment-no-empty": null,
	},
};
