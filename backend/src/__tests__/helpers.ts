import fs from 'fs';
import os from 'os';
import path from 'path';
import { closeDb, resetDbForTests } from '../database';
import { setHousingSourceForTests } from '../scraper/scraper.factory';
import { mockCrousScraper } from '../scraper/mock.scraper';
import { resetMonitoringStateForTests } from '../services/monitoring.service';
import { setTelegramForTests } from '../telegram';
import type { TelegramApi } from '../telegram/client';
import { TelegramApiError } from '../telegram/client';
import { createUser, setUserFilters, setUserTelegram } from '../database/repository';
import { DEFAULT_FILTERS, type AppUser, type UserFilters } from '../types/domain.types';
import { getUserById } from '../database/repository';

/** Fresh in-memory database + fresh mock scraper + fake Telegram before every test. */
export function useTestEnv(): { telegram: FakeTelegram } {
  const telegram = new FakeTelegram();
  beforeEach(() => {
    resetDbForTests(':memory:');
    mockCrousScraper.reset();
    setHousingSourceForTests(mockCrousScraper);
    resetMonitoringStateForTests();
    telegram.reset();
    setTelegramForTests(telegram);
  });
  afterAll(() => {
    setHousingSourceForTests(null);
    setTelegramForTests(null);
    closeDb();
  });
  return { telegram };
}

export interface SentMessage {
  chatId: string;
  text: string;
  options: Record<string, unknown>;
  /** Set when the message was sent with sendPhoto (text = caption). */
  photo?: string;
}

/** In-memory Telegram Bot API: records sendMessage calls, can simulate failures. */
export class FakeTelegram implements TelegramApi {
  sent: SentMessage[] = [];
  /** chat ids that "blocked the bot" (sendMessage -> 403). */
  blocked = new Set<string>();
  failNext = 0;
  /** Make sendPhoto fail with 400 (unreachable picture). */
  rejectPhotos = false;

  reset(): void {
    this.sent = [];
    this.blocked.clear();
    this.failNext = 0;
    this.rejectPhotos = false;
  }

  to(chatId: string): SentMessage[] {
    return this.sent.filter((m) => m.chatId === chatId);
  }

  async call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (method === 'getMe') return { id: 1, is_bot: true, username: 'TestCrousBot' } as T;
    if (method !== 'sendMessage' && method !== 'sendPhoto') return true as T;
    const chatId = String(params.chat_id);
    if (this.blocked.has(chatId)) {
      throw new TelegramApiError('Telegram sendMessage: Forbidden: bot was blocked by the user', 403);
    }
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new TelegramApiError('Telegram sendMessage: network error', null);
    }
    if (method === 'sendPhoto' && this.rejectPhotos) {
      throw new TelegramApiError('Telegram sendPhoto: Bad Request: wrong file identifier/HTTP URL specified', 400);
    }
    const options = { ...params };
    delete options.chat_id;
    delete options.text;
    delete options.caption;
    delete options.photo;
    const text = method === 'sendPhoto' ? params.caption : params.text;
    this.sent.push({
      chatId,
      text: String(text),
      options,
      ...(method === 'sendPhoto' ? { photo: String(params.photo) } : {}),
    });
    return { message_id: this.sent.length } as T;
  }
}

let phoneSeq = 600000000;

/** Create an allowed user, optionally already linked to a Telegram chat. */
export function makeUser(
  opts: { linked?: boolean; filters?: Partial<UserFilters>; name?: string; phone?: string } = {},
): AppUser {
  phoneSeq += 1;
  const user = createUser({ phone: opts.phone ?? `+33${phoneSeq}`, name: opts.name ?? 'Test' });
  if (opts.filters) setUserFilters(user.id, { ...DEFAULT_FILTERS, ...opts.filters });
  if (opts.linked !== false) setUserTelegram(user.id, `chat-${user.id}`, `user${user.id}`);
  return getUserById(user.id) as AppUser;
}

export function tempDbPath(): string {
  return path.join(os.tmpdir(), `crous-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
}

export function removeDbFiles(dbPath: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(dbPath + suffix);
    } catch {
      /* ignore */
    }
  }
}
