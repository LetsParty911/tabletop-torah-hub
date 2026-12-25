import type { MouseEvent } from "react";

/**
 * Pressing a link with the middle mouse button opens it in a new tab but sends
 * no click event, so that deliberate open would otherwise go unrecorded and its
 * request would reach the server without an action ID. Other buttons (such as
 * the right button, which opens a menu) are ignored.
 */
export function onMiddleClick<T extends Element>(handler: (event: MouseEvent<T>) => void) {
  return (event: MouseEvent<T>) => { if (event.button === 1) handler(event); };
}
