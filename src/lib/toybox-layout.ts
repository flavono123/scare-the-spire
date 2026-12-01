/** Toy Box content shells. Two widths only. */

/** Tailwind `max-w-6xl` = 72rem. History Course / Transfigure / This or That / 조각모음 / byrdispatch / Patch Notes. */
export const TOYBOX_WIDE_MAX_CLASS = "mx-auto w-full max-w-6xl";

/** Tailwind `max-w-2xl` = 42rem. Combo / Chemical X (and Transfigure detail). */
export const TOYBOX_NARROW_MAX_CLASS = "mx-auto w-full max-w-2xl";

/**
 * Room under the last control for the floating corner buttons (courier bottom-left, mailbox
 * bottom-right: 0.75rem + 2.75rem tall), so a game or editor action can scroll clear of them.
 */
export const FLOATING_DOCK_CLEARANCE_CLASS = "pb-[calc(4.5rem+env(safe-area-inset-bottom))]";

export const TOYBOX_WIDE_SHELL_CLASS = `${TOYBOX_WIDE_MAX_CLASS} px-4 pt-6 ${FLOATING_DOCK_CLEARANCE_CLASS}`;
export const TOYBOX_NARROW_SHELL_CLASS = `${TOYBOX_NARROW_MAX_CLASS} px-4 pt-6 ${FLOATING_DOCK_CLEARANCE_CLASS}`;

/** Same wide max as History Course, tighter horizontal padding for the 조각모음 board. */
export const TOYBOX_WIDE_BOARD_SHELL_CLASS = `${TOYBOX_WIDE_MAX_CLASS} px-2 pt-6 sm:px-3 ${FLOATING_DOCK_CLEARANCE_CLASS}`;
