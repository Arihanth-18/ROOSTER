import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, Text, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Line, Text as SvgText } from 'react-native-svg';
import { useApp } from '../app/AppContext';
import { formatTime } from '../utils/dates';

/** Hour hand blue, minute hand orange: different colours and lengths so they're never confused. */
const HOUR_COLOR = '#1D4FD8';
const MINUTE_COLOR = '#D9480F';

type Hand = 'hour' | 'minute';

/**
 * Set a time on a big analog clock. The hour hand and minute hand are set separately: drag a hand
 * (grabbing near its knob picks it), or choose "Hour hand" / "Minute hand" and drag or tap a number.
 * Minutes move in 5-minute steps; −1/+1 buttons give exact minutes. AM/PM are two large buttons.
 *
 * `minutes` is minutes since midnight (0–1439).
 */
export function AnalogClockPicker({ minutes, onChange, label }: { minutes: number; onChange: (m: number) => void; label: string }) {
  const { t, theme, settings, haptic } = useApp();
  const { width } = useWindowDimensions();
  const c = theme.colors;
  const [hand, setHand] = useState<Hand>('hour');
  const size = Math.min(width - theme.space(10), 320);
  const r = size / 2;

  const h24 = Math.floor(minutes / 60);
  const mm = minutes % 60;
  const pm = h24 >= 12;
  const h12 = h24 % 12; // 0 = 12 o'clock

  // Keep the latest values for the gesture handlers (created once).
  const live = useRef({ minutes, hand, onChange });
  live.current = { minutes, hand, onChange };

  const hourAngle = (h12 + mm / 60) * 30;
  const minuteAngle = mm * 6;
  const tip = (deg: number, len: number) => {
    const a = (deg * Math.PI) / 180;
    return { x: r + len * Math.sin(a), y: r - len * Math.cos(a) };
  };
  // Both hands end inside the ring of numbers, so their knobs never hide a number.
  const numberDist = r - 40;
  const hourLen = r * 0.4;
  const minuteLen = numberDist - 30;

  const responder = useMemo(() => {
    const angleAt = (e: GestureResponderEvent) => {
      const dx = e.nativeEvent.locationX - r;
      const dy = e.nativeEvent.locationY - r;
      return ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    };
    const apply = (deg: number, which: Hand) => {
      const cur = live.current.minutes;
      const curH = Math.floor(cur / 60);
      const curM = cur % 60;
      let next = cur;
      if (which === 'hour') {
        const h = Math.round(deg / 30) % 12;
        next = (curH >= 12 ? 12 : 0) * 60 + h * 60 + curM;
      } else {
        const m = (Math.round(deg / 30) * 5) % 60;
        next = curH * 60 + m;
      }
      if (next !== cur) {
        haptic();
        live.current.onChange(next);
      }
    };
    let active: Hand = 'hour';
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: e => {
        // Grabbing near a hand's knob picks that hand; otherwise move the selected one.
        const x = e.nativeEvent.locationX;
        const y = e.nativeEvent.locationY;
        const cur = live.current.minutes;
        const hTip = tip(((Math.floor(cur / 60) % 12) + (cur % 60) / 60) * 30, hourLen);
        const mTip = tip((cur % 60) * 6, minuteLen);
        const dH = Math.hypot(x - hTip.x, y - hTip.y);
        const dM = Math.hypot(x - mTip.x, y - mTip.y);
        active = live.current.hand;
        if (Math.min(dH, dM) < 44) active = dH < dM ? 'hour' : 'minute';
        if (active !== live.current.hand) setHand(active);
        apply(angleAt(e), active);
      },
      onPanResponderMove: e => apply(angleAt(e), active),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r]);

  const setAmPm = (wantPm: boolean) => {
    if (wantPm === pm) return;
    haptic();
    onChange((minutes + (wantPm ? 720 : -720) + 1440) % 1440);
  };
  const nudge = (delta: number) => {
    haptic();
    onChange((minutes + delta + 1440) % 1440);
  };

  const when = new Date();
  when.setHours(h24, mm, 0, 0);
  const handName = hand === 'hour' ? t('clock_hour_hand') : t('clock_minute_hand');

  const chip = (which: Hand, text: string, color: string) => {
    const selected = hand === which;
    return (
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={text}
        onPress={() => setHand(which)}
        style={{
          flex: 1,
          minHeight: theme.touch,
          borderRadius: 999,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 10,
          backgroundColor: selected ? color : c.surface,
          borderWidth: 3,
          borderColor: color,
        }}
      >
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: theme.font.body, fontWeight: theme.bold, color: selected ? '#FFFFFF' : color }}>
          {text}
        </Text>
      </Pressable>
    );
  };

  const pill = (text: string, selected: boolean, onPress: () => void) => (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={text}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: theme.touch,
        borderRadius: 999,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: selected ? c.primary : c.surface,
        borderWidth: 2,
        borderColor: c.primary,
      }}
    >
      <Text style={{ fontSize: theme.font.button, fontWeight: theme.bold, color: selected ? c.onPrimary : c.primary }}>{text}</Text>
    </Pressable>
  );

  const small = (text: string, a11y: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      style={{ minHeight: 48, minWidth: 64, borderRadius: 999, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: MINUTE_COLOR, paddingHorizontal: 10 }}
    >
      <Text style={{ fontSize: theme.font.body, fontWeight: theme.bold, color: MINUTE_COLOR }}>{text}</Text>
    </Pressable>
  );

  const hTip = tip(hourAngle, hourLen);
  const mTip = tip(minuteAngle, minuteLen);

  return (
    <View style={{ gap: theme.space(1.5) }}>
      <Text style={{ fontSize: theme.font.body, fontWeight: theme.bold, color: c.text }}>{label}</Text>

      {/* The time in large digits: tap the hour or the minutes to pick that hand. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.space(1) }}>
        {small('−1', t('clock_minus_minute'), () => nudge(-1))}
        <Text accessibilityLiveRegion="polite" style={{ fontSize: theme.font.huge, fontWeight: '800', color: c.text, textAlign: 'center', minWidth: 150 }}>
          {formatTime(when, settings.language)}
        </Text>
        {small('+1', t('clock_plus_minute'), () => nudge(1))}
      </View>

      <View style={{ flexDirection: 'row', gap: theme.space(1) }}>
        {chip('hour', t('clock_hour_hand'), HOUR_COLOR)}
        {chip('minute', t('clock_minute_hand'), MINUTE_COLOR)}
      </View>

      <View
        {...responder.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${label}, ${handName}`}
        accessibilityValue={{ text: formatTime(when, settings.language) }}
        accessibilityHint={t('clock_a11y_hint')}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => nudge((e.nativeEvent.actionName === 'increment' ? 1 : -1) * (hand === 'hour' ? 60 : 5))}
        style={{ width: size, height: size, alignSelf: 'center' }}
      >
        <Svg width={size} height={size} pointerEvents="none">
          <Circle cx={r} cy={r} r={r - 3} fill={c.surface} stroke={c.border} strokeWidth={4} />
          {Array.from({ length: 60 }, (_, i) => {
            const major = i % 5 === 0;
            const a = (i * 6 * Math.PI) / 180;
            const o = r - 10;
            const inner = o - (major ? 14 : 6);
            return (
              <Line
                key={i}
                x1={r + inner * Math.sin(a)}
                y1={r - inner * Math.cos(a)}
                x2={r + o * Math.sin(a)}
                y2={r - o * Math.cos(a)}
                stroke={major ? c.text : c.textMuted}
                strokeWidth={major ? 3 : 1.5}
              />
            );
          })}
          {Array.from({ length: 12 }, (_, i) => {
            const n = i === 0 ? 12 : i;
            const a = (i * 30 * Math.PI) / 180;
            const dist = numberDist;
            // In minute mode the numbers read as minutes (5, 10 … 55), in hour mode as hours.
            const text = hand === 'minute' ? String(i * 5).padStart(2, '0') : String(n);
            const highlighted = hand === 'hour' ? i === h12 : i * 5 === mm - (mm % 5);
            return (
              <SvgText
                key={i}
                x={r + dist * Math.sin(a)}
                y={r - dist * Math.cos(a) + theme.font.heading * 0.36}
                fontSize={hand === 'minute' ? theme.font.body + 1 : theme.font.heading + 2}
                fontWeight="bold"
                fill={highlighted ? (hand === 'hour' ? HOUR_COLOR : MINUTE_COLOR) : c.text}
                textAnchor="middle"
              >
                {text}
              </SvgText>
            );
          })}
          {/* minute hand (long, thin) under the hour hand (short, thick) */}
          <Line x1={r} y1={r} x2={mTip.x} y2={mTip.y} stroke={MINUTE_COLOR} strokeWidth={7} strokeLinecap="round" />
          <Circle cx={mTip.x} cy={mTip.y} r={hand === 'minute' ? 20 : 14} fill={MINUTE_COLOR} stroke="#FFFFFF" strokeWidth={3} />
          <Line x1={r} y1={r} x2={hTip.x} y2={hTip.y} stroke={HOUR_COLOR} strokeWidth={12} strokeLinecap="round" />
          <Circle cx={hTip.x} cy={hTip.y} r={hand === 'hour' ? 22 : 15} fill={HOUR_COLOR} stroke="#FFFFFF" strokeWidth={3} />
          <Circle cx={r} cy={r} r={9} fill={c.text} />
        </Svg>
      </View>

      <View style={{ flexDirection: 'row', gap: theme.space(1) }}>
        {pill(t('clock_am'), !pm, () => setAmPm(false))}
        {pill(t('clock_pm'), pm, () => setAmPm(true))}
      </View>
    </View>
  );
}
