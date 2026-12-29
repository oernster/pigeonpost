/// <reference types="vite/client" />
import {describe, expect, it} from 'vitest'

// No native select anywhere in the app. Its popup is a window the web engine sizes, which has twice come up
// about two rows tall with nothing on our side able to correct it, so every pick-from-a-list control is
// components/Dropdown.tsx, whose list the page draws and measures itself.
const sources = import.meta.glob('../**/*.{ts,tsx}', {query: '?raw', eager: true, import: 'default'}) as Record<string, string>

const NATIVE_SELECT = /<select\b|createElement\(\s*['"]select['"]/

const modules = Object.entries(sources).filter(([path]) => !path.includes('.test.'))

describe('native selects', () => {
    it('found the source tree', () => {
        expect(modules.length).toBeGreaterThan(100)
        expect(modules.some(([path]) => path.endsWith('/Dropdown.tsx'))).toBe(true)
    })

    it('are used nowhere', () => {
        expect(modules.filter(([, source]) => NATIVE_SELECT.test(source)).map(([path]) => path)).toEqual([])
    })
})
