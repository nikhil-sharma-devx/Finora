/**
 * Screens Finora itself opens (fingerprint prompt, file picker, share sheet, sign-in, permission
 * dialogs) send the app to the background for a moment. Leaving for those must not lock the app.
 */
let pausedDepth = 0;

/** True while a screen Finora opened itself is showing (or has just closed). */
export const isAppLockPaused = () => pausedDepth > 0;

/** Runs `fn` (which opens a system screen) without the app locking when it comes back. */
export async function withAppLockPaused<T>(fn: () => Promise<T>): Promise<T> {
  pausedDepth++;
  try {
    return await fn();
  } finally {
    // The "active" event can arrive just after the promise settles.
    setTimeout(() => {
      pausedDepth--;
    }, 1500);
  }
}
