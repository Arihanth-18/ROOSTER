import { createNavigationContainerRef } from '@react-navigation/native';

export type RootStackParamList = {
  Onboarding: undefined;
  Language: { fromSettings?: boolean } | undefined;
  AccessibilitySetup: { fromSettings?: boolean } | undefined;
  Home: undefined;
  /** `dictate`: open with the text box focused (Wispr Flow keyboard mode); a new value refocuses it. */
  Conversation: { dictate?: number } | undefined;
  Reminders: { tab?: 'reminders' | 'notes' | 'facts'; add?: boolean } | undefined;
  Reader: { autoCapture?: boolean } | undefined;
  Emergency: { startSos?: boolean } | undefined;
  Settings: undefined;
  SaveContact: undefined;
  Wake: { at?: number } | undefined;
};

export const navigationRef = createNavigationContainerRef<RootStackParamList>();

/**
 * Set by the floating island while it is open: commands that need a ROOSTER screen (camera reader,
 * SOS, settings) open the app on that screen instead of navigating the app hidden behind.
 */
let screenHandler: ((name: string, params?: object) => void) | null = null;
export function setScreenHandler(h: ((name: string, params?: object) => void) | null) {
  screenHandler = h;
}

export function navigate<K extends keyof RootStackParamList>(name: K, params?: RootStackParamList[K]) {
  if (screenHandler) {
    screenHandler(name, params as object | undefined);
    return;
  }
  if (!navigationRef.isReady()) return;
  // Typed overloads of navigate() don't accept a generic union cleanly.
  (navigationRef.navigate as (n: string, p?: object) => void)(name, params as object | undefined);
}
