import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Offline "Hey ROOSTER" wake word (Vosk, on-device). Runs as a microphone foreground service
 * with a visible notification, only when the user turns it on.
 */
export interface Spec extends TurboModule {
  /** mode: 'screen_on' (listen only while the screen is on) | 'always'. Must be called while the app is visible. */
  start(mode: string): Promise<boolean>;
  stop(): void;
  /** Release the microphone while ROOSTER itself is listening; resume afterwards. */
  pause(): void;
  resume(): void;
  /** 'off' | 'loading' | 'listening' | 'paused' | 'error' */
  getStatus(): Promise<string>;
  canDrawOverlays(): Promise<boolean>;
  openOverlaySettings(): void;
  /** Send ROOSTER to the background so the user returns to the app they were using. */
  moveToBack(): void;
  /** Whether reminder notifications are also spoken aloud (read by the native alarm receiver). */
  setSpeakReminders(enabled: boolean): void;
  /** "Hey ROOSTER" shows the floating island (true) or opens ROOSTER full screen (false). */
  setIslandEnabled(enabled: boolean): void;
  /** Show the floating island now (e.g. from a test or a shortcut). */
  showIsland(): void;
  /** The island's content size in dp; the floating window is resized to fit it, keeping ROOSTER where it is. */
  islandResize(widthDp: number, heightDp: number): void;
  islandHide(): void;
  /** Open ROOSTER on a screen (route + JSON params) and close the island. */
  islandOpenApp(route: string, paramsJson: string): void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('RoosterWake');
