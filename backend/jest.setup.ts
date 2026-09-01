process.env.NODE_ENV = 'test';
process.env.LOG_SILENT = '1';
process.env.API_SECRET = process.env.API_SECRET ?? 'test-secret';
process.env.SCRAPER_MODE = 'mock';
process.env.VAPID_PUBLIC_KEY =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8';
process.env.VAPID_PRIVATE_KEY = 'UUxI4O8-FbRouAevSmBQ6o18hgE4nSG3qwvJTfKc-ls';
process.env.VAPID_SUBJECT = 'mailto:test@example.com';

// Never hit the network from unit/integration tests.
jest.mock('web-push', () => ({
  __esModule: true,
  default: {
    setVapidDetails: jest.fn(),
    sendNotification: jest.fn().mockResolvedValue({ statusCode: 201 }),
  },
}));
