import type { Linter } from "eslint";
import stylistic from '@stylistic/eslint-plugin';

import { baseConfig } from "./base.js";

/**
 * A shared TS library configuration for the packages.
 */
export const libraryConfig: Linter.Config[] = [
	...baseConfig,
	{
		plugins: {
			'@stylistic': stylistic
		},
		rules: {
			"@typescript-eslint/no-use-before-define": "off",

			// Required by verbatimModuleSyntax; --fix rewrites to `import { type X }`
			"@typescript-eslint/consistent-type-imports": [ "error", {
				"fixStyle": "separate-type-imports"
			} ],

			// `import { type X } from "m"` is NOT erased under verbatimModuleSyntax
			"@typescript-eslint/no-import-type-side-effects": "error",

			"@typescript-eslint/no-unused-vars": [ "warn", { 
				"argsIgnorePattern": "^_",
				"varsIgnorePattern": "^_" 
			} ],
			"@typescript-eslint/no-var-requires": [ "off" ],
			"@typescript-eslint/no-non-null-assertion": [ "off" ],

			"@stylistic/type-annotation-spacing": [ "error", { "after": true } ],
			"@stylistic/space-in-parens": [ "error", "always" ],
			"@stylistic/semi": [ "error" ],
			"@stylistic/space-infix-ops": [ "warn" ],
			"@stylistic/object-curly-spacing": [ "error", "always" ],
			"@stylistic/array-bracket-spacing": [ "error", "always" ],
			"@stylistic/computed-property-spacing": [ "error", "always" ],
			"@stylistic/key-spacing": [ "error", { "afterColon": true } ],
			"@stylistic/comma-spacing": [ "warn" ],
			"@stylistic/max-len": [ "warn", {
				"code": 150,
				"tabWidth": 4,
				"ignoreUrls": true,
				"ignoreComments": true,
				"ignoreStrings": true,
				"ignoreTemplateLiterals": true,
				"ignorePattern": "^import|^export"
			} ],
			//"@stylistic/brace-style": [ "error", "allman", { "allowSingleLine": true } ],
			
			"eqeqeq": [ "warn", "smart" ]
		},
	},
	{
		files: [ "**/tests/**/*.ts" ],
		rules: {
			// Mocks and partial test doubles often need casts
			"@typescript-eslint/no-explicit-any": "off",
		},
	}
];