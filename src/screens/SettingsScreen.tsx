import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useApp } from '../app/AppContext';
import { useDialog } from '../components/DialogProvider';
import { Screen } from '../components/Screen';
import { BigButton } from '../components/BigButton';
import { Banner, Body, Field, Heading, OptionGroup, ToggleRow } from '../components/Controls';
import { SettingsGroup, SettingsRow } from '../components/SettingsList';
import { ensurePermission } from '../assistant/permissions';
import { applyWakeMode, canDrawOverlays, getWakeStatus, openOverlaySettings, showIsland, type WakeMode, type WakeStatus } from '../services/wake';
import { LANGUAGE_OPTIONS } from '../localization/i18n';
import { checkHealth, type ServerHealth } from '../services/assistantClient';
import {
  FORM_KEYS,
  getActiveNotifications,
  getDeviceStatus,
  getFormProfile,
  openSettingsPage,
  type DeviceStatus,
  getWisprFlow,
  getWisprStatus,
  openKeyboardSettings,
  showKeyboardPicker,
  type KeyboardStatus,
  getLaunchableApps,
  isAccessibilityServiceEnabled,
  isAutofillServiceEnabled,
  openAccessibilitySettings,
  openAutofillSettings,
  saveFormProfile,
  type FormKey,
  type FormProfile,
  hasPermission,
  isNotificationAccessEnabled,
  openAppSettings,
  openNotificationAccessSettings,
  type LaunchableApp,
  type PermissionKind,
} from '../services/device';
import { deleteAllReminders } from '../services/reminders';
import { wipeAllData } from '../storage/db';
import { speak } from '../services/speech';
import type { RootStackParamList } from '../navigation/navigationRef';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export function SettingsScreen() {
  const { t, theme, settings, updateSettings } = useApp();
  const dialog = useDialog();
  const nav = useNavigation<Nav>();
  const [health, setHealth] = useState<ServerHealth | 'checking' | null>(null);
  const [serverUrl, setServerUrl] = useState(settings.serverUrl);
  const [notifAccess, setNotifAccess] = useState(false);
  const [apps, setApps] = useState<LaunchableApp[]>([]);
  const [perms, setPerms] = useState<Record<PermissionKind, boolean> | null>(null);
  const [wakeStatus, setWakeStatus] = useState<WakeStatus>('off');
  const [overlayOk, setOverlayOk] = useState(true);
  const [profile, setProfile] = useState<FormProfile>({});
  const [autofillOn, setAutofillOn] = useState(false);
  const [voiceFillOn, setVoiceFillOn] = useState(false);
  const [wispr, setWispr] = useState<KeyboardStatus | null>(null);
  const [phone, setPhone] = useState<DeviceStatus | null>(null);
  const c = theme.colors;

  const refreshWake = useCallback(() => {
    getWakeStatus().then(setWakeStatus).catch(() => {});
    canDrawOverlays().then(setOverlayOk).catch(() => {});
  }, []);

  const changeWakeMode = async (mode: WakeMode) => {
    if (mode !== 'off') {
      if (!(await ensurePermission('mic', t, dialog.ask))) return;
      // Needed for the "ROOSTER is listening" notification on Android 13+.
      await ensurePermission('notifications', t, dialog.ask);
    }
    const ok = await applyWakeMode(mode);
    if (!ok) {
      void speak(t('wake_start_failed'));
      return;
    }
    updateSettings({ wakeMode: mode });
    setTimeout(refreshWake, 1500);
    setTimeout(refreshWake, 6000);
  };

  const refresh = useCallback(() => {
    isNotificationAccessEnabled().then(setNotifAccess).catch(() => {});
    Promise.all((['mic', 'contacts', 'notifications', 'location', 'call', 'sms', 'contacts_write', 'call_log'] as PermissionKind[]).map(k => hasPermission(k).then(v => [k, v] as const)))
      .then(entries => setPerms(Object.fromEntries(entries) as Record<PermissionKind, boolean>))
      .catch(() => {});
    setHealth('checking');
    checkHealth(settings.serverUrl).then(setHealth);
    refreshWake();
    isAutofillServiceEnabled().then(setAutofillOn).catch(() => {});
    isAccessibilityServiceEnabled().then(setVoiceFillOn).catch(() => {});
    getWisprStatus().then(setWispr).catch(() => {});
    getDeviceStatus().then(setPhone).catch(() => {});
  }, [settings.serverUrl, refreshWake]);

  useFocusEffect(refresh);

  useEffect(() => {
    getFormProfile().then(setProfile).catch(() => {});
  }, []);

  const saveProfile = async () => {
    await saveFormProfile(profile);
    void speak(t('form_saved'));
  };

  // Offer apps that currently have notifications first, then the rest.
  const loadApps = async () => {
    const [all, active] = await Promise.all([getLaunchableApps(), getActiveNotifications().catch(() => [])]);
    const activePkgs = new Set(active.map(n => n.packageName));
    setApps(all.sort((a, b) => Number(activePkgs.has(b.packageName)) - Number(activePkgs.has(a.packageName)) || a.label.localeCompare(b.label)));
  };

  const toggleApp = (pkg: string, on: boolean) => {
    const set = new Set(settings.allowedNotificationApps);
    if (on) set.add(pkg);
    else set.delete(pkg);
    updateSettings({ allowedNotificationApps: [...set] });
  };

  const deleteAll = async () => {
    const ok = await dialog.ask({ message: t('delete_all_confirm'), yesLabel: t('delete'), danger: true });
    if (!ok.confirmed) return;
    await deleteAllReminders();
    await wipeAllData();
    await saveFormProfile({}).catch(() => {});
    setProfile({});
    updateSettings({ allowedNotificationApps: [] });
    void speak(t('data_deleted'));
  };

  const healthText =
    health === 'checking' ? '…' : health === 'ok' ? `✓ ${t('server_ok')}` : health === 'no_key' ? `⚠ ${t('server_no_key')}` : `✕ ${t('server_down')}`;

  const permLabel: Record<PermissionKind, string> = {
    mic: '🎤 Microphone',
    contacts: '👤 Contacts',
    notifications: '🔔 Notifications',
    location: '📍 Location',
    call: '📞 Phone calls',
    sms: '✉ SMS',
    contacts_write: '💾 Save contacts',
    call_log: '🕘 Call history',
  };

  const onOff = (v: boolean | undefined) => (v === undefined ? '' : t(v ? 'state_on' : 'state_off'));
  const permsGranted = perms ? Object.values(perms).filter(Boolean).length : 0;
  const wakeLabel = t(settings.wakeMode === 'off' ? 'wake_off' : settings.wakeMode === 'screen_on' ? 'wake_screen_on' : 'wake_always');
  const profileSaved = Object.values(profile).some(v => !!v?.trim());

  return (
    <Screen title={t('settings_title')} tab="settings">
      {/* The phone's own connections: open Android's switch (or say "turn off Wi-Fi"). */}
      <SettingsGroup>
        <SettingsRow icon="wifi" title={t('setting_wifi')} value={onOff(phone?.wifi)} onPress={() => { openSettingsPage('wifi').catch(() => {}); }} />
        <SettingsRow
          icon="signal"
          title={t('mobile_network')}
          value={phone ? (phone.network === 'mobile' ? t('connected') : phone.network === 'wifi' ? t('setting_wifi') : t('not_connected')) : ''}
          onPress={() => { openSettingsPage('mobile_data').catch(() => {}); }}
        />
        <SettingsRow icon="bluetooth" title={t('setting_bluetooth')} value={onOff(phone?.bluetooth)} onPress={() => { openSettingsPage('bluetooth').catch(() => {}); }} />
        <SettingsRow icon="sun" title={t('setting_display')} value={phone ? `${phone.brightness}%` : ''} onPress={() => { openSettingsPage('display').catch(() => {}); }} />
        <SettingsRow icon="sound" title={t('setting_sound')} value={phone ? t(`ringer_word_${phone.ringer}` as 'ringer_word_normal') : ''} onPress={() => { openSettingsPage('sound').catch(() => {}); }} />
      </SettingsGroup>

      {/* ROOSTER's own settings: each row opens its controls in place. */}
      <SettingsGroup>
        <SettingsRow
          icon="globe"
          title={t('language')}
          value={LANGUAGE_OPTIONS.find(o => o.code === settings.language)?.native}
          onPress={() => nav.navigate('Language', { fromSettings: true })}
        />
        <SettingsRow icon="person" title={t('accessibility')} onPress={() => nav.navigate('AccessibilitySetup', { fromSettings: true })} />
        <SettingsRow icon="waves" title={t('wake_title')} value={wakeLabel}>
          <Body muted>{t('wake_hint')}</Body>
          <OptionGroup
            label=""
            value={settings.wakeMode}
            onChange={changeWakeMode}
            options={[
              { value: 'off', label: t('wake_off') },
              { value: 'screen_on', label: t('wake_screen_on') },
              { value: 'always', label: t('wake_always') },
            ]}
          />
          <Body bold>{t(`wake_status_${wakeStatus}` as 'wake_status_off')}</Body>
          {settings.wakeMode !== 'off' && !overlayOk ? (
            <Banner text={t('wake_overlay_needed')} actionLabel={t('wake_overlay_allow')} onAction={openOverlaySettings} />
          ) : null}
          {settings.wakeMode !== 'off' && overlayOk ? <Body muted>✓ {t('wake_overlay_ok')}</Body> : null}
          {settings.wakeMode !== 'off' ? <Body muted>ⓘ {t('wake_reboot_note')}</Body> : null}
          <ToggleRow
            label={t('wake_island')}
            hint={t('wake_island_hint')}
            value={settings.wakeIsland}
            onChange={v => updateSettings({ wakeIsland: v })}
          />
          {settings.wakeIsland && overlayOk ? (
            <BigButton variant="secondary" label={t('island_try')} onPress={() => showIsland()} />
          ) : null}
          <ToggleRow
            label={t('speak_reminders')}
            hint={t('speak_reminders_hint')}
            value={settings.speakReminders}
            onChange={v => updateSettings({ speakReminders: v })}
          />
        </SettingsRow>
        <SettingsRow icon="bell" title={t('notif_access')} value={onOff(notifAccess)}>
          <Body muted>{t('notif_access_hint')}</Body>
          <BigButton variant="secondary" label={t('open_settings')} onPress={openNotificationAccessSettings} />
          {notifAccess ? (
            <>
              <Text style={{ fontSize: theme.font.body, fontWeight: theme.bold, color: c.text }}>{t('notif_allowed_apps')}</Text>
              {apps.length === 0 ? <BigButton compact variant="secondary" label={t('notif_allowed_apps')} onPress={loadApps} /> : null}
              {apps.slice(0, 25).map(a => (
                <ToggleRow
                  key={a.packageName}
                  label={a.label}
                  value={settings.allowedNotificationApps.includes(a.packageName)}
                  onChange={v => toggleApp(a.packageName, v)}
                />
              ))}
            </>
          ) : null}
        </SettingsRow>
        <SettingsRow icon="keyboard" title={t('wispr_title')} value={wispr?.current ? t('in_use') : wispr?.installed ? t('installed') : t('not_installed')}>
          <Body muted>{t('wispr_hint')}</Body>
          <Body bold>{`${wispr?.installed ? '✓' : '✕'} ${t('wispr_installed')}`}</Body>
          <Body bold>{`${wispr?.enabled ? '✓' : '✕'} ${t('wispr_enabled')}`}</Body>
          <Body bold>{`${wispr?.current ? '✓' : '✕'} ${t('wispr_current')}`}</Body>
          {!wispr?.installed ? <BigButton label={t('wispr_get')} onPress={() => { getWisprFlow().catch(() => {}); }} /> : null}
          {wispr?.installed && !wispr.enabled ? <BigButton label={t('wispr_turn_on')} onPress={openKeyboardSettings} /> : null}
          {wispr?.enabled && !wispr.current ? <BigButton variant="secondary" label={t('wispr_switch')} onPress={showKeyboardPicker} /> : null}
          <ToggleRow
            label={t('wispr_use_for_talk')}
            hint={t('wispr_use_for_talk_hint')}
            value={settings.dictation === 'wispr'}
            onChange={v => updateSettings({ dictation: v ? 'wispr' : 'rooster' })}
          />
        </SettingsRow>
        <SettingsRow icon="form" title={t('form_title')} value={profileSaved ? t('saved') : t('not_set')}>
          <Body muted>{t('form_hint')}</Body>
          {FORM_KEYS.map((k: FormKey) => (
            <Field
              key={k}
              label={t(`form_${k}` as 'form_name')}
              value={profile[k] ?? ''}
              onChangeText={v => setProfile(prev => ({ ...prev, [k]: v }))}
              keyboardType={k === 'phone' || k === 'pincode' ? 'phone-pad' : k === 'email' ? 'email-address' : 'default'}
              autoCapitalize={k === 'email' ? 'none' : 'words'}
              autoCorrect={false}
              placeholder={k === 'dob' ? '15/08/1955' : undefined}
            />
          ))}
          <Body muted>{t('form_dob_hint')}</Body>
          <BigButton label={t('form_save')} onPress={saveProfile} />
          <Heading>{t('form_autofill')}</Heading>
          <Body muted>{t('form_autofill_hint')}</Body>
          <Body bold>{autofillOn ? `✓ ${t('state_on')}` : `✕ ${t('state_off')}`}</Body>
          <BigButton variant="secondary" label={t('open_settings')} onPress={openAutofillSettings} />
        </SettingsRow>
        <SettingsRow icon="apps" title={t('voice_control_title')} value={onOff(voiceFillOn)}>
          <Body muted>{t('form_voice_hint')}</Body>
          <BigButton variant="secondary" label={t('open_settings')} onPress={openAccessibilitySettings} />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup>
        <SettingsRow icon="shield" title={t('permissions')} value={perms ? `${permsGranted}/${Object.keys(perms).length}` : ''}>
          {perms
            ? (Object.keys(permLabel) as PermissionKind[]).map(k => (
                <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Body>{permLabel[k]}</Body>
                  <Body bold>{perms[k] ? '✓' : '✕'}</Body>
                </View>
              ))
            : null}
          <BigButton variant="secondary" label={t('open_settings')} onPress={openAppSettings} />
        </SettingsRow>
        <SettingsRow icon="cloud" title={t('server')} value={health === 'ok' ? t('connected') : health === 'checking' || !health ? '…' : t('not_connected')}>
          <Body bold>{healthText}</Body>
          <Field label="URL" value={serverUrl} onChangeText={setServerUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
          <BigButton
            variant="secondary"
            label={t('server_check')}
            onPress={() => {
              const url = serverUrl.trim() || settings.serverUrl;
              updateSettings({ serverUrl: url });
              setHealth('checking');
              checkHealth(url).then(setHealth);
            }}
          />
          {health === 'down' ? <Banner text={t('ai_offline_hint')} /> : null}
        </SettingsRow>
        <SettingsRow icon="lock" title={t('privacy')}>
          <Body>{t('privacy_body')}</Body>
          <BigButton variant="danger" label={t('delete_all')} onPress={deleteAll} />
        </SettingsRow>
      </SettingsGroup>

      <Body muted>{t('version_note')}</Body>
    </Screen>
  );
}
