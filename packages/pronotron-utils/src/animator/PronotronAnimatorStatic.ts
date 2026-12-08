import type { PronotronClock } from "../clock/PronotronClock";
import { NativeControlTable } from "../native-control-table/NativeControlTable";
import { IDPool } from "../utils/IDPool";

/**
 * @deprecated Archived. Superseded by the lazy-removal PronotronAnimator. Do not use or restore.
 *
 * ## Why this version was retired
 *
 * `tick()` computed `offset = i * stride` once per slot and kept using it after running user
 * callbacks (`onBegin`, `onRender`, `onEnd`). Callbacks may call `add()` / `remove()`, which
 * swap-remove slots in `NativeControlTable` (and can reallocate its typed array). After any callback,
 * `offset` could point at a different animation than the one `animationReference` described.
 *
 * Failure modes found in real use:
 *
 * - `TypeError: animationReference.onRender is not a function`: a non-renderable animation's
 *   `onBegin` replaced a renderable one. The swap-remove moved slots, so the RENDERABLE flag was
 *   read from the new renderable slot while the cached reference was still the non-renderable one.
 * - `onEnd(false)` re-adding its own ID (repeat / chain): the animation was still registered during
 *   `onEnd`, so `add()` force-removed it (a second `onEnd(true)`), and `tick()` then removed
 *   by a stale internal ID and crashed on `undefined.id`.
 * - A callback's `add()` expanding the table left `tick()` iterating the old, detached typed array.
 * - `remove()` ran `onEnd` before unregistering, with the same re-add hazard as above.
 *
 * ## How the new version solves it
 *
 * - Removal is lazy. `_unregister()` makes an animation unreachable immediately (clears its
 *   reference and client-ID entry), but while `tick()` runs the slot stays in the table and is
 *   physically swap-removed in `_flushRemovals()` after the loop. Slot offsets therefore cannot
 *   shift mid-loop.
 * - The control table is keyed by internal ID (unique until released), not client ID. A dead slot
 *   waiting for removal cannot collide with a new animation re-using the same client ID, and
 *   internal IDs are only recycled at flush.
 * - `tick()` captures `slotCount` before looping, so animations added during a tick start on the
 *   next tick, and re-reads `this._controlTable.table` each iteration to survive reallocation.
 * - After each callback, liveness is re-checked via `_animationReferences[id] !== reference`.
 * - Animations are unregistered BEFORE `onEnd` runs (natural end and `remove()`), so `onEnd` can
 *   safely `add()` the same ID.
 * - A `try/finally` resets `_isTicking` and flushes removals even if a user callback throws.
 *
 * ## Tradeoffs of the new version
 *
 * - A removed animation occupies a dead slot until the end of its tick, and the loop pays one extra
 *   reference check per slot plus a table re-read per iteration. Negligible next to the callbacks.
 * - Behavior changes: animations added from inside a callback begin on the next tick (not the same
 *   one), `has(id)` is false inside that animation's own `onEnd`, and `onEnd` runs after
 *   unregistration rather than before.
 * - Not solved: a forced `onEnd(true)` that calls `add()` with the same ID can overwrite the
 *   outer `add()`'s map entry and orphan the inner animation (a `has()` re-check in `add()` would fix it).
 *
 * ## Alternative considered and rejected
 *
 * A two-phase tick (scan the table into a preallocated snapshot queue, then dispatch callbacks from
 * the snapshot). It is equally correct but adds roughly 100 lines, typed-array bookkeeping, and a
 * status-revert path for throwing callbacks, which conflicts with the bundle-size-first goal.
 */

/**
 * Calculating AnimationData stride with code, causes to make it constant. 
 * The size of AnimationData is fixed.
 */
const ANIMATION_DATA_STRIDE = 7;

/**
 * Enumerates indices of animation data fields stored in NativeControlTable.
 * Each value corresponds to a column offset for a single animation entry.
 */
enum AnimationData
{
	ID,
	DURATION,
	STARTTIME,
	ENDTIME,
	RENDERABLE,
	/**
	 * Indicates which clock domain the animation follows.
	 * {@link AnimationTimeStyle}
	 */
	TIMESTYLE,
	/**
	 * Indicates the current runtime state of the animation.
	 * {@link AnimationStatus}
	 */
	STATUS
};

enum AnimationStatus
{
	/** Animation is scheduled but has not yet started (due to delay). */
	PENDING,
	/** Animation is actively rendering and receiving onRender() updates. */
	RENDERING,
	/** Animation is temporarily paused and will resume later. @NotImplemented */
	PAUSED
};

enum AnimationTimeStyle
{
	/** Time progression pauses when the screen or tab is unfocused. */
	PAUSABLE,
	/** Time progression continues regardless of focus state. */
	CONTINIOUS
};

/**
 * Client-facing string identifier for an animation.
 * Provided externally when creating an animation.
 */
type AnimationClientID = string;
/**
 * Internal numeric identifier for an animation.
 * Assigned internally by the animation controller.
 */
type AnimationInternalID = number;

/**
 * Describes an animation that can be scheduled and driven by the animator.
 *
 * The animator calls `onRender` each frame while the animation is active and
 * manages start, optional delay, and termination. Implementations should use
 * the provided timing arguments to compute progress and apply interpolated
 * values.
 */
type RenderableAnimation = {
	/**
	 * Animation duration in seconds.
	 */
	duration: number;
	/**
	 * Called each frame if defined.
	 * Provides timing information relative to the animation start and duration.
	 */
	onRender: ( currentTime: number, startTime: number, duration: number ) => void;
	/**
	 * Called when the animation finishes.
	 * @param forced Indicates whether the animation was forcibly terminated (via removeAnimation()).
	 */
	onEnd?: ( forced: boolean ) => void;
	/**
	 * Optional callback invoked once when the animation begins. 
	 * Useful for any one-time setup required at animation start.
	 */ 
	onBegin?: () => void
};

/**
 * Represents a non-renderable animation: a timing/lifecycle-only animation that does not perform
 * per-frame rendering. Use this type for animations that need start callbacks or scheduling but
 * must not expose a render callback.
 */
type NonRenderableAnimation = {
	/**
	 * Called when the animation begins.
	 */ 
	onBegin: () => void
	/**
	 * Called when the animation finishes.
	 * @param forced Indicates whether the animation was forcibly terminated (via removeAnimation()).
	 */
	onEnd?: ( forced: boolean ) => void;
	// Explicitly disallowed for this type.
    onRender?: never;
	// Explicitly disallowed for this type.
	duration?: never;
};

type AnimationType = RenderableAnimation | NonRenderableAnimation;

/**
 * Describes the configuration of an animation instance.
 */
export type AnimationOption = AnimationType & {
	/**
	 * Unique client-provided identifier.
	 * Adding an animation with the same ID forcibly finishes the previous one.
	 */
	id: AnimationClientID;
	/**
	 * Whether the animation should pause when screen is unfocused.
	 * true → pauses when unfocused
	 * false → continues ticking
	 */
	autoPause: boolean;
	/**
	 * Optional delay before the animation begins, in seconds. 
	 * If omitted or `0`, the animation begins immediately when scheduled.
	 */
	delay?: number;
};

/**
 * PronotronAnimator - Controls scheduling, updating, and lifecycle management of animations.
 * 
 * @example
 * ```ts
 * const clock = new PronotronClock();
 * const animator = new PronotronAnimator( clock, 50 );
 * animator.add({
 * 	id: `unique_animation_id`,
 * 	duration: 3.0, // in seconds
 * 	delay: 0.5, // in seconds
 * 	autoPause: true, // Animation pauses when screen is unfocused
 * 	onBegin: ( currentTime, startTime, duration ) => {
 * 		console.log( "Animation begin" );
 * 	},
 * 	onRender: ( currentTime, startTime, duration ) => {
 * 		const timeline = ( currentTime - startTime ) / duration;
 * 		console.log( Math.min( timeline, 1.0 ) );
 * 	},
 * 	onEnd: ( forced ) => {
 * 		if ( ! forced ){
 * 			console.log( "Animation finished naturally" );
 * 		} 
 * 	}
 * });
 * ```
 */
export class PronotronAnimator
{
	/**
	 * Maps external animation client IDs to internal numeric IDs.
	 * @internal
	 */
	private _animationClientIDtoInternalID = new Map<AnimationClientID, AnimationInternalID>();

	/**
	 * Stores references to animation option objects for callback access.
	 * @internal
	 */
	private _animationReferences: ( AnimationOption | undefined )[] = [];

	/**
	 * Shared time source.
	 * @internal
	 */
	private _clock: PronotronClock;

	/**
	 * Pool for recycling internal animation IDs.
	 * @internal
	 */
	private _animationInternalIDsPool: IDPool;

	/**
	 * Native control table used to store compact per-animation data.
	 * @internal
	 */
	private _controlTable: NativeControlTable<AnimationData>;

	/**
	 * @param clock The global clock used for animation timing.
	 * @param nodeCountHint Max expected animation object at the same time, will be auto expand if needed
	 */
	constructor( clock: PronotronClock, nodeCountHint = 20 )
	{
		this._clock = clock;
		this._animationInternalIDsPool = new IDPool( nodeCountHint );
		this._controlTable = new NativeControlTable( ANIMATION_DATA_STRIDE, Float32Array, nodeCountHint );
	}

	/**
	 * Adds an animation to the controller.
	 * If another animation with the same ID exists, it is removed first.
	 *
	 * @param animationOption Animation configuration.
	 * @returns The registered animation option reference.
	 */
	add( animationOption: AnimationOption ): void
	{
		if ( this.has( animationOption.id ) ){
			this.remove( animationOption.id, true );
		}

		const { elapsedTime, elapsedPausedTime } = this._clock.getTime();

		const animationInternalID = this._animationInternalIDsPool.get();
		const now = animationOption.autoPause ? elapsedPausedTime : elapsedTime;
		const duration = animationOption.duration || 0;
		const delay = animationOption.delay || 0;
		const startTime = now + delay;
		const endTime = startTime + duration;

		this._controlTable.add( animationOption.id, {
			[ AnimationData.ID ]: animationInternalID,
			[ AnimationData.DURATION ]: duration,
			[ AnimationData.STARTTIME ]: startTime,
			[ AnimationData.ENDTIME ]: endTime,
			[ AnimationData.RENDERABLE ]: animationOption.onRender ? 1 : 0,
			[ AnimationData.TIMESTYLE ]: animationOption.autoPause ? AnimationTimeStyle.PAUSABLE : AnimationTimeStyle.CONTINIOUS,
			[ AnimationData.STATUS ]: AnimationStatus.PENDING,
		} );

		this._animationClientIDtoInternalID.set( animationOption.id, animationInternalID );
		this._animationReferences[ animationInternalID ] = animationOption;
	}

	/**
	 * Checks if an animation with the given client ID is currently scheduled or running.
	 * Lets orchestration layers (chains, groups) query state without reaching into internals.
	 */
	has( animationID: AnimationClientID ): boolean
	{
		return this._controlTable.isExist( animationID );
	}

	/**
	 * Removes an animation by its external ID.
	 *
	 * @param animationID The ID used when adding the animation.
	 * @param forced If true, calls onEnd(forced = true) before removal.
	 */
	remove( animationID: AnimationClientID, forced = false ): void
	{
		const animationInternalID = this._animationClientIDtoInternalID.get( animationID );

		if ( animationInternalID !== undefined ){

			// The reference was just looked up through the client-ID map, so it can't be undefined.
			const animationReference = this._animationReferences[ animationInternalID ]!;

			// Unregister BEFORE running user code: 
			// onEnd may legally add() the same ID again (repeat / chain).
			this._removeAnimationByInternalID( animationInternalID );

			animationReference.onEnd?.( forced );

		} else {

			console.warn( `PronotronAnimator: ID: '${ animationID }' does not exist.` );

		}
	}

	/**
	 * Updates all active animations.
	 * Should be called once per frame.
	 */
	tick(): void
	{
		const { table, stride } = this._controlTable;
		const { elapsedTime, elapsedPausedTime } = this._clock.getTime();
		
		for ( let i = 0; i < this._controlTable.usedSlots; i++ ){
		
			const offset = i * stride;
			
			const time = ( table[ offset + AnimationData.TIMESTYLE ] === AnimationTimeStyle.CONTINIOUS ) ? elapsedTime : elapsedPausedTime;
			const startTime = table[ offset + AnimationData.STARTTIME ];

			// Skip animations that haven't started yet (due to delay).
			if ( time < startTime ) continue;

			const internalID = table[ offset + AnimationData.ID ];
			const duration = table[ offset + AnimationData.DURATION ];
			const animationReference = this._animationReferences[ internalID ]!;

			// Change status for the beginning
			if ( table[ offset + AnimationData.STATUS ] === AnimationStatus.PENDING ){
				table[ offset + AnimationData.STATUS ] = AnimationStatus.RENDERING;
				animationReference.onBegin?.();
			}

			/**
			 * - Animation has onRender() function.
			 * - If screen is unfocused, animation needs to be rendered last one time before removed.
			 * 	So run before endtime control below.
			 */
			if ( table[ offset + AnimationData.RENDERABLE ] ){
				// @ts-expect-error - onRender is defined if the animation is RENDERABLE
				animationReference.onRender( time, startTime, duration );
			}

			/**
			 * Check if the animation is finished.
			 */
			if ( time > table[ offset + AnimationData.ENDTIME ] ){
				
				animationReference.onEnd?.( false );
				this._removeAnimationByInternalID( internalID );

				// Re-examine this slot 
				// It now holds the swapped-in element (swap-remove pattern in NativeControlTable)
				i--;

			}
		}
	}

	/**
	 * Shifts a single animation's start/end window backwards by `seconds`, simulating
	 * that much elapsed time for the given animation.
	 *
	 * Pending animations whose shifted start has already passed will fire onBegin on
	 * the next tick(); ones whose shifted end has passed will fire onRender (with a
	 * fully-advanced timeline, since (currentTime - startTime)/duration grows correctly
	 * when startTime moves into the past) followed by onEnd and removal — all within
	 * that one tick(), no extra bookkeeping.
	 *
	 * No-op if the animation already finished/was removed.
	 */
	fastForward( animationID: AnimationClientID, seconds: number ): void
	{
		if ( ! this.has( animationID ) ){
			return;
		}

		const startTime = this._controlTable.getData( animationID, AnimationData.STARTTIME );
		const endTime = this._controlTable.getData( animationID, AnimationData.ENDTIME );

		this._controlTable.modifyByID( animationID, {
			[ AnimationData.STARTTIME ]: startTime - seconds,
			[ AnimationData.ENDTIME ]: endTime - seconds,
		} );
	}

	/**
	 * Removes an animation by its internal numeric ID.
	 * Used internally during ticking and forced removal.
	 *
	 * @param animationInternalID The allocated numeric ID for the animation.
	 * @internal
	 */
	private _removeAnimationByInternalID( animationInternalID: AnimationInternalID ): void
	{
		const animationID = this._animationReferences[ animationInternalID ]!.id;

		this._controlTable.remove( animationID );
		this._animationClientIDtoInternalID.delete( animationID );
		this._animationInternalIDsPool.release( animationInternalID );
		this._animationReferences[ animationInternalID ] = undefined;
	}
}
