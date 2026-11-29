import React, { useCallback } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useApp } from '../app/AppContext';
import { speak } from '../services/speech';
import { BottomNav, type TabKey } from './BottomNav';
import { Icon } from './Icons';

type Props = {
  title: string;
  /** Spoken when the screen opens in audio-first mode, and announced to TalkBack. */
  intro?: string;
  children: React.ReactNode;
  showBack?: boolean;
  scroll?: boolean;
  footer?: React.ReactNode;
  /** Shown under the title (e.g. today's date). */
  headerExtra?: React.ReactNode;
  /** Replaces the standard title row (Home's logo header). */
  header?: React.ReactNode;
  /** Shows the bottom navigation bar with this tab highlighted. */
  tab?: TabKey;
};

/** Deep-blue → light-blue page background (plain colour in the high-contrast modes). */
export function PageBackground() {
  const { theme } = useApp();
  const { height, width } = useWindowDimensions();
  const g = theme.colors.gradient;
  if (!g) return <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.background }]} />;
  return (
    <Svg style={StyleSheet.absoluteFill} width={width} height={height} pointerEvents="none">
      <Defs>
        <LinearGradient id="page" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={g[0]} />
          <Stop offset="0.35" stopColor={g[1]} />
          <Stop offset="0.72" stopColor={g[2]} />
          <Stop offset="1" stopColor={g[3]} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={width} height={height} fill="url(#page)" />
    </Svg>
  );
}

/** Round frosted button on the blue header (Back, Settings). */
export function HeaderButton({ icon, label, onPress }: { icon: 'back' | 'gear'; label: string; onPress: () => void }) {
  const { theme } = useApp();
  const c = theme.colors;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: theme.touch,
        height: theme.touch,
        borderRadius: theme.touch / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: c.glassOnHero,
        borderWidth: c.gradient ? 1 : c.borderWidth,
        borderColor: c.gradient ? 'rgba(255,255,255,0.35)' : c.border,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Icon name={icon} size={28} color={c.onHero} stroke={2.4} />
    </Pressable>
  );
}

/**
 * Page layout: blue gradient with a white title on top, white cards below, and (on main screens)
 * the bottom navigation bar.
 */
export function Screen({ title, intro, children, showBack = true, scroll = true, footer, headerExtra, header, tab }: Props) {
  const { theme, prefs, t } = useApp();
  const nav = useNavigation();
  const insets = useSafeAreaInsets();
  const c = theme.colors;
  const canBack = showBack && nav.canGoBack();
  const side = theme.touch;

  useFocusEffect(
    useCallback(() => {
      const text = intro ? `${title}. ${intro}` : title;
      if (prefs.audioFirst) void speak(text, { remember: false });
      else AccessibilityInfo.announceForAccessibility(title);
    }, [title, intro, prefs.audioFirst]),
  );

  const top = (
    <View style={{ paddingTop: insets.top + theme.space(1), paddingHorizontal: theme.space(2), paddingBottom: theme.space(1), gap: theme.space(1.25) }}>
      {header ?? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1) }}>
          {canBack ? <HeaderButton icon="back" label={t('back')} onPress={() => nav.goBack()} /> : <View style={{ width: side }} />}
          <Text accessibilityRole="header" numberOfLines={2} style={{ flex: 1, textAlign: 'center', fontSize: theme.font.heading + 3, fontWeight: theme.bold, color: c.onHero }}>
            {title}
          </Text>
          <View style={{ width: side }} />
        </View>
      )}
      {headerExtra ? <View style={{ alignItems: 'center' }}>{headerExtra}</View> : null}
    </View>
  );

  // Content sits on a light rounded panel, so every heading and line of text stays readable;
  // only the header (and Home's greeting) is drawn on the dark blue.
  const body = (
    <View
      style={{
        paddingHorizontal: theme.space(2),
        paddingTop: theme.space(2.5),
        gap: theme.space(2),
        paddingBottom: theme.space(scroll ? 4 : 1),
        flex: scroll ? undefined : 1,
        backgroundColor: c.background,
        borderTopLeftRadius: c.gradient ? 32 : 0,
        borderTopRightRadius: c.gradient ? 32 : 0,
        marginTop: theme.space(1),
      }}
    >
      {children}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <StatusBar barStyle={c.gradient ? 'light-content' : 'dark-content'} />
      <PageBackground />
      {scroll ? (
        <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
          {top}
          {body}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>
          {top}
          {body}
        </View>
      )}
      {footer ? (
        <View
          style={{
            padding: theme.space(2),
            paddingBottom: theme.space(2) + (tab ? 0 : insets.bottom),
            backgroundColor: c.surface,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderTopWidth: c.shadow ? 0 : c.borderWidth,
            borderColor: c.border,
          }}
        >
          {footer}
        </View>
      ) : null}
      {tab ? <BottomNav active={tab} /> : footer ? null : <View style={{ height: insets.bottom }} />}
      {/* Keep the status bar (clock, battery) readable when white cards scroll underneath it. */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: c.gradient ? c.gradient[0] : c.background }} />
    </View>
  );
}

/** Rounded date pill, e.g. "Saturday, 28 November". */
export function DatePill({ text }: { text: string }) {
  const { theme } = useApp();
  const c = theme.colors;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: c.glassOnHero,
        borderRadius: 999,
        paddingHorizontal: theme.space(2),
        paddingVertical: theme.space(0.75),
      }}
    >
      <Icon name="calendar" size={22} color={c.onHero} />
      <Text style={{ fontSize: theme.font.body, fontWeight: theme.bold, color: c.onHero }}>{text}</Text>
    </View>
  );
}
