/**
 * The Settings chunk as the root's warm-up loads it (`SettingsModalLazy`): the modal and its Back
 * record, which the warm-up starts as soon as the chunk is in. One import, so the
 * entry carries one chunk reference for both.
 */
export { trackSettingsReturn } from './settings-return.ts';
export { SettingsModal } from './SettingsModal.tsx';
