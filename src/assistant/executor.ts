import type { AppSettings } from '../accessibility/types';
import type { AskOptions, AskResult } from '../components/DialogProvider';
import type { TFunction, StringKey } from '../localization/i18n';
import { navigate } from '../navigation/navigationRef';
import { SPEECH_LOCALE, type ChatTurn, type IntentResult, type PhoneSetting, type Reminder, type ScreenName } from '../types';
import { factsRepo, notesRepo, remindersRepo, trustedRepo } from '../storage/repositories';
import {
  composeSms,
  findContactByNumber,
  getRecentUnknownCalls,
  invalidateContactsCache,
  saveContact,
  type RecentCall,
  getActiveNotifications,
  getDeviceContacts,
  getLaunchableApps,
  isNotificationAccessEnabled,
  launchApp,
  adjustVolume,
  fillFormOnScreen,
  getFormProfile,
  getNotesApps,
  isAccessibilityServiceEnabled,
  openAccessibilitySettings,
  mediaControl,
  autoToggleSetting,
  getDeviceStatus,
  openSettingsPage,
  openUrl,
  openWhatsAppChat,
  readScreen,
  setAutoRotate,
  setBrightness,
  setDoNotDisturb,
  setRingerMode,
  type DeviceStatus,
  type SettingsPage,
  playFromSearch,
  setFlashlight,
  webSearch,
  type LaunchableApp,
  type MediaAction,
  type VolumeAction,
  saveToNotesApp,
  setClockAlarm,
  setClockTimer,
  watchWhatsAppReplies,
} from '../services/device';
import { describeWhen, deleteReminder, ReminderInPastError, saveReminder, todaysReminders, upcomingReminders } from '../services/reminders';
import { getLastSpoken, stopSpeaking } from '../services/speech';
import { readMessages, respond } from '../services/assistantClient';
import { fuzzyFind, matchContact, type MatchableContact } from '../utils/contactMatch';
import { formatDateTime, formatLongDate, formatTime, parseLocalDateTime } from '../utils/dates';
import { cleanContactName, normalizeMobile, spellDigits, spokenDigits } from '../utils/phone';
import { needsConfirmation } from './policy';
import { ensurePermission } from './permissions';
import { callConfirmed, messageConfirmed } from './comms';
import { mentionsWhatsApp, parseOpenAndDo, parseOpenChat } from '../services/offlineParser';
import { findAppTarget, pickPlayer } from '../utils/mediaApps';

export type ExecContext = {
  t: TFunction;
  settings: AppSettings;
  ask: (o: AskOptions) => Promise<AskResult>;
  history: ChatTurn[];
  /** Text the user said, for general questions. */
  utterance: string;
  aiAvailable: boolean;
};

/** What the assistant should say afterwards. `silent` = nothing to say (e.g. stop). */
/** `listenAgain`: ROOSTER asked a question; if the user is talking, open the microphone for the answer. */
export type ExecResult = { say: string; silent?: boolean; draft?: Draft | null; listenAgain?: boolean; exit?: boolean };

/**
 * Multi-turn drafts: when information is missing we remember what we were doing,
 * so "Remind me to take my tablet" → "What time?" → "8 pm" works even offline.
 */
export type Draft =
  | { kind: 'reminder'; title?: string; type?: Reminder['type']; recurrence?: Reminder['recurrence'] }
  | { kind: 'sms'; contact: MatchableContact; channel?: MessageChannel }
  /** Saving a new contact: collecting the number (until 10 digits), then the name. `note` = where the number came from. */
  | { kind: 'contact'; stage: 'number' | 'name'; digits: string; note?: string; name?: string };

type MessageChannel = 'sms' | 'whatsapp';

const SCREEN_ROUTE: Record<ScreenName, Parameters<typeof navigate>[0]> = {
  home: 'Home',
  conversation: 'Conversation',
  reminders: 'Reminders',
  reader: 'Reader',
  emergency: 'Emergency',
  settings: 'Settings',
  accessibility: 'AccessibilitySetup',
};

async function confirm(ctx: ExecContext, r: IntentResult, message: string, danger = false): Promise<boolean> {
  if (!needsConfirmation(r.intent, ctx.settings.prefs.confirmationLevel, r.confidence)) return true;
  const res = await ctx.ask({
    message,
    danger,
    note: r.confidence < 0.6 && r.source === 'ai' ? ctx.t('low_confidence') : undefined,
  });
  return res.confirmed;
}

// ---------------------------------------------------------------------------- contacts

async function resolveContact(ctx: ExecContext, spokenName: string | undefined): Promise<MatchableContact | { error: string }> {
  const { t } = ctx;
  if (!spokenName) return { error: t('contact_not_found', { name: '' }) };
  const trusted = (await trustedRepo.all()).map(c => ({ id: c.id, name: c.name, phone: c.phone, relationship: c.relationship }));

  let device: MatchableContact[] = [];
  // Trusted contacts work without the contacts permission; only ask if we need the phone book.
  const quick = matchContact(spokenName, [], trusted);
  if (quick.kind !== 'single') {
    if (await ensurePermission('contacts', t, ctx.ask)) {
      try {
        device = await getDeviceContacts();
      } catch {
        device = [];
      }
    } else if (quick.kind === 'none') {
      return { error: t('contacts_needed') };
    }
  }

  const match = quick.kind === 'single' ? quick : matchContact(spokenName, device, trusted);
  if (match.kind === 'none') return { error: t('contact_not_found', { name: spokenName }) };
  if (match.kind === 'single') return match.contact;
  const pick = await ctx.ask({
    message: t('contact_which'),
    choices: match.candidates.map(c => `${c.name} (${c.phone.slice(-4)})`),
    speakIt: true,
  });
  if (!pick.confirmed || pick.choice === undefined) return { error: t('cancelled') };
  return match.candidates[pick.choice];
}

// ---------------------------------------------------------------------------- reminders

async function findReminder(ref: string | undefined): Promise<Reminder | null> {
  const all = await remindersRepo.all();
  if (!ref) return null;
  const hits = fuzzyFind(ref, all.map(r => ({ ...r, name: r.title })), 0.6);
  if (hits.length) return hits[0];
  const words = ref.toLowerCase().split(/\s+/).filter(w => w.length > 2);
  return all.find(r => words.some(w => r.title.toLowerCase().includes(w))) ?? null;
}

async function createReminder(ctx: ExecContext, r: IntentResult, draft: Draft | null): Promise<ExecResult> {
  const { t, settings } = ctx;
  const lang = settings.language;
  const p = r.parameters;
  const prior = draft?.kind === 'reminder' ? draft : undefined;
  const title = p.title?.trim() || prior?.title || 'Reminder';
  const type = p.reminder_type ?? prior?.type ?? 'task';
  const recurrence = p.recurrence ?? prior?.recurrence ?? 'none';
  const when = p.datetime ? parseLocalDateTime(p.datetime) : null;
  if (!when) {
    return { say: t('reminder_needs_time'), draft: { kind: 'reminder', title, type, recurrence } };
  }
  const localDateTime = p.datetime!.slice(0, 16);
  const whenText = describeWhen({ recurrence }, when, lang);
  if (!(await confirm(ctx, r, t('confirm_reminder', { title, when: whenText })))) return { say: t('cancelled') };
  await ensurePermission('notifications', t, ctx.ask);
  try {
    const { nextAt } = await saveReminder({ title, type, localDateTime, recurrence }, lang);
    return { say: t('reminder_created', { title, when: describeWhen({ recurrence }, nextAt, lang) }) };
  } catch (e) {
    if (e instanceof ReminderInPastError) return { say: t('reminder_in_past'), draft: { kind: 'reminder', title, type, recurrence } };
    return { say: t('action_failed') };
  }
}

// ---------------------------------------------------------------------------- main executor

export async function execute(ctx: ExecContext, r: IntentResult, draft: Draft | null): Promise<ExecResult> {
  const { t, settings } = ctx;
  const lang = settings.language;
  const p = r.parameters;

  // Saving a contact: the next sentence is (more of) the number, or the name.
  if (draft?.kind === 'contact' && r.intent !== 'stop_speaking' && r.intent !== 'emergency_help') {
    return continueContact(ctx, draft);
  }

  // Continue an SMS draft: the user's next sentence is the message body.
  if (draft?.kind === 'sms' && r.intent !== 'stop_speaking' && r.intent !== 'emergency_help') {
    const message = (r.intent === 'prepare_sms' && p.message) || ctx.utterance;
    return sendSms(ctx, draft.contact, message, draft.channel);
  }
  // A bare time after "what time?" arrives as create_reminder (offline) or unknown/general (AI).
  if (draft?.kind === 'reminder' && r.intent !== 'create_reminder' && r.intent !== 'stop_speaking' && r.intent !== 'emergency_help') {
    return { say: t('reminder_needs_time'), draft };
  }

  switch (r.intent) {
    case 'stop_speaking':
      stopSpeaking();
      return { say: '', silent: true };

    case 'exit_assistant':
      // "ROOSTER exit": say goodbye, then close (the floating face disappears / the app steps back).
      return { say: t('goodbye'), exit: true };

    case 'repeat_last_response': {
      const last = getLastSpoken();
      return { say: last || t('nothing_to_repeat') };
    }

    case 'general_question': {
      if (!ctx.aiAvailable) return { say: t('ai_offline_spoken') };
      try {
        const answer = await respond(settings.serverUrl, ctx.utterance, lang, settings.prefs.simplifiedLanguage, ctx.history);
        return { say: answer || r.natural_language_response || t('didnt_understand') };
      } catch {
        return { say: r.natural_language_response || t('ai_offline_spoken') };
      }
    }

    case 'create_reminder':
      return createReminder(ctx, r, draft);

    case 'update_reminder': {
      const existing = await findReminder(p.reminder_ref ?? p.title);
      if (!existing) return { say: t('reminder_not_found') };
      const when = p.datetime ? parseLocalDateTime(p.datetime) : parseLocalDateTime(existing.localDateTime);
      if (!when) return { say: t('reminder_needs_time') };
      const updated = {
        ...existing,
        title: p.title?.trim() || existing.title,
        localDateTime: p.datetime ? p.datetime.slice(0, 16) : existing.localDateTime,
        recurrence: p.recurrence ?? existing.recurrence,
      };
      const whenText = describeWhen(updated, when, lang);
      if (!(await confirm(ctx, r, t('confirm_reminder', { title: updated.title, when: whenText })))) return { say: t('cancelled') };
      try {
        const { nextAt } = await saveReminder(updated, lang);
        return { say: t('reminder_updated', { title: updated.title, when: describeWhen(updated, nextAt, lang) }) };
      } catch (e) {
        return { say: e instanceof ReminderInPastError ? t('reminder_in_past') : t('action_failed') };
      }
    }

    case 'delete_reminder': {
      const existing = await findReminder(p.reminder_ref ?? p.title);
      if (!existing) return { say: t('reminder_not_found') };
      if (!(await confirm(ctx, r, t('confirm_delete_reminder', { title: existing.title }), true))) return { say: t('cancelled') };
      await deleteReminder(existing.id);
      return { say: t('reminder_deleted') };
    }

    case 'list_reminders': {
      const next = await upcomingReminders(3);
      if (!next.length) return { say: t('reminders_list_none') };
      return { say: `${t('reminders_list_intro')} ${next.map(x => `${x.reminder.title}, ${describeWhen(x.reminder, x.at, lang)}`).join('. ')}.` };
    }

    case 'daily_summary': {
      const today = await todaysReminders();
      if (!today.length) return { say: t('summary_none') };
      const items = today.map(x => `${formatTime(x.at, lang)}, ${x.reminder.title}`).join('. ');
      return { say: `${t('summary_intro', { count: today.length })} ${items}.` };
    }

    case 'play_media':
      return playMedia(ctx, r);

    case 'search_app':
      return searchApp(ctx, r);

    case 'media_control': {
      const c = p.control ?? 'pause';
      const volume: Record<string, VolumeAction> = {
        volume_up: 'up', volume_down: 'down', mute: 'mute', unmute: 'unmute', volume_max: 'max',
      };
      if (volume[c]) {
        const level = await adjustVolume(volume[c]).catch(() => null);
        // Android shows the volume bar and the sound itself changes, so nothing needs to be said.
        return level === null ? { say: t('action_failed') } : { say: '', silent: true };
      }
      mediaControl(c as MediaAction);
      return { say: '', silent: true };
    }

    case 'get_directions': {
      const place = p.query?.trim();
      if (!place) return { say: t('directions_needs_place') };
      if (!(await confirm(ctx, r, t('confirm_directions', { place })))) return { say: t('cancelled') };
      const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}`;
      const ok = await openUrl(url, 'com.google.android.apps.maps');
      return { say: ok ? t('directions_opened', { place }) : t('action_failed') };
    }

    case 'flashlight': {
      const on = p.state !== 'off';
      const ok = await setFlashlight(on);
      return { say: ok ? t(on ? 'flashlight_on' : 'flashlight_off') : t('flashlight_failed') };
    }

    case 'fill_form':
      return fillForm(ctx);

    case 'set_alarm':
      return setAlarm(ctx, r);

    case 'set_timer': {
      const seconds = p.duration_seconds;
      if (!seconds || seconds < 1) return { say: t('timer_needs_length') };
      const duration = formatDuration(seconds, t);
      if (!(await confirm(ctx, r, t('confirm_timer', { duration })))) return { say: t('cancelled') };
      const ok = await setClockTimer(seconds, p.title?.trim() ?? '');
      return { say: ok ? t('timer_set', { duration }) : t('clock_failed') };
    }

    case 'create_note':
      return createNote(ctx, r);

    case 'search_notes': {
      const found = await notesRepo.search(p.query ?? ctx.utterance);
      if (!found.length) return { say: t('notes_none') };
      return { say: t('notes_found', { count: found.length, first: found[0].text }) };
    }

    case 'remember_fact': {
      const text = (p.fact ?? '').trim();
      if (!text) return { say: t('didnt_understand') };
      if (!(await confirm(ctx, r, t('confirm_fact', { text })))) return { say: t('cancelled') };
      await factsRepo.add(text);
      return { say: t('fact_saved') };
    }

    case 'read_text':
      if (!(await confirm(ctx, r, t('confirm_navigate', { screen: t('screen_reader') })))) return { say: t('cancelled') };
      navigate('Reader', { autoCapture: true });
      return { say: t('opening_reader') };

    case 'emergency_help':
      // The Emergency screen runs the visible countdown with a large Cancel button; nothing is sent without confirmation.
      navigate('Emergency', { startSos: true });
      return { say: t('opening_emergency') };

    case 'call_contact': {
      const c = await resolveContact(ctx, p.contact_name);
      if ('error' in c) return { say: c.error };
      if (!(await confirm(ctx, r, t('confirm_call', { name: c.name })))) return { say: t('cancelled') };
      return { say: await callConfirmed(c.name, c.phone, t, ctx.ask) };
    }

    case 'prepare_sms': {
      const c = await resolveContact(ctx, p.contact_name);
      if ('error' in c) return { say: c.error };
      // Trust the user's own words too, in case the AI left the channel out.
      const channel: MessageChannel = p.channel === 'whatsapp' || mentionsWhatsApp(ctx.utterance) ? 'whatsapp' : 'sms';
      if (!p.message?.trim()) return { say: t('confirm_sms_no_text', { name: c.name }), draft: { kind: 'sms', contact: c, channel } };
      return sendSms(ctx, c, p.message, channel);
    }

    case 'save_contact':
      return startSaveContact(ctx, r);

    case 'open_chat': {
      if (!p.contact_name?.trim()) return { say: t('open_chat_who') };
      const c = await resolveContact(ctx, p.contact_name);
      if ('error' in c) return { say: c.error };
      // Only opens the conversation; nothing is typed or sent, so no confirmation is needed.
      if (p.channel === 'sms') {
        return { say: (await composeSms([c.phone], '')) ? t('sms_chat_opened', { name: c.name }) : t('action_failed') };
      }
      const opened = await openWhatsAppChat(c.phone, '');
      if (opened === 'opened') return { say: t('whatsapp_chat_opened', { name: c.name }) };
      return { say: t(opened === 'bad_number' ? 'whatsapp_bad_number' : 'whatsapp_not_installed', { name: c.name }) };
    }

    case 'open_application': {
      const name = p.app_name?.trim();
      if (!name) return { say: t('didnt_understand') };
      // "open WhatsApp chat with Ravi" is a chat, not just the app.
      const chat = parseOpenChat(ctx.utterance);
      if (chat) return execute(ctx, { ...chat, confidence: r.confidence, source: r.source }, null);
      // "open Spotify and play X" must search/play, not just open the app.
      const compound = parseOpenAndDo(ctx.utterance) ?? parseOpenAndDo(`open ${name}`);
      if (compound) return execute(ctx, { ...compound, confidence: r.confidence, source: r.source }, null);
      const apps = await getLaunchableApps();
      const hits = fuzzyFind(name, apps.map(a => ({ ...a, name: a.label })));
      if (!hits.length) return { say: t('app_not_found', { app: name }) };
      let app = hits[0];
      if (hits.length > 1) {
        const pick = await ctx.ask({ message: t('contact_which'), choices: hits.slice(0, 4).map(h => h.label), speakIt: true });
        if (!pick.confirmed || pick.choice === undefined) return { say: t('cancelled') };
        app = hits[pick.choice];
      }
      if (!(await confirm(ctx, r, t('confirm_open_app', { app: app.label })))) return { say: t('cancelled') };
      const ok = await launchApp(app.packageName);
      return { say: ok ? t('app_opened', { app: app.label }) : t('action_failed') };
    }

    case 'navigate': {
      const screen = p.screen ?? 'home';
      const label = t(`screen_${screen}` as StringKey);
      if (!(await confirm(ctx, r, t('confirm_navigate', { screen: label })))) return { say: t('cancelled') };
      navigate(SCREEN_ROUTE[screen]);
      return { say: label };
    }

    case 'read_notifications': {
      if (!(await isNotificationAccessEnabled())) {
        navigate('Settings');
        return { say: t('notifications_access_needed') };
      }
      const allowed = settings.allowedNotificationApps;
      if (!allowed.length) {
        navigate('Settings');
        return { say: t('notif_access_hint') };
      }
      const list = (await getActiveNotifications()).filter(n => allowed.includes(n.packageName)).slice(0, 5);
      if (!list.length) return { say: t('notifications_none') };
      const items = list.map(n => `${n.app}. ${n.title}. ${n.text}`).join('. ');
      // Translate into the user's language when the AI is reachable; otherwise read them as they are.
      const spoken = ctx.aiAvailable
        ? await readMessages(settings.serverUrl, list.map(n => `${n.app} | ${n.title}: ${n.text}`).join('\n'), lang, 'notifications').catch(() => undefined)
        : undefined;
      return { say: `${t('notifications_intro', { count: list.length })} ${spoken ?? items}` };
    }

    case 'read_screen':
      return readScreenAloud(ctx, r);

    case 'device_setting':
      return changePhoneSetting(ctx, r);

    case 'device_status':
      return phoneStatus(ctx, r);

    case 'unknown':
    default:
      return { say: r.natural_language_response || t('didnt_understand') };
  }
}

// ---------------------------------------------------------------------------- media & search

async function installedPackages(): Promise<{ apps: LaunchableApp[]; set: Set<string> }> {
  const apps = await getLaunchableApps().catch(() => [] as LaunchableApp[]);
  return { apps, set: new Set(apps.map(a => a.packageName)) };
}

/** An installed app the user named that ROOSTER has no special support for ("play X on Hotstar"). */
function findInstalledApp(apps: LaunchableApp[], spoken: string): LaunchableApp | undefined {
  return fuzzyFind(spoken, apps.map(a => ({ ...a, name: a.label })))[0];
}

/**
 * Starts playback in the named (or best installed) media app. Apps that support play-from-search
 * start playing straight away; otherwise their search results open for the user to pick.
 */
async function playMedia(ctx: ExecContext, r: IntentResult): Promise<ExecResult> {
  const { t } = ctx;
  const p = r.parameters;
  const query = p.query?.trim();
  if (!query) return { say: t('play_needs_query') };
  const { apps, set } = await installedPackages();
  const named = p.app_name?.trim() || undefined;
  const target = findAppTarget(named) ?? (named ? undefined : pickPlayer(set));

  if (!target) {
    const other = named ? findInstalledApp(apps, named) : undefined;
    if (!other) return { say: named ? t('app_not_found', { app: named }) : t('no_player_app') };
    if (!(await confirm(ctx, r, t('confirm_play', { query, app: other.label })))) return { say: t('cancelled') };
    if (await playFromSearch(other.packageName, query)) return { say: t('play_requested', { app: other.label, query }) };
    return { say: (await launchApp(other.packageName)) ? t('app_opened_search_yourself', { app: other.label, query }) : t('action_failed') };
  }
  if (target.kind === 'web') return searchApp(ctx, r);
  if (target.packageName && !set.has(target.packageName)) {
    if (!target.webFallback || !target.searchUrl) return { say: t('app_not_installed', { app: target.label }) };
    const ok = await openUrl(target.searchUrl(query));
    return { say: ok ? t('app_missing_opened_web', { app: target.label, query }) : t('action_failed') };
  }
  if (!(await confirm(ctx, r, t('confirm_play', { query, app: target.label })))) return { say: t('cancelled') };
  // Apps differ: some start playing, some only show results, so never claim it is playing.
  if (target.canPlay && target.packageName && (await playFromSearch(target.packageName, query))) {
    return { say: t('play_requested', { app: target.label, query }) };
  }
  const ok = target.searchUrl ? await openUrl(target.searchUrl(query), target.packageName) : await launchApp(target.packageName!);
  return { say: ok ? t('play_search_fallback', { app: target.label, query }) : t('action_failed') };
}

/** Search results in the named app (YouTube, Amazon, Maps...), or Google when no app is named. */
async function searchApp(ctx: ExecContext, r: IntentResult): Promise<ExecResult> {
  const { t } = ctx;
  const p = r.parameters;
  const query = p.query?.trim();
  if (!query) return { say: t('search_needs_query') };
  const named = p.app_name?.trim() || undefined;
  const target = findAppTarget(named);

  if (!named || (target?.kind === 'web' && !target.searchUrl)) {
    if (!(await confirm(ctx, r, t('confirm_search', { query, app: 'Google' })))) return { say: t('cancelled') };
    return { say: (await webSearch(query)) ? t('search_opened', { app: 'Google', query }) : t('action_failed') };
  }
  const { apps, set } = await installedPackages();
  if (!target) {
    const other = findInstalledApp(apps, named);
    if (!other) return { say: t('app_not_found', { app: named }) };
    return { say: (await launchApp(other.packageName)) ? t('app_opened_search_yourself', { app: other.label, query }) : t('action_failed') };
  }
  if (!target.searchUrl) return { say: t('app_not_installed', { app: target.label }) };
  const installed = !target.packageName || set.has(target.packageName);
  if (!installed && !target.webFallback) return { say: t('app_not_installed', { app: target.label }) };
  if (!(await confirm(ctx, r, t('confirm_search', { query, app: target.label })))) return { say: t('cancelled') };
  const ok = await openUrl(target.searchUrl(query), installed ? target.packageName : '');
  return { say: ok ? t('search_opened', { app: target.label, query }) : t('action_failed') };
}

// ---------------------------------------------------------------------------- saving a new contact

const CANCEL = /^(?:cancel|stop|no|never ?mind|leave it|forget it|रहने दो|रद्द करो|छोड़ो|नहीं|ಬೇಡ|ರದ್ದು|ಬಿಡು)\b/i;

const CALL_TYPE_WORD: Record<RecentCall['type'], StringKey> = {
  missed: 'call_type_missed', incoming: 'call_type_incoming', outgoing: 'call_type_outgoing', rejected: 'call_type_missed', other: 'call_type_any',
};

/** "Missed call at 4:10 pm today": the time is said before anything is saved. */
function describeCall(c: RecentCall, ctx: ExecContext): string {
  const when = new Date(c.date);
  const today = new Date();
  const sameDay = when.toDateString() === today.toDateString();
  const time = sameDay ? `${formatTime(when, ctx.settings.language)}, ${ctx.t('today')}` : formatDateTime(when, ctx.settings.language);
  return ctx.t('recent_call_line', { type: ctx.t(CALL_TYPE_WORD[c.type]), time });
}

/** Start saving: a number said in the same sentence, a recent call, or ask for the number. */
async function startSaveContact(ctx: ExecContext, r: IntentResult): Promise<ExecResult> {
  const { t } = ctx;
  const p = r.parameters;
  if (p.source === 'recent') {
    if (!(await ensurePermission('call_log', t, ctx.ask))) return { say: t('cancelled') };
    const calls = await getRecentUnknownCalls(20).catch(() => [] as RecentCall[]);
    const want = p.call_type && p.call_type !== 'any' ? p.call_type : null;
    const call = calls.find(c => !want || c.type === want || (want === 'missed' && c.type === 'rejected'));
    if (!call) return { say: t('recent_call_none') };
    const digits = normalizeMobile(call.number.replace(/\D/g, ''));
    const note = describeCall(call, ctx);
    if (p.contact_name?.trim()) return confirmAndSave(ctx, digits, cleanContactName(p.contact_name), note);
    return {
      say: t('recent_call_ask_name', { call: note, number: spellDigits(digits) }),
      draft: { kind: 'contact', stage: 'name', digits, note },
      listenAgain: true,
    };
  }
  const digits = normalizeMobile(spokenDigits(p.phone ?? ''));
  if (digits.length === 10) {
    if (p.contact_name?.trim()) return confirmAndSave(ctx, digits, cleanContactName(p.contact_name));
    return askContactName(ctx, digits);
  }
  // A name said first ("add Ravi to my contacts") is kept, so it isn't asked again after the number.
  const name = p.contact_name?.trim() ? cleanContactName(p.contact_name) : undefined;
  return {
    say: name ? t('contact_ask_number_for', { name }) : t('contact_ask_number'),
    draft: { kind: 'contact', stage: 'number', digits: digits.length < 10 ? digits : '', name },
    listenAgain: true,
  };
}

async function askContactName(ctx: ExecContext, digits: string, note?: string): Promise<ExecResult> {
  const { t } = ctx;
  const existing = await findContactByNumber(digits);
  if (existing) return { say: t('contact_exists', { name: existing.name, number: spellDigits(digits) }) };
  return { say: t('contact_ask_name', { number: spellDigits(digits) }), draft: { kind: 'contact', stage: 'name', digits, note }, listenAgain: true };
}

/** The user's answer while saving a contact: more digits until there are 10, then the name. */
async function continueContact(ctx: ExecContext, draft: Extract<Draft, { kind: 'contact' }>): Promise<ExecResult> {
  const { t } = ctx;
  const said = ctx.utterance.trim();
  if (CANCEL.test(said)) return { say: t('cancelled') };

  if (draft.stage === 'number') {
    const more = spokenDigits(said);
    if (!more) return { say: t('contact_no_digits'), draft, listenAgain: true };
    const digits = normalizeMobile(draft.digits + more);
    if (digits.length > 10) return { say: t('contact_too_many'), draft: { ...draft, digits: '' }, listenAgain: true };
    if (digits.length < 10) {
      // Keep waiting: read back what we have and how many are left.
      return {
        say: t('contact_need_more', { have: spellDigits(digits), left: 10 - digits.length }),
        draft: { ...draft, digits },
        listenAgain: true,
      };
    }
    if (draft.name) return confirmAndSave(ctx, digits, draft.name, draft.note);
    return askContactName(ctx, digits, draft.note);
  }

  const name = cleanContactName(said);
  if (!name) return { say: t('contact_ask_name_again'), draft, listenAgain: true };
  return confirmAndSave(ctx, draft.digits, name, draft.note);
}

/** Says the number (and the call's time) and the name, and saves only after a yes. */
async function confirmAndSave(ctx: ExecContext, digits: string, name: string, note?: string): Promise<ExecResult> {
  const { t } = ctx;
  const existing = await findContactByNumber(digits);
  if (existing) return { say: t('contact_exists', { name: existing.name, number: spellDigits(digits) }) };
  const message = `${note ? `${note}. ` : ''}${t('contact_confirm', { name, number: spellDigits(digits) })}`;
  const ok = await ctx.ask({ message, speakIt: true });
  if (!ok.confirmed) return { say: t('cancelled') };
  if (!(await ensurePermission('contacts_write', t, ctx.ask))) return { say: t('cancelled') };
  const res = await saveContact(name, digits);
  if (res === 'ok') {
    invalidateContactsCache();
    return { say: t('contact_saved', { name, number: spellDigits(digits) }) };
  }
  return { say: t('action_failed') };
}

// ---------------------------------------------------------------------------- phone settings & status

/** Settings whose current on/off state ROOSTER can read, to avoid opening a page for nothing. */
const STATUS_KEY: Partial<Record<PhoneSetting, keyof DeviceStatus>> = {
  wifi: 'wifi', bluetooth: 'bluetooth', location: 'location', airplane_mode: 'airplane', battery_saver: 'batterySaver',
};
/** Settings with a quick panel (a pop-up with the switch) rather than a full settings page. */
const HAS_PANEL = new Set<PhoneSetting>(['wifi', 'mobile_data', 'nfc']);

/**
 * Where each switch lives and the titles it has on different phones (AOSP, OnePlus/Oppo, Samsung...)
 * and phone languages. ROOSTER's accessibility service finds the row with one of these titles.
 */
const AUTO_TOGGLE: Partial<Record<PhoneSetting, { page: SettingsPage; labels: string[] }>> = {
  wifi: { page: 'wifi', labels: ['Wi-Fi', 'WLAN', 'Use Wi-Fi', 'वाई-फ़ाई', 'वाई-फाई', 'ವೈ-ಫೈ'] },
  mobile_data: { page: 'mobile_data', labels: ['Mobile data', 'Cellular data', 'मोबाइल डेटा', 'ಮೊಬೈಲ್ ಡೇಟಾ'] },
  bluetooth: { page: 'bluetooth', labels: ['Bluetooth', 'Use Bluetooth', 'ब्लूटूथ', 'ಬ್ಲೂಟೂತ್'] },
  airplane_mode: { page: 'airplane_mode', labels: ['Airplane mode', 'Aeroplane mode', 'Flight mode', 'हवाई जहाज़ मोड', 'फ़्लाइट मोड', 'ಏರ್‌ಪ್ಲೇನ್ ಮೋಡ್'] },
  location: { page: 'location', labels: ['Location Services', 'Use location', 'Location', 'लोकेशन', 'ಸ್ಥಳ'] },
  hotspot: { page: 'hotspot', labels: ['Personal hotspot', 'Wi-Fi hotspot', 'Mobile Hotspot', 'Portable hotspot', 'Hotspot'] },
  battery_saver: { page: 'battery_saver', labels: ['Power saving mode', 'Battery Saver', 'Use Battery Saver', 'Power saving'] },
  nfc: { page: 'nfc', labels: ['NFC', 'Use NFC'] },
  dark_mode: { page: 'dark_mode', labels: ['Dark mode', 'Dark theme', 'Use Dark theme'] },
};

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Brightness, auto-rotate, silent/vibrate and Do Not Disturb change directly (after a one-time
 * permission). Everything else Android reserves for the user: ROOSTER opens the switch for them.
 */
async function changePhoneSetting(ctx: ExecContext, r: IntentResult): Promise<ExecResult> {
  const { t } = ctx;
  const setting = r.parameters.setting ?? 'settings';
  const state = r.parameters.state;
  const name = t(`setting_${setting}` as StringKey);
  const onOff = state === 'on' || state === 'off' ? state : undefined;

  switch (setting) {
    case 'brightness': {
      if (state !== 'up' && state !== 'down' && state !== 'max' && state !== 'min' && state !== 'auto') break;
      const level = await setBrightness(state);
      if (level < 0) {
        await openSettingsPage('write_settings');
        return { say: t('needs_write_settings') };
      }
      return { say: state === 'auto' ? t('brightness_auto') : t('brightness_set', { level }) };
    }
    case 'auto_rotate': {
      if (!onOff) break;
      const res = await setAutoRotate(onOff === 'on');
      if (res === 'no_permission') {
        await openSettingsPage('write_settings');
        return { say: t('needs_write_settings') };
      }
      return { say: res === 'ok' ? t(onOff === 'on' ? 'rotate_on' : 'rotate_off') : t('action_failed') };
    }
    case 'ringer': {
      const mode = state === 'silent' || state === 'vibrate' ? state : 'normal';
      const res = await setRingerMode(mode);
      if (res === 'no_permission') {
        await openSettingsPage('dnd_access');
        return { say: t('needs_dnd_access') };
      }
      return { say: res === 'ok' ? t(`ringer_${mode}` as StringKey) : t('action_failed') };
    }
    case 'do_not_disturb': {
      if (!onOff) break;
      const res = await setDoNotDisturb(onOff === 'on');
      if (res === 'no_permission') {
        await openSettingsPage('dnd_access');
        return { say: t('needs_dnd_access') };
      }
      return { say: t(onOff === 'on' ? 'dnd_on' : 'dnd_off') };
    }
    default: {
      const key = STATUS_KEY[setting];
      const stateWord = onOff ? t(`state_${onOff}`) : '';
      if (key && onOff) {
        const now = await getDeviceStatus().catch(() => null);
        if (now && now[key] === (onOff === 'on')) return { say: t('setting_already', { name, state: stateWord }) };
      }
      const auto = AUTO_TOGGLE[setting];
      if (auto && onOff) {
        // Airplane mode stops calls and SOS messages: always ask first.
        if (setting === 'airplane_mode' && onOff === 'on') {
          const ok = await ctx.ask({ message: t('confirm_airplane_on'), danger: true });
          if (!ok.confirmed) return { say: t('cancelled') };
        }
        // Hands-free: ROOSTER flips the switch itself and comes back.
        const res = await autoToggleSetting(auto.page, auto.labels, onOff === 'on').catch(() => 'failed' as const);
        if (res === 'already') return { say: t('setting_already', { name, state: stateWord }) };
        if (res === 'done') {
          if (key) {
            await wait(1200);
            const after = await getDeviceStatus().catch(() => null);
            if (after && after[key] !== (onOff === 'on')) return { say: t('setting_not_confirmed', { name }) };
          }
          return { say: t('setting_switched', { name, state: stateWord }) };
        }
        if (res === 'not_enabled') {
          // Fall back to opening the switch, and say how to make it hands-free.
          if (!(await openSettingsPage(auto.page))) return { say: t('action_failed') };
          const tap = t(HAS_PANEL.has(setting) ? 'setting_panel_tap' : 'setting_page_tap', { name, state: stateWord });
          return { say: `${tap} ${t('auto_toggle_hint')}` };
        }
        // not_found / failed: this phone's page looks different. Leave the switch open for the user.
      }
    }
  }
  // Open the panel or page with the switch for the user.
  const page: SettingsPage = setting === 'brightness' || setting === 'auto_rotate' ? 'display' : setting;
  if (!(await openSettingsPage(page))) return { say: t('action_failed') };
  if (!onOff) return { say: t('settings_page_opened', { name }) };
  return { say: t(HAS_PANEL.has(setting) ? 'setting_panel_tap' : 'setting_page_tap', { name, state: t(`state_${onOff}`) }) };
}

/** Battery, connection, on/off state of a setting, time and date — all answered on the phone. */
async function phoneStatus(ctx: ExecContext, r: IntentResult): Promise<ExecResult> {
  const { t, settings } = ctx;
  const what = r.parameters.status_of ?? 'all';
  const lang = settings.language;
  if (what === 'time') return { say: t('status_time', { time: formatTime(new Date(), lang) }) };
  if (what === 'date') return { say: t('status_date', { date: formatLongDate(new Date(), lang) }) };
  const st = await getDeviceStatus().catch(() => null);
  if (!st) return { say: t('action_failed') };
  const onOff = (v: boolean) => t(v ? 'state_on' : 'state_off');
  const battery = t(st.charging ? 'status_battery_charging' : 'status_battery', { level: st.battery });
  const network = st.online
    ? t('status_online', { via: t(st.network === 'wifi' ? 'setting_wifi' : 'setting_mobile_data') })
    : t('status_offline');
  const line = (s: PhoneSetting, v: boolean) => t('status_onoff', { name: t(`setting_${s}` as StringKey), state: onOff(v) });
  switch (what) {
    case 'battery': return { say: battery };
    case 'network': return { say: network };
    case 'wifi': return { say: `${line('wifi', st.wifi)} ${network}` };
    case 'bluetooth': return { say: line('bluetooth', st.bluetooth) };
    case 'location': return { say: line('location', st.location) };
    case 'airplane_mode': return { say: line('airplane_mode', st.airplane) };
    case 'ringer': return { say: t(`ringer_${st.ringer}` as StringKey) };
    case 'brightness': return { say: t('status_brightness', { level: st.brightness }) };
    default: return { say: `${battery} ${network} ${line('bluetooth', st.bluetooth)}` };
  }
}

// ---------------------------------------------------------------------------- reading messages on screen

/**
 * "Read this message": reads the chat/SMS open behind ROOSTER and speaks the messages, translated
 * into the user's language (or the one they named). Without the AI it reads the newest lines as they are.
 */
async function readScreenAloud(ctx: ExecContext, r: IntentResult): Promise<ExecResult> {
  const { t, settings } = ctx;
  if (!(await isAccessibilityServiceEnabled().catch(() => false))) {
    openAccessibilitySettings();
    return { say: t('read_screen_needs_access') };
  }
  const screen = await readScreen().catch(() => ({ error: 'failed' as const }));
  if ('error' in screen) {
    if (screen.error === 'not_enabled') {
      openAccessibilitySettings();
      return { say: t('read_screen_needs_access') };
    }
    if (screen.error === 'failed') return { say: t('action_failed') };
    return { say: t('read_screen_nothing_open') };
  }
  if (!screen.lines.length) return { say: t('read_screen_no_messages') };
  const target = r.parameters.target_language ?? settings.language;
  if (ctx.aiAvailable) {
    try {
      const spoken = await readMessages(settings.serverUrl, screen.lines.join('\n'), target, 'screen');
      return { say: spoken ?? t('read_screen_no_messages') };
    } catch {
      // fall through to reading the text as it is
    }
  }
  const tail = screen.lines.slice(-6).join('. ').slice(-700);
  return { say: `${t('read_screen_untranslated')} ${tail}` };
}

// ---------------------------------------------------------------------------- form filling

const FIELD_LABEL: Record<string, StringKey> = {
  name: 'form_name', first_name: 'form_first_name', last_name: 'form_last_name', phone: 'form_phone',
  email: 'form_email', address: 'form_address', city: 'form_city', state: 'form_state',
  pincode: 'form_pincode', dob: 'form_dob',
};

/** "Fill this form": fills the app behind ROOSTER with the user's saved details, then says what it filled. */
async function fillForm(ctx: ExecContext): Promise<ExecResult> {
  const { t } = ctx;
  const profile = await getFormProfile().catch(() => ({}));
  if (!Object.keys(profile).length) {
    navigate('Settings');
    return { say: t('form_fill_needs_profile') };
  }
  if (!(await isAccessibilityServiceEnabled().catch(() => false))) {
    openAccessibilitySettings();
    return { say: t('form_fill_needs_access') };
  }
  const res = await fillFormOnScreen().catch(() => ({ error: 'failed' as const }));
  if ('error' in res) {
    if (res.error === 'no_window' || res.error === 'rooster_in_front') return { say: t('form_fill_no_form') };
    if (res.error === 'not_enabled') {
      openAccessibilitySettings();
      return { say: t('form_fill_needs_access') };
    }
    return { say: t('action_failed') };
  }
  if (!res.filled.length) return { say: t('form_fill_nothing') };
  const fields = [...new Set(res.filled.map(f => t(FIELD_LABEL[f.key] ?? 'form_name')))].join(', ');
  return { say: t('form_filled', { count: res.filled.length, fields }) };
}

// ---------------------------------------------------------------------------- clock app & notes app

/** Sets the alarm in the phone's own Clock app, where the user can see and change it. */
async function setAlarm(ctx: ExecContext, r: IntentResult): Promise<ExecResult> {
  const { t, settings } = ctx;
  const p = r.parameters;
  const when = p.datetime ? parseLocalDateTime(p.datetime) : null;
  if (!when) return { say: t('alarm_needs_time') };
  const recurrence = p.recurrence ?? 'none';
  // Clock alarms have no date: a one-time alarm rings at the next matching time.
  if (recurrence === 'none' && when.getTime() - Date.now() > 24 * 3600_000) return { say: t('alarm_too_far') };
  const days = recurrence === 'daily' ? [1, 2, 3, 4, 5, 6, 7] : recurrence === 'weekly' ? [when.getDay() + 1] : [];
  const whenText = describeWhen({ recurrence }, when, settings.language);
  if (!(await confirm(ctx, r, t('confirm_alarm', { when: whenText })))) return { say: t('cancelled') };
  const ok = await setClockAlarm(when.getHours(), when.getMinutes(), p.title?.trim() ?? '', days);
  return { say: ok ? t('alarm_set', { when: whenText }) : t('clock_failed') };
}

/** "1 hour 5 minutes", "30 seconds" in the user's language. */
function formatDuration(seconds: number, t: TFunction): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} ${t(h === 1 ? 'unit_hour' : 'unit_hours')}`);
  if (m) parts.push(`${m} ${t(m === 1 ? 'unit_minute' : 'unit_minutes')}`);
  if (s || !parts.length) parts.push(`${s} ${t(s === 1 ? 'unit_second' : 'unit_seconds')}`);
  return parts.join(' ');
}

/**
 * Puts the note into the phone's notes app (Keep, OnePlus Notes, ...). Asks which app the first time
 * there is more than one, then remembers it. Only if no notes app exists is the note kept in ROOSTER.
 */
async function createNote(ctx: ExecContext, r: IntentResult): Promise<ExecResult> {
  const { t } = ctx;
  const text = (r.parameters.note_text ?? '').trim();
  if (!text) return { say: t('note_needs_text') };
  const apps = await getNotesApps().catch(() => []);
  if (!apps.length) {
    if (!(await confirm(ctx, r, t('confirm_note', { text })))) return { say: t('cancelled') };
    await notesRepo.add(text);
    return { say: t('notes_app_missing') };
  }
  let app = apps.find(a => a.preferred) ?? (apps.length === 1 ? apps[0] : undefined);
  if (!app) {
    const pick = await ctx.ask({ message: t('notes_app_which'), choices: apps.slice(0, 4).map(a => a.label), speakIt: true });
    if (!pick.confirmed || pick.choice === undefined) return { say: t('cancelled') };
    app = apps[pick.choice];
  }
  if (!(await confirm(ctx, r, t('confirm_note_app', { app: app.label, text })))) return { say: t('cancelled') };
  const ok = await saveToNotesApp(app.packageName, text);
  return { say: ok ? t('note_app_opened', { app: app.label }) : t('action_failed') };
}

async function sendSms(ctx: ExecContext, contact: MatchableContact, message: string, channel: MessageChannel = 'sms'): Promise<ExecResult> {
  const { t } = ctx;
  const text = message.trim();
  if (!text) return { say: t('confirm_sms_no_text', { name: contact.name }), draft: { kind: 'sms', contact, channel } };
  const confirmKey = channel === 'whatsapp' ? 'confirm_whatsapp' : 'confirm_sms';
  const res = await ctx.ask({ message: t(confirmKey, { name: contact.name, message: text }) });
  if (!res.confirmed) return { say: t('cancelled') };
  if (channel === 'whatsapp') {
    // Opens the chat with the text typed; the user presses send in WhatsApp.
    const opened = await openWhatsAppChat(contact.phone, text);
    if (opened === 'opened') {
      // Read their reply aloud when it arrives (only this person, only for a while).
      watchWhatsAppReplies(contact.name, SPEECH_LOCALE[ctx.settings.language], t('whatsapp_reply'));
      const canHear = await isNotificationAccessEnabled().catch(() => false);
      return { say: t(canHear ? 'whatsapp_opened' : 'whatsapp_opened_no_access', { name: contact.name }) };
    }
    return { say: t(opened === 'bad_number' ? 'whatsapp_bad_number' : 'whatsapp_not_installed', { name: contact.name }) };
  }
  const out = await messageConfirmed([contact], text, t, ctx.ask);
  return { say: out.say };
}
