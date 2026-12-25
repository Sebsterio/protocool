import js from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y-x";
import prettierRecommended from "eslint-plugin-prettier/recommended";
import reactHooks from "eslint-plugin-react-hooks";
import reactX from "eslint-plugin-react-x";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import { readdirSync } from "node:fs";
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

/** `no-restricted-imports` sees neither `import()` nor `import("...")` types, so the layers (ADR 0034) would have a way around. */
const layersOnlyByImport = [
	{
		selector: "ImportExpression",
		message:
			"Only containers/pages.ts loads code later: import() isn't covered by the layer rule (ADR 0034).",
	},
	{
		selector: "TSImportType",
		message: "Write `import type`: an import() type isn't covered by the layer rule (ADR 0034).",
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

// ADR 0034, section 1: what each folder of client/src may import besides itself. Packages (except Dexie) and stylesheets
// aren't covered.
const clientLayers = {
	utils: [],
	assets: [],
	api: ["utils"],
	data: ["utils"],
	sync: ["api", "data", "utils"],
	contexts: ["api", "data", "sync", "utils"],
	components: ["utils", "assets"],
	containers: ["api", "assets", "components", "contexts", "data", "routes/paths", "sync", "utils"],
	routes: ["containers", "components", "assets", "utils"],
};

// Every folder on disk, so that a folder the table doesn't list is refused as well
const clientFolders = readdirSync(new URL("./client/src/", import.meta.url), {
	withFileTypes: true,
})
	.filter((entry) => entry.isDirectory())
	.map((entry) => entry.name)
	.join("|");
const extension = "(?:\\.[jt]sx?)?";

const onlyDataImportsDexie = {
	regex: "^dexie(?:[-/]|$)",
	message: "Only data/ imports Dexie: call its read hooks and write functions instead (ADR 0034).",
};
const onlyDataUsesTheTables = {
	regex: `(?:^|/)data/(?:.*/)?(?:db|write)${extension}$`,
	message:
		"Only data/ uses its db.ts and write.ts: call its read hooks and write functions instead (ADR 0034).",
};
const onlySyncEmptiesTheTables = {
	regex: `(?:^|/)empty-tables${extension}$`,
	message:
		"Only sync/ empties the tables: call clearLocalData or leaveGuestMode from sync/sync-service, which pause sync first (ADR 0034).",
};
const onlySyncUsesItsStore = {
	regex: `(?:^|/)sync-store${extension}$`,
	message:
		"Only sync/ uses data/sync-store: a second setAfterWrite would stop the sync after a write (ADR 0034).",
};
const clientOnlyRules = [
	onlyDataImportsDexie,
	onlyDataUsesTheTables,
	onlySyncEmptiesTheTables,
	onlySyncUsesItsStore,
];

/**
 * The import rule of the files in one folder. It matches the path as written: `@/<folder>`, or a relative path that
 * climbs (`../`) and then enters a folder of client/src.
 */
function importsOf(folder, mayImport, onlyRules = clientOnlyRules) {
	const allowed = [folder, ...mayImport].join("|");
	const layer = {
		regex:
			"^(?!.*\\.s?css$)" +
			`(?:@/|(?:.*/)?\\.\\./(?:src/)?(?=(?:${clientFolders})(?:/|$)))` +
			`(?!(?:${allowed})${extension}(?:/|$))`,
		message: `${folder}/ may import only from itself${mayImport.length > 0 ? ` and ${mayImport.join(", ")}` : ""} (ADR 0034).`,
	};
	return { "no-restricted-imports": ["error", { patterns: [layer, ...onlyRules] }] };
}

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
			// Casts hide a wrong type. Use a real type, a guard, a generic or a Zod parse; `as const` stays. A cast that a library or
			// browser API forces carries an inline eslint-disable with its reason: those disables are the allowlist.
			"@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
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
		ignores: ["client/src/**", "client/public/**"],
		languageOptions: { globals: globals.node },
	},

	{
		files: ["client/src/**", "client/public/**"],
		languageOptions: { globals: globals.browser },
	},

	{
		files: ["client/src/**", "client/test/**"],
		rules: { "no-restricted-globals": ["error", ...confusingBrowserGlobals] },
	},

	// The client's layers (ADR 0034). A later block replaces the rule's options, so every block lists all its patterns.
	// The first one is for files outside the table's folders, the second for index.tsx, which may import from every folder.
	{
		files: ["client/src/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						{
							regex: `^(?!.*\\.s?css$)(?:@/|(?:.*/)?\\.\\.?/(?:src/)?(?:${clientFolders})(?:/|$))`,
							message:
								"This folder has no layer yet: add it to ADR 0034's table and to clientLayers in eslint.config.js.",
						},
						...clientOnlyRules,
					],
				},
			],
		},
	},
	{
		files: ["client/src/index.tsx"],
		rules: { "no-restricted-imports": ["error", { patterns: clientOnlyRules }] },
	},
	{
		files: ["client/src/**"],
		ignores: ["client/src/containers/pages.ts"],
		rules: { "no-restricted-syntax": ["error", ...baseRestrictedSyntax, ...layersOnlyByImport] },
	},
	...Object.entries(clientLayers).map(([folder, mayImport]) => ({
		files: [`client/src/${folder}/**`],
		rules: importsOf(folder, mayImport),
	})),
	{
		files: ["client/src/data/**"],
		rules: importsOf("data", clientLayers.data, [onlySyncEmptiesTheTables, onlySyncUsesItsStore]),
	},
	{
		files: ["client/src/sync/**"],
		rules: importsOf("sync", clientLayers.sync, [onlyDataImportsDexie, onlyDataUsesTheTables]),
	},
	{
		files: ["client/src/containers/app/**"],
		rules: importsOf("containers", [...clientLayers.containers, "routes"]),
	},
	{
		files: ["client/src/routes/paths.ts"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						{ regex: "^(?:@/|\\.)", message: "routes/paths imports nothing (ADR 0034)." },
						onlyDataImportsDexie,
					],
				},
			],
		},
	},

	// CRA's jsx-a11y rules, plus a missing-key rule (#136), not the plugins' recommended sets. Changes to the UI or
	// keyboard behaviour that they may call for belong to M4b (#220, #221).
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
		files: ["test/e2e/**/*.{spec,screens}.js"],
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
