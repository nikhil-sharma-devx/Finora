import { useWindowDimensions } from 'react-native';

/** Width at which screens switch to a two-column / centred tablet layout. */
export const WIDE_BREAKPOINT = 768;
/** Content never grows wider than this on tablets, so lines stay readable. */
export const MAX_CONTENT_WIDTH = 1040;

/** True on tablets, foldables (unfolded) and wide web windows. */
export function useIsWide(): boolean {
  return useWindowDimensions().width >= WIDE_BREAKPOINT;
}

/** Sheets become centred dialogs on wide screens, no wider than this. */
export const SHEET_MAX_WIDTH = 560;
/** Single-column forms (editors, pickers) read best at about this width on tablets. */
export const FORM_MAX_WIDTH = 640;
