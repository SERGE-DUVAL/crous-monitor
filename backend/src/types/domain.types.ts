/** Internal domain model — everything downstream of the scraper works with these. */

export type HousingStatus = 'available' | 'unavailable' | 'disappeared';

export type OccupationMode = 'alone' | 'couple' | 'house_sharing' | 'unknown';

/** Official location of a residence (geo.api.gouv.fr, or parsed from the address). */
export interface HousingLocation {
  city: string;
  /** INSEE code of the commune, when known (e.g. "75056" for Paris). */
  cityCode: string | null;
  postcode: string | null;
  departmentCode: string | null;
  departmentName: string | null;
  regionCode: string | null;
  regionName: string | null;
}

/** Output of parsing + normalising one CROUS API item (no persistence fields). */
export interface NormalizedHousing extends HousingLocation {
  externalId: string;
  residence: string;
  /** Name of the CROUS that manages the residence (e.g. "Montpellier"). */
  crous: string | null;
  address: string;
  /** Detected human type: "Studio" | "Chambre" | "T1" | "T2" | ... */
  type: string;
  rawLabel: string;
  surfaceMin: number | null;
  surfaceMax: number | null;
  /** Monthly rent in euros. */
  rent: number;
  /** One-off booking fee in euros (CROUS `bookingData.amount`), if known. */
  bookingFee: number | null;
  /** Monthly charges — the CROUS API does not expose these, always null for now. */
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
  /**
   * Incremented every time the listing becomes available (first appearance,
   * back after being unavailable, back after disappearing). Notifications are
   * deduplicated per (listing, episode), so each new availability is announced
   * exactly once.
   */
  availabilityEpisode: number;
  /** Consecutive scans in which the listing was absent from the CROUS results. */
  missedScans: number;
  lastAvailableAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

export type RunStatus = 'running' | 'completed' | 'failed';

export interface MonitoringRun {
  id: number;
  status: RunStatus;
  housingsFound: number;
  newHousings: number;
  reappearedHousings: number;
  disappearedHousings: number;
  /** User × listing pairs that passed a user's filters. */
  matchedHousings: number;
  /** Telegram messages queued for users. */
  notificationsSent: number;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
}

export type ScanEventType = 'new' | 'reappeared';

/** A listing that just became available. */
export interface ScanEvent {
  type: ScanEventType;
  housing: Housing;
  episode: number;
}

export interface ScanResult {
  found: number;
  newCount: number;
  reappearedCount: number;
  disappearedCount: number;
  updatedCount: number;
  /** True when the database was empty before this scan (first ever run). */
  baseline: boolean;
  /** False when the CROUS answer looked incomplete (disappearances were not applied). */
  complete: boolean;
  events: ScanEvent[];
}

export interface HousingEventRecord {
  id: number;
  housingId: number;
  externalId: string;
  type: ScanEventType;
  episode: number;
  createdAt: string;
}

// --------------------------------------------------------------------------- //
// Users & filters
// --------------------------------------------------------------------------- //

export interface CityRef {
  /** INSEE code — preferred for matching. */
  code: string | null;
  name: string;
  departmentCode: string | null;
}

export interface PlaceRef {
  code: string;
  name: string;
}

/** Housing categories offered in the filter UI. */
export const HOUSING_CATEGORIES = ['Chambre', 'Studio', 'T1', 'T2', 'T3+', 'Colocation'] as const;
export type HousingCategory = (typeof HOUSING_CATEGORIES)[number];

export interface UserFilters {
  /** Location: a listing matches if it is in ANY of the cities, departments or regions. Empty = anywhere. */
  cities: CityRef[];
  departments: PlaceRef[];
  regions: PlaceRef[];
  types: HousingCategory[];
  maxRent: number | null;
  minSurface: number | null;
  /** Comma-separated words; at least one must appear (residence, address, label). */
  keywords: string;
  notifyNew: boolean;
  notifyReappear: boolean;
  /** Stops all Telegram alerts without changing the filters. */
  paused: boolean;
}

export const DEFAULT_FILTERS: UserFilters = {
  cities: [],
  departments: [],
  regions: [],
  types: [],
  maxRent: null,
  minSurface: null,
  keywords: '',
  notifyNew: true,
  notifyReappear: true,
  paused: false,
};

export interface AppUser {
  id: number;
  phone: string;
  name: string;
  active: boolean;
  /** Receives technical alerts (scans failing repeatedly). */
  receivesAdminAlerts: boolean;
  telegramChatId: string | null;
  telegramUsername: string | null;
  telegramLinkedAt: string | null;
  filters: UserFilters;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type UserNotificationStatus = 'pending' | 'sent' | 'failed';

export interface UserNotificationRecord {
  id: number;
  userId: number;
  housingId: number;
  externalId: string;
  episode: number;
  type: ScanEventType;
  status: UserNotificationStatus;
  error: string | null;
  createdAt: string;
  sentAt: string | null;
}

export type SessionKind = 'user' | 'admin';
