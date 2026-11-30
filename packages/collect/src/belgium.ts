import { fold } from './text';

// The positive test of a place in Belgium (ADR 0028; docs/SOURCES.md, section 2.6). The career
// pages of global employers list offers from every country: an offer is kept only when its place
// names Belgium, one of its regions or one of its cities. An unknown place ("2 Locations",
// "Remote") is set aside, never kept by default, or "Bangalore, India" would pass as unknown.

const COUNTRY = /\b(belgium|belgique|belgie|belgien|belgica|belgio)\b/;

/** Regions and provinces that may follow a city: "Mechelen, Flanders". */
const REGION =
  /^(flanders|flandre|flandres|vlaanderen|wallonia|wallonie|wallonien|brussels[- ]capital(?: region)?|bruxelles[- ]capitale|brussels region|region de bruxelles[- ]capitale|brussels hoofdstedelijk gewest|brabant wallon|walloon brabant|vlaams[- ]brabant|flemish brabant|oost[- ]vlaanderen|east flanders|west[- ]vlaanderen|west flanders|antwerp province|provincie antwerpen|hainaut|henegouwen|province de liege|province de namur)$/;

/** Belgian cities and communes that career pages name, folded (no accents, lower case). */
const CITIES = new Set([
  'aalst',
  'aalter',
  'aarschot',
  'aartselaar',
  'alost',
  'anderlecht',
  'antwerp',
  'antwerpen',
  'anvers',
  'arlon',
  'asse',
  'auderghem',
  'beersel',
  'beveren',
  'boom',
  'brasschaat',
  'braine-l alleud',
  "braine-l'alleud",
  'brugge',
  'bruges',
  'brussel',
  'brussels',
  'bruxelles',
  'charleroi',
  'courtrai',
  'deinze',
  'dendermonde',
  'diegem',
  'diest',
  'dilbeek',
  'dinant',
  'doornik',
  'edegem',
  'eeklo',
  'eupen',
  'etterbeek',
  'evere',
  'forest',
  'gand',
  'geel',
  'gembloux',
  'genk',
  'gent',
  'geraardsbergen',
  'ghent',
  'gosselies',
  'grimbergen',
  'groot-bijgaarden',
  'halle',
  'hasselt',
  'heist-op-den-berg',
  'herentals',
  'heverlee',
  'hoboken',
  'huy',
  'ieper',
  'ixelles',
  'izegem',
  'jette',
  'kapellen',
  'knokke',
  'kontich',
  'kortenberg',
  'kortrijk',
  'la hulpe',
  'leuven',
  'liege',
  'lier',
  'lokeren',
  'lommel',
  'louvain',
  'louvain-la-neuve',
  'luik',
  'machelen',
  'malines',
  'mechelen',
  'meise',
  'menen',
  'merelbeke',
  'molenbeek',
  'mons',
  'mont-saint-guibert',
  'mortsel',
  'namen',
  'namur',
  'nivelles',
  'ninove',
  'oostende',
  'ostend',
  'ostende',
  'ottignies',
  'oudenaarde',
  'overijse',
  'puurs',
  'rixensart',
  'roeselare',
  'ronse',
  'schaerbeek',
  'schoten',
  'seraing',
  'sint-niklaas',
  'sint-truiden',
  'strombeek-bever',
  'temse',
  'ter hulpen',
  'tervuren',
  'tienen',
  'tongeren',
  'tournai',
  'turnhout',
  'uccle',
  'ukkel',
  'verviers',
  'vilvoorde',
  'waregem',
  'waterloo',
  'wavre',
  'wemmel',
  'wetteren',
  'wilrijk',
  'woluwe',
  'zaventem',
  'zellik',
  'zottegem',
  'zwijnaarde',
]);

/** "Brussels area", "1000 Bruxelles", "Gent 9000", "Antwerp office": the city alone. */
function cityOf(segment: string): string {
  return segment
    .replace(/^\d{4}\s+/, '')
    .replace(/\s+\d{4}$/, '')
    .replace(/\s+(area|region|office|hq|metropolitan area)$/, '')
    .trim();
}

/** True when the place names Belgium, or a Belgian city followed by nothing foreign. */
export function inBelgium(location: string | null | undefined): boolean {
  return belgianPlace(location) !== null;
}

/**
 * The Belgian part of a place that may list several ("Brussels, Belgium; Prague, Czech
 * Republic"), or null when none is in Belgium.
 */
export function belgianPlace(location: string | null | undefined): string | null {
  if (!location) return null;
  for (const part of location.split(/[;|•\n]|\s\/\s/)) {
    const text = fold(part);
    if (text === '') continue;
    if (COUNTRY.test(text)) return part.trim();
    const segments = text
      .split(/,|\s[-–]\s|\(/)
      .map((segment) => segment.replace(/\)\s*$/, '').trim())
      .filter((segment) => segment !== '');
    const [first, ...rest] = segments;
    if (first === undefined || !CITIES.has(cityOf(first))) continue;
    // "Antwerp, NY" or "Halle, Germany": something foreign after the city sets it aside.
    const belgian = (segment: string) =>
      REGION.test(segment) || /^\d{4}$/.test(segment) || CITIES.has(cityOf(segment));
    if (rest.every(belgian)) return part.trim();
  }
  return null;
}
