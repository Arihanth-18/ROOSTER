import React, { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useApp } from '../app/AppContext';
import { useAssistant } from '../assistant/AssistantProvider';
import { useDialog } from '../components/DialogProvider';
import { Screen } from '../components/Screen';
import { BigButton } from '../components/BigButton';
import { Body, Card, Field, Heading } from '../components/Controls';
import { Icon } from '../components/Icons';
import { ensurePermission } from '../assistant/permissions';
import {
  findContactByNumber,
  getRecentUnknownCalls,
  hasPermission,
  invalidateContactsCache,
  saveContact,
  type RecentCall,
} from '../services/device';
import { speak } from '../services/speech';
import { formatDateTime, formatTime } from '../utils/dates';
import { formatMobile, normalizeMobile, spellDigits, spokenDigits } from '../utils/phone';
import type { StringKey } from '../localization/i18n';
import type { RootStackParamList } from '../navigation/navigationRef';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const TYPE_WORD: Record<RecentCall['type'], StringKey> = {
  missed: 'call_type_missed', incoming: 'call_type_incoming', outgoing: 'call_type_outgoing', rejected: 'call_type_missed', other: 'call_type_any',
};

/**
 * Save a new number as a contact: by voice (ROOSTER waits for all 10 digits, then asks the name),
 * from a recent call by an unknown number, or by typing. The number (and the call's time) is always
 * said back before saving, and nothing is saved without a yes.
 */
export function SaveContactScreen() {
  const { t, theme, settings } = useApp();
  const nav = useNavigation<Nav>();
  const dialog = useDialog();
  const { startVoiceCommand } = useAssistant();
  const [number, setNumber] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [calls, setCalls] = useState<RecentCall[] | null>(null);
  const [callsAllowed, setCallsAllowed] = useState(false);
  const c = theme.colors;
  const lang = settings.language;

  const loadCalls = useCallback(async () => {
    const allowed = await hasPermission('call_log');
    setCallsAllowed(allowed);
    if (allowed) setCalls(await getRecentUnknownCalls(12).catch(() => []));
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadCalls();
    }, [loadCalls]),
  );

  const callLine = (call: RecentCall) => {
    const when = new Date(call.date);
    const time = when.toDateString() === new Date().toDateString() ? `${formatTime(when, lang)}, ${t('today')}` : formatDateTime(when, lang);
    return t('recent_call_line', { type: t(TYPE_WORD[call.type]), time });
  };

  /** Confirms out loud (number, and the call's time if any), then saves. Returns true when saved. */
  const confirmAndSave = async (rawNumber: string, rawName: string, note?: string): Promise<boolean> => {
    setError(null);
    const digits = normalizeMobile(spokenDigits(rawNumber));
    const who = rawName.trim();
    if (digits.length !== 10) {
      setError(t('number_need_10'));
      return false;
    }
    if (!who) {
      setError(t('contact_ask_name_again'));
      return false;
    }
    const existing = await findContactByNumber(digits);
    if (existing) {
      const msg = t('contact_exists', { name: existing.name, number: spellDigits(digits) });
      setError(msg);
      void speak(msg);
      return false;
    }
    const ok = await dialog.ask({ message: `${note ? `${note}. ` : ''}${t('contact_confirm', { name: who, number: spellDigits(digits) })}`, speakIt: true });
    if (!ok.confirmed) return false;
    if (!(await ensurePermission('contacts_write', t, dialog.ask))) return false;
    const res = await saveContact(who, digits);
    if (res !== 'ok') {
      setError(t('action_failed'));
      return false;
    }
    invalidateContactsCache();
    void speak(t('contact_saved', { name: who, number: spellDigits(digits) }));
    loadCalls();
    return true;
  };

  const sayIt = () => {
    nav.navigate('Conversation');
    startVoiceCommand('new number').catch(() => {});
  };

  return (
    <Screen title={t('save_number_title')}>
      <Card>
        <Heading>{t('save_by_voice')}</Heading>
        <Body muted>{t('save_by_voice_hint')}</Body>
        <BigButton icon="🎤" label={t('save_by_voice')} onPress={sayIt} />
      </Card>

      <Card>
        <Heading>{t('recent_calls_title')}</Heading>
        <Body muted>{t('recent_calls_hint')}</Body>
        {!callsAllowed ? (
          <BigButton
            variant="secondary"
            label={t('recent_calls_show')}
            onPress={async () => {
              if (await ensurePermission('call_log', t, dialog.ask)) loadCalls();
            }}
          />
        ) : calls && calls.length === 0 ? (
          <Body>{t('recent_calls_empty')}</Body>
        ) : (
          (calls ?? []).map(call => <RecentCallRow key={`${call.number}-${call.date}`} call={call} line={callLine(call)} onSave={confirmAndSave} />)
        )}
      </Card>

      <Card>
        <Heading>{t('type_and_save')}</Heading>
        <Field
          label={t('number_label')}
          value={number}
          onChangeText={setNumber}
          keyboardType="phone-pad"
          maxLength={16}
          placeholder="98450 11111"
        />
        <Field label={t('name_label')} value={name} onChangeText={setName} autoCapitalize="words" />
        {error ? <Text style={{ fontSize: theme.font.body, color: c.danger, fontWeight: theme.bold }}>{error}</Text> : null}
        <BigButton
          label={t('save_contact_btn')}
          onPress={async () => {
            if (await confirmAndSave(number, name)) {
              setNumber('');
              setName('');
            }
          }}
        />
      </Card>
    </Screen>
  );
}

/** One recent call from a new number: number, type and time; "Save" opens a name box. */
function RecentCallRow({
  call,
  line,
  onSave,
}: {
  call: RecentCall;
  line: string;
  onSave: (number: string, name: string, note?: string) => Promise<boolean>;
}) {
  const { t, theme } = useApp();
  const c = theme.colors;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const digits = normalizeMobile(call.number.replace(/\D/g, ''));
  const missed = call.type === 'missed' || call.type === 'rejected';
  return (
    <View style={{ gap: theme.space(1), paddingVertical: theme.space(1), borderTopWidth: 1, borderTopColor: c.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1.5) }}>
        <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: missed ? c.danger : c.iconBg, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="phone" size={26} color={missed ? c.onDanger : c.onIconBg} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: theme.font.heading, fontWeight: theme.bold, color: c.text }}>{formatMobile(digits)}</Text>
          <Text style={{ fontSize: theme.font.small + 1, color: missed ? c.danger : c.textMuted, fontWeight: '600' }}>{line}</Text>
        </View>
      </View>
      {open ? (
        <>
          <Field label={t('name_label')} value={name} onChangeText={setName} autoCapitalize="words" autoFocus />
          <View style={{ flexDirection: 'row', gap: theme.space(1) }}>
            <BigButton compact style={{ flex: 1 }} variant="secondary" label={t('cancel')} onPress={() => setOpen(false)} />
            <BigButton
              compact
              style={{ flex: 1 }}
              label={t('save_contact_btn')}
              onPress={async () => {
                if (await onSave(digits, name, `${line}, ${spellDigits(digits)}`)) setOpen(false);
              }}
            />
          </View>
        </>
      ) : (
        <BigButton
          compact
          variant="secondary"
          icon="+"
          label={t('save_contact_btn')}
          accessibilityLabel={`${t('save_contact_btn')}: ${formatMobile(digits)}, ${line}`}
          onPress={() => {
            setOpen(true);
            // Say the time and number first, as ROOSTER does by voice.
            void speak(t('recent_call_ask_name', { call: line, number: spellDigits(digits) }));
          }}
        />
      )}
    </View>
  );
}
