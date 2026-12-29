/// <reference types="vitest/config" />
import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    coverage: {
      provider: 'v8',
      // Only the pure logic modules carry the 100% gate. This list grows as each pure
      // module is extracted with its test; every listed module must hit 100%. Hooks and
      // components are tested but not gated (a React hook fuses logic with framework
      // plumbing, so a blanket 100% there buys brittle tests, not correctness).
      include: [
        'src/messageText.ts',
        'src/shortcuts.ts',
        'src/print.ts',
        'src/readerFormat.ts',
        'src/composeAddresses.ts',
        'src/composeAttachment.ts',
        'src/composeIntake.ts',
        'src/recipientSuggest.ts',
        'src/autoCollect.ts',
        'src/datePicker.ts',
        'src/accountProviders.ts',
        'src/templateFiles.ts',
        'src/sidebarDnd.ts',
        'src/dragScroll.ts',
        'src/autoScroll.ts',
        'src/optimisticList.ts',
        'src/calendarModel.ts',
        'src/replyDraft.ts',
        'src/caldavAccount.ts',
        'src/unified.ts',
        'src/schedule.ts',
        'src/snooze.ts',
        'src/toolbarNav.ts',
        'src/pastedHtml.ts',
        'src/confirmations.ts',
        'src/undoStack.ts',
        'src/editClipboard.ts',
        'src/paneLayout.ts',
        'src/emailColors.ts',
        'src/draftEdit.ts',
        'src/modalDrag.ts',
        'src/emoji.ts',
        'src/emojiDocument.ts',
        'src/hoverStatus.ts',
        'src/hoverProbe.ts',
        'src/composeEmoji.ts',
        'src/dropdownMenu.ts',
      ],
      thresholds: {lines: 100, functions: 100, statements: 100, branches: 100},
    },
  },
})
