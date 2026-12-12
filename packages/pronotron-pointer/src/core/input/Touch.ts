import type { PointerInput } from "../model/PointerController";
import type { PointerBase } from "../interaction/PointerBase";
import type { PointerHoldable } from "../interaction/PointerHoldable";

/**
 * TouchController
 *
 * Handles touch-based pointer.
 */
export class TouchController implements PointerInput
{
	/**
	 * The pointer model that receives the translated events.
	 * @internal
	 */
	private readonly _model: PointerBase | PointerHoldable;

	/**
	 * @param model The pointer model to be driven by touch events.
	 */
	constructor( model: PointerBase | PointerHoldable )
	{
		this._model = model;
	}

	/**
	 * Starts listening for touch events.
	 * Must be called before interaction can be tracked.
	 * 
	 * @internal
	 */
	_startEvents()
	{
		this._model._addEventListeners(
			[ "touchstart", this._onPointerStart ],
		);
	}

	/**
	 * Stops and removes all registered touch event listeners.
	 * Should be called during cleanup or disposal.
	 * 
	 * @internal
	 */
	_stopEvents()
	{
		this._model._removeEventListeners(
			[ "touchstart", this._onPointerStart ],
			[ "touchmove", this._onPointerMove ],
			[ "touchend", this._onPointerEnd ],
		);
	}

	/**
	 * Extracts pointer coordinates from a {@link TouchEvent}.
	 *
	 * @param event - Native touch event
	 * @returns The pointer’s x and y position in client coordinates, based on the first active touch
	 *
	 * @internal
	 */
	protected _getPointerPosition( event: TouchEvent ): { x: number; y: number }
	{
		return { 
			x: event.touches[ 0 ].clientX, 
			y: event.touches[ 0 ].clientY 
		};
	}

	/**
	 * Handles `touchstart`:
	 * - Registers `touchmove` and `touchend` listeners.
	 * - Extracts and records the initial touch position.
	 * - Manually sets `_pointerStart` since touch does not automatically trigger pointerdown.
	 * - Delegates to the base model’s `_onPointerStart`.
	 *
	 * @internal
	 */
	_onPointerStart = ( event: TouchEvent ): void =>
	{
		this._model._addEventListeners(
			[ "touchmove", this._onPointerMove ],
			[ "touchend", this._onPointerEnd ],
		);

		const { x, y } = this._getPointerPosition( event );

		this._model._pointerStart.set( x, y );
		this._model._onPointerStart( event );
	};

	/**
	 * Handles `touchend`:
	 * - Removes temporary listeners (`touchmove`, `touchend`).
	 * - Delegates to the base model’s `_onPointerEnd`.
	 *
	 * @internal
	 */
	_onPointerEnd = ( event: TouchEvent ): void =>
	{
		this._model._removeEventListeners(
			[ "touchmove", this._onPointerMove ],
			[ "touchend", this._onPointerEnd ],
		);

		this._model._onPointerEnd( event );
	};

	/**
	 * Handles `touchmove`:
	 * - Updates the pointer position with the latest touch coordinates.
	 * - Delegates to the base model’s `_onPointerMove`.
	 *
	 * @internal
	 */
	_onPointerMove = ( event: TouchEvent ): void =>
	{
		const { x, y } = this._getPointerPosition( event );

		this._model._updatePointer( x, y );
		this._model._onPointerMove( event );
	};
}