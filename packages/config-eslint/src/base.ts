import type { Linter } from "eslint";

import eslint from "@eslint/js";
import turboPlugin from "eslint-plugin-turbo";
import tseslint from "typescript-eslint";

/**
 * A shared ESLint configuration for the repository.
 */
export const baseConfig: Linter.Config[] = [
	eslint.configs.recommended,
	...tseslint.configs.recommended,
	{
		plugins: {
			turbo: turboPlugin,
		},
		rules: {
			"turbo/no-undeclared-env-vars": "warn",
		},
	},
	{
		ignores: [ "dist/**", "coverage/**" ],
	},
];