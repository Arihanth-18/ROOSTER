import React from 'react';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

export type IconName =
  | 'home' | 'bell' | 'mic' | 'read' | 'gear' | 'wifi' | 'signal' | 'bluetooth' | 'globe' | 'waves' | 'person'
  | 'shield' | 'cloud' | 'lock' | 'camera' | 'note' | 'chat' | 'phone' | 'calendar' | 'chevron' | 'back' | 'plus'
  | 'sun' | 'sound' | 'apps' | 'form' | 'keyboard' | 'clock' | 'sos';

/**
 * Simple line icons (24×24 grid) so they can be any colour — white on blue circles, blue in the
 * bottom bar. Purely decorative: the label next to each icon carries the meaning for TalkBack.
 */
export function Icon({ name, size = 24, color = '#FFFFFF', stroke = 2 }: { name: IconName; size?: number; color?: string; stroke?: number }) {
  const p = { stroke: color, strokeWidth: stroke, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  const body = (() => {
    switch (name) {
      case 'home':
        return (<><Path d="M3 11 L12 3.5 L21 11" {...p} /><Path d="M5.5 9.5 V20.5 H18.5 V9.5" {...p} /><Path d="M10 20.5 V14.5 H14 V20.5" {...p} /></>);
      case 'bell':
        return (<><Path d="M6 17 V11 a6 6 0 0 1 12 0 V17 L19.5 18.5 H4.5 Z" {...p} /><Path d="M10 21 a2 2 0 0 0 4 0" {...p} /></>);
      case 'mic':
        return (<><Rect x={9} y={3} width={6} height={11} rx={3} {...p} /><Path d="M5.5 11 a6.5 6.5 0 0 0 13 0" {...p} /><Line x1={12} y1={17.5} x2={12} y2={21} {...p} /><Line x1={9} y1={21} x2={15} y2={21} {...p} /></>);
      case 'read':
        return (<><Path d="M6 3 H14 L19 8 V21 H6 Z" {...p} /><Path d="M14 3 V8 H19" {...p} /><Line x1={9} y1={12.5} x2={16} y2={12.5} {...p} /><Line x1={9} y1={16.5} x2={16} y2={16.5} {...p} /></>);
      case 'gear':
        return (
          <>
            <Circle cx={12} cy={12} r={6} {...p} />
            <Circle cx={12} cy={12} r={2.3} {...p} />
            {[0, 45, 90, 135, 180, 225, 270, 315].map(a => {
              const r = (a * Math.PI) / 180;
              return <Line key={a} x1={12 + 6 * Math.sin(r)} y1={12 - 6 * Math.cos(r)} x2={12 + 9.2 * Math.sin(r)} y2={12 - 9.2 * Math.cos(r)} {...p} strokeWidth={stroke + 1} />;
            })}
          </>
        );
      case 'wifi':
        return (<><Path d="M2.5 9 a14 14 0 0 1 19 0" {...p} /><Path d="M5.8 12.6 a9 9 0 0 1 12.4 0" {...p} /><Path d="M9.2 16.1 a4.2 4.2 0 0 1 5.6 0" {...p} /><Circle cx={12} cy={19.5} r={1.4} fill={color} /></>);
      case 'signal':
        return (<><Path d="M8 20 V5" {...p} /><Path d="M4.5 8.5 L8 5 L11.5 8.5" {...p} /><Path d="M16 4 V19" {...p} /><Path d="M12.5 15.5 L16 19 L19.5 15.5" {...p} /></>);
      case 'bluetooth':
        return <Path d="M7 7.5 L17 16 L12 20.5 V3.5 L17 8 L7 16.5" {...p} />;
      case 'globe':
        return (<><Circle cx={12} cy={12} r={9} {...p} /><Path d="M12 3 c-5 5.5 -5 12.5 0 18 c5 -5.5 5 -12.5 0 -18" {...p} /><Line x1={3} y1={12} x2={21} y2={12} {...p} /></>);
      case 'waves':
        return (<><Line x1={4} y1={10} x2={4} y2={14} {...p} /><Line x1={8} y1={7} x2={8} y2={17} {...p} /><Line x1={12} y1={4} x2={12} y2={20} {...p} /><Line x1={16} y1={7} x2={16} y2={17} {...p} /><Line x1={20} y1={10} x2={20} y2={14} {...p} /></>);
      case 'person':
        return (<><Circle cx={12} cy={4.8} r={2} {...p} /><Path d="M5 9 H19" {...p} /><Path d="M12 9 V14.5 L8 21" {...p} /><Path d="M12 14.5 L16 21" {...p} /></>);
      case 'shield':
        return (<><Path d="M12 3 L19.5 6 V12 c0 4.6 -3.2 7.8 -7.5 9 c-4.3 -1.2 -7.5 -4.4 -7.5 -9 V6 Z" {...p} /><Path d="M8.8 12 L11 14.2 L15.4 9.8" {...p} /></>);
      case 'cloud':
        return <Path d="M7 18.5 H17 a4 4 0 0 0 0 -8 a6 6 0 0 0 -11.4 1.6 A3.5 3.5 0 0 0 7 18.5 Z" {...p} />;
      case 'lock':
        return (<><Rect x={5} y={10.5} width={14} height={10.5} rx={2} {...p} /><Path d="M8 10.5 V7.5 a4 4 0 0 1 8 0 V10.5" {...p} /></>);
      case 'camera':
        return (<><Rect x={3} y={7} width={18} height={13} rx={2.5} {...p} /><Path d="M8 7 L9.8 4.2 H14.2 L16 7" {...p} /><Circle cx={12} cy={13.5} r={3.6} {...p} /></>);
      case 'note':
        return (<><Rect x={5} y={3} width={14} height={18} rx={2} {...p} /><Line x1={8.5} y1={8} x2={15.5} y2={8} {...p} /><Line x1={8.5} y1={12} x2={15.5} y2={12} {...p} /><Line x1={8.5} y1={16} x2={13} y2={16} {...p} /></>);
      case 'chat':
        return <Path d="M4 5 H20 V16 H10.5 L5.5 20 V16 H4 Z" {...p} />;
      case 'phone':
        return <Path d="M6.5 3.5 L9.5 3.5 L11 8 L8.8 9.6 a11 11 0 0 0 5.6 5.6 L16 13 L20.5 14.5 V17.5 a2 2 0 0 1 -2.2 2 C10 19 4.9 13.9 4.5 5.7 a2 2 0 0 1 2 -2.2 Z" {...p} />;
      case 'calendar':
        return (<><Rect x={3.5} y={5} width={17} height={16} rx={2.5} {...p} /><Line x1={3.5} y1={10} x2={20.5} y2={10} {...p} /><Line x1={8} y1={3} x2={8} y2={7} {...p} /><Line x1={16} y1={3} x2={16} y2={7} {...p} /></>);
      case 'chevron':
        return <Path d="M9 5 L16 12 L9 19" {...p} />;
      case 'back':
        return <Path d="M15 5 L8 12 L15 19" {...p} />;
      case 'plus':
        return (<><Line x1={12} y1={5} x2={12} y2={19} {...p} /><Line x1={5} y1={12} x2={19} y2={12} {...p} /></>);
      case 'sun':
        return (
          <>
            <Circle cx={12} cy={12} r={4} {...p} />
            {[0, 45, 90, 135, 180, 225, 270, 315].map(a => {
              const r = (a * Math.PI) / 180;
              return <Line key={a} x1={12 + 6.5 * Math.sin(r)} y1={12 - 6.5 * Math.cos(r)} x2={12 + 9 * Math.sin(r)} y2={12 - 9 * Math.cos(r)} {...p} />;
            })}
          </>
        );
      case 'sound':
        return (<><Path d="M4 9.5 H7.5 L12.5 5.5 V18.5 L7.5 14.5 H4 Z" {...p} /><Path d="M15.5 9 a4.2 4.2 0 0 1 0 6" {...p} /><Path d="M18 6.5 a8 8 0 0 1 0 11" {...p} /></>);
      case 'apps':
        return (<><Rect x={4} y={4} width={6.5} height={6.5} rx={1.5} {...p} /><Rect x={13.5} y={4} width={6.5} height={6.5} rx={1.5} {...p} /><Rect x={4} y={13.5} width={6.5} height={6.5} rx={1.5} {...p} /><Rect x={13.5} y={13.5} width={6.5} height={6.5} rx={1.5} {...p} /></>);
      case 'form':
        return (<><Rect x={4} y={3} width={16} height={18} rx={2} {...p} /><Line x1={7.5} y1={8} x2={16.5} y2={8} {...p} /><Line x1={7.5} y1={12} x2={16.5} y2={12} {...p} /><Line x1={7.5} y1={16} x2={12} y2={16} {...p} /></>);
      case 'keyboard':
        return (<><Rect x={2.5} y={6} width={19} height={12} rx={2} {...p} /><Line x1={7} y1={14.5} x2={17} y2={14.5} {...p} /><Line x1={6} y1={10} x2={6.5} y2={10} {...p} /><Line x1={9.5} y1={10} x2={10} y2={10} {...p} /><Line x1={13.5} y1={10} x2={14} y2={10} {...p} /><Line x1={17.5} y1={10} x2={18} y2={10} {...p} /></>);
      case 'clock':
        return (<><Circle cx={12} cy={12} r={9} {...p} /><Path d="M12 7 V12 L15.5 14" {...p} /></>);
      case 'sos':
        return (<><Circle cx={12} cy={12} r={9} {...p} /><Line x1={12} y1={7} x2={12} y2={13} {...p} strokeWidth={stroke + 0.5} /><Circle cx={12} cy={16.8} r={1.3} fill={color} /></>);
    }
  })();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {body}
    </Svg>
  );
}
