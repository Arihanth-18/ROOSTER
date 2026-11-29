import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useApp } from '../app/AppContext';
import { useAssistant } from '../assistant/AssistantProvider';
import { HeaderButton, Screen } from '../components/Screen';
import { BigButton } from '../components/BigButton';
import { Card } from '../components/Controls';
import { Icon, type IconName } from '../components/Icons';
import { RoosterAvatar } from '../components/RoosterAvatar';
import { STATE_LABEL } from '../components/MicButton';
import { TYPE_ICON } from '../components/ActivityCarousel';
import { RepeatStopRow, TranscriptLine, TypeBox } from '../components/AssistantPanel';
import { onRemindersChanged, todaysReminders } from '../services/reminders';
import { formatLongDate, formatTime } from '../utils/dates';
import type { RootStackParamList } from '../navigation/navigationRef';
import type { Reminder } from '../types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** Sound-wave bars beside ROOSTER's face; they pulse while ROOSTER is listening. */
function WaveBars({ mirrored, active }: { mirrored?: boolean; active: boolean }) {
  const { theme, prefs } = useApp();
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active || prefs.reducedMotion) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 450, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 450, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, prefs.reducedMotion, pulse]);
  const heights = mirrored ? [70, 48, 30, 16] : [16, 30, 48, 70];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }} importantForAccessibility="no-hide-descendants">
      {heights.map((h, i) => (
        <Animated.View
          key={i}
          style={{
            width: 7,
            height: h,
            borderRadius: 4,
            backgroundColor: theme.colors.onHero,
            opacity: active ? 0.95 : 0.55,
            transform: [{ scaleY: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, i % 2 ? 0.55 : 1.25] }) }],
          }}
        />
      ))}
    </View>
  );
}

export function HomeScreen() {
  const { t, theme, prefs, settings } = useApp();
  const nav = useNavigation<Nav>();
  const { state, toggleListening, turns } = useAssistant();
  const [today, setToday] = useState<Array<{ reminder: Reminder; at: Date }>>([]);
  const c = theme.colors;

  useFocusEffect(
    useCallback(() => {
      const load = () =>
        todaysReminders()
          .then(list => setToday([...list].sort((a, b) => a.at.getTime() - b.at.getTime())))
          .catch(() => {});
      load();
      return onRemindersChanged(load);
    }, []),
  );

  const hour = new Date().getHours();
  const greeting = t(hour < 12 ? 'greeting_morning' : hour < 17 ? 'greeting_afternoon' : 'greeting_evening');
  const simple = prefs.simplifiedInterface;
  const listening = state === 'listening';
  const statusLine = state === 'idle' || state === 'done' ? t('tap_to_speak') : t(STATE_LABEL[state]);
  const now = new Date();

  // ---- on the blue: logo header, greeting card, ROOSTER's face
  const header = (
    <View style={{ gap: theme.space(2) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1.25) }}>
        <Icon name="waves" size={40} color={c.onHero} stroke={3} />
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={{ fontSize: theme.font.title, fontWeight: '800', color: c.onHero, letterSpacing: 1 }}>
            {t('app_name')}
          </Text>
          <Text style={{ fontSize: theme.font.small, color: c.onHero, opacity: 0.9 }}>{t('home_subtitle')}</Text>
        </View>
        <HeaderButton icon="gear" label={t('nav_settings')} onPress={() => nav.navigate('Settings')} />
      </View>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space(1.5),
          backgroundColor: c.glassOnHero,
          borderRadius: 24,
          borderWidth: c.gradient ? 1 : c.borderWidth,
          borderColor: c.gradient ? 'rgba(255,255,255,0.3)' : c.border,
          padding: theme.space(2),
        }}
      >
        <Text style={{ fontSize: 40 }} importantForAccessibility="no">👋</Text>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: theme.font.heading + 2, fontWeight: theme.bold, color: c.onHero }}>{greeting}!</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="calendar" size={20} color={c.onHero} />
            <Text style={{ fontSize: theme.font.body, color: c.onHero }}>{formatLongDate(now, settings.language)}</Text>
          </View>
        </View>
      </View>

      <View style={{ alignItems: 'center', gap: theme.space(1), paddingVertical: theme.space(1) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(2) }}>
          <WaveBars active={listening} />
          <View
            style={{
              padding: 10,
              borderRadius: 999,
              borderWidth: 3,
              borderColor: c.gradient ? 'rgba(255,255,255,0.45)' : c.border,
              backgroundColor: c.gradient ? 'rgba(255,255,255,0.08)' : 'transparent',
            }}
          >
            <RoosterAvatar
              state={state}
              size={simple ? 200 : 168}
              micBadge
              onPress={toggleListening}
              accessibilityLabel={listening ? t('stop_listening') : t('tap_to_speak')}
              accessibilityHint={t(STATE_LABEL[state])}
            />
          </View>
          <WaveBars mirrored active={listening} />
        </View>
        <Text accessibilityLiveRegion="polite" style={{ fontSize: theme.font.title - 2, fontWeight: theme.bold, color: c.onHero }}>
          {statusLine}
        </Text>
        <Text style={{ fontSize: theme.font.body, color: c.onHero, opacity: 0.92, textAlign: 'center' }}>
          {settings.wakeMode !== 'off' ? t('home_wake_hint') : t('home_tap_hint')}
        </Text>
      </View>
    </View>
  );

  const action = (icon: IconName, label: string, onPress: () => void, danger = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: theme.touch + 44,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: theme.space(1.25),
        paddingHorizontal: 4,
        backgroundColor: danger ? c.danger : pressed ? c.border : c.surfaceAlt,
        borderWidth: c.shadow ? 0 : c.borderWidth,
        borderColor: c.border,
      })}
    >
      <Icon name={icon} size={32} color={danger ? c.onDanger : c.primary} stroke={2.2} />
      <Text numberOfLines={2} style={{ fontSize: theme.font.small + 1, fontWeight: theme.bold, color: danger ? c.onDanger : c.text, textAlign: 'center' }}>
        {label}
      </Text>
    </Pressable>
  );

  const cardTitle = (icon: IconName, text: string, link?: { label: string; onPress: () => void }) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1) }}>
      <Icon name={icon} size={28} color={c.primary} stroke={2.3} />
      <Text accessibilityRole="header" style={{ flex: 1, fontSize: theme.font.heading, fontWeight: theme.bold, color: c.text }}>
        {text}
      </Text>
      {link ? (
        <Pressable accessibilityRole="button" onPress={link.onPress} style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 }}>
          <Text style={{ fontSize: theme.font.body, fontWeight: theme.bold, color: c.primary }}>{link.label} ›</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <Screen title={`${greeting}`} intro={t('home_screen_intro')} showBack={false} tab="home" header={header}>
      <TranscriptLine />
      {turns.length ? <RepeatStopRow /> : null}
      {prefs.textInput ? <TypeBox /> : null}

      {simple ? (
        <BigButton variant="danger" icon="🆘" label={`${t('sos')} — ${t('sos_hint')}`} onPress={() => nav.navigate('Emergency')} />
      ) : (
        <Card>
          {cardTitle('apps', t('quick_actions'))}
          <View style={{ flexDirection: 'row', gap: theme.space(1) }}>
            {action('camera', t('qa_read'), () => nav.navigate('Reader'))}
            {action('note', t('notes_title'), () => nav.navigate('Reminders', { tab: 'notes' }))}
            {action('chat', t('qa_chat'), () => nav.navigate('Conversation'))}
          </View>
          <View style={{ flexDirection: 'row', gap: theme.space(1) }}>
            {action('phone', t('qa_save_number'), () => nav.navigate('SaveContact'))}
            {action('sos', t('sos'), () => nav.navigate('Emergency'), true)}
          </View>
        </Card>
      )}

      <Card>
        {cardTitle('calendar', t('today_activities'), today.length ? { label: t('see_all'), onPress: () => nav.navigate('Reminders') } : undefined)}
        {today.length === 0 ? (
          <View style={{ alignItems: 'center', gap: theme.space(1.5), paddingVertical: theme.space(1) }}>
            <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="calendar" size={52} color={c.primary} stroke={1.8} />
            </View>
            <Text style={{ fontSize: theme.font.body + 1, fontWeight: theme.bold, color: c.text, textAlign: 'center' }}>{t('no_reminders_today')}</Text>
            <BigButton icon="+" label={t('add_reminder')} onPress={() => nav.navigate('Reminders', { add: true })} />
          </View>
        ) : (
          <>
            {today.slice(0, 4).map(({ reminder, at }) => {
              const past = at < now || reminder.completed;
              return (
                <Pressable
                  key={reminder.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${formatTime(at, settings.language)}, ${reminder.title}`}
                  onPress={() => nav.navigate('Reminders')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1.5), minHeight: theme.touch, opacity: past ? 0.6 : 1 }}
                >
                  <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontSize: 26 }} importantForAccessibility="no">
                      {reminder.completed ? '✔️' : TYPE_ICON[reminder.type]}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: theme.font.body + 1, fontWeight: theme.bold, color: c.text, textDecorationLine: reminder.completed ? 'line-through' : 'none' }}>
                      {reminder.title}
                    </Text>
                    <Text style={{ fontSize: theme.font.body, fontWeight: '700', color: c.primary }}>{formatTime(at, settings.language)}</Text>
                  </View>
                </Pressable>
              );
            })}
            <BigButton variant="secondary" icon="+" label={t('add_reminder')} onPress={() => nav.navigate('Reminders', { add: true })} />
          </>
        )}
      </Card>
    </Screen>
  );
}
