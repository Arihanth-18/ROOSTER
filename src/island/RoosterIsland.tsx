import React, { useCallback, useEffect, useRef } from 'react';
import { DeviceEventEmitter, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { AppProvider, useApp } from '../app/AppContext';
import { AssistantProvider, useAssistant } from '../assistant/AssistantProvider';
import { DialogProvider, useOpenDialog } from '../components/DialogProvider';
import { RoosterAvatar } from '../components/RoosterAvatar';
import { setScreenHandler } from '../navigation/navigationRef';
import { islandHide, islandOpenApp, islandResize, resumeWake } from '../services/wake';

/** ROOSTER's face; its drawing area is 1.25× the face (room for the listening glow). */
const FACE = 84;
const FACE_BOX = Math.round(FACE * 1.5); // extra room so the pulsing listening glow is never clipped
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
      <AssistantProvider
        onExit={() => {
          setScreenHandler(null);
          resumeWake();
          islandHide();
        }}
      >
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
      ? opts.message // the choices / Yes-No are buttons underneath
      : state === 'listening'
        ? partial
          ? `“${partial}”`
          : t('state_listening')
        : state === 'thinking'
          ? t('state_thinking')
          : state === 'error'
            ? t('state_error')
            : answer?.text ?? '';
  const width = caption ? Math.min(screenW - 24, 380) : FACE_BOX;
  const size = useRef({ w: FACE_BOX, h: FACE_BOX });

  // Heartbeat: tells the Android side this face is alive. If it stops (Android restarted the
  // JavaScript engine), the window is removed automatically instead of staying as an empty shell.
  useEffect(() => {
    const id = setInterval(() => islandResize(size.current.w, size.current.h), 4000);
    return () => clearInterval(id);
  }, []);

  return (
    <View
      onLayout={e => {
        size.current = { w: width, h: Math.ceil(e.nativeEvent.layout.height) };
        islandResize(size.current.w, size.current.h);
      }}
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
        delayLongPress={800}
        // Just the face, centred in its drawing area — nothing behind it.
        style={{ width: FACE_BOX, height: FACE_BOX, alignItems: 'center', justifyContent: 'center' }}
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

      {opts ? (
        // Big Yes / No (or one button per choice) under ROOSTER's question; saying it works too.
        <View style={{ width, gap: 8 }}>
          {opts.choices?.length ? (
            <>
              {opts.choices.map((choice, i) => (
                <AnswerButton key={choice + i} label={`${i + 1}. ${choice}`} color={BLUE} onPress={() => close({ confirmed: true, choice: i })} />
              ))}
              <AnswerButton label={opts.noLabel ?? t('cancel')} color={GREY} onPress={() => close({ confirmed: false })} />
            </>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <AnswerButton label={opts.noLabel ?? t('no')} color={GREY} onPress={() => close({ confirmed: false })} />
              <AnswerButton label={opts.yesLabel ?? t('yes')} color={opts.danger ? RED : BLUE} onPress={() => close({ confirmed: true })} />
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

const BLUE = '#1D4FD8';
const RED = '#B42318';
const GREY = 'rgba(11,15,26,0.85)';

/** Large answer button with white text (≥ 7:1 on each colour), at least 60 dp tall. */
function AnswerButton({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  const { theme } = useApp();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 60,
        borderRadius: 999,
        backgroundColor: color,
        borderWidth: 2,
        borderColor: 'rgba(255,255,255,0.85)',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 14,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: '#FFFFFF', fontSize: theme.font.button, fontWeight: '800' }}>
        {label}
      </Text>
    </Pressable>
  );
}
