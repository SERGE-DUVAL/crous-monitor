/** Internal domain model — everything downstream of the scraper works with these. */

export type HousingStatus = 'available' | 'unavailable' | 'disappeared';

export type OccupationMode = 'alone' | 'couple' | 'house_sharing' | 'unknown';

/** Output of parsing + normalising one CROUS API item (no persistence fields). */
export interface NormalizedHousing {
  externalId: string;
  residence: string;
  city: string;
  region: string | null;
  address: string;
  /** Detected human type: "Studio" | "Chambre" | "T1" | "T2" | ... | raw label. */
  type: string;
  rawLabel: string;
  surfaceMin: number | null;
  surfaceMax: number | null;
  /** Monthly rent in euros. */
  rent: number;
  /** One-off booking fee in euros (CROUS `bookingData.amount`), if known. */
  bookingFee: number | null;
  /** Monthly charges — CROUS API does not expose these, always null for now. */
  charges: number | null;
  occupationMode: OccupationMode;
  available: boolean;
  lat: number | null;
  lon: number | null;
  imageUrl: string | null;
  url: string;
}

export interface Housing extends NormalizedHousing {
  id: number;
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

export interface SearchConfiguration {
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

export type SearchConfigurationInput = Partial<
  Omit<SearchConfiguration, 'id' | 'createdAt' | 'updatedAt' | 'enabledFilters'>
> & { enabledFilters?: Partial<FilterToggles> };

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

export type NotificationType = 'new' | 'reappeared';

export interface NotificationRecord {
  id: number;
  housingId: number;
  externalId: string;
  type: NotificationType;
  title: string;
  body: string;
  createdAt: string;
}

export interface StoredPushSubscription {
  id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  createdAt: string;
  lastSeenAt: string;
}

export type ScanEventType = 'new' | 'reappeared';

export interface ScanEvent {
  type: ScanEventType;
  housing: Housing;
}

export interface ScanResult {
  found: number;
  newCount: number;
  reappearedCount: number;
  disappearedCount: number;
  updatedCount: number;
  events: ScanEvent[];
}
