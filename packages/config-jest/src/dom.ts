import type { Config } from 'jest';

import { baseConfig } from './base';

export const domConfig = { 
	...baseConfig, 
	testEnvironment: "jsdom"
} as const satisfies Config;