import { PronotronAnimator } from "../src/animator/PronotronAnimator";
import { PronotronClock } from "../src/clock/PronotronClock";

describe( "tick() re-entrancy", () => {

	let animator: PronotronAnimator; 
	let clock: PronotronClock;

	let now: jest.Mock<number>;

	const advance = ( s: number ) => { 
		now.mockReturnValue( s * 1000 ); 
		clock.tick();
		animator.tick();
	};

	beforeEach( () => { 

		now = jest.fn();

		clock = new PronotronClock( now );
		animator = new PronotronAnimator( clock, 10 );

		now.mockReturnValue( 0 );

		clock.tick(); 
		animator.tick(); 

	} );

	it( 'non-renderable onBegin replaces a renderable animation (swap-remove)', () => {

		const oldEnd = jest.fn(); 
		const oldRender = jest.fn(); 
		const newBegin = jest.fn();
		const newRender = jest.fn();
		const newEnd = jest.fn();

		// Add a renderable animation that will occupy index 0
		animator.add( { 
			id: "RENDERABLE_ANIMATION", 
			duration: 5, 
			autoPause: false, 
			onBegin: jest.fn(), 
			onRender: oldRender, 
			onEnd: oldEnd
		} );

		// Add a non-renderable animation at index 1
		animator.add( { 
			id: "NON_RENDERABLE_ANIMATION", 
			delay: 1, 
			autoPause: false, 
			onEnd: jest.fn(),
			onBegin: () => {
				// Synchronously trigger animator mutation via add() -> remove() -> swap-remove
				animator.add( { 
					id: "RENDERABLE_ANIMATION", 
					duration: 2, 
					autoPause: false, 
					onBegin: newBegin, 
					onRender: newRender, 
					onEnd: newEnd 
				} );
			}
		} );

		expect( () => advance( 1 ) ).not.toThrow();
		
		expect( oldEnd ).toHaveBeenCalledTimes( 1 );
		expect( oldEnd ).toHaveBeenCalledWith( true );
		expect( newBegin ).not.toHaveBeenCalled(); // starts next tick
		expect( animator.has( "RENDERABLE_ANIMATION" ) ).toBe( true );

		advance( 1.5 );

		expect( newBegin ).toHaveBeenCalledTimes( 1 );
		expect( newRender ).toHaveBeenCalledTimes( 1 );
		expect( oldRender ).toHaveBeenCalledTimes( 1 ); // never rendered after being replaced

		advance( 3.6 );

		expect( newEnd ).toHaveBeenCalledWith( false );
		expect( animator.has( "RENDERABLE_ANIMATION" ) ).toBe( false );

	} );

	it( 'onEnd(false) may re-add the same ID (repeat) without double onEnd or crash', () => {

		const ends = jest.fn(); 
		
		let runs = 0;

		const make = () => ( { 
			id: "LOOP", 
			duration: 1, 
			autoPause: false, 
			onBegin: () => runs++, 
			onRender: jest.fn(),
			onEnd: ( forced: boolean ) => { 
				ends( forced ); 
				if ( ! forced && runs < 3 ){
					animator.add( make() );
				}
			}
		} );

		animator.add( make() );

		advance( 0.1 );
		advance( 1.2 );
		advance( 1.3 );
		advance( 2.5 );
		advance( 2.6 );
		advance( 3.7 );
		advance( 3.8 );

		expect( runs ).toBe( 3 );

		expect( ends.mock.calls.every( c => c[ 0 ] === false ) ).toBe( true );
		expect( ends ).toHaveBeenCalledTimes( 3 );
		
	} );

	it( 'an animation force-removed by an earlier callback in the same tick is skipped', () => {

		const render = jest.fn();
		const end = jest.fn();

		animator.add( { 
			id: "A", 
			autoPause: false, 
			delay: 0, 
			onBegin: () => animator.remove( "B", true ) 
		} );

		animator.add( { 
			id: "B", 
			duration: 5, 
			autoPause: false, 
			onBegin: jest.fn(), 
			onRender: render, 
			onEnd: end 
		} );

		advance( 0.5 );

		expect( end ).toHaveBeenCalledWith( true );
		expect( render ).not.toHaveBeenCalled();

	} );

	it( 'table expansion inside a callback does not leave tick() on a stale typed array', () => {

		const a = new PronotronAnimator( clock, 2 );

		const lateBegin = jest.fn(); 
		const lateRender = jest.fn();

		a.add( { 
			id: "spawner", 
			autoPause: false,
			onBegin: () => {

				a.add( { 
					id: "x1", 
					duration: 1, 
					autoPause: false, 
					onBegin: jest.fn(), 
					onRender: jest.fn() 
				} );

				// forces expansion
				a.add( {
					id: "x2", 
					duration: 1, 
					autoPause: false, 
					onBegin: lateBegin, 
					onRender: lateRender 
				} );

			}
		} );

		a.add( { 
			id: "other", 
			duration: 5, 
			autoPause: false, 
			onBegin: jest.fn(), 
			onRender: jest.fn()
		} );

		now.mockReturnValue( 500 ); 

		clock.tick(); 
		a.tick();

		now.mockReturnValue( 600 );

		clock.tick();
		a.tick();

		expect( lateBegin ).toHaveBeenCalledTimes( 1 );
		expect( lateRender ).toHaveBeenCalledTimes( 1 );

	} );

	it( 'a throwing callback does not lose onBegin of later animations', () => {

		const lateBegin = jest.fn();

		const err = jest.fn( () => { 
			throw new Error( "boom" ); 
		} );

		animator.add( { 
			id: "bad", 
			autoPause: false, 
			onBegin: err 
		} );

		animator.add( {
			id: "late",
			duration: 5,
			autoPause: false,
			onBegin: lateBegin,
			onRender: jest.fn() 
		} );

		expect( () => advance( 0.5 ) ).toThrow( "boom" );
		expect( lateBegin ).not.toHaveBeenCalled();

		advance( 0.6 );

		expect( lateBegin ).toHaveBeenCalledTimes( 1 );

	} );

} );