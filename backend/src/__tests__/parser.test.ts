import {
  buildAccommodationUrl,
  buildImageUrl,
  detectHousingType,
  extractCityFromAddress,
  extractPostcode,
  normalizeRentCents,
  pickRent,
} from '../scraper/crous.parser';

describe('normalizeRentCents', () => {
  it('converts integer cents to euros', () => {
    expect(normalizeRentCents(45000)).toBe(450);
    expect(normalizeRentCents(23614)).toBe(236.14);
    expect(normalizeRentCents(0)).toBe(0);
  });

  it('is defensive about bad input', () => {
    expect(normalizeRentCents(null)).toBe(0);
    expect(normalizeRentCents(undefined)).toBe(0);
    expect(normalizeRentCents(-100)).toBe(0);
    expect(normalizeRentCents(Number.NaN)).toBe(0);
  });
});

describe('pickRent', () => {
  it('prefers the "alone" occupation mode', () => {
    const r = pickRent([
      { type: 'house_sharing', rent: { min: 20000, max: 20000 } },
      { type: 'alone', rent: { min: 43000, max: 43000 } },
    ]);
    expect(r).toEqual({ rent: 430, mode: 'alone' });
  });

  it('falls back to the cheapest mode', () => {
    const r = pickRent([
      { type: 'couple', rent: { min: 60000, max: 60000 } },
      { type: 'house_sharing', rent: { min: 31000, max: 31000 } },
    ]);
    expect(r).toEqual({ rent: 310, mode: 'house_sharing' });
  });

  it('handles an empty list', () => {
    expect(pickRent([])).toEqual({ rent: 0, mode: 'unknown' });
    expect(pickRent(undefined)).toEqual({ rent: 0, mode: 'unknown' });
  });
});

describe('extractCityFromAddress', () => {
  it.each([
    ["35 rue d'Arsonval 19000 TULLE", 'Tulle'],
    ['22 avenue Jean Nicoli, BP 55, 20250 CORTE', 'Corte'],
    ["1 All. d'Athènes, 67000 Strasbourg", 'Strasbourg'],
    ['12 place de l infanterie de marine 08140 BAZEILLES', 'Bazeilles'],
    ['5 avenue des Frères Lumière 69008 LYON CEDEX 08', 'Lyon'],
    ['2 rue Ernest Duvillard - BP 80523 - 90016 BELFORT CEDEX', 'Belfort'],
    ['Avenue du Commandant CLERE 40000 MONT-DE-MARSAN', 'Mont-De-Marsan'],
  ])('%s -> %s', (address, city) => {
    expect(extractCityFromAddress(address)).toBe(city);
  });

  it('falls back to the last segment when no postcode is present', () => {
    expect(extractCityFromAddress('Quelque part, Paris')).toBe('Paris');
    expect(extractCityFromAddress('Paris')).toBe('Paris');
  });
});

describe('extractPostcode', () => {
  it('pulls the 5-digit code', () => {
    expect(extractPostcode("35 rue d'Arsonval 19000 TULLE")).toBe('19000');
    expect(extractPostcode('no code here')).toBeNull();
  });
});

describe('detectHousingType', () => {
  it.each([
    ['Tulle Chambre simple', undefined, undefined, 'Chambre'],
    ['G024 STUDIO', undefined, undefined, 'Studio'],
    ['T1', 1, undefined, 'T1'],
    ['T2 bis', undefined, undefined, 'T2 bis'],
    ['Chambre en colocation', undefined, undefined, 'Colocation'],
    ['Appartement', 3, undefined, 'T3'],
    ['Logement mystère', undefined, 1, 'T2'],
    ['', undefined, undefined, 'Logement'],
  ])('%s -> %s', (label, roomCount, bedroomCount, expected) => {
    expect(detectHousingType(label, roomCount, bedroomCount)).toBe(expected);
  });
});

describe('url builders', () => {
  it('builds the public accommodation URL', () => {
    expect(buildAccommodationUrl('https://trouverunlogement.lescrous.fr', 47, 1458)).toBe(
      'https://trouverunlogement.lescrous.fr/tools/47/accommodations/1458',
    );
  });

  it('builds an image URL and encodes spaces', () => {
    expect(buildImageUrl('https://x.fr', 'abc/Pascal Martin.jpg')).toBe(
      'https://x.fr/media/cache/resolve/preview/abc/Pascal%20Martin.jpg',
    );
    expect(buildImageUrl('https://x.fr', null)).toBeNull();
  });
});
