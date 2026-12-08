import type { Config } from 'jest';

export const baseConfig = {
	testMatch: [ "**/tests/**/*.test.ts" ],
	testEnvironment: "node",
	collectCoverageFrom: [ "src/**/*.ts", "!src/**/*.d.ts", "!src/index.ts" ],
	coverageReporters: [ 'text', 'cobertura' ],
} as const satisfies Config;