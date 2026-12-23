import { logger } from '../utils/logger';
import { TelegramApiError, type SendMessageOptions, type TelegramApi } from './client';

/**
 * Outgoing message queue.
 *
 * Telegram allows ~1 message/second per chat and ~30/second overall; going
 * faster gets HTTP 429. The queue spaces messages accordingly, honours
 * `retry_after`, retries network/5xx errors with backoff, and reports chats
 * that blocked the bot so they can be unlinked. Scans never wait on it.
 */

export interface SenderOptions {
  perChatGapMs: number;
  globalGapMs: number;
  maxAttempts: number;
  onChatGone?: (chatId: string) => void;
}

const DEFAULTS: SenderOptions = { perChatGapMs: 1100, globalGapMs: 40, maxAttempts: 4 };

interface Job {
  chatId: string;
  text: string;
  options: SendMessageOptions;
  /** Picture URL: sent with sendPhoto (text as caption), plain text if that fails. */
  photo?: string;
  attempts: number;
  notBefore: number;
  resolve: () => void;
  reject: (err: Error) => void;
}

export class TelegramSender {
  private readonly opts: SenderOptions;
  private queue: Job[] = [];
  private lastSentByChat = new Map<string, number>();
  private lastSentAt = 0;
  private running = false;
  private stopped = false;
  private idleWaiters: Array<() => void> = [];
  private wake: (() => void) | null = null;

  constructor(
    private readonly api: TelegramApi,
    options: Partial<SenderOptions> = {},
  ) {
    this.opts = { ...DEFAULTS, ...options };
  }

  /** Queue a message. Resolves once delivered; rejects if it finally failed. */
  send(
    chatId: string,
    text: string,
    options: SendMessageOptions = {},
    { priority = false, photo }: { priority?: boolean; photo?: string } = {},
  ): Promise<void> {
    if (this.stopped) return Promise.reject(new Error('Telegram sender stopped'));
    return new Promise<void>((resolve, reject) => {
      const job: Job = {
        chatId,
        text,
        options: { parse_mode: 'HTML', ...options },
        // Captions are limited to 1024 characters: long texts go without picture.
        photo: photo && text.length <= 1000 ? photo : undefined,
        attempts: 0,
        notBefore: 0,
        resolve,
        reject,
      };
      if (priority) this.queue.unshift(job);
      else this.queue.push(job);
      this.kick();
    });
  }

  get pending(): number {
    return this.queue.length;
  }

  /** Resolves when every queued message has been processed (used by tests and shutdown). */
  flush(): Promise<void> {
    if (!this.running && this.queue.length === 0) return Promise.resolve();
    return new Promise((r) => this.idleWaiters.push(r));
  }

  stop(): void {
    this.stopped = true;
    for (const job of this.queue.splice(0)) job.reject(new Error('Telegram sender stopped'));
    this.wake?.();
  }

  private kick(): void {
    if (this.wake) this.wake();
    if (!this.running) void this.loop();
  }

  private nextReady(now: number): { job: Job | null; waitMs: number } {
    let waitMs = Infinity;
    for (let i = 0; i < this.queue.length; i += 1) {
      const job = this.queue[i];
      const chatReadyAt = (this.lastSentByChat.get(job.chatId) ?? 0) + this.opts.perChatGapMs;
      const readyAt = Math.max(job.notBefore, chatReadyAt, this.lastSentAt + this.opts.globalGapMs);
      if (readyAt <= now) {
        this.queue.splice(i, 1);
        return { job, waitMs: 0 };
      }
      waitMs = Math.min(waitMs, readyAt - now);
    }
    return { job: null, waitMs };
  }

  private async loop(): Promise<void> {
    this.running = true;
    try {
      while (!this.stopped && this.queue.length > 0) {
        const { job, waitMs } = this.nextReady(Date.now());
        if (!job) {
          await new Promise<void>((r) => {
            this.wake = r;
            setTimeout(r, Math.max(1, Math.min(waitMs, 60_000)));
          });
          this.wake = null;
          continue;
        }
        await this.deliver(job);
      }
    } finally {
      this.running = false;
      if (this.queue.length === 0) {
        for (const w of this.idleWaiters.splice(0)) w();
      } else if (!this.stopped) {
        void this.loop();
      }
    }
  }

  private async deliver(job: Job): Promise<void> {
    job.attempts += 1;
    this.lastSentAt = Date.now();
    this.lastSentByChat.set(job.chatId, this.lastSentAt);
    try {
      if (job.photo) {
        // sendPhoto has no link_preview_options; the text becomes the caption.
        const photoOptions: SendMessageOptions = { ...job.options };
        delete photoOptions.link_preview_options;
        await this.api.call('sendPhoto', {
          chat_id: job.chatId,
          photo: job.photo,
          caption: job.text,
          ...photoOptions,
        });
      } else {
        await this.api.call('sendMessage', { chat_id: job.chatId, text: job.text, ...job.options });
      }
      job.resolve();
    } catch (err) {
      const e =
        err instanceof TelegramApiError ? err : new TelegramApiError(String(err), null);

      // Picture refused (unreachable or invalid image): send the same card as text.
      if (job.photo && e.errorCode === 400 && !e.chatGone) {
        logger.warn('Telegram refused the listing photo, sending text only', { error: e.message });
        job.photo = undefined;
        job.attempts -= 1;
        this.queue.unshift(job);
        return;
      }

      if (e.chatGone) {
        logger.warn('Telegram chat unreachable (bot blocked or account deleted)', {
          chatId: job.chatId,
          error: e.message,
        });
        this.opts.onChatGone?.(job.chatId);
        job.reject(e);
        return;
      }

      if (e.retryable && job.attempts < this.opts.maxAttempts) {
        const delayMs =
          e.errorCode === 429 && e.retryAfter
            ? e.retryAfter * 1000
            : Math.min(2 ** job.attempts * 1000, 30_000);
        job.notBefore = Date.now() + delayMs;
        if (e.errorCode === 429) {
          // Respect the flood wait for everyone, not just this chat.
          this.lastSentAt = Date.now() + delayMs - this.opts.globalGapMs;
        }
        this.queue.unshift(job);
        logger.warn(`Telegram send failed, retry in ${Math.round(delayMs / 1000)}s`, {
          chatId: job.chatId,
          attempt: job.attempts,
          error: e.message,
        });
        return;
      }

      logger.error('Telegram send failed permanently', {
        chatId: job.chatId,
        attempts: job.attempts,
        error: e.message,
      });
      job.reject(e);
    }
  }
}
