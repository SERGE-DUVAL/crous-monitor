import { config } from '../config';
import { logger } from '../utils/logger';
import { clearTelegramByChatId } from '../database/repository';
import { HttpTelegramApi, type TelegramApi } from './client';
import { TelegramSender, type SenderOptions } from './sender';
import { TelegramBot, type BotInfo } from './bot';

/**
 * Process-wide Telegram wiring. When TELEGRAM_BOT_TOKEN is missing the app
 * still runs (dashboard, scans) but nobody can log in or be notified — the
 * admin page shows it.
 */

interface TelegramRuntime {
  api: TelegramApi;
  sender: TelegramSender;
  bot: TelegramBot;
}

let runtime: TelegramRuntime | null = null;

function build(api: TelegramApi, senderOptions: Partial<SenderOptions> = {}): TelegramRuntime {
  const sender = new TelegramSender(api, {
    ...senderOptions,
    onChatGone: (chatId) => {
      const n = clearTelegramByChatId(chatId);
      if (n > 0) logger.warn('Telegram link removed for a chat that blocked the bot', { chatId });
    },
  });
  return { api, sender, bot: new TelegramBot(api, sender) };
}

/** Create the runtime and start polling (no-op without a token). */
export async function startTelegram(): Promise<void> {
  if (runtime || !config.telegram.token) {
    if (!config.telegram.token) {
      logger.warn('TELEGRAM_BOT_TOKEN not set — Telegram login and alerts are disabled');
    }
    return;
  }
  runtime = build(new HttpTelegramApi(config.telegram.token, config.telegram.apiUrl));
  await runtime.bot.start();
}

export function stopTelegram(): void {
  runtime?.bot.stop();
  runtime?.sender.stop();
}

export function getTelegram(): TelegramRuntime | null {
  return runtime;
}

export function telegramInfo(): BotInfo {
  return (
    runtime?.bot.info() ?? {
      configured: false,
      username: null,
      url: null,
      polling: false,
      lastError: config.telegram.token ? 'not started' : 'TELEGRAM_BOT_TOKEN not set',
      lastPollAt: null,
    }
  );
}

/** Tests: plug a fake API (no polling, no delays). Pass null to reset. */
export function setTelegramForTests(api: TelegramApi | null): TelegramRuntime | null {
  runtime?.sender.stop();
  runtime = api ? build(api, { perChatGapMs: 0, globalGapMs: 0, maxAttempts: 2 }) : null;
  return runtime;
}
