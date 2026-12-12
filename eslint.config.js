import js from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y-x";
import prettierRecommended from "eslint-plugin-prettier/recommended";
import reactHooks from "eslint-plugin-react-hooks";
import reactX from "eslint-plugin-react-x";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

const unusedVarsOptions = {
	argsIgnorePattern: "^_",
	varsIgnorePattern: "^_",
	caughtErrorsIgnorePattern: "^_",
};

// #34 / ADR 0023: a RegExp built from a variable is how user input became a pattern. Only a literal string is allowed.
const baseRestrictedSyntax = [
	{
		selector: "NewExpression[callee.name='RegExp'][arguments.0.type!='Literal']",
		message: "new RegExp(x) with a non-literal pattern is forbidden (#34, ADR 0023).",
	},
	{
		selector: "CallExpression[callee.name='RegExp'][arguments.0.type!='Literal']",
		message: "RegExp(x) with a non-literal pattern is forbidden (#34, ADR 0023).",
	},
	{
		selector:
			"Property[key.name='$regex'][value.type!='Literal'], Property[key.value='$regex'][value.type!='Literal']",
		message: "A MongoDB $regex built from a variable is forbidden (#34, ADR 0023).",
	},
];

// The list of the package `confusing-browser-globals`, as CRA's react-app preset restricted it: bare globals that are easily
// mistaken for a local variable (`name`, `event`, `location`...). Write `window.name` when the global is meant.
const confusingBrowserGlobals = [
	"addEventListener",
	"blur",
	"close",
	"closed",
	"confirm",
	"defaultStatus",
	"defaultstatus",
	"event",
	"external",
	"find",
	"focus",
	"frameElement",
	"frames",
	"history",
	"innerHeight",
	"innerWidth",
	"length",
	"location",
	"locationbar",
	"menubar",
	"moveBy",
	"moveTo",
	"name",
	"onblur",
	"onerror",
	"onfocus",
	"onload",
	"onresize",
	"onunload",
	"open",
	"opener",
	"opera",
	"outerHeight",
	"outerWidth",
	"pageXOffset",
	"pageYOffset",
	"parent",
	"print",
	"removeEventListener",
	"resizeBy",
	"resizeTo",
	"screen",
	"screenLeft",
	"screenTop",
	"screenX",
	"screenY",
	"scroll",
	"scrollbars",
	"scrollBy",
	"scrollTo",
	"scrollX",
	"scrollY",
	"self",
	"status",
	"statusbar",
	"stop",
	"toolbar",
	"top",
];

export default defineConfig([
	globalIgnores([
		"**/node_modules/**",
		"client/dist/**",
		"playwright-report/**",
		"test-results/**",
		".claude/**",
		".github/**",
		"coverage/**",
	]),

	{
		files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
		extends: [js.configs.recommended],
		linterOptions: { reportUnusedDisableDirectives: "error" },
		rules: {
			"no-sequences": "off",
			"no-restricted-syntax": ["error", ...baseRestrictedSyntax],
			"no-unused-vars": ["warn", unusedVarsOptions],
		},
	},

	{
		files: ["**/*.{ts,tsx}"],
		extends: [tseslint.configs.recommended],
		rules: {
			"no-unused-vars": "off",
			"@typescript-eslint/no-unused-vars": ["warn", unusedVarsOptions],
		},
	},

	{
		files: ["client/**/*.{js,jsx,ts,tsx}"],
		extends: [prettierRecommended],
		languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
		plugins: { "react-hooks": reactHooks },
		rules: {
			"react-hooks/rules-of-hooks": "error",
			"react-hooks/exhaustive-deps": "warn",
			"prettier/prettier": "warn",
		},
	},

	// Node globals everywhere except the browser code, where `process`, `require` or `__dirname` would throw at run time.
	{
		files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
		ignores: ["client/src/**"],
		languageOptions: { globals: globals.node },
	},

	{
		files: ["client/src/**"],
		languageOptions: { globals: globals.browser },
	},

	{
		files: ["client/src/**", "client/test/**"],
		rules: { "no-restricted-globals": ["error", ...confusingBrowserGlobals] },
	},

	// The subset CRA's react-app preset enforced (#136), not the plugins' recommended sets: the missing-key rule and the
	// same jsx-a11y rules. Changes to the UI or keyboard behaviour that they may call for belong to M4b (#220, #221).
	{
		files: ["client/**/*.{jsx,tsx}"],
		plugins: { "react-x": reactX, "jsx-a11y": jsxA11y },
		rules: {
			"react-x/no-missing-key": "error",
			"jsx-a11y/alt-text": "error",
			"jsx-a11y/anchor-has-content": "error",
			"jsx-a11y/anchor-is-valid": ["error", { aspects: ["noHref", "invalidHref"] }],
			"jsx-a11y/aria-activedescendant-has-tabindex": "error",
			"jsx-a11y/aria-props": "error",
			"jsx-a11y/aria-proptypes": "error",
			"jsx-a11y/aria-role": ["error", { ignoreNonDOM: true }],
			"jsx-a11y/aria-unsupported-elements": "error",
			"jsx-a11y/heading-has-content": "error",
			"jsx-a11y/iframe-has-title": "error",
			"jsx-a11y/img-redundant-alt": "error",
			"jsx-a11y/no-access-key": "error",
			"jsx-a11y/no-distracting-elements": "error",
			"jsx-a11y/no-redundant-roles": "error",
			"jsx-a11y/role-has-required-aria-props": "error",
			"jsx-a11y/role-supports-aria-props": "error",
			"jsx-a11y/scope": "error",
		},
	},

	{
		files: ["client/test/**", "test/api/**", "**/*.test.{js,jsx,ts,tsx}"],
		languageOptions: { globals: globals.vitest },
	},

	// Selectors live only in the page objects (test/e2e/CLAUDE.md). This block's list replaces the base one, so it repeats it.
	{
		files: ["test/e2e/**/*.spec.js"],
		rules: {
			"no-restricted-syntax": [
				"error",
				...baseRestrictedSyntax,
				{
					selector:
						"CallExpression[callee.property.name=/^(locator|getByRole|getByText|getByLabel|getByTestId|getByPlaceholder|getByAltText|getByTitle|frameLocator|waitForSelector|\\$|\\$\\$|\\$eval|\\$\\$eval)$/]",
					message: "Selectors belong in a page object (test/e2e/pages/), not in a spec.",
				},
				{
					selector:
						"CallExpression[callee.object.name='page'][callee.property.name=/^(click|dblclick|fill|type|press|check|uncheck|hover|tap|focus|selectOption|textContent|innerText|inputValue|getAttribute|is[A-Z]\\w*)$/]",
					message:
						"A page-level call with a selector belongs in a page object (test/e2e/pages/), not in a spec.",
				},
			],
		},
	},
]);
