/**
 * Raw shapes returned by the public CROUS search API
 * (`POST https://trouverunlogement.lescrous.fr/api/fr/search/<toolId>`).
 *
 * Captured from a live response on 2026-08-28. The API is undocumented and can
 * change; every consumer must treat these types as "best effort" and the
 * normaliser validates the parts it actually depends on.
 */

export interface CrousSearchRequest {
  idTool: number;
  need_aggregation: boolean;
  page: number;
  pageSize: number;
  sector: string | null;
  occupationModes: string[];
  location: Array<{ lon: number; lat: number }>;
  residence: string | null;
  precision: number;
  equipment: string[];
}

export interface CrousMedia {
  src: string;
  description?: string | null;
}

export interface CrousResidence {
  id?: string;
  code?: number;
  label: string;
  address: string;
  description?: string | null;
  location?: { lon: number; lat: number } | null;
  entity?: { id: number; name: string } | null;
  medias?: CrousMedia[];
}

export interface CrousOccupationMode {
  type: string; // "alone" | "couple" | "house_sharing" | ...
  rent: { min: number; max: number }; // cents
}

export interface CrousArea {
  min: number | null;
  max: number | null;
}

export interface CrousEquipment {
  id: string;
  category: string;
  label: string;
}

export interface CrousHousingItem {
  id: number;
  reference?: string;
  code?: number;
  label: string;
  roomCount?: number;
  bedCount?: number;
  bedroomCount?: number;
  area: CrousArea;
  available: boolean;
  inUnavailabilityPeriod?: boolean;
  unavailabilityMessage?: string | null;
  bookingData?: { amount?: number } | null;
  occupationModes: CrousOccupationMode[];
  equipments?: CrousEquipment[];
  medias?: CrousMedia[];
  residence: CrousResidence;
}

export interface CrousSearchResponse {
  results: {
    total?: { value: number; relation: string } | number;
    page?: number;
    pageSize?: number;
    items: CrousHousingItem[];
  };
}
