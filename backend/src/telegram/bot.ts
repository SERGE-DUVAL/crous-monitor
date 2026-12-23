import { config } from '../config';
import { logger } from '../utils/logger';
import {
  findUserByChatId,
  findUserByPhone,
  getState,
  getUserById,
  listHousings,
  setState,
  setUserFilters,
  setUserTelegram,
} from '../database/repository';
import { normalizePhone } from '../auth/phone';
import { matchesUserFilters } from '../services/user-filters';
import { sendCurrentMatches } from '../services/notification.service';
import type { AppUser, Housing } from '../types/domain.types';
import { TelegramApiError, type TelegramApi, type TgMessage, type TgUpdate, type TgUser } from './client';
import type { TelegramSender } from './sender';
import {
  BOT_COMMANDS,
  HELP_TEXT,
  filtersMessage,
  groupedAlert,
  linkedMessage,
  notAllowedMessage,
  singleAlert,
  welcomeMessage,
  type OutgoingMessage,
} from './messages';

/**
 * Telegram bot: long polling (`getUpdates`) — works behind NAT, needs no public
 * URL or webhook, so it runs on any free host or a home PC.
 *
 * Linking: a Telegram bot cannot message someone from their phone number. The
 * user opens the bot and taps "Partager mon numéro"; Telegram then sends us a
 * *verified* contact (contact.user_id === sender id), which we match against the
 * numbers the admin allowed.
 */

const OFFSET_KEY = 'telegram.updateOffset';
const POLL_TIMEOUT_S = 30;

export function availableMatchesFor(user: AppUser): Housing[] {
  return listHousings({ status: 'available', sort: 'recent' }).filter((h) =>
    matchesUserFilters(h, user.filters),
  );
}

export interface BotInfo {
  configured: boolean;
  username: string | null;
  url: string | null;
  polling: boolean;
  lastError: string | null;
  lastPollAt: string | null;
}

export class TelegramBot {
  private username: string | null = null;
  private polling = false;
  private stopped = true;
  private lastError: string | null = null;
  private lastPollAt: string | null = null;

  constructor(
    private readonly api: TelegramApi,
    private readonly sender: TelegramSender,
  ) {}

  info(): BotInfo {
    return {
      configured: true,
      username: this.username,
      url: this.username ? `https://t.me/${this.username}` : null,
      polling: this.polling,
      lastError: this.lastError,
      lastPollAt: this.lastPollAt,
    };
  }

  /** Identify the bot, drop any webhook (it would block getUpdates) and start polling. */
  async start(): Promise<void> {
    this.stopped = false;
    try {
      const me = await this.api.call<TgUser>('getMe');
      this.username = me.username ?? null;
      await this.api.call('deleteWebhook', { drop_pending_updates: false });
      await this.api.call('setMyCommands', { commands: BOT_COMMANDS });
      logger.info(`Telegram bot ready: @${this.username}`);
      this.lastError = null;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      logger.error('Telegram bot could not start (check TELEGRAM_BOT_TOKEN)', {
        error: this.lastError,
      });
      if (err instanceof TelegramApiError && err.errorCode === 401) {
        this.stopped = true;
        return;
      }
    }
    void this.pollLoop();
  }

  stop(): void {
    this.stopped = true;
  }

  private async pollLoop(): Promise<void> {
    let failures = 0;
    while (!this.stopped) {
      try {
        if (!this.username) {
          const me = await this.api.call<TgUser>('getMe');
          this.username = me.username ?? null;
        }
        const offset = Number(getState(OFFSET_KEY) ?? '0');
        this.polling = true;
        const updates = await this.api.call<TgUpdate[]>(
          'getUpdates',
          { offset, timeout: POLL_TIMEOUT_S, allowed_updates: ['message'] },
          (POLL_TIMEOUT_S + 15) * 1000,
        );
        this.lastPollAt = new Date().toISOString();
        this.lastError = null;
        failures = 0;
        for (const update of updates) {
          // Persist the offset first: a crashing update must not be replayed forever.
          setState(OFFSET_KEY, String(update.update_id + 1));
          try {
            await this.handleUpdate(update);
          } catch (err) {
            logger.error('Telegram update handling failed', {
              updateId: update.update_id,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      } catch (err) {
        if (this.stopped) break;
        this.polling = false;
        failures += 1;
        this.lastError = err instanceof Error ? err.message : String(err);
        const conflict = err instanceof TelegramApiError && err.errorCode === 409;
        const delay = conflict ? 30_000 : Math.min(2 ** failures * 1000, 60_000);
        logger.warn(
          conflict
            ? 'Telegram getUpdates conflict: another instance of this bot is running'
            : `Telegram polling error, retry in ${delay / 1000}s`,
          { error: this.lastError },
        );
        await new Promise((r) => setTimeout(r, delay));
      }
    }
    this.polling = false;
  }

  private reply(chatId: number | string, msg: OutgoingMessage): Promise<void> {
    return this.sender.send(String(chatId), msg.text, msg.options, { priority: true, photo: msg.photo }).catch(() => {
      /* logged by the sender */
    });
  }

  /** Public for tests. */
  async handleUpdate(update: TgUpdate): Promise<void> {
    const msg = update.message;
    if (!msg || msg.chat.type !== 'private' || msg.from?.is_bot) return;

    if (msg.contact) {
      await this.handleContact(msg);
      return;
    }

    const user = findUserByChatId(String(msg.chat.id));
    const command = (msg.text ?? '').trim().split(/\s+/)[0]?.toLowerCase().replace(/@.*$/, '') ?? '';

    if (!user) {
      // Unknown chat: whatever they typed, ask for the phone number.
      await this.reply(msg.chat.id, welcomeMessage());
      return;
    }
    if (!user.active) {
      await this.reply(msg.chat.id, {
        text: '⛔ Ton accès a été désactivé par l’administrateur.',
        options: {},
      });
      return;
    }

    switch (command) {
      case '/start':
        await this.reply(msg.chat.id, linkedMessage(user.name, user.filters, availableMatchesFor(user).length));
        break;
      case '/dernier':
      case '/derniers': {
        const all = availableMatchesFor(user);
        const matches = all.slice(0, 20);
        if (matches.length === 0) {
          await this.reply(msg.chat.id, {
            text: '📭 Aucun logement disponible ne correspond à tes critères pour l’instant. Je te préviens dès qu’il y en a un !',
            options: {},
          });
        } else {
          // The 5 most recent as full cards, the others as a short list.
          for (const h of matches.slice(0, 5)) await this.reply(msg.chat.id, singleAlert(h, 'current'));
          const others = all.slice(5);
          if (others.length > 0) {
            await this.reply(
              msg.chat.id,
              groupedAlert(others.map((housing) => ({ housing, type: 'current' as const })), { alsoCards: 5 }),
            );
          }
        }
        break;
      }
      case '/filtres':
      case '/criteres':
        await this.reply(msg.chat.id, filtersMessage(user.filters));
        break;
      case '/pause':
        setUserFilters(user.id, { ...user.filters, paused: true });
        await this.reply(msg.chat.id, {
          text: '⏸ Alertes en pause. Tape /reprendre pour les réactiver.',
          options: {},
        });
        break;
      case '/reprendre':
        {
          const resumed = setUserFilters(user.id, { ...user.filters, paused: false });
          await this.reply(msg.chat.id, { text: '▶️ Alertes réactivées !', options: {} });
          if (resumed) sendCurrentMatches(resumed);
        }
        break;
      default:
        await this.reply(msg.chat.id, { text: HELP_TEXT, options: {} });
    }
  }

  private async handleContact(msg: TgMessage): Promise<void> {
    const contact = msg.contact!;
    if (!msg.from || contact.user_id !== msg.from.id) {
      await this.reply(msg.chat.id, {
        text: '⚠️ Partage <b>ton propre</b> numéro avec le bouton « 📱 Partager mon numéro ».',
        options: welcomeMessage().options,
      });
      return;
    }

    const phone = normalizePhone(contact.phone_number, config.defaultCountryCode);
    const user = phone ? findUserByPhone(phone) : null;
    if (!phone || !user || !user.active) {
      logger.info('Telegram link refused: number not allowed', { chatId: msg.chat.id });
      await this.reply(msg.chat.id, notAllowedMessage(phone ?? contact.phone_number));
      return;
    }

    setUserTelegram(user.id, String(msg.chat.id), msg.from.username ?? null);
    logger.info('Telegram linked', { userId: user.id, chatId: msg.chat.id });
    await this.reply(msg.chat.id, linkedMessage(user.name, user.filters, availableMatchesFor(user).length));
    // Then everything already available for them, one card each (never twice).
    const linked = getUserById(user.id);
    if (linked) sendCurrentMatches(linked);
  }
}
