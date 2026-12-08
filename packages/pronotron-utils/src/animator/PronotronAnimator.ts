import type { PronotronClock } from "../clock/PronotronClock";
import { NativeControlTable } from "../native-control-table/NativeControlTable";
import { IDPool } from "../utils/IDPool";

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
 * Callbacks (onBegin / onRender / onEnd) may freely call add(), remove() and fastForward()
 * on any animation, including themselves. Animations added from inside a callback start on the next tick().
 * Removals requested during tick() are applied lazily, right after the tick loop.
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
	 * True while tick() is running user callbacks.
	 * While true, removals are lazy: the slot stays in the table (so offsets stay valid) until the loop ends.
	 * @internal
	 */
	private _isTicking = false;

	/**
	 * Internal IDs unregistered during tick(), physically removed from the table after the loop.
	 * @internal
	 */
	private _pendingRemovals: AnimationInternalID[] = [];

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

		this._controlTable.add( animationInternalID, {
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
	 * Removes an animation by its external ID.
	 *
	 * @param animationID The ID used when adding the animation.
	 * @param forced If true, calls onEnd(forced = true) after removal.
	 */
	remove( animationID: AnimationClientID, forced = false ): void
	{
		const animationInternalID = this._animationClientIDtoInternalID.get( animationID );

		if ( animationInternalID !== undefined ){

			// The reference was just looked up through the client-ID map, so it can't be undefined.
			const animationReference = this._animationReferences[ animationInternalID ]!;

			// Unregister BEFORE running user code: onEnd may legally add() the same ID again (repeat / chain).
			this._unregister( animationInternalID );
			animationReference.onEnd?.( forced );

		} else {

			console.warn( `PronotronAnimator: ID: '${ animationID }' does not exist.` );

		}
	}

	/**
	 * Updates all active animations.
	 * Should be called once per frame.
	 * 
	 * Callbacks may add() / remove() freely: removals are lazy (applied after the loop, so slot offsets never shift
	 * mid-tick) and animations added during the tick sit beyond `slotCount`, so they start on the next tick.
	 */
	tick(): void
	{
		const { stride } = this._controlTable;
		const slotCount = this._controlTable.usedSlots;
		const { elapsedTime, elapsedPausedTime } = this._clock.getTime();

		this._isTicking = true;

		try {

			for ( let i = 0; i < slotCount; i++ ){

				// Re-read each iteration: add() inside a callback may have reallocated the table
				const table = this._controlTable.table;
				const offset = i * stride;

				const internalID = table[ offset + AnimationData.ID ];
				const animationReference = this._animationReferences[ internalID ];

				// Unregistered earlier in this tick, waiting for lazy removal
				if ( ! animationReference ) continue;

				const time = ( table[ offset + AnimationData.TIMESTYLE ] === AnimationTimeStyle.CONTINIOUS ) ? elapsedTime : elapsedPausedTime;
				const startTime = table[ offset + AnimationData.STARTTIME ];

				// Skip animations that haven't started yet (due to delay).
				if ( time < startTime ) continue;

				// Change status for the beginning
				if ( table[ offset + AnimationData.STATUS ] === AnimationStatus.PENDING ){

					table[ offset + AnimationData.STATUS ] = AnimationStatus.RENDERING;
					animationReference.onBegin?.();

					// onBegin may have removed this animation
					if ( this._animationReferences[ internalID ] !== animationReference ) continue;

				}

				/**
				 * - Animation has onRender() function.
				 * - If screen is unfocused, animation needs to be rendered last one time before removed.
				 * 	So run before endtime control below.
				 */
				if ( this._controlTable.table[ offset + AnimationData.RENDERABLE ] ){

					( animationReference as RenderableAnimation ).onRender( 
						time, 
						startTime, 
						this._controlTable.table[ offset + AnimationData.DURATION ] 
					);

					// onRender may have removed this animation
					if ( this._animationReferences[ internalID ] !== animationReference ) continue;

				}

				/**
				 * Check if the animation is finished.
				 */
				if ( time > this._controlTable.table[ offset + AnimationData.ENDTIME ] ){

					// Unregister BEFORE onEnd so it can safely add() the same ID again (repeat / chain)
					this._unregister( internalID );
					animationReference.onEnd?.( false );

				}
			}

		} finally {

			// Loop is over (or a callback threw): slot offsets no longer matter, apply lazy removals
			this._isTicking = false;
			this._flushRemovals();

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

		const internalID = this._animationClientIDtoInternalID.get( animationID )!;
		const startTime = this._controlTable.getData( internalID, AnimationData.STARTTIME );
		const endTime = this._controlTable.getData( internalID, AnimationData.ENDTIME );

		this._controlTable.modifyByID( internalID, {
			[ AnimationData.STARTTIME ]: startTime - seconds,
			[ AnimationData.ENDTIME ]: endTime - seconds,
		} );
	}

	/**
	 * Checks if an animation with the given client ID is currently scheduled or running.
	 * Lets orchestration layers (chains, groups) query state without reaching into internals.
	 */
	has( animationID: AnimationClientID ): boolean
	{
		return this._animationClientIDtoInternalID.has( animationID );
	}

	/**
	 * Makes an animation invisible to the public API and to tick(), immediately.
	 * Outside tick() the slot is removed right away; during tick() it is queued for {@link _flushRemovals}.
	 *
	 * The table is keyed by internal ID (unique until released), so a new animation with the same client ID
	 * can be added while the old slot is still waiting for removal.
	 *
	 * @param animationInternalID The allocated numeric ID for the animation.
	 * @internal
	 */
	private _unregister( animationInternalID: AnimationInternalID ): void
	{
		const { id } = this._animationReferences[ animationInternalID ]!;

		this._animationClientIDtoInternalID.delete( id );
		this._animationReferences[ animationInternalID ] = undefined;

		if ( this._isTicking ){
			this._pendingRemovals.push( animationInternalID );
		} else {
			this._removeSlot( animationInternalID );
		}
	}

	/**
	 * Physically removes slots queued during tick().
	 * @internal
	 */
	private _flushRemovals(): void
	{
		const pending = this._pendingRemovals;

		for ( let i = 0; i < pending.length; i++ ){
			this._removeSlot( pending[ i ] );
		}

		pending.length = 0;
	}

	/**
	 * Removes the table slot and recycles the internal ID. Never call while a tick loop is iterating.
	 * @internal
	 */
	private _removeSlot( animationInternalID: AnimationInternalID ): void
	{
		this._controlTable.remove( animationInternalID );
		this._animationInternalIDsPool.release( animationInternalID );
	}
}