export type CrimeCategoryId =
  | 'homicide'
  | 'assault'
  | 'robbery'
  | 'sexual_assault'
  | 'weapons_firearms'
  | 'threats_harassment'
  | 'other_violent';

export interface CrimeCategoryMeta {
  id: CrimeCategoryId;
  label: string;
  shortLabel: string;
  color: string;
  severityWeight: number;
  description: string;
  oftenRedacted?: boolean;
}

export const CRIME_CATEGORIES: CrimeCategoryMeta[] = [
  {
    id: 'homicide',
    label: 'Homicide & Attempted Murder',
    shortLabel: 'Homicide',
    color: '#991b1b',
    severityWeight: 10,
    description: 'First/second-degree murder, manslaughter, infanticide, and attempted murder.',
  },
  {
    id: 'assault',
    label: 'Assault (Levels 1–3)',
    shortLabel: 'Assault',
    color: '#dc2626',
    severityWeight: 5,
    description: 'Common assault, assault with a weapon or causing bodily harm, and aggravated assault.',
  },
  {
    id: 'robbery',
    label: 'Robbery & Extortion',
    shortLabel: 'Robbery',
    color: '#ea580c',
    severityWeight: 6,
    description: 'Robbery involving firearms, weapons, or threats of violence, plus violent extortion.',
  },
  {
    id: 'sexual_assault',
    label: 'Sexual Assault & Violations',
    shortLabel: 'Sexual Assault',
    color: '#be123c',
    severityWeight: 8,
    description: 'Levels 1–3 sexual assault. Most Canadian police portals strip exact coordinates for victim privacy.',
    oftenRedacted: true,
  },
  {
    id: 'weapons_firearms',
    label: 'Firearms & Weapons Offences',
    shortLabel: 'Weapons',
    color: '#b45309',
    severityWeight: 7,
    description: 'Discharging a firearm with intent, shootings, pointing a firearm, and restricted weapons.',
  },
  {
    id: 'threats_harassment',
    label: 'Uttering Threats & Harassment',
    shortLabel: 'Threats',
    color: '#475569',
    severityWeight: 3,
    description: 'Criminal harassment, uttering threats of death or bodily harm, and intimidation.',
  },
  {
    id: 'other_violent',
    label: 'Other Violent Violations',
    shortLabel: 'Other Violent',
    color: '#64748b',
    severityWeight: 4,
    description: 'Abduction, forcible confinement, kidnapping, and other Criminal Code violent offences.',
  },
];

export const CRIME_CATEGORY_MAP: Record<CrimeCategoryId, CrimeCategoryMeta> = Object.fromEntries(
  CRIME_CATEGORIES.map((c) => [c.id, c])
) as Record<CrimeCategoryId, CrimeCategoryMeta>;

export type ProvinceCode =
  | 'ON'
  | 'QC'
  | 'BC'
  | 'AB'
  | 'MB'
  | 'SK'
  | 'NS'
  | 'NB'
  | 'NL'
  | 'PE'
  | 'NT'
  | 'YT'
  | 'NU';

export type GranularityTier =
  | 'intersection_or_block'
  | 'neighbourhood'
  | 'aggregate_only';

export type LocationPrecision = 'intersection' | 'block' | 'neighbourhood_centroid';

export type UncorroboratedReason =
  | 'privacy_redacted_sexual_offence'
  | 'municipal_aggregate_only'
  | 'rcmp_detachment_summary'
  | 'statcan_cma_unmatched';

export type TimeRangeId = '7d' | '30d' | 'ytd';

export interface CityRecord {
  id: string;
  rank: number;
  name: string;
  province: ProvinceCode;
  population: number;
  lat: number;
  lng: number;
  policeService: string;
  granularity: GranularityTier;
  smallestAreaLabel: string;
  sourcePortal: string;
  sourceUrl: string;
  hasLivePointFeed: boolean;
}

export interface IncidentPoint {
  id: string;
  cityId: string;
  province: ProvinceCode;
  crimeType: CrimeCategoryId;
  subType: string;
  reportedDate: string; // YYYY-MM-DD
  lat: number;
  lng: number;
  addressLabel: string;
  reportingArea: string;
  precision: LocationPrecision;
  source: string;
}

export interface UncorroboratedEntry {
  cityId: string;
  province: ProvinceCode;
  crimeType: CrimeCategoryId;
  period: TimeRangeId;
  count: number;
  reason: UncorroboratedReason;
  reportingArea: string;
  source: string;
}

export interface SourceStatus {
  id: string;
  name: string;
  coverage: string;
  apiType: string;
  granularity: string;
  lastSynced: string;
  status: 'active' | 'aggregate_only' | 'planned';
  url: string;
}

export interface DatasetMetadata {
  generatedAt: string;
  nextScheduledSync: string;
  scheduleCron: string;
  datasetMode: 'baseline_snapshot' | 'live_weekly';
  note: string;
  totalCitiesTracked: number;
  citiesWithPointFeeds: number;
  citiesAggregateOnly: number;
  sources: SourceStatus[];
}

export const PROVINCE_NAMES: Record<ProvinceCode, string> = {
  ON: 'Ontario',
  QC: 'Quebec',
  BC: 'British Columbia',
  AB: 'Alberta',
  MB: 'Manitoba',
  SK: 'Saskatchewan',
  NS: 'Nova Scotia',
  NB: 'New Brunswick',
  NL: 'Newfoundland and Labrador',
  PE: 'Prince Edward Island',
  NT: 'Northwest Territories',
  YT: 'Yukon',
  NU: 'Nunavut',
};

export const UNCORROBORATED_REASON_LABELS: Record<UncorroboratedReason, string> = {
  privacy_redacted_sexual_offence: 'Privacy-redacted coordinates (sexual offence)',
  municipal_aggregate_only: 'Municipal portal publishes area totals only',
  rcmp_detachment_summary: 'RCMP detachment aggregate reporting',
  statcan_cma_unmatched: 'StatsCan UCR/CMA summary (no address)',
};
