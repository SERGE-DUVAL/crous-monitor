import webpush from 'web-push';
import { useTestEnv } from './helpers';
import { executeMonitoringRun } from '../services/monitoring.service';
import { configureWebPush } from '../services/push.service';
import { buildMockItem, mockCrousScraper } from '../scraper/mock.scraper';
import { CrousUnavailableError } from '../errors';
import {
  addSubscription,
  findHousingByExternalId,
  getLastRun,
  listNotifications,
  updateConfig,
} from '../database/repository';

const sendNotification = webpush.sendNotification as jest.Mock;

function paris() {
  return buildMockItem({
    id: 9003,
    label: 'Chambre en colocation',
    occupationModes: [{ type: 'house_sharing', rent: { min: 31000, max: 31000 } }],
    residence: {
      label: 'Résidence du Campus',
      address: "1 All. d'Athènes, 67000 Strasbourg",
      entity: { id: 15, name: 'Strasbourg' },
      location: { lon: 7.75, lat: 48.58 },
    },
  });
}

describe('scan → persist → filter → notify', () => {
  useTestEnv();

  beforeEach(() => {
    configureWebPush();
    addSubscription({ endpoint: 'https://push.example/abc', p256dh: 'k', auth: 'a' });
  });

  it('1. a brand new listing is stored and notified', async () => {
    const run = await executeMonitoringRun('manual');
    expect(run.status).toBe('completed');
    expect(run.newHousings).toBe(3);
    expect(run.notificationsSent).toBe(3);
    expect(listNotifications()).toHaveLength(3);
    expect(sendNotification).toHaveBeenCalledTimes(3);
  });

  it('2. a known listing does not notify twice', async () => {
    await executeMonitoringRun('manual');
    sendNotification.mockClear();

    const run2 = await executeMonitoringRun('manual');
    expect(run2.newHousings).toBe(0);
    expect(run2.notificationsSent).toBe(0);
    expect(listNotifications()).toHaveLength(3);
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it('3. a listing that fails the filters is not notified', async () => {
    updateConfig({ enabled: true, city: 'Lyon' });
    const run = await executeMonitoringRun('manual');

    expect(run.newHousings).toBe(3); // still stored
    expect(run.matchedHousings).toBe(1);
    expect(run.notificationsSent).toBe(1);
    const notes = listNotifications();
    expect(notes).toHaveLength(1);
    expect(notes[0].type).toBe('new');
    expect(notes[0].externalId).toBe('9002');
  });

  it('4. a listing that vanishes is marked "disappeared"', async () => {
    await executeMonitoringRun('manual');
    mockCrousScraper.removeItem(9003);

    const run = await executeMonitoringRun('manual');
    expect(run.disappearedHousings).toBe(1);
    expect(findHousingByExternalId('9003')?.status).toBe('disappeared');
    expect(findHousingByExternalId('9001')?.status).toBe('available');
  });

  it('5. a listing that comes back triggers a "reappeared" notification', async () => {
    await executeMonitoringRun('manual');
    mockCrousScraper.removeItem(9003);
    await executeMonitoringRun('manual');
    sendNotification.mockClear();

    mockCrousScraper.addItem(paris());
    const run = await executeMonitoringRun('manual');

    expect(run.reappearedHousings).toBe(1);
    expect(findHousingByExternalId('9003')?.status).toBe('available');
    const reappear = listNotifications().filter((n) => n.type === 'reappeared');
    expect(reappear).toHaveLength(1);
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });

  it('6. several new listings each produce their own notification', async () => {
    mockCrousScraper.setItems([
      buildMockItem({ id: 1, residence: { label: 'A', address: '1 rue A 75001 PARIS' } }),
      buildMockItem({ id: 2, residence: { label: 'B', address: '2 rue B 75001 PARIS' } }),
    ]);
    const run = await executeMonitoringRun('manual');
    expect(run.newHousings).toBe(2);
    expect(run.notificationsSent).toBe(2);
  });

  it('7. a CROUS outage is recorded as a failed run without killing the bot', async () => {
    mockCrousScraper.failNext(new CrousUnavailableError('CROUS down'));

    await expect(executeMonitoringRun('manual')).resolves.toMatchObject({
      status: 'failed',
    });
    expect(getLastRun()?.error).toContain('CROUS down');

    // ...and the next scan recovers.
    const ok = await executeMonitoringRun('manual');
    expect(ok.status).toBe('completed');
    expect(ok.newHousings).toBe(3);
  });

  it('8. a rent ceiling narrows the notification set', async () => {
    updateConfig({ enabled: true, maxRent: 400 });
    const run = await executeMonitoringRun('manual');
    // catalogue rents: 390 / 520 / 310 -> two are within maxRent 400
    expect(run.newHousings).toBe(3);
    expect(run.matchedHousings).toBe(2);
    expect(run.notificationsSent).toBe(2);
  });
});
