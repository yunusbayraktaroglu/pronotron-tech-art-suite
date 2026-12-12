/**
 * Touch screen detection
 *
 * @returns false in environments without a DOM (e.g. SSR).
 * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/Browser_detection_using_the_user_agent
 */
export function isTouchDevice(): boolean
{
	if ( typeof window === "undefined" ){ 
		return false;
	}

	let hasTouchScreen = false;

	if ( "maxTouchPoints" in navigator ){

		hasTouchScreen = navigator.maxTouchPoints > 0;

	} else if ( "msMaxTouchPoints" in navigator ){

		hasTouchScreen = navigator[ "msMaxTouchPoints" ] > 0;

	} else {

		const mQ = typeof matchMedia === "function" && matchMedia( "(pointer:coarse)" );

		if ( mQ && mQ.media === "(pointer:coarse)" ){

			hasTouchScreen = !!mQ.matches;

		} else if ( "orientation" in window ){

			hasTouchScreen = true; // deprecated, but good fallback

		} else {

			// Only as a last resort, fall back to user agent sniffing
			const UA = navigator[ "userAgent" ];
			hasTouchScreen = (
				/\b(BlackBerry|webOS|iPhone|IEMobile)\b/i.test( UA ) ||
				/\b(Android|Windows Phone|iPad|iPod)\b/i.test( UA )
			);

		}
	}

	return hasTouchScreen;
}