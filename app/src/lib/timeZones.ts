/**
 * ROTA — Curated Time Zone List & Helpers (Phase 13)
 * Curated, alphabetically sorted list of 89 canonical IANA zones and human-readable city labels.
 */

export interface TimeZoneEntry {
  id: string;
  label: string;
  keywords: string[];
}

export interface TimeZoneSelectOption {
  value: string;
  label: string;
  keywords: string[];
}

const RAW_TIME_ZONES: TimeZoneEntry[] = [
  { id: 'Africa/Accra', label: 'Accra, Ghana', keywords: ['ghana', 'gmt', 'west africa'] },
  { id: 'Africa/Addis_Ababa', label: 'Addis Ababa, Ethiopia', keywords: ['ethiopia', 'eat', 'east africa'] },
  { id: 'Australia/Adelaide', label: 'Adelaide, Australia', keywords: ['australia', 'south australia', 'acst', 'acdt'] },
  { id: 'Africa/Algiers', label: 'Algiers, Algeria', keywords: ['algeria', 'cet', 'north africa'] },
  { id: 'Asia/Amman', label: 'Amman, Jordan', keywords: ['jordan', 'middle east'] },
  { id: 'America/Anchorage', label: 'Anchorage, United States', keywords: ['usa', 'us', 'alaska', 'akst', 'akdt'] },
  { id: 'Pacific/Apia', label: 'Apia, Samoa', keywords: ['samoa', 'pacific'] },
  { id: 'Europe/Athens', label: 'Athens, Greece', keywords: ['greece', 'eet', 'eest', 'europe'] },
  { id: 'Pacific/Auckland', label: 'Auckland, New Zealand', keywords: ['new zealand', 'nz', 'nzst', 'nzdt'] },
  { id: 'Asia/Bangkok', label: 'Bangkok, Thailand', keywords: ['thailand', 'ict', 'indochina', 'southeast asia'] },
  { id: 'Europe/Berlin', label: 'Berlin, Germany', keywords: ['germany', 'deutschland', 'cet', 'cest', 'europe'] },
  { id: 'America/Bogota', label: 'Bogotá, Colombia', keywords: ['colombia', 'bogota', 'cot', 'south america'] },
  { id: 'Australia/Brisbane', label: 'Brisbane, Australia', keywords: ['australia', 'queensland', 'aest'] },
  { id: 'America/Argentina/Buenos_Aires', label: 'Buenos Aires, Argentina', keywords: ['argentina', 'art', 'south america'] },
  { id: 'Africa/Cairo', label: 'Cairo, Egypt', keywords: ['egypt', 'eet', 'north africa'] },
  { id: 'America/Cancun', label: 'Cancún, Mexico', keywords: ['mexico', 'cancun', 'quintana roo', 'est'] },
  { id: 'America/Caracas', label: 'Caracas, Venezuela', keywords: ['venezuela', 'vet', 'south america'] },
  { id: 'Africa/Casablanca', label: 'Casablanca, Morocco', keywords: ['morocco', 'rabat', 'north africa'] },
  { id: 'America/Chicago', label: 'Chicago, United States', keywords: ['usa', 'us', 'central', 'cst', 'cdt'] },
  { id: 'Australia/Darwin', label: 'Darwin, Australia', keywords: ['australia', 'northern territory', 'acst'] },
  { id: 'America/Denver', label: 'Denver, United States', keywords: ['usa', 'us', 'mountain', 'mst', 'mdt'] },
  { id: 'Asia/Dhaka', label: 'Dhaka, Bangladesh', keywords: ['bangladesh', 'bst', 'south asia'] },
  { id: 'Asia/Dubai', label: 'Dubai, United Arab Emirates', keywords: ['uae', 'emirates', 'abu dhabi', 'gst', 'gulf'] },
  { id: 'America/Edmonton', label: 'Edmonton, Canada', keywords: ['canada', 'alberta', 'calgary', 'mst', 'mdt'] },
  { id: 'America/Noronha', label: 'Fernando de Noronha, Brazil', keywords: ['brazil', 'brasil', 'fnt'] },
  { id: 'America/Guatemala', label: 'Guatemala City, Guatemala', keywords: ['guatemala', 'central america', 'cst'] },
  { id: 'America/Halifax', label: 'Halifax, Canada', keywords: ['canada', 'nova scotia', 'atlantic', 'ast', 'adt'] },
  { id: 'America/Havana', label: 'Havana, Cuba', keywords: ['cuba', 'caribbean', 'cst', 'cdt'] },
  { id: 'Asia/Ho_Chi_Minh', label: 'Ho Chi Minh City, Vietnam', keywords: ['vietnam', 'saigon', 'ict', 'southeast asia'] },
  { id: 'Asia/Hong_Kong', label: 'Hong Kong, China', keywords: ['hong kong', 'hk', 'hkt'] },
  { id: 'Pacific/Honolulu', label: 'Honolulu, United States', keywords: ['usa', 'us', 'hawaii', 'hst'] },
  { id: 'Asia/Irkutsk', label: 'Irkutsk, Russia', keywords: ['russia', 'siberia', 'irkt'] },
  { id: 'Europe/Istanbul', label: 'Istanbul, Turkey', keywords: ['turkey', 'turkiye', 'ankara', 'trt'] },
  { id: 'Asia/Jakarta', label: 'Jakarta, Indonesia', keywords: ['indonesia', 'wib', 'java', 'southeast asia'] },
  { id: 'Asia/Jayapura', label: 'Jayapura, Indonesia', keywords: ['indonesia', 'wit', 'papua'] },
  { id: 'Asia/Jerusalem', label: 'Jerusalem, Israel', keywords: ['israel', 'tel aviv', 'ist', 'idt', 'middle east'] },
  { id: 'Africa/Johannesburg', label: 'Johannesburg, South Africa', keywords: ['south africa', 'cape town', 'sast'] },
  { id: 'Asia/Kabul', label: 'Kabul, Afghanistan', keywords: ['afghanistan', 'aft'] },
  { id: 'Europe/Kaliningrad', label: 'Kaliningrad, Russia', keywords: ['russia', 'kalt', 'eet'] },
  { id: 'Asia/Karachi', label: 'Karachi, Pakistan', keywords: ['pakistan', 'lahore', 'islamabad', 'pkt'] },
  { id: 'Asia/Kathmandu', label: 'Kathmandu, Nepal', keywords: ['nepal', 'npt'] },
  { id: 'Asia/Kolkata', label: 'Kolkata, India', keywords: ['india', 'mumbai', 'delhi', 'bangalore', 'chennai', 'ist'] },
  { id: 'Europe/Kyiv', label: 'Kyiv, Ukraine', keywords: ['ukraine', 'kiev', 'eet', 'eest', 'europe'] },
  { id: 'Africa/Lagos', label: 'Lagos, Nigeria', keywords: ['nigeria', 'abuja', 'wat', 'west africa'] },
  { id: 'America/Lima', label: 'Lima, Peru', keywords: ['peru', 'pet', 'south america'] },
  { id: 'Europe/Lisbon', label: 'Lisbon, Portugal', keywords: ['portugal', 'wet', 'west', 'europe'] },
  { id: 'Europe/London', label: 'London, United Kingdom', keywords: ['uk', 'britain', 'great britain', 'england', 'gmt', 'bst'] },
  { id: 'America/Los_Angeles', label: 'Los Angeles, United States', keywords: ['usa', 'us', 'california', 'pacific', 'pst', 'pdt'] },
  { id: 'Asia/Magadan', label: 'Magadan, Russia', keywords: ['russia', 'magt', 'far east'] },
  { id: 'America/Manaus', label: 'Manaus, Brazil', keywords: ['brazil', 'brasil', 'amazon', 'amt'] },
  { id: 'Asia/Manila', label: 'Manila, Philippines', keywords: ['philippines', 'ph', 'pht', 'pst'] },
  { id: 'America/Mexico_City', label: 'Mexico City, Mexico', keywords: ['mexico', 'cdmx', 'cst'] },
  { id: 'Europe/Moscow', label: 'Moscow, Russia', keywords: ['russia', 'msk', 'st petersburg'] },
  { id: 'Africa/Nairobi', label: 'Nairobi, Kenya', keywords: ['kenya', 'eat', 'east africa'] },
  { id: 'America/New_York', label: 'New York, United States', keywords: ['usa', 'us', 'eastern', 'est', 'edt'] },
  { id: 'Asia/Novosibirsk', label: 'Novosibirsk, Russia', keywords: ['russia', 'siberia', 'novt'] },
  { id: 'Asia/Omsk', label: 'Omsk, Russia', keywords: ['russia', 'omst'] },
  { id: 'Pacific/Pago_Pago', label: 'Pago Pago, American Samoa', keywords: ['american samoa', 'sst', 'pacific'] },
  { id: 'Europe/Paris', label: 'Paris, France', keywords: ['france', 'cet', 'cest', 'europe'] },
  { id: 'Australia/Perth', label: 'Perth, Australia', keywords: ['australia', 'western australia', 'awst'] },
  { id: 'Asia/Kamchatka', label: 'Petropavlovsk-Kamchatsky, Russia', keywords: ['russia', 'kamchatka', 'pett'] },
  { id: 'America/Phoenix', label: 'Phoenix, United States', keywords: ['usa', 'us', 'arizona', 'mst'] },
  { id: 'Atlantic/Azores', label: 'Ponta Delgada, Azores', keywords: ['portugal', 'azores', 'azot', 'atlantic'] },
  { id: 'Atlantic/Cape_Verde', label: 'Praia, Cabo Verde', keywords: ['cape verde', 'cabo verde', 'cvt', 'atlantic'] },
  { id: 'Atlantic/Reykjavik', label: 'Reykjavík, Iceland', keywords: ['iceland', 'reykjavik', 'gmt', 'atlantic'] },
  { id: 'America/Rio_Branco', label: 'Rio Branco, Brazil', keywords: ['brazil', 'brasil', 'acre', 'act'] },
  { id: 'Asia/Riyadh', label: 'Riyadh, Saudi Arabia', keywords: ['saudi arabia', 'ksa', 'ast', 'arabia'] },
  { id: 'Europe/Rome', label: 'Rome, Italy', keywords: ['italy', 'italia', 'milan', 'cet', 'cest', 'europe'] },
  { id: 'Europe/Samara', label: 'Samara, Russia', keywords: ['russia', 'samt'] },
  { id: 'America/Santiago', label: 'Santiago, Chile', keywords: ['chile', 'clt', 'clst', 'south america'] },
  { id: 'America/Sao_Paulo', label: 'São Paulo, Brazil', keywords: ['brazil', 'brasil', 'sao paulo', 'rio', 'brt'] },
  { id: 'Asia/Seoul', label: 'Seoul, South Korea', keywords: ['south korea', 'korea', 'kst'] },
  { id: 'Asia/Shanghai', label: 'Shanghai, China', keywords: ['china', 'beijing', 'cst'] },
  { id: 'Asia/Singapore', label: 'Singapore, Singapore', keywords: ['singapore', 'sg', 'sgt', 'southeast asia'] },
  { id: 'America/St_Johns', label: "St. John's, Canada", keywords: ['canada', 'newfoundland', 'nst', 'ndt'] },
  { id: 'Pacific/Fiji', label: 'Suva, Fiji', keywords: ['fiji', 'fjt', 'pacific'] },
  { id: 'Australia/Sydney', label: 'Sydney, Australia', keywords: ['australia', 'melbourne', 'nsw', 'aest', 'aedt'] },
  { id: 'Asia/Tashkent', label: 'Tashkent, Uzbekistan', keywords: ['uzbekistan', 'uzt', 'central asia'] },
  { id: 'Asia/Tehran', label: 'Tehran, Iran', keywords: ['iran', 'irst', 'middle east'] },
  { id: 'America/Tijuana', label: 'Tijuana, Mexico', keywords: ['mexico', 'baja california', 'pst', 'pdt'] },
  { id: 'Asia/Tokyo', label: 'Tokyo, Japan', keywords: ['japan', 'osaka', 'jst'] },
  { id: 'America/Toronto', label: 'Toronto, Canada', keywords: ['canada', 'ontario', 'montreal', 'ottawa', 'est', 'edt'] },
  { id: 'UTC', label: 'UTC (Coordinated Universal Time)', keywords: ['utc', 'gmt', 'zulu', 'universal'] },
  { id: 'America/Vancouver', label: 'Vancouver, Canada', keywords: ['canada', 'bc', 'british columbia', 'pst', 'pdt'] },
  { id: 'Asia/Vladivostok', label: 'Vladivostok, Russia', keywords: ['russia', 'vlat', 'far east'] },
  { id: 'America/Winnipeg', label: 'Winnipeg, Canada', keywords: ['canada', 'manitoba', 'cst', 'cdt'] },
  { id: 'Asia/Yakutsk', label: 'Yakutsk, Russia', keywords: ['russia', 'yakt', 'siberia'] },
  { id: 'Asia/Yangon', label: 'Yangon, Myanmar', keywords: ['myanmar', 'burma', 'mmt'] },
  { id: 'Asia/Yekaterinburg', label: 'Yekaterinburg, Russia', keywords: ['russia', 'yekt', 'urals'] },
];

export const CURATED_TIME_ZONES: readonly TimeZoneEntry[] = [...RAW_TIME_ZONES].sort((a, b) =>
  a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }),
);

/**
 * Formats an IANA id outside the curated list as a readable label:
 * underscores replaced by spaces and slashes shown as ", ".
 */
export function formatFallbackTimeZoneLabel(id: string): string {
  return id.replace(/_/g, ' ').replace(/\//g, ', ');
}

/**
 * Resolves the device's current time zone from Intl.DateTimeFormat().resolvedOptions().timeZone.
 * Defaults to 'UTC' if empty or unavailable.
 */
export function getDefaultTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && typeof tz === 'string' && tz.trim().length > 0) {
      return tz;
    }
  } catch {
    // Fall back to UTC
  }
  return 'UTC';
}

/**
 * Builds SelectField options from the curated list, appending the device zone and/or
 * current value if they are valid non-empty ids outside the curated list.
 */
export function getTimeZoneOptions(
  deviceZone?: string,
  currentValue?: string,
): TimeZoneSelectOption[] {
  const entries: TimeZoneEntry[] = [...CURATED_TIME_ZONES];
  const seen = new Set(entries.map((e) => e.id));

  for (const extraId of [deviceZone, currentValue]) {
    const trimmed = extraId?.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      entries.push({
        id: trimmed,
        label: formatFallbackTimeZoneLabel(trimmed),
        keywords: [trimmed],
      });
    }
  }

  entries.sort((a, b) => a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }));

  return entries.map((e) => ({
    value: e.id,
    label: e.label,
    keywords: e.keywords,
  }));
}
