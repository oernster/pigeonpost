// dropdownMenu holds the pure rules behind the app's own dropdown (components/Dropdown.tsx): where the open
// list goes, how tall it may be, which option the keyboard lands on and what typing finds. No React and no
// DOM lookups; the component supplies the measurements.

// MENU_GAP_PX separates the open list from its control; MENU_MARGIN_PX keeps it clear of the window's edges.
export const MENU_GAP_PX = 2
export const MENU_MARGIN_PX = 8

// PAGE_STEP is how many options Page Up and Page Down move by.
export const PAGE_STEP = 10

// TYPEAHEAD_RESET_MS is how long a typed prefix is remembered before the next letter starts a new one.
export const TYPEAHEAD_RESET_MS = 700

// DropdownOption is one entry of a dropdown.
export interface DropdownOption {
    value: string
    label: string
    disabled?: boolean
}

// AnchorBox is the control's box in window coordinates.
export interface AnchorBox {
    left: number
    top: number
    bottom: number
}

export interface Size {
    width: number
    height: number
}

export interface MenuPlacement {
    left: number
    top: number
    maxHeight: number
}

// placeMenu decides where a list of the given natural size opens. A list that fits in the window is always
// shown whole: under the control, else over it, else against the bottom edge across the control. Only a list
// taller than the window scrolls; it takes whichever side of the control has more room.
export function placeMenu(anchor: AnchorBox, menu: Size, viewport: Size): MenuPlacement {
    const left = Math.max(MENU_MARGIN_PX, Math.min(anchor.left, viewport.width - MENU_MARGIN_PX - menu.width))
    const belowTop = anchor.bottom + MENU_GAP_PX
    const aboveBottom = anchor.top - MENU_GAP_PX
    const roomBelow = viewport.height - MENU_MARGIN_PX - belowTop
    const roomAbove = aboveBottom - MENU_MARGIN_PX
    const roomInWindow = viewport.height - 2 * MENU_MARGIN_PX

    if (menu.height <= roomBelow) {
        return {left, top: belowTop, maxHeight: roomBelow}
    }
    if (menu.height <= roomAbove) {
        return {left, top: aboveBottom - menu.height, maxHeight: roomAbove}
    }
    if (menu.height <= roomInWindow) {
        return {left, top: viewport.height - MENU_MARGIN_PX - menu.height, maxHeight: roomInWindow}
    }
    if (roomBelow >= roomAbove) {
        return {left, top: belowTop, maxHeight: roomBelow}
    }
    return {left, top: MENU_MARGIN_PX, maxHeight: roomAbove}
}

// scrollToShow returns the scroll offset that brings a row wholly into view, moving no further than needed.
export function scrollToShow(rowTop: number, rowHeight: number, scrollTop: number, viewHeight: number): number {
    if (rowTop < scrollTop) {
        return rowTop
    }
    return Math.max(scrollTop, rowTop + rowHeight - viewHeight)
}

// shownIndex is the option a closed control names. A value matching nothing falls back to the first enabled
// option, the way a native select shows it, unless the control has a placeholder to show instead (-1).
export function shownIndex(options: readonly DropdownOption[], value: string, hasPlaceholder: boolean): number {
    const match = options.findIndex((o) => o.value === value)
    return match >= 0 || hasPlaceholder ? match : options.findIndex((o) => !o.disabled)
}

// stepOption moves the cursor one enabled option in a direction, wrapping at the ends. A cursor on nothing
// (-1) enters at the end it is moving from. With no enabled option it stays where it is.
export function stepOption(options: readonly DropdownOption[], from: number, direction: 1 | -1): number {
    const count = options.length
    const start = from < 0 && direction === -1 ? 0 : from
    for (let step = 1; step <= count; step++) {
        const index = (start + direction * step + count) % count
        if (!options[index].disabled) {
            return index
        }
    }
    return from
}

// pageOption moves the cursor by a page, stopping at the ends rather than wrapping.
export function pageOption(options: readonly DropdownOption[], from: number, direction: 1 | -1): number {
    const target = Math.max(0, Math.min(options.length - 1, from + direction * PAGE_STEP))
    if (options[target] && !options[target].disabled) {
        return target
    }
    return edgeOption(options, direction === 1 ? 'last' : 'first')
}

// edgeOption is the first or last enabled option, -1 when there is none.
export function edgeOption(options: readonly DropdownOption[], edge: 'first' | 'last'): number {
    return edge === 'first' ? stepOption(options, -1, 1) : stepOption(options, -1, -1)
}

// typeaheadText is what typing is matched against: the label from its first letter or digit, so an option led
// by an emoji is still found by its word.
function typeaheadText(label: string): string {
    return label.replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase()
}

// findByPrefix returns the option a typed prefix lands on, -1 when none matches. A single letter looks past
// the cursor first, so pressing it again walks the options sharing it; a longer prefix may stay put.
export function findByPrefix(options: readonly DropdownOption[], prefix: string, from: number): number {
    const wanted = prefix.toLowerCase()
    const start = wanted.length === 1 ? from + 1 : Math.max(from, 0)
    for (let step = 0; step < options.length; step++) {
        const index = (start + step) % options.length
        if (!options[index].disabled && typeaheadText(options[index].label).startsWith(wanted)) {
            return index
        }
    }
    return -1
}
