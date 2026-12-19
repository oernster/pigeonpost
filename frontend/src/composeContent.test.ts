import {describe, expect, it} from 'vitest'
import {bodyHasContent} from './composeContent'

// The editor reports a body holding only a picture as blank lines of text, so the picture has to be
// found in the HTML. These are the shapes the real editor produces.
describe('bodyHasContent', () => {
    it('counts words', () => {
        expect(bodyHasContent('hello', '<p>hello</p>')).toBe(true)
    })

    it('counts a picture with no words around it', () => {
        expect(bodyHasContent('\n\n', '<img src="data:image/png;base64,AAAA"><p></p>')).toBe(true)
    })

    it('treats blank text with no picture as empty', () => {
        expect(bodyHasContent('\n\n', '<p></p>')).toBe(false)
        expect(bodyHasContent('', '')).toBe(false)
    })
})
