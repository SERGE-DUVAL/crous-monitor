import { makeUser, useTestEnv } from './helpers';
import { executeMonitoringRun } from '../services/monitoring.service';
import { buildMockItem, mockCrousScraper } from '../scraper/mock.scraper';
import { CrousUnavailableError } from '../errors';
import {
  findHousingByExternalId,
  getLastRun,
  getUserById,
  listHousingEvents,
  listUserNotifications,
  updateUser,
} from '../database/repository';
import { getTelegram } from '../telegram';
import { sendCurrentMatches } from '../services/notification.service';

const flush = () => getTelegram()!.sender.flush();

/** Catalogue: 9001 T1 Paris 390 € · 9002 Studio Lyon 520 € · 9003 coloc Strasbourg 310 €. */
async function baselineScan() {
  const run = await executeMonitoringRun('manual');
  await flush();
  return run;
}

function bordeaux(id = 9100) {
  return buildMockItem({
    id,
    label: 'T1',
    occupationModes: [{ type: 'alone', rent: { min: 41000, max: 41000 } }],
    residence: {
      label: 'Résidence Nouvelle',
      address: '9 rue Neuve 33000 BORDEAUX',
      entity: { id: 4, name: 'Bordeaux' },
      location: { lon: -0.58, lat: 44.84 },
    },
  });
}

describe('scan → filters → Telegram alerts', () => {
  const { telegram } = useTestEnv();

  it('1. the very first scan is a silent baseline (no burst of 170 alerts)', async () => {
    const user = makeUser();
    const run = await baselineScan();
    expect(run.status).toBe('completed');
    expect(run.newHousings).toBe(3);
    expect(run.notificationsSent).toBe(0);
    expect(telegram.to(user.telegramChatId!)).toHaveLength(0);
    expect(listHousingEvents()).toHaveLength(3); // history is still recorded
  });

  it('2. a new listing after the baseline is sent with its CROUS link', async () => {
    const user = makeUser();
    await baselineScan();
    mockCrousScraper.addItem(bordeaux());

    const run = await executeMonitoringRun('manual');
    await flush();

    expect(run.newHousings).toBe(1);
    expect(run.notificationsSent).toBe(1);
    const msgs = telegram.to(user.telegramChatId!);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].text).toContain('NOUVEAU LOGEMENT');
    expect(msgs[0].text).toContain('Résidence Nouvelle');
    expect(JSON.stringify(msgs[0].options)).toContain('/tools/999/accommodations/9100');
    expect(listUserNotifications(user.id)[0].status).toBe('sent');
  });

  it('3. a known listing is never announced twice', async () => {
    const user = makeUser();
    await baselineScan();
    mockCrousScraper.addItem(bordeaux());
    await executeMonitoringRun('manual');
    await executeMonitoringRun('manual');
    await executeMonitoringRun('manual');
    await flush();
    expect(telegram.to(user.telegramChatId!)).toHaveLength(1);
  });

  it('4. each user only gets listings matching their own filters', async () => {
    const lyon = makeUser({ filters: { cities: [{ code: null, name: 'Lyon', departmentCode: null }] } });
    const idf = makeUser({ filters: { regions: [{ code: '11', name: 'Île-de-France' }] } });
    const gironde = makeUser({ filters: { departments: [{ code: '33', name: 'Gironde' }] } });
    const cheap = makeUser({ filters: { maxRent: 400 } });
    const studios = makeUser({ filters: { types: ['Studio'] } });

    // Start from an empty catalogue so every listing below is "new".
    mockCrousScraper.setItems([buildMockItem({ id: 1 })]);
    await baselineScan();
    mockCrousScraper.reset();
    mockCrousScraper.addItem(bordeaux());
    await executeMonitoringRun('manual');
    await flush();

    const ids = (u: { telegramChatId: string | null }) =>
      telegram.to(u.telegramChatId!).map((m) => m.text);
    expect(ids(lyon).join()).toContain('Lumière');
    expect(ids(lyon)).toHaveLength(1);
    expect(ids(idf)).toHaveLength(1);
    expect(ids(idf)[0]).toContain('Jean Zay');
    expect(ids(gironde)).toHaveLength(1);
    expect(ids(gironde)[0]).toContain('Bordeaux');
    // 390 € Paris + 310 € Strasbourg (Lyon 520 € and Bordeaux 410 € excluded)
    expect(ids(cheap)).toHaveLength(2);
    expect(ids(studios)).toHaveLength(1);
  });

  it('5. BUG A fixed: unavailable → available (without disappearing) is announced', async () => {
    const user = makeUser();
    mockCrousScraper.setItems([buildMockItem({ id: 1, available: false })]);
    await baselineScan();
    expect(findHousingByExternalId('1')?.status).toBe('unavailable');

    mockCrousScraper.setItemAvailability(1, true);
    const run = await executeMonitoringRun('manual');
    await flush();

    expect(run.newHousings).toBe(1); // first availability ever counts as new
    expect(telegram.to(user.telegramChatId!)).toHaveLength(1);
  });

  it('6. BUG B fixed: a listing coming back a 2nd and 3rd time is announced each time', async () => {
    const user = makeUser();
    await baselineScan();
    const counts: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      mockCrousScraper.setItemAvailability(9001, false);
      await executeMonitoringRun('manual');
      mockCrousScraper.setItemAvailability(9001, true);
      const before = telegram.to(user.telegramChatId!).length;
      const run = await executeMonitoringRun('manual');
      await flush();
      expect(run.reappearedHousings).toBe(1);
      counts.push(telegram.to(user.telegramChatId!).length - before);
    }
    expect(counts).toEqual([1, 1, 1]);
    expect(telegram.to(user.telegramChatId!)[0].text).toContain('DE NOUVEAU DISPONIBLE');
    expect(findHousingByExternalId('9001')?.availabilityEpisode).toBe(4);
  });

  it('7. a listing is "gone" only after 2 missed scans; a one-scan blip is silent', async () => {
    const user = makeUser();
    await baselineScan();

    mockCrousScraper.removeItem(9003);
    let run = await executeMonitoringRun('manual');
    expect(run.disappearedHousings).toBe(0);
    expect(findHousingByExternalId('9003')?.status).toBe('available');

    // Back after a single missed scan: it never left, nothing to announce.
    mockCrousScraper.reset();
    run = await executeMonitoringRun('manual');
    await flush();
    expect(run.reappearedHousings).toBe(0);
    expect(telegram.to(user.telegramChatId!)).toHaveLength(0);

    // Missing twice in a row: really gone; coming back is then announced.
    mockCrousScraper.removeItem(9003);
    await executeMonitoringRun('manual');
    run = await executeMonitoringRun('manual');
    expect(run.disappearedHousings).toBe(1);
    expect(findHousingByExternalId('9003')?.status).toBe('disappeared');

    mockCrousScraper.reset();
    run = await executeMonitoringRun('manual');
    await flush();
    expect(run.reappearedHousings).toBe(1);
    expect(telegram.to(user.telegramChatId!)).toHaveLength(1);
  });

  it('8. an incomplete CROUS answer never marks listings as gone', async () => {
    await baselineScan();
    mockCrousScraper.setItems([]).setIncomplete(true);
    await executeMonitoringRun('manual');
    await executeMonitoringRun('manual');
    await executeMonitoringRun('manual');
    expect(findHousingByExternalId('9001')?.status).toBe('available');
  });

  it('9. one card per listing, then a single summary beyond 10 per scan', async () => {
    const user = makeUser();
    mockCrousScraper.setItems([buildMockItem({ id: 1 })]);
    await baselineScan();
    mockCrousScraper.setItems(Array.from({ length: 14 }, (_, i) => buildMockItem({ id: 100 + i })));
    const run = await executeMonitoringRun('manual');
    await flush();

    expect(run.matchedHousings).toBe(14);
    const msgs = telegram.to(user.telegramChatId!);
    expect(msgs).toHaveLength(11);
    expect(msgs.slice(0, 10).every((m) => m.text.includes('NOUVEAU LOGEMENT'))).toBe(true);
    expect(msgs[0].text).toContain('<blockquote>');
    expect(msgs[10].text).toContain('4 autre(s) logement(s)');
    expect(listUserNotifications(user.id).every((n) => n.status === 'sent')).toBe(true);
  });

  it('9b. a listing card carries its photo, and falls back to text if Telegram refuses it', async () => {
    const user = makeUser();
    mockCrousScraper.setItems([buildMockItem({ id: 1 })]);
    await baselineScan();

    const pic = (id: number) => buildMockItem({ id, medias: [{ src: `photo-${id}.jpg` }] });
    mockCrousScraper.setItems([buildMockItem({ id: 1 }), pic(2)]);
    await executeMonitoringRun('manual');
    await flush();
    const first = telegram.to(user.telegramChatId!);
    expect(first).toHaveLength(1);
    expect(first[0].photo).toMatch(/^https:\/\//);
    expect(JSON.stringify(first[0].options)).toContain('Réserver sur le CROUS');

    telegram.rejectPhotos = true;
    mockCrousScraper.setItems([buildMockItem({ id: 1 }), pic(2), pic(3)]);
    await executeMonitoringRun('manual');
    await flush();
    const second = telegram.to(user.telegramChatId!);
    expect(second).toHaveLength(2);
    expect(second[1].photo).toBeUndefined();
    expect(second[1].text).toContain('NOUVEAU LOGEMENT');
    expect(listUserNotifications(user.id).every((n) => n.status === 'sent')).toBe(true);
  });

  it('9c. listings already available are sent once when a user joins or changes filters', async () => {
    await baselineScan(); // Paris, Lyon, Strasbourg are available
    const user = makeUser({ filters: { cities: [{ code: null, name: 'Lyon', departmentCode: '69' }] } });
    expect(sendCurrentMatches(user)).toEqual({ alerts: 1, messages: 1 });
    await flush();
    const msgs = telegram.to(user.telegramChatId!);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].text).toContain('DISPONIBLE EN CE MOMENT');
    expect(msgs[0].text).toContain('Lyon');

    // Calling again (e.g. saving the same filters) never repeats it.
    expect(sendCurrentMatches(user).alerts).toBe(0);
    // A scan with no change sends nothing either.
    await executeMonitoringRun('manual');
    await flush();
    expect(telegram.to(user.telegramChatId!)).toHaveLength(1);

    // Paused users get nothing.
    const paused = makeUser({ filters: { paused: true } });
    expect(sendCurrentMatches(paused).alerts).toBe(0);
  });

  it('10. paused, unlinked, deactivated or "no comebacks" users get nothing', async () => {
    const paused = makeUser({ filters: { paused: true } });
    const unlinked = makeUser({ linked: false });
    const inactive = makeUser();
    updateUser(inactive.id, { active: false });
    const noComeback = makeUser({ filters: { notifyReappear: false } });

    await baselineScan();
    mockCrousScraper.setItemAvailability(9001, false);
    await executeMonitoringRun('manual');
    mockCrousScraper.setItemAvailability(9001, true);
    await executeMonitoringRun('manual');
    await flush();

    expect(telegram.sent).toHaveLength(0);
    expect(listUserNotifications(paused.id)).toHaveLength(0);
    expect(listUserNotifications(unlinked.id)).toHaveLength(0);
    expect(listUserNotifications(noComeback.id)).toHaveLength(0);
  });

  it('11. a CROUS outage is a failed run, alerts admins after 3 failures, then recovers', async () => {
    const admin = makeUser({ name: 'Admin' });
    updateUser(admin.id, { receivesAdminAlerts: true });
    await baselineScan();

    mockCrousScraper.failAlways(new CrousUnavailableError('CROUS down'));
    for (let i = 0; i < 3; i += 1) {
      await expect(executeMonitoringRun('manual')).resolves.toMatchObject({ status: 'failed' });
    }
    expect(getLastRun()?.error).toContain('CROUS down');
    await flush();
    expect(telegram.to(admin.telegramChatId!)).toHaveLength(1);
    expect(telegram.to(admin.telegramChatId!)[0].text).toContain('3 scans de suite');

    mockCrousScraper.failAlways(null);
    const ok = await executeMonitoringRun('manual');
    await flush();
    expect(ok.status).toBe('completed');
    expect(telegram.to(admin.telegramChatId!)[1].text).toContain('fonctionnent de nouveau');
  });

  it('12. a user who blocked the bot is unlinked instead of retried forever', async () => {
    const user = makeUser();
    await baselineScan();
    telegram.blocked.add(user.telegramChatId!);
    mockCrousScraper.addItem(bordeaux());
    await executeMonitoringRun('manual');
    await flush();

    expect(getUserById(user.id)?.telegramChatId).toBeNull();
    expect(listUserNotifications(user.id)[0].status).toBe('failed');
  });

  it('13. a transient Telegram error is retried', async () => {
    const user = makeUser();
    await baselineScan();
    telegram.failNext = 1;
    mockCrousScraper.addItem(bordeaux());
    await executeMonitoringRun('manual');
    await flush();
    expect(telegram.to(user.telegramChatId!)).toHaveLength(1);
  }, 15_000);
});
