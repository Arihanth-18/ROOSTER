import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useApp } from '../app/AppContext';
import { cardShadow } from './Controls';
import { Icon, type IconName } from './Icons';

/** A white rounded card holding a list of settings rows. */
export function SettingsGroup({ children }: { children: React.ReactNode }) {
  const { theme } = useApp();
  const c = theme.colors;
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View
      style={[
        {
          backgroundColor: c.surface,
          borderRadius: 26,
          paddingVertical: theme.space(0.5),
          borderWidth: c.shadow ? 0 : c.borderWidth,
          borderColor: c.border,
          overflow: 'hidden',
        },
        c.shadow ? cardShadow : null,
      ]}
    >
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 ? <View style={{ height: 1, backgroundColor: c.border, marginLeft: theme.space(2) + 52 + theme.space(1.5) }} /> : null}
          {row}
        </View>
      ))}
    </View>
  );
}

/**
 * One settings row: round blue icon, title, current value and a chevron. With `children` the row
 * expands in place to show its controls; with `onPress` it opens something (an Android settings page).
 */
export function SettingsRow({
  icon,
  title,
  value,
  onPress,
  children,
}: {
  icon: IconName;
  title: string;
  value?: string;
  onPress?: () => void;
  children?: React.ReactNode;
}) {
  const { theme, haptic } = useApp();
  const c = theme.colors;
  const [open, setOpen] = useState(false);
  const expandable = !!children;
  // Short values sit on the right (like Android settings); long ones go under the title so the
  // title never gets squeezed into broken words.
  const shown = value ? value.charAt(0).toUpperCase() + value.slice(1) : undefined;
  const valueBelow = !!shown && shown.length > 12;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={value ? `${title}, ${value}` : title}
        accessibilityState={expandable ? { expanded: open } : undefined}
        onPress={() => {
          haptic();
          if (expandable) setOpen(o => !o);
          else onPress?.();
        }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space(1.5),
          minHeight: Math.max(theme.touch + 12, 72),
          paddingHorizontal: theme.space(2),
          paddingVertical: theme.space(1),
          backgroundColor: pressed ? c.surfaceAlt : 'transparent',
        })}
      >
        <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.iconBg, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={28} color={c.onIconBg} stroke={2.2} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: theme.font.body + 1, fontWeight: '600', color: c.text }}>{title}</Text>
          {valueBelow ? <Text style={{ fontSize: theme.font.small + 1, color: c.textMuted }}>{shown}</Text> : null}
        </View>
        {shown && !valueBelow ? (
          <Text numberOfLines={1} style={{ fontSize: theme.font.small + 1, color: c.textMuted, textAlign: 'right' }}>
            {shown}
          </Text>
        ) : null}
        <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
          <Icon name="chevron" size={24} color={c.textMuted} stroke={2.2} />
        </View>
      </Pressable>
      {expandable && open ? (
        <View style={{ paddingHorizontal: theme.space(2), paddingBottom: theme.space(2), gap: theme.space(1.5) }}>{children}</View>
      ) : null}
    </View>
  );
}
