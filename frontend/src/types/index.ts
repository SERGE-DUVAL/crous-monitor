export type HousingStatus = 'available' | 'unavailable' | 'disappeared';

export interface Housing {
  id: number;
  externalId: string;
  residence: string;
  crous: string | null;
  address: string;
  city: string;
  cityCode: string | null;
  postcode: string | null;
  departmentCode: string | null;
  departmentName: string | null;
  regionCode: string | null;
  regionName: string | null;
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
  availabilityEpisode: number;
  lastAvailableAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
  /** Matches the logged-in user's alert filters. */
  matches?: boolean;
}

export interface CityRef {
  code: string | null;
  name: string;
  departmentCode: string | null;
}

export interface PlaceRef {
  code: string;
  name: string;
}

export const HOUSING_CATEGORIES = ['Chambre', 'Studio', 'T1', 'T2', 'T3+', 'Colocation'] as const;
export type HousingCategory = (typeof HOUSING_CATEGORIES)[number];

export interface UserFilters {
  cities: CityRef[];
  departments: PlaceRef[];
  regions: PlaceRef[];
  types: HousingCategory[];
  maxRent: number | null;
  minSurface: number | null;
  keywords: string;
  notifyNew: boolean;
  notifyReappear: boolean;
  paused: boolean;
}

export interface FiltersResponse {
  filters: UserFilters;
  summary: string[];
  matchingNow: number;
  /** After a save: listings already available that were just sent on Telegram. */
  sentNow?: number;
}

export interface Places {
  departments: Array<PlaceRef & { available: number }>;
  regions: Array<PlaceRef & { available: number }>;
}

export interface BotInfo {
  configured: boolean;
  username: string | null;
  url: string | null;
}

export interface SessionUser {
  id: number;
  name: string;
  phone: string;
  telegramLinked: boolean;
  telegramUsername: string | null;
  filters: UserFilters;
  lastLoginAt: string | null;
}

export type RequestCodeResult =
  | { status: 'not_allowed' }
  | { status: 'telegram_required'; botUsername: string | null; botUrl: string | null }
  | { status: 'code_sent'; telegramUsername: string | null; resendInSeconds: number }
  | { status: 'unavailable' };

export interface UserNotification {
  id: number;
  housingId: number;
  type: 'new' | 'reappeared';
  status: 'pending' | 'sent' | 'failed';
  error: string | null;
  createdAt: string;
  sentAt: string | null;
  residence: string;
  city: string;
  rent: number;
  housingType: string;
  url: string;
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

export interface PublicStatus {
  monitoring: {
    running: boolean;
    scraperMode: 'live' | 'mock';
    intervalMinutes: number;
    lastRunAt: string | null;
    lastSuccessAt: string | null;
    nextRunAt: string | null;
    lastDurationMs: number | null;
    healthy: boolean;
  };
  housing: {
    total: number;
    available: number;
    unavailable: number;
    disappeared: number;
    availableToday: number;
  };
}

export interface AdminStatus extends PublicStatus {
  monitoring: PublicStatus['monitoring'] & { consecutiveErrors: number; lastError: string | null };
  users: { total: number; active: number; linked: number };
  notifications: { sentLast24h: number; failedRunsLast24h: number; queue: number };
  telegram: BotInfo & { polling: boolean; lastError: string | null; lastPollAt: string | null };
  recentRuns: MonitoringRun[];
  uptimeSeconds: number;
}

export interface AdminUser {
  id: number;
  phone: string;
  name: string;
  active: boolean;
  receivesAdminAlerts: boolean;
  telegramLinked: boolean;
  telegramUsername: string | null;
  telegramLinkedAt: string | null;
  filtersSummary: string[];
  paused: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface InviteInfo {
  appUrl: string | null;
  botUsername: string | null;
  botUrl: string | null;
}
