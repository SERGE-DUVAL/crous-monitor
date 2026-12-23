/**
 * Minimal Telegram Bot API client (https://core.telegram.org/bots/api).
 * Uses the global `fetch` — no extra dependency. The bot token is part of the
 * URL, so URLs are never logged or put in error messages.
 */

export interface TgUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  username?: string;
}

export interface TgChat {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
}

export interface TgContact {
  phone_number: string;
  first_name?: string;
  user_id?: number;
}

export interface TgMessage {
  message_id: number;
  date: number;
  chat: TgChat;
  from?: TgUser;
  text?: string;
  contact?: TgContact;
}

export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
}

export interface InlineButton {
  text: string;
  url: string;
}

export interface SendMessageOptions {
  parse_mode?: 'HTML';
  link_preview_options?: { is_disabled: boolean };
  reply_markup?:
    | { inline_keyboard: InlineButton[][] }
    | {
        keyboard: Array<Array<{ text: string; request_contact?: boolean }>>;
        resize_keyboard?: boolean;
        one_time_keyboard?: boolean;
        is_persistent?: boolean;
      }
    | { remove_keyboard: true };
}

export class TelegramApiError extends Error {
  constructor(
    message: string,
    readonly errorCode: number | null,
    readonly retryAfter: number | null = null,
  ) {
    super(message);
    this.name = 'TelegramApiError';
  }

  /** The chat can no longer receive messages (bot blocked, account deleted…). */
  get chatGone(): boolean {
    return (
      this.errorCode === 403 ||
      (this.errorCode === 400 && /chat not found|user is deactivated/i.test(this.message))
    );
  }

  get retryable(): boolean {
    return this.errorCode === null || this.errorCode === 429 || this.errorCode >= 500;
  }
}

export interface TelegramApi {
  call<T>(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<T>;
}

interface TgResponse<T> {
  ok: boolean;
  result?: T;
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}

export class HttpTelegramApi implements TelegramApi {
  constructor(
    private readonly token: string,
    private readonly apiUrl: string,
  ) {}

  async call<T>(method: string, params: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${this.apiUrl}/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal: controller.signal,
      });
    } catch (err) {
      const reason = err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'network error';
      throw new TelegramApiError(`Telegram ${method}: ${reason}`, null);
    } finally {
      clearTimeout(timer);
    }

    let body: TgResponse<T>;
    try {
      body = (await res.json()) as TgResponse<T>;
    } catch {
      throw new TelegramApiError(`Telegram ${method}: invalid response (HTTP ${res.status})`, res.status);
    }
    if (!body.ok) {
      throw new TelegramApiError(
        `Telegram ${method}: ${body.description ?? 'error'}`,
        body.error_code ?? res.status,
        body.parameters?.retry_after ?? null,
      );
    }
    return body.result as T;
  }
}
