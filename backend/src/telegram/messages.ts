import { config } from '../config';
import { describeFilters } from '../services/user-filters';
import type { Housing, ScanEventType, UserFilters } from '../types/domain.types';
import type { InlineButton, SendMessageOptions } from './client';

/** Pure builders for every message the bot sends (Telegram HTML parse mode). */

export interface OutgoingMessage {
  text: string;
  options: SendMessageOptions;
  /** Optional picture: sent with sendPhoto, the text becoming its caption. */
  photo?: string;
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function euros(value: number): string {
  return `${Math.round(value).toLocaleString('fr-FR')} €`;
}

function surface(h: Housing): string {
  if (h.surfaceMin == null && h.surfaceMax == null) return '';
  if (h.surfaceMin != null && h.surfaceMax != null && h.surfaceMin !== h.surfaceMax) {
    return `${h.surfaceMin}–${h.surfaceMax} m²`;
  }
  return `${h.surfaceMin ?? h.surfaceMax} m²`;
}

function place(h: Housing): string {
  return h.departmentCode ? `${h.city} (${h.departmentCode})` : h.city;
}

const OCCUPATION: Record<string, string> = {
  alone: 'seul(e)',
  couple: 'couple',
  house_sharing: 'colocation',
};

/** Buttons only accept public http(s) URLs; localhost links are rejected by Telegram. */
function appUrl(path: string): string | null {
  const base = config.publicUrl;
  if (!/^https?:\/\//.test(base) || /\/\/(localhost|127\.0\.0\.1)([:/]|$)/.test(base)) return null;
  return `${base}${path}`;
}

function buttons(h: Housing): InlineButton[][] {
  const rows: InlineButton[][] = [[{ text: '🔑 Réserver sur le CROUS', url: h.url }]];
  const extra: InlineButton[] = [];
  if (h.lat != null && h.lon != null) {
    extra.push({ text: '🗺 Carte', url: `https://www.google.com/maps/search/?api=1&query=${h.lat},${h.lon}` });
  }
  const app = appUrl(`/logement/${h.id}`);
  if (app) extra.push({ text: '📋 Détails', url: app });
  if (extra.length) rows.push(extra);
  return rows;
}

/** `current` = already available when the user joined or changed their filters. */
export type AlertKind = ScanEventType | 'current';

const HEADINGS: Record<AlertKind, string> = {
  new: '🆕 <b>NOUVEAU LOGEMENT</b>',
  reappeared: '🔁 <b>DE NOUVEAU DISPONIBLE</b>',
  current: '📌 <b>DISPONIBLE EN CE MOMENT</b>',
};

/** One listing = one card: photo, key facts in a quote block, booking button. */
export function singleAlert(h: Housing, type: AlertKind): OutgoingMessage {
  const specs = [escapeHtml(h.type), surface(h), OCCUPATION[h.occupationMode] ?? ''].filter(Boolean).join(' · ');
  const rent = h.rent > 0 ? `<b>${euros(h.rent)}</b> / mois` : 'loyer non communiqué';
  const extras = [
    h.charges != null && h.charges > 0 ? `charges ${euros(h.charges)}` : '',
    h.bookingFee != null && h.bookingFee > 0 ? `réservation ${euros(h.bookingFee)}` : '',
  ].filter(Boolean);
  const where = [escapeHtml(place(h)), h.regionName ? escapeHtml(h.regionName) : ''].filter(Boolean).join(' · ');

  const card = [
    `🏠 <b>${escapeHtml(h.residence)}</b>`,
    `📍 ${where}`,
    h.address ? `🧭 <i>${escapeHtml(h.address)}</i>` : '',
    `🛏 ${specs}`,
    `💶 ${rent}${extras.length ? ` <i>(${extras.join(', ')})</i>` : ''}`,
    h.crous ? `🏛 CROUS ${escapeHtml(h.crous.replace(/^CROUS\s+/i, ''))}` : '',
  ].filter(Boolean);

  const text = [
    HEADINGS[type],
    `<blockquote>${card.join('\n')}</blockquote>`,
    type === 'current' ? '👉 Encore disponible : tente ta chance !' : '⚡ Ça part en quelques minutes : réserve vite !',
  ].join('\n');

  return {
    text,
    photo: h.imageUrl ?? undefined,
    options: {
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: buttons(h) },
    },
  };
}

const MAX_LINES = 15;

/**
 * Summary for the listings beyond the per-scan card limit: one line each.
 * `alsoCards` = how many were already sent as separate cards just before.
 */
export function groupedAlert(
  items: Array<{ housing: Housing; type: AlertKind }>,
  { alsoCards = 0 }: { alsoCards?: number } = {},
): OutgoingMessage {
  const shown = items.slice(0, MAX_LINES);
  const lines = shown.map(({ housing: h, type }) => {
    const tag = type === 'reappeared' ? '🔁' : '▫️';
    const label = `${h.type}${surface(h) ? ` ${surface(h)}` : ''} · ${h.rent > 0 ? euros(h.rent) : '?'}`;
    return `${tag} <a href="${escapeHtml(h.url)}">${escapeHtml(label)}</a> — ${escapeHtml(h.residence)}, ${escapeHtml(
      place(h),
    )}`;
  });
  const rest = items.length - shown.length;
  const app = appUrl('/');
  const title =
    alsoCards > 0
      ? `➕ <b>${items.length} autre(s) logement(s) pour tes critères</b>`
      : `🏠 <b>${items.length} logements disponibles pour tes critères</b>`;
  const text = [
    title,
    '',
    ...lines,
    ...(rest > 0 ? ['', `… et ${rest} autre(s)${app ? ' sur l’application' : ' : tape /dernier'}.`] : []),
    '',
    '👉 Touche un logement pour ouvrir sa page de réservation.',
  ].join('\n');
  return {
    text,
    options: {
      link_preview_options: { is_disabled: true },
      ...(app ? { reply_markup: { inline_keyboard: [[{ text: '📋 Tout voir', url: app }]] } } : {}),
    },
  };
}

export function loginCodeMessage(code: string): OutgoingMessage {
  return {
    text:
      `🔐 Ton code de connexion CROUS Monitor : <code>${code}</code>\n\n` +
      'Il est valable 10 minutes. Ne le donne à personne : aucun admin ne te le demandera jamais.',
    options: {},
  };
}

export function welcomeMessage(): OutgoingMessage {
  return {
    text:
      '👋 <b>Bienvenue sur CROUS Monitor !</b>\n\n' +
      'Je te préviens dès qu’un logement CROUS qui correspond à tes critères se libère.\n\n' +
      'Pour relier ce Telegram à ton compte, appuie sur le bouton <b>« 📱 Partager mon numéro »</b> ci-dessous.',
    options: {
      reply_markup: {
        keyboard: [[{ text: '📱 Partager mon numéro', request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    },
  };
}

export function linkedMessage(name: string, filters: UserFilters, matchingNow: number): OutgoingMessage {
  const app = appUrl('/connexion');
  return {
    text: [
      `✅ <b>C’est bon${name ? `, ${escapeHtml(name)}` : ''} !</b> Ton Telegram est relié.`,
      '',
      'Tes critères actuels :',
      ...describeFilters(filters).map(escapeHtml),
      '',
      matchingNow > 0
        ? `📊 En ce moment, <b>${matchingNow}</b> logement(s) correspondent : je te les envoie juste après.`
        : '📊 Aucun logement ne correspond pour l’instant : je te préviens dès qu’il y en a un.',
      '',
      app
        ? `Pour choisir tes villes, connecte-toi sur ${escapeHtml(app)} avec ton numéro.`
        : 'Pour choisir tes villes, connecte-toi sur l’application avec ton numéro.',
    ].join('\n'),
    options: { reply_markup: { remove_keyboard: true } },
  };
}

export function notAllowedMessage(phone: string): OutgoingMessage {
  return {
    text:
      `❌ Le numéro <code>${escapeHtml(phone)}</code> n’est pas autorisé.\n\n` +
      'Demande à l’administrateur de t’ajouter, puis renvoie ton numéro avec /start.',
    options: { reply_markup: { remove_keyboard: true } },
  };
}

export function filtersMessage(filters: UserFilters): OutgoingMessage {
  const app = appUrl('/alertes');
  return {
    text: [
      '<b>⚙️ Tes critères</b>',
      '',
      ...describeFilters(filters).map(escapeHtml),
      '',
      app ? `Modifier : ${escapeHtml(app)}` : 'Modifie-les dans l’application, page « Mes alertes ».',
    ].join('\n'),
    options: { link_preview_options: { is_disabled: true } },
  };
}

export const HELP_TEXT = [
  '<b>🤖 Commandes</b>',
  '',
  '/dernier — les logements disponibles qui te correspondent',
  '/filtres — voir tes critères',
  '/pause — suspendre les alertes',
  '/reprendre — réactiver les alertes',
  '/aide — cette aide',
].join('\n');

export const BOT_COMMANDS = [
  { command: 'dernier', description: 'Logements disponibles pour moi' },
  { command: 'filtres', description: 'Voir mes critères' },
  { command: 'pause', description: 'Suspendre les alertes' },
  { command: 'reprendre', description: 'Réactiver les alertes' },
  { command: 'aide', description: 'Aide' },
];

export function adminAlertMessage(text: string): OutgoingMessage {
  return { text: `🛠 <b>CROUS Monitor — alerte technique</b>\n\n${escapeHtml(text)}`, options: {} };
}

export function broadcastMessage(text: string): OutgoingMessage {
  return { text: `📢 ${escapeHtml(text)}`, options: {} };
}
