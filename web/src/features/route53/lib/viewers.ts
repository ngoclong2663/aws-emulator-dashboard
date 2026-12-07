/**
 * Where a viewer can be, for working out a geolocation or latency answer: the country, its continent (Route 53's
 * codes) and the AWS Region nearest to it. A short list on purpose; a record for another country still matches by code.
 */
export const VIEWERS = [
  { country: "US", name: "United States", continent: "NA", region: "us-east-1" },
  { country: "CA", name: "Canada", continent: "NA", region: "ca-central-1" },
  { country: "MX", name: "Mexico", continent: "NA", region: "mx-central-1" },
  { country: "BR", name: "Brazil", continent: "SA", region: "sa-east-1" },
  { country: "AR", name: "Argentina", continent: "SA", region: "sa-east-1" },
  { country: "GB", name: "United Kingdom", continent: "EU", region: "eu-west-2" },
  { country: "IE", name: "Ireland", continent: "EU", region: "eu-west-1" },
  { country: "FR", name: "France", continent: "EU", region: "eu-west-3" },
  { country: "DE", name: "Germany", continent: "EU", region: "eu-central-1" },
  { country: "IT", name: "Italy", continent: "EU", region: "eu-south-1" },
  { country: "ES", name: "Spain", continent: "EU", region: "eu-south-2" },
  { country: "SE", name: "Sweden", continent: "EU", region: "eu-north-1" },
  { country: "ZA", name: "South Africa", continent: "AF", region: "af-south-1" },
  { country: "AE", name: "United Arab Emirates", continent: "AS", region: "me-central-1" },
  { country: "IN", name: "India", continent: "AS", region: "ap-south-1" },
  { country: "SG", name: "Singapore", continent: "AS", region: "ap-southeast-1" },
  { country: "VN", name: "Vietnam", continent: "AS", region: "ap-southeast-1" },
  { country: "JP", name: "Japan", continent: "AS", region: "ap-northeast-1" },
  { country: "KR", name: "South Korea", continent: "AS", region: "ap-northeast-2" },
  { country: "AU", name: "Australia", continent: "OC", region: "ap-southeast-2" },
  { country: "NZ", name: "New Zealand", continent: "OC", region: "ap-southeast-2" },
] as const;

export type TViewer = (typeof VIEWERS)[number];

export const CONTINENTS: Record<string, string> = { AF: "Africa", AN: "Antarctica", AS: "Asia", EU: "Europe", NA: "North America", OC: "Oceania", SA: "South America" };

export const viewerOf = (country: string | undefined) => VIEWERS.find((v) => v.country === country);

/** The continents whose Regions start with these prefixes: a rough "nearest" when no record has the viewer's own Region. */
export const REGION_CONTINENT: Record<string, string> = { us: "NA", ca: "NA", mx: "NA", sa: "SA", eu: "EU", af: "AF", me: "AS", il: "AS", ap: "AS" };

export const continentOfRegion = (region: string) => (region.startsWith("ap-southeast-2") || region.startsWith("ap-southeast-4") ? "OC" : (REGION_CONTINENT[region.split("-")[0]] ?? null));
