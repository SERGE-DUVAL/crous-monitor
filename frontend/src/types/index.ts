export type HousingStatus = 'available' | 'unavailable' | 'disappeared';

export interface Housing {
  id: number;
  externalId: string;
  residence: string;
  city: string;
  region: string | null;
  address: string;
  type: string;
  rawLabel: string;
  surfaceMin: number | null;
  surfaceMax: number | null;
  rent: number;
  bookingFee: number | null;
  charges: number | null;
  occupationMode: 'alone' | 'couple' | 'house_sharing' | 'unknown';
  available: boolean;
  lat: number | null;
  lon: number | null;
  imageUrl: string | null;
  url: string;
  status: HousingStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface FilterToggles {
  city: boolean;
  region: boolean;
  residence: boolean;
  type: boolean;
  minRent: boolean;
  maxRent: boolean;
  minSurface: boolean;
  keywords: boolean;
  availableOnly: boolean;
}

export interface SearchConfig {
  id: number;
  enabled: boolean;
  city: string | null;
  region: string | null;
  residence: string | null;
  type: string | null;
  minRent: number | null;
  maxRent: number | null;
  minSurface: number | null;
  keywords: string | null;
  availableOnly: boolean;
  enabledFilters: FilterToggles;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveFilter {
  key: string;
  label: string;
  value: string;
}

export interface ConfigResponse {
  config: SearchConfig;
  activeFilters: ActiveFilter[];
  vapidPublicKey: string | null;
  notifyOnReappear: boolean;
}

export type RunStatus = 'running' | 'completed' | 'failed';

export interface MonitoringRun {
  id: number;
  status: RunStatus;
  housingsFound: number;
  newHousings: number;
  reappearedHousings: number;
  disappearedHousings: number;
  matchedHousings: number;
  notificationsSent: number;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
}

export interface MonitoringStatus {
  monitoring: {
    running: boolean;
    scraperMode: 'live' | 'mock';
    intervalMinutes: number;
    lastRunAt: string | null;
    nextRunAt: string | null;
    lastDurationMs: number | null;
    consecutiveErrors: number;
    lastError: string | null;
  };
  housing: {
    total: number;
    available: number;
    unavailable: number;
    disappeared: number;
    newToday: number;
  };
  filters: { enabled: boolean; active: ActiveFilter[] };
  notifications: {
    pushConfigured: boolean;
    subscriptions: number;
    failedRunsLast24h: number;
  };
  recentRuns: MonitoringRun[];
  uptimeSeconds: number;
}

export interface NotificationRecord {
  id: number;
  housingId: number;
  externalId: string;
  type: 'new' | 'reappeared';
  title: string;
  body: string;
  createdAt: string;
}
