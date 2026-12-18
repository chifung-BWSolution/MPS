export interface ArtistFormDraftFields {
  applicationNo: string;
  applicationDate: string;
  nameZh: string;
  nameEn: string;
  displayName: string;
  gender: string;
  birthDate: string;
  age: string;
  idLastFour: string;
  nationality: string;
  residence: string;
  residenceOther: string;
  phone: string;
  whatsapp: string;
  email: string;
  emergencyName: string;
  emergencyRelation: string;
  emergencyPhone: string;
  categories: string[];
  categoryOther: string;
  height: string;
  weight: string;
  shoeSize: string;
  clothingSize: string;
  hairColor: string;
  languages: string[];
  languageOther: string;
  languageFluency: string;
  readScriptAbility: string;
  adlibAbility: string;
  outdoorShooting: string;
  studioShooting: string;
  liveStreaming: string;
  travelAvailability: string[];
  earlyNightShift: string;
  weekendHolidayWork: string;
  licenseOrQualification: string;
  specialTalents: string;
  instagramAccount: string;
  instagramFollowers: string;
  xiaohongshuAccount: string;
  xiaohongshuFollowers: string;
  youtubeAccount: string;
  youtubeFollowers: string;
  facebookAccount: string;
  facebookFollowers: string;
  tiktokAccount: string;
  tiktokFollowers: string;
  otherPlatform: string;
  writeContentAbility: string;
  shootEditAbility: string;
  liveCommerceExperience: string;
  liveCommerceDetails: string;
  portfolioLinks: string;
  signedCompanyBefore: string;
  contractStatus: string;
  agencyCompanyName: string;
  contractPeriod: string;
  needAgencyConsent: string;
  previousBrands: string;
  shootingTypes: string[];
  representativeWorks: string;
  pricingModes: string[];
  priceRangeFrom: string;
  priceRangeTo: string;
  reimbursableExpenses: string;
  imagePositioning: string[];
  developmentFocus: string;
  unacceptableJobs: string;
  dreamBrands: string;
  companySupportDirections: string[];
  companySupportOther: string;
  submittedFiles: string[];
  otherFileNote: string;
  uploadedFileNames: string[];
  applicantSignature: string;
  applicantSignDate: string;
  guardianName: string;
  guardianSignature: string;
  guardianSignDate: string;
}

const ARTIST_FORM_STRING_FIELDS = [
  'applicationNo',
  'applicationDate',
  'nameZh',
  'nameEn',
  'displayName',
  'gender',
  'birthDate',
  'age',
  'idLastFour',
  'nationality',
  'residence',
  'residenceOther',
  'phone',
  'whatsapp',
  'email',
  'emergencyName',
  'emergencyRelation',
  'emergencyPhone',
  'categoryOther',
  'height',
  'weight',
  'shoeSize',
  'clothingSize',
  'hairColor',
  'languageOther',
  'languageFluency',
  'readScriptAbility',
  'adlibAbility',
  'outdoorShooting',
  'studioShooting',
  'liveStreaming',
  'earlyNightShift',
  'weekendHolidayWork',
  'licenseOrQualification',
  'specialTalents',
  'instagramAccount',
  'instagramFollowers',
  'xiaohongshuAccount',
  'xiaohongshuFollowers',
  'youtubeAccount',
  'youtubeFollowers',
  'facebookAccount',
  'facebookFollowers',
  'tiktokAccount',
  'tiktokFollowers',
  'otherPlatform',
  'writeContentAbility',
  'shootEditAbility',
  'liveCommerceExperience',
  'liveCommerceDetails',
  'portfolioLinks',
  'signedCompanyBefore',
  'contractStatus',
  'agencyCompanyName',
  'contractPeriod',
  'needAgencyConsent',
  'previousBrands',
  'representativeWorks',
  'priceRangeFrom',
  'priceRangeTo',
  'reimbursableExpenses',
  'developmentFocus',
  'unacceptableJobs',
  'dreamBrands',
  'companySupportOther',
  'otherFileNote',
  'applicantSignature',
  'applicantSignDate',
  'guardianName',
  'guardianSignature',
  'guardianSignDate',
] as const satisfies readonly (keyof ArtistFormDraftFields)[];

const ARTIST_FORM_ARRAY_FIELDS = [
  'categories',
  'languages',
  'travelAvailability',
  'shootingTypes',
  'pricingModes',
  'imagePositioning',
  'companySupportDirections',
  'submittedFiles',
  'uploadedFileNames',
] as const satisfies readonly (keyof ArtistFormDraftFields)[];

const asStringList = (value: unknown): string[] | null => {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) return null;
  return value;
};

/** Keep only known form fields. Unknown or mistyped values are dropped. */
export function artistFormDraftFromPayload(payload: unknown): Partial<ArtistFormDraftFields> | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const source = payload as Record<string, unknown>;
  const next: Partial<ArtistFormDraftFields> = {};
  for (const key of ARTIST_FORM_STRING_FIELDS) {
    const value = source[key];
    if (typeof value === 'string') next[key] = value;
  }
  for (const key of ARTIST_FORM_ARRAY_FIELDS) {
    const value = asStringList(source[key]);
    if (value) next[key] = value;
  }
  return next;
}

export function artistFormDraftName(payload: unknown): string {
  const draft = artistFormDraftFromPayload(payload);
  return draft?.nameZh?.trim() || draft?.nameEn?.trim() || draft?.displayName?.trim() || '';
}

const ARTIST_FORM_FIELD_COUNT = ARTIST_FORM_STRING_FIELDS.length + ARTIST_FORM_ARRAY_FIELDS.length;

/** Share of known fields that have a value. Missing fields count as empty. */
export function artistFormDraftPercent(payload: unknown): number {
  const draft = artistFormDraftFromPayload(payload);
  if (!draft || ARTIST_FORM_FIELD_COUNT === 0) return 0;
  let filled = 0;
  for (const key of ARTIST_FORM_STRING_FIELDS) {
    if ((draft[key] ?? '').trim().length > 0) filled += 1;
  }
  for (const key of ARTIST_FORM_ARRAY_FIELDS) {
    if ((draft[key]?.length ?? 0) > 0) filled += 1;
  }
  return Math.round((filled / ARTIST_FORM_FIELD_COUNT) * 100);
}

/** The draft table or RPC is not on this database, so there is nothing to delete. */
export function isMissingArtistFormDraftStore(error: { message?: string; code?: string } | null | undefined): boolean {
  const code = error?.code ?? '';
  const message = error?.message ?? '';
  return code === 'PGRST202'
    || code === '42883'
    || code === '42P01'
    || /could not find the function|could not find the table|does not exist/i.test(message);
}
