import request from 'supertest';
import { makeUser, useTestEnv } from './helpers';
import { createServer } from '../server';
import { executeMonitoringRun } from '../services/monitoring.service';
import { findUserByPhone, getUserById, setUserTelegram } from '../database/repository';
import { getTelegram } from '../telegram';
import type { TgUpdate } from '../telegram/client';

const app = createServer();
const ADMIN_PASSWORD = 'test-admin-password';

let updateId = 1;
function contactUpdate(chatId: number, phone: string, fromId = chatId): TgUpdate {
  return {
    update_id: updateId++,
    message: {
      message_id: 1,
      date: 0,
      chat: { id: chatId, type: 'private' },
      from: { id: fromId, first_name: 'Ada', username: 'ada' },
      contact: { phone_number: phone, user_id: chatId },
    },
  };
}
function textUpdate(chatId: number, text: string): TgUpdate {
  return {
    update_id: updateId++,
    message: {
      message_id: 1,
      date: 0,
      chat: { id: chatId, type: 'private' },
      from: { id: chatId, first_name: 'Ada' },
      text,
    },
  };
}
const bot = () => getTelegram()!.bot;
const flush = () => getTelegram()!.sender.flush();

async function adminAgent() {
  const agent = request.agent(app);
  await agent.post('/api/admin/login').send({ password: ADMIN_PASSWORD }).expect(200);
  return agent;
}

describe('HTTP API', () => {
  useTestEnv();

  it('health endpoints are public', async () => {
    await request(app).get('/health').expect(200);
    await request(app).get('/api/health').expect(200);
    await request(app).get('/api/auth/config').expect(200);
  });

  it('everything else requires a session', async () => {
    for (const path of ['/api/housings', '/api/status', '/api/me/filters', '/api/auth/me']) {
      await request(app).get(path).expect(401);
    }
    for (const path of ['/api/admin/users', '/api/admin/status']) {
      await request(app).get(path).expect(401);
    }
  });

  it('writes must be JSON (CSRF guard)', async () => {
    await request(app)
      .post('/api/admin/login')
      .type('form')
      .send('password=x')
      .expect(415);
  });

  it('unknown API routes return a JSON 404', async () => {
    const res = await request(app).get('/api/nope').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('admin', () => {
  useTestEnv();

  it('rejects a wrong password and accepts the right one (httpOnly cookie)', async () => {
    await request(app).post('/api/admin/login').send({ password: 'wrong' }).expect(401);
    const res = await request(app).post('/api/admin/login').send({ password: ADMIN_PASSWORD }).expect(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toContain('cm_admin=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('adds numbers (normalised), refuses duplicates and invalid numbers', async () => {
    const admin = await adminAgent();
    const res = await admin.post('/api/admin/users').send({ phone: '06 12 34 56 78', name: 'Ada' }).expect(201);
    expect(res.body.user.phone).toBe('+33612345678');
    await admin.post('/api/admin/users').send({ phone: '+33 6 12 34 56 78' }).expect(409);
    await admin.post('/api/admin/users').send({ phone: 'hello' }).expect(400);
    await admin.post('/api/admin/users').send({ phone: '+225 07 12 34 56 78', name: 'Koffi' }).expect(201);

    const list = await admin.get('/api/admin/users').expect(200);
    expect(list.body.users.map((u: { phone: string }) => u.phone)).toEqual(['+2250712345678', '+33612345678']);
  });

  it('logout ends the admin session', async () => {
    const admin = await adminAgent();
    await admin.post('/api/admin/logout').send({}).expect(200);
    await admin.get('/api/admin/users').expect(401);
  });

  it('runs a manual scan and reports status', async () => {
    const admin = await adminAgent();
    const scan = await admin.post('/api/admin/scan').send({}).expect(202);
    expect(scan.body.run.status).toBe('completed');
    const status = await admin.get('/api/admin/status').expect(200);
    expect(status.body.housing.total).toBe(3);
    expect(status.body.telegram).toBeDefined();
  });
});

describe('login with phone number + Telegram code', () => {
  const { telegram } = useTestEnv();

  it('refuses numbers that the admin did not add (no self-registration)', async () => {
    const res = await request(app).post('/api/auth/request-code').send({ phone: '0700000000' }).expect(200);
    expect(res.body.status).toBe('not_allowed');
    expect(telegram.sent).toHaveLength(0);
  });

  it('asks to link Telegram first, links via a verified contact, then logs in with the code', async () => {
    makeUser({ phone: '+33612345678', linked: false, name: 'Ada' });

    let res = await request(app).post('/api/auth/request-code').send({ phone: '06 12 34 56 78' }).expect(200);
    expect(res.body.status).toBe('telegram_required');

    // In Telegram: someone else's contact is refused…
    await bot().handleUpdate(contactUpdate(555, '+33612345678', 999));
    await flush();
    expect(findUserByPhone('+33612345678')?.telegramChatId).toBeNull();

    // …their own (Telegram sends numbers without "+") is accepted.
    await bot().handleUpdate(contactUpdate(555, '33612345678'));
    await flush();
    expect(findUserByPhone('+33612345678')?.telegramChatId).toBe('555');
    expect(telegram.to('555').at(-1)?.text).toContain('Ton Telegram est relié');

    res = await request(app).post('/api/auth/request-code').send({ phone: '+33612345678' }).expect(200);
    expect(res.body.status).toBe('code_sent');
    const code = /<code>(\d{6})<\/code>/.exec(telegram.to('555').at(-1)!.text)![1];

    // Asking again right away is throttled.
    await request(app).post('/api/auth/request-code').send({ phone: '+33612345678' }).expect(429);

    await request(app)
      .post('/api/auth/verify')
      .send({ phone: '+33612345678', code: code === '000000' ? '111111' : '000000' })
      .expect(400);

    const agent = request.agent(app);
    const ok = await agent.post('/api/auth/verify').send({ phone: '06 12 34 56 78', code }).expect(200);
    expect(ok.body.user.name).toBe('Ada');
    expect(String(ok.headers['set-cookie'])).toContain('HttpOnly');

    const me = await agent.get('/api/auth/me').expect(200);
    expect(me.body.user.telegramLinked).toBe(true);

    // A code works only once.
    await request(app).post('/api/auth/verify').send({ phone: '+33612345678', code }).expect(400);

    await agent.post('/api/auth/logout').send({}).expect(200);
    await agent.get('/api/auth/me').expect(401);
  });

  it('a non-allowed number sharing its contact on Telegram is refused', async () => {
    await bot().handleUpdate(contactUpdate(777, '+33799999999'));
    await flush();
    expect(telegram.to('777').at(-1)?.text).toContain('n’est pas autorisé');
  });

  it('locks a code after 5 wrong attempts', async () => {
    makeUser({ phone: '+33611111111' });
    await request(app).post('/api/auth/request-code').send({ phone: '+33611111111' }).expect(200);
    await flush();
    const user = findUserByPhone('+33611111111')!;
    const code = /<code>(\d{6})<\/code>/.exec(telegram.to(user.telegramChatId!).at(-1)!.text)![1];
    const wrong = code === '123456' ? '654321' : '123456';
    for (let i = 0; i < 5; i += 1) {
      await request(app).post('/api/auth/verify').send({ phone: '+33611111111', code: wrong }).expect(400);
    }
    // Even the right code is now refused: a new one must be requested.
    await request(app).post('/api/auth/verify').send({ phone: '+33611111111', code }).expect(400);
  });
});

describe('logged-in user', () => {
  const { telegram } = useTestEnv();

  async function userAgent(filters = {}) {
    const user = makeUser({ phone: '+33622222222', filters });
    await request(app).post('/api/auth/request-code').send({ phone: user.phone }).expect(200);
    await flush();
    const code = /<code>(\d{6})<\/code>/.exec(telegram.to(user.telegramChatId!).at(-1)!.text)![1];
    const agent = request.agent(app);
    await agent.post('/api/auth/verify').send({ phone: user.phone, code }).expect(200);
    return { agent, user };
  }

  it('reads and saves filters, with validation', async () => {
    const { agent } = await userAgent();
    const res = await agent.get('/api/me/filters').expect(200);
    expect(res.body.filters.cities).toEqual([]);

    const next = {
      ...res.body.filters,
      cities: [{ code: '75056', name: 'Paris', departmentCode: '75' }],
      departments: [{ code: '33', name: 'Gironde' }],
      regions: [{ code: '11', name: 'Île-de-France' }],
      types: ['Studio', 'T1'],
      maxRent: 500,
    };
    const saved = await agent.put('/api/me/filters').send(next).expect(200);
    expect(saved.body.filters.maxRent).toBe(500);
    expect(saved.body.summary[0]).toContain('Paris');

    await agent.put('/api/me/filters').send({ ...next, departments: [{ code: '99', name: 'X' }] }).expect(400);
    await agent.put('/api/me/filters').send({ ...next, types: ['Château'] }).expect(400);
  });

  it('lists housings, flags the ones matching the filters, previews new filters', async () => {
    const { agent } = await userAgent({ cities: [{ code: null, name: 'Lyon', departmentCode: null }] });
    await executeMonitoringRun('manual');

    const all = await agent.get('/api/housings?scope=all').expect(200);
    expect(all.body.housings).toHaveLength(3);
    const mine = await agent.get('/api/housings?scope=mine').expect(200);
    expect(mine.body.housings.map((h: { city: string }) => h.city)).toEqual(['Lyon']);

    const preview = await agent
      .post('/api/me/filters/preview')
      .send({
        cities: [],
        departments: [],
        regions: [{ code: '11', name: 'Île-de-France' }],
        types: [],
        maxRent: null,
        minSurface: null,
        keywords: '',
        notifyNew: true,
        notifyReappear: true,
        paused: false,
      })
      .expect(200);
    expect(preview.body.count).toBe(1);

    const one = await agent.get(`/api/housings/${all.body.housings[0].id}`).expect(200);
    expect(one.body.housing.url).toContain('/accommodations/');
    await agent.get('/api/housings/99999').expect(404);
    await agent.get('/api/housings/abc').expect(400);
  });

  it('a user deactivated by the admin is logged out immediately', async () => {
    const { agent, user } = await userAgent();
    await agent.get('/api/auth/me').expect(200);
    const admin = await adminAgent();
    await admin.patch(`/api/admin/users/${user.id}`).send({ active: false }).expect(200);
    await agent.get('/api/auth/me').expect(401);
    await request(app).post('/api/auth/request-code').send({ phone: user.phone }).expect(200).expect((r) => {
      expect(r.body.status).toBe('not_allowed');
    });
  });

  it('changing a user’s number removes the Telegram link (it proved the old number)', async () => {
    const { user } = await userAgent();
    const admin = await adminAgent();
    await admin.patch(`/api/admin/users/${user.id}`).send({ phone: '+33633333333' }).expect(200);
    expect(getUserById(user.id)?.telegramChatId).toBeNull();
  });
});

describe('bot commands', () => {
  const { telegram } = useTestEnv();

  it('unknown chats are asked to share their number', async () => {
    await bot().handleUpdate(textUpdate(4242, 'salut'));
    await flush();
    const msg = telegram.to('4242')[0];
    expect(msg.text).toContain('Partager mon numéro');
    expect(JSON.stringify(msg.options)).toContain('request_contact');
  });

  it('/pause, /reprendre, /filtres, /dernier', async () => {
    const user = makeUser({ linked: false });
    setUserTelegram(user.id, '8080', null);

    await bot().handleUpdate(textUpdate(8080, '/pause'));
    expect(getUserById(user.id)?.filters.paused).toBe(true);
    await bot().handleUpdate(textUpdate(8080, '/reprendre'));
    expect(getUserById(user.id)?.filters.paused).toBe(false);

    await bot().handleUpdate(textUpdate(8080, '/filtres'));
    await executeMonitoringRun('manual');
    await bot().handleUpdate(textUpdate(8080, '/dernier@TestCrousBot'));
    await flush();
    const texts = telegram.to('8080').map((m) => m.text);
    expect(texts[0]).toContain('pause');
    expect(texts[1]).toContain('réactivées');
    expect(texts[2]).toContain('Tes critères');
    // /dernier: one card per available listing (3 in the catalogue).
    const cards = texts.slice(3);
    expect(cards).toHaveLength(3);
    expect(cards.every((t) => t.includes('DISPONIBLE EN CE MOMENT'))).toBe(true);
  });
});
