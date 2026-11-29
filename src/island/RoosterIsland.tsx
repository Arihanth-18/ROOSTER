import React, { useCallback, useEffect, useRef } from 'react';
import { DeviceEventEmitter, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { AppProvider, useApp } from '../app/AppContext';
import { AssistantProvider, useAssistant } from '../assistant/AssistantProvider';
import { DialogProvider, useOpenDialog } from '../components/DialogProvider';
import { RoosterAvatar } from '../components/RoosterAvatar';
import { setScreenHandler } from '../navigation/navigationRef';
import { islandHide, islandOpenApp, islandResize, resumeWake } from '../services/wake';

/** The face, with a soft white ring so it stands out on any wallpaper or app. */
const FACE = 84;
const RING = 6;
/** How long ROOSTER stays after finishing, before it floats away. */
const IDLE_CLOSE_MS = 7000;
/** An unanswered yes/no question is cancelled after this long. */
const QUESTION_TIMEOUT_MS = 25000;

/** Root component of the floating window (registered as "RoosterIsland"). */
export function RoosterIslandRoot() {
  return (
    <AppProvider>
      <IslandGate />
    </AppProvider>
  );
}

function IslandGate() {
  const { ready } = useApp();
  if (!ready) return null;
  return (
    <DialogProvider inline>
      <AssistantProvider>
        <FloatingRooster />
      </AssistantProvider>
    </DialogProvider>
  );
}

/**
 * Just ROOSTER's face floating on screen, with what is being said underneath: your words while
 * you speak, then ROOSTER's answer (or its yes/no question, answered by voice).
 * Tap the face to talk again; press and hold to send ROOSTER away; drag to move it.
 */
function FloatingRooster() {
  const { t, theme } = useApp();
  const { state, partial, turns, toggleListening, stop } = useAssistant();
  const { opts, close } = useOpenDialog();
  const { width: screenW } = useWindowDimensions();
  const firstTurn = useRef(turns.length);
  const stateRef = useRef(state);
  stateRef.current = state;

  const dismiss = useCallback(() => {
    stop();
    setScreenHandler(null);
    resumeWake();
    islandHide();
  }, [stop]);

  // Commands that need a ROOSTER screen (camera reader, SOS, settings…) open the app on it.
  useEffect(() => {
    setScreenHandler((name, params) => {
      setScreenHandler(null);
      islandOpenApp(name, params);
    });
    return () => setScreenHandler(null);
  }, []);

  // The user already said "Hey ROOSTER": listen straight away, and again if it's said while open.
  useEffect(() => {
    const listenNow = () => {
      if (stateRef.current !== 'listening') toggleListening();
    };
    const id = setTimeout(listenNow, 300);
    const sub = DeviceEventEmitter.addListener('RoosterIsland.wake', listenNow);
    return () => {
      clearTimeout(id);
      sub.remove();
    };
  }, [toggleListening]);

  // Float away a few seconds after finishing; cancel a question nobody answers.
  useEffect(() => {
    let id: ReturnType<typeof setTimeout> | null = null;
    if (opts) id = setTimeout(() => close({ confirmed: false }), QUESTION_TIMEOUT_MS);
    else if (state === 'done' || state === 'idle' || state === 'error') id = setTimeout(dismiss, IDLE_CLOSE_MS);
    return () => {
      if (id) clearTimeout(id);
    };
  }, [state, opts, close, dismiss]);

  const session = turns.slice(firstTurn.current);
  const answer = [...session].reverse().find(x => x.role === 'assistant');
  const caption =
    opts
      ? opts.choices?.length
        ? `${opts.message} ${opts.choices.map((c, i) => `${i + 1}. ${c}`).join('  ')}`
        : opts.message
      : state === 'listening'
        ? partial
          ? `“${partial}”`
          : t('state_listening')
        : state === 'thinking'
          ? t('state_thinking')
          : state === 'error'
            ? t('state_error')
            : answer?.text ?? '';
  const faceBox = FACE + RING * 2;
  const width = caption ? Math.min(screenW - 24, 380) : faceBox;

  return (
    <View
      onLayout={e => islandResize(width, Math.ceil(e.nativeEvent.layout.height))}
      style={{ width, alignItems: 'center', gap: 8, paddingBottom: caption ? 4 : 0 }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={state === 'listening' ? t('stop_listening') : t('tap_to_speak')}
        accessibilityHint={t('island_hold_hint')}
        accessibilityActions={[{ name: 'activate' }, { name: 'longpress', label: t('close') }]}
        onAccessibilityAction={e => (e.nativeEvent.actionName === 'longpress' ? dismiss() : toggleListening())}
        onPress={toggleListening}
        onLongPress={dismiss}
        delayLongPress={700}
        style={{
          width: faceBox,
          height: faceBox,
          borderRadius: faceBox / 2,
          padding: RING,
          backgroundColor: 'rgba(255,255,255,0.85)',
          shadowColor: '#000',
          shadowOpacity: 0.35,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
          elevation: 10,
        }}
      >
        <View pointerEvents="none">
          <RoosterAvatar state={state} size={FACE} micBadge={state === 'listening'} accessibilityLabel="" />
        </View>
      </Pressable>

      {caption ? (
        // Subtitle-style strip: only as big as the words, so they stay readable on any background.
        <View
          accessibilityLiveRegion="polite"
          style={{ maxWidth: width, backgroundColor: 'rgba(11,15,26,0.78)', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 }}
        >
          <Text
            numberOfLines={6}
            style={{
              color: '#FFFFFF',
              fontSize: theme.font.body + 1,
              lineHeight: (theme.font.body + 1) * 1.35,
              fontWeight: '600',
              textAlign: 'center',
              fontStyle: state === 'listening' && partial ? 'italic' : 'normal',
            }}
          >
            {caption}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
