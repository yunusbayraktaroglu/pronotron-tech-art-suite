// Factory functions
export { createBasePointer } from "./factories/createBasePointer";
export { createHoldablePointer } from "./factories/createHoldablePointer";

export type { BaseSettings, PointerBaseDependencies, TapEventDetail } from "./core/interaction/PointerBase";

export type {
	HoldableSettings,
	PointerHoldableDependencies,
	HoldEventDetail,
	ReleaseEventDetail,
} from "./core/interaction/PointerHoldable";