import {describe, expect, it} from 'vitest'
import {
    MENU_GAP_PX, MENU_MARGIN_PX, PAGE_STEP, edgeOption, findByPrefix, pageOption, placeMenu, scrollToShow,
    shownIndex, stepOption,
} from './dropdownMenu'
import type {DropdownOption} from './dropdownMenu'

const VIEW = {width: 1000, height: 800}
const anchorAt = (top: number, left = 100) => ({left, top, bottom: top + 30})
const named = (...labels: string[]): DropdownOption[] => labels.map((label) => ({value: label, label}))
const off = (label: string): DropdownOption => ({value: label, label, disabled: true})

describe('placeMenu', () => {
    it('opens a list that fits under the control', () => {
        const p = placeMenu(anchorAt(100), {width: 200, height: 300}, VIEW)
        expect(p.top).toBe(130 + MENU_GAP_PX)
        expect(p.left).toBe(100)
        expect(p.maxHeight).toBeGreaterThanOrEqual(300)
    })

    it('opens over the control when only that side has the room', () => {
        const p = placeMenu(anchorAt(700), {width: 200, height: 300}, VIEW)
        expect(p.top).toBe(700 - MENU_GAP_PX - 300)
        expect(p.maxHeight).toBeGreaterThanOrEqual(300)
    })

    it('shows a list whole across the control when neither side alone has the room', () => {
        const p = placeMenu(anchorAt(400), {width: 200, height: 700}, VIEW)
        expect(p.top + 700).toBe(VIEW.height - MENU_MARGIN_PX)
        expect(p.maxHeight).toBeGreaterThanOrEqual(700)
    })

    it('gives a list taller than the window all of the roomier side', () => {
        const below = placeMenu(anchorAt(100), {width: 200, height: 9000}, VIEW)
        expect(below.top + below.maxHeight).toBe(VIEW.height - MENU_MARGIN_PX)
        const above = placeMenu(anchorAt(700), {width: 200, height: 9000}, VIEW)
        expect(above.top).toBe(MENU_MARGIN_PX)
        expect(above.top + above.maxHeight).toBe(700 - MENU_GAP_PX)
    })

    // The defect this control exists for: a list cut to a couple of rows with a window of room to spare.
    it('never shortens a list the window can hold, wherever the control sits', () => {
        for (let top = 0; top <= VIEW.height - 30; top += 10) {
            for (const height of [60, 200, 400, VIEW.height - 2 * MENU_MARGIN_PX]) {
                const p = placeMenu(anchorAt(top), {width: 200, height}, VIEW)
                expect(p.maxHeight).toBeGreaterThanOrEqual(height)
                expect(p.top).toBeGreaterThanOrEqual(MENU_MARGIN_PX)
                expect(p.top + height).toBeLessThanOrEqual(VIEW.height - MENU_MARGIN_PX)
            }
        }
    })

    it('keeps a wide list inside both side edges', () => {
        expect(placeMenu(anchorAt(100, 900), {width: 300, height: 50}, VIEW).left).toBe(1000 - MENU_MARGIN_PX - 300)
        expect(placeMenu(anchorAt(100, 0), {width: 2000, height: 50}, VIEW).left).toBe(MENU_MARGIN_PX)
    })
})

describe('scrollToShow', () => {
    it('moves only as far as the row needs', () => {
        expect(scrollToShow(50, 20, 100, 200)).toBe(50)
        expect(scrollToShow(150, 20, 100, 200)).toBe(100)
        expect(scrollToShow(400, 20, 100, 200)).toBe(220)
    })
})

describe('shownIndex', () => {
    it('finds the value, else the first enabled option, else nothing beside a placeholder', () => {
        const options = [off('a'), ...named('b', 'c')]
        expect(shownIndex(options, 'c', false)).toBe(2)
        expect(shownIndex(options, 'gone', false)).toBe(1)
        expect(shownIndex(options, 'gone', true)).toBe(-1)
    })
})

describe('moving the cursor', () => {
    const options = [off('a'), ...named('b', 'c'), off('d')]

    it('steps past disabled options and wraps', () => {
        expect(stepOption(options, 1, 1)).toBe(2)
        expect(stepOption(options, 2, 1)).toBe(1)
        expect(stepOption(options, 1, -1)).toBe(2)
    })

    it('enters from nothing at either end', () => {
        expect(edgeOption(options, 'first')).toBe(1)
        expect(edgeOption(options, 'last')).toBe(2)
    })

    it('stays put when nothing can be chosen', () => {
        expect(stepOption([off('a')], 0, 1)).toBe(0)
        expect(stepOption([], -1, 1)).toBe(-1)
    })

    it('pages without wrapping, landing on an enabled option', () => {
        const long = named(...Array.from({length: 30}, (_, i) => `n${i}`))
        expect(pageOption(long, 3, 1)).toBe(3 + PAGE_STEP)
        expect(pageOption(long, 25, 1)).toBe(29)
        expect(pageOption(long, 3, -1)).toBe(0)
        expect(pageOption(options, 1, 1)).toBe(2)
        expect(pageOption(options, 2, -1)).toBe(1)
        expect(pageOption([], -1, 1)).toBe(-1)
    })
})

describe('findByPrefix', () => {
    const zones = named('Europe/London', 'UTC', 'Europe/Lisbon', '🎂 Birthday')

    it('walks the options sharing a letter, wrapping', () => {
        expect(findByPrefix(zones, 'e', 0)).toBe(2)
        expect(findByPrefix(zones, 'e', 2)).toBe(0)
    })

    it('narrows on a longer prefix without leaving a match', () => {
        expect(findByPrefix(zones, 'europe/l', 2)).toBe(2)
        expect(findByPrefix(zones, 'EUROPE/LO', -1)).toBe(0)
    })

    it('reads past a leading emoji and skips disabled options', () => {
        expect(findByPrefix(zones, 'b', 0)).toBe(3)
        expect(findByPrefix([off('beta'), ...named('bravo')], 'b', -1)).toBe(1)
    })

    it('reports no match', () => {
        expect(findByPrefix(zones, 'zz', 0)).toBe(-1)
    })
})
