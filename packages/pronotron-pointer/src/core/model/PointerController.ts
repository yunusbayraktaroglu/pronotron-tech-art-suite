import { isTouchDevice } from "@pronotron/utils";

import { 
	type BaseSettings,
	type PossibleTarget, 
	type PointerBase,
	PointerState,
} from "../interaction/PointerBase";
import type { 
	HoldableSettings,
	PointerHoldable
} from "../interaction/PointerHoldable";

import { MouseController } from "../input/Mouse";
import { TouchController } from "../input/Touch";

/**
 * Kind of input the controller listens to.
 */
export type InputType = "touch" | "mouse";

/**
 * Client-only options, passed when listening starts.
 */
export type StartOptions = {
	/**
	 * DOM node or global object that pointer listeners attach to.
	 */
	target: PossibleTarget;
	/**
	 * Initial position of the pointer, specified as `{ x, y }`.
	 * If omitted, the last known position is kept (top-left corner on first start).
	 */
	startPosition?: {
		x: number;
		y: number;
	};
};

/**
 * Contract of an input adapter, which translates native events into model calls.
 */
export interface PointerInput
{
	/**
	 * Attaches the event listeners to the model's target.
	 * @internal
	 */
	_startEvents(): void;
	/**
	 * Removes all event listeners from the model's target.
	 * @internal
	 */
	_stopEvents(): void;
}

/**
 * PointerController
 *
 * Public handle of a pointer. Owns the start/stop lifecycle of the listeners
 * and exposes the current state of the underlying model.
 * Safe to create in environments without a DOM (e.g. SSR).
 * 
 * Pass a {@link PointerBase} for tap and movement tracking,
 * or a {@link PointerHoldable} to also recognise hold gestures.
 *
 * @example
 * const clock = new PronotronClock();
 * const animator = new PronotronAnimator( clock );
 * const pointer = new PointerController( new PointerHoldable({
 * 	tapThreshold: 0.25,
 * 	idleThreshold: 0.5,
 * 	holdThreshold: 0.75,
 * 	movingDeltaLimit: 10,
 * 	clock: clock,
 * 	animator: animator,
 * 	isInteractable: ( node: HTMLElement ) => !! node.closest( "a, button, .holdable" ),
 * 	isHoldable: ( node: HTMLElement ) => !! node.dataset.holded
 * }) );
 *
 * // Start pointer, on the client
 * pointer.startEvents( { target: window.document.body } );
 * // Stop pointer
 * pointer.stopEvents();
 */
export class PointerController
{
	/**
	 * The underlying pointer model instance used by this controller.
	 * @internal
	 */
	protected readonly _model: PointerBase | PointerHoldable;

	/**
	 * Forced input type. If undefined, it is detected on each start.
	 * @internal
	 */
	private _inputType?: InputType;

	/**
	 * Active input adapter, exists only while listening.
	 * @internal
	 */
	private _input: PointerInput | null = null;

	/**
	 * @param model The pointer model to be controlled.
	 * @param inputType Forces "touch" or "mouse" input instead of detecting it.
	 */
	constructor( model: PointerBase | PointerHoldable, inputType?: InputType )
	{
		this._model = model;
		this._inputType = inputType;
	}

	/**
	 * Starts listening for pointer events on the given target.
	 * Must be called on the client. To change the target, call {@link stopEvents} first.
	 *
	 * @param options {@link StartOptions}
	 * @returns false if already started or the target is missing, true on success.
	 *
	 * @example
	 * pointer.startEvents({ target: document.body });
	 */
	startEvents( { target, startPosition }: StartOptions ): boolean
	{
		if ( this._input ){
			console.warn( 'PronotronPointer: Already started.' );
			return false;
		}

		if ( ! target ){
			console.warn( 'PronotronPointer: A target is required.' );
			return false;
		}

		const isTouch = this._inputType ? ( this._inputType === "touch" ) : isTouchDevice();

		this._model._attach( target, startPosition );

		this._input = isTouch ? new TouchController( this._model ) : new MouseController( this._model );
		this._input._startEvents();

		return true;
	}

	/**
	 * Stops listening, cancels pending timers and resets the pointer state.
	 * No-op if not started.
	 *
	 * @note
	 * Does not dispatch "holdend" for an active hold.
	 */
	stopEvents(): void
	{
		if ( ! this._input ) return;

		this._input._stopEvents();
		this._input = null;
		
		this._model._reset();
	}

	/**
	 * The target that listeners are attached to,
	 * and custom events ("tap", "hold", "holdend") are dispatched on.
	 *
	 * @returns The events target, or null if not started.
	 */
	getEventsTarget(): PossibleTarget | null
	{
		return this._input ? this._model._target : null;
	}

	/**
	 * The last node the pointer interacted with. Updated on pointer start, move and end.
	 *
	 * @returns The node, or null before the first interaction and after {@link stopEvents}.
	 */
	getPointerTarget(): HTMLElement | null
	{
		return this._model.pointerTarget;
	}

	/**
	 * The last interactable node the pointer was pressed on or moved over.
	 *
	 * @returns The node, or null if there is none since the last start.
	 */
	getInteractedTarget(): HTMLElement | null
	{
		return this._model.interactedTarget;
	}

	/**
	 * Updates settings of the pointer controller
	 * @param settings 
	 */
	updateSettings( settings: BaseSettings | HoldableSettings ): void
	{
		//@ts-expect-error - Property 'holdThreshold' is missing in type 'BaseSettings'
		this._model._updateSettings( settings );
	}

	/**
	 * Returns the current pointer state as a human-readable string,
	 * e.g. "IDLE", "MOVING".
	 *
	 * @returns Current state name from {@link PointerState}.
	 */
	getState(): string
	{
		// @tip - Causes ENUM to be a constant in the build code
		return PointerState[ this._model._currentState ];
	}

	/**
	 * Indicates whether the element currently under the pointer, satisfies the user-supplied {@link _isInteractable} check.
	 *
	 * @returns True if the active event target is interactable.
	 */
	canInteract(): boolean
	{
		return this._model._canInteract;
	}

	/**
	 * Latest pointer coordinates in screen pixels.
	 *
	 * @returns Object with `{ x, y }` screen coordinates.
	 */
	getPosition(): { x: number; y: number; }
	{
		/**
		 * PointerEnd is always equal to PointerStart. But PointerStart might be different than PointerEnd.
		 * Return PointerStart.
		 */
		return this._model._pointerStart;
	}

	/**
	 * Pixel delta of the pointer since the previous update.
	 *
	 * @returns Object with `{ x, y }` movement in pixels.
	 */
	getDelta(): { x: number; y: number; }
	{
		return this._model._pointerDelta;
	}

	/**
	 * Accumulated the total delta registered from pointer events. 
	 * This serves as the target position for the
	 * easing/inertia/glide mechanism.
	 * 
	 * @returns Object with `{ x, y }` delta in pixels.
	 */
	getDeltaAdditive(): { x: number; y: number; }
	{
		return this._model._pointerDeltaAdditive;
	}
}