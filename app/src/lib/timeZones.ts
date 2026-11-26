/**
 * ROTA — Curated Time Zone List & Helpers (Phase 13, Decision 0036)
 * Curated, alphabetically sorted list of 94 canonical IANA zones (hard cap 100)
 * with human-readable city labels, short region notes, and country/city keywords.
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
  {
    id: 'Africa/Accra',
    label: 'Accra, Ghana (GMT / West Africa)',
    keywords: [
      'ghana',
      'togo',
      'lome',
      'cote divoire',
      'ivory coast',
      'abidjan',
      'senegal',
      'dakar',
      'mali',
      'burkina faso',
      'guinea',
      'gambia',
      'sierra leone',
      'liberia',
      'mauritania',
      'gmt',
      'wat',
      'west africa',
    ],
  },
  {
    id: 'Africa/Addis_Ababa',
    label: 'Addis Ababa, Ethiopia',
    keywords: ['ethiopia', 'eat', 'east africa', 'horn of africa'],
  },
  {
    id: 'Australia/Adelaide',
    label: 'Adelaide, Australia',
    keywords: ['australia', 'south australia', 'sa', 'acst', 'acdt'],
  },
  {
    id: 'Africa/Algiers',
    label: 'Algiers, Algeria',
    keywords: ['algeria', 'cet', 'north africa', 'maghreb'],
  },
  {
    id: 'Asia/Amman',
    label: 'Amman, Jordan',
    keywords: ['jordan', 'syria', 'damascus', 'lebanon', 'beirut', 'middle east'],
  },
  {
    id: 'Europe/Amsterdam',
    label: 'Amsterdam, Netherlands',
    keywords: ['netherlands', 'holland', 'rotterdam', 'belgium', 'cet', 'cest', 'europe'],
  },
  {
    id: 'America/Anchorage',
    label: 'Anchorage, United States (Alaska)',
    keywords: ['usa', 'us', 'america', 'united states', 'states', 'alaska', 'juneau', 'akst', 'akdt'],
  },
  {
    id: 'Pacific/Apia',
    label: 'Apia, Samoa',
    keywords: ['samoa', 'american samoa', 'pago pago', 'tonga', 'pacific'],
  },
  {
    id: 'Europe/Athens',
    label: 'Athens, Greece (Eastern Europe)',
    keywords: [
      'greece',
      'romania',
      'bucharest',
      'bulgaria',
      'sofia',
      'finland',
      'helsinki',
      'estonia',
      'tallinn',
      'latvia',
      'riga',
      'lithuania',
      'vilnius',
      'cyprus',
      'nicosia',
      'moldova',
      'chisinau',
      'eet',
      'eest',
    ],
  },
  {
    id: 'Pacific/Auckland',
    label: 'Auckland, New Zealand (Pacific)',
    keywords: ['new zealand', 'nz', 'wellington', 'christchurch', 'nzst', 'nzdt', 'pacific'],
  },
  {
    id: 'Asia/Bangkok',
    label: 'Bangkok, Thailand (Indochina)',
    keywords: [
      'thailand',
      'chiang mai',
      'phuket',
      'cambodia',
      'phnom penh',
      'laos',
      'vientiane',
      'ict',
      'southeast asia',
    ],
  },
  {
    id: 'Europe/Berlin',
    label: 'Berlin, Germany (Central Europe)',
    keywords: ['germany', 'deutschland', 'munich', 'frankfurt', 'hamburg', 'cet', 'cest', 'europe'],
  },
  {
    id: 'America/Bogota',
    label: 'Bogotá, Colombia',
    keywords: ['colombia', 'bogota', 'medellin', 'ecuador', 'quito', 'guayaquil', 'panama', 'cot', 'est', 'south america'],
  },
  {
    id: 'Australia/Brisbane',
    label: 'Brisbane, Australia',
    keywords: ['australia', 'queensland', 'qld', 'gold coast', 'aest'],
  },
  {
    id: 'America/Argentina/Buenos_Aires',
    label: 'Buenos Aires, Argentina (South America)',
    keywords: ['argentina', 'cordoba', 'uruguay', 'montevideo', 'paraguay', 'asuncion', 'art', 'uyt', 'south america'],
  },
  {
    id: 'Africa/Cairo',
    label: 'Cairo, Egypt',
    keywords: ['egypt', 'alexandria', 'libya', 'tripoli', 'sudan', 'khartoum', 'eet', 'north africa'],
  },
  {
    id: 'America/Cancun',
    label: 'Cancún, Mexico',
    keywords: ['mexico', 'cancun', 'quintana roo', 'est'],
  },
  {
    id: 'America/Caracas',
    label: 'Caracas, Venezuela',
    keywords: ['venezuela', 'bolivia', 'la paz', 'guyana', 'vet', 'bot', 'south america'],
  },
  {
    id: 'Africa/Casablanca',
    label: 'Casablanca, Morocco',
    keywords: ['morocco', 'rabat', 'marrakesh', 'wet', 'north africa', 'maghreb'],
  },
  {
    id: 'America/Chicago',
    label: 'Chicago, United States (Central)',
    keywords: [
      'usa',
      'us',
      'america',
      'united states',
      'states',
      'houston',
      'dallas',
      'austin',
      'minneapolis',
      'new orleans',
      'central',
      'cst',
      'cdt',
    ],
  },
  {
    id: 'Asia/Colombo',
    label: 'Colombo, Sri Lanka',
    keywords: ['sri lanka', 'kandy', 'ist', 'south asia'],
  },
  {
    id: 'Africa/Dar_es_Salaam',
    label: 'Dar es Salaam, Tanzania',
    keywords: ['tanzania', 'dodoma', 'zanzibar', 'eat', 'east africa'],
  },
  {
    id: 'Australia/Darwin',
    label: 'Darwin, Australia',
    keywords: ['australia', 'northern territory', 'nt', 'acst'],
  },
  {
    id: 'America/Denver',
    label: 'Denver, United States (Mountain)',
    keywords: ['usa', 'us', 'america', 'united states', 'states', 'salt lake city', 'albuquerque', 'mountain', 'mst', 'mdt'],
  },
  {
    id: 'Asia/Dhaka',
    label: 'Dhaka, Bangladesh',
    keywords: ['bangladesh', 'chittagong', 'bhutan', 'thimphu', 'kyrgyzstan', 'bishkek', 'bst', 'south asia'],
  },
  {
    id: 'Asia/Dubai',
    label: 'Dubai, United Arab Emirates (Gulf)',
    keywords: [
      'uae',
      'united arab emirates',
      'emirates',
      'abu dhabi',
      'sharjah',
      'oman',
      'muscat',
      'samara',
      'azerbaijan',
      'baku',
      'georgia',
      'tbilisi',
      'armenia',
      'yerevan',
      'mauritius',
      'seychelles',
      'gst',
      'gulf',
    ],
  },
  {
    id: 'Europe/Dublin',
    label: 'Dublin, Ireland',
    keywords: ['ireland', 'eire', 'cork', 'galway', 'gmt', 'ist', 'europe'],
  },
  {
    id: 'America/Edmonton',
    label: 'Edmonton, Canada (Mountain)',
    keywords: ['canada', 'alberta', 'calgary', 'mountain', 'mst', 'mdt'],
  },
  {
    id: 'America/Guatemala',
    label: 'Guatemala City, Guatemala (Central America)',
    keywords: ['guatemala', 'costa rica', 'san jose', 'el salvador', 'honduras', 'nicaragua', 'belize', 'central america', 'cst'],
  },
  {
    id: 'America/Halifax',
    label: 'Halifax, Canada (Atlantic)',
    keywords: ['canada', 'nova scotia', 'new brunswick', 'prince edward island', 'atlantic', 'ast', 'adt'],
  },
  {
    id: 'America/Havana',
    label: 'Havana, Cuba (Caribbean)',
    keywords: [
      'cuba',
      'caribbean',
      'jamaica',
      'kingston',
      'bahamas',
      'nassau',
      'haiti',
      'port au prince',
      'puerto rico',
      'dominican republic',
      'santo domingo',
      'trinidad',
      'barbados',
      'cst',
      'cdt',
    ],
  },
  {
    id: 'Asia/Ho_Chi_Minh',
    label: 'Ho Chi Minh City, Vietnam',
    keywords: ['vietnam', 'saigon', 'hanoi', 'ict', 'southeast asia'],
  },
  {
    id: 'Asia/Hong_Kong',
    label: 'Hong Kong, China',
    keywords: ['hong kong', 'hk', 'macau', 'macao', 'hkt', 'east asia'],
  },
  {
    id: 'Pacific/Honolulu',
    label: 'Honolulu, United States (Hawaii)',
    keywords: ['usa', 'us', 'america', 'united states', 'states', 'hawaii', 'maui', 'hst'],
  },
  {
    id: 'Asia/Irkutsk',
    label: 'Irkutsk, Russia',
    keywords: ['russia', 'siberia', 'irkt'],
  },
  {
    id: 'Europe/Istanbul',
    label: 'Istanbul, Turkey',
    keywords: ['turkey', 'turkiye', 'ankara', 'izmir', 'trt', 'europe'],
  },
  {
    id: 'Asia/Jakarta',
    label: 'Jakarta, Indonesia',
    keywords: ['indonesia', 'surabaya', 'bandung', 'bali', 'wib', 'southeast asia'],
  },
  {
    id: 'Asia/Jayapura',
    label: 'Jayapura, Indonesia',
    keywords: ['indonesia', 'papua', 'timor leste', 'east timor', 'wit'],
  },
  {
    id: 'Asia/Jerusalem',
    label: 'Jerusalem, Israel',
    keywords: ['israel', 'tel aviv', 'haifa', 'palestine', 'ramallah', 'ist', 'idt', 'middle east'],
  },
  {
    id: 'Africa/Johannesburg',
    label: 'Johannesburg, South Africa (Southern Africa)',
    keywords: [
      'south africa',
      'cape town',
      'pretoria',
      'durban',
      'mozambique',
      'maputo',
      'zambia',
      'lusaka',
      'zimbabwe',
      'harare',
      'malawi',
      'lilongwe',
      'botswana',
      'gaborone',
      'namibia',
      'windhoek',
      'lesotho',
      'eswatini',
      'rwanda',
      'kigali',
      'burundi',
      'sast',
      'cat',
      'southern africa',
    ],
  },
  {
    id: 'Asia/Kabul',
    label: 'Kabul, Afghanistan',
    keywords: ['afghanistan', 'kandahar', 'aft', 'south asia'],
  },
  {
    id: 'Africa/Kampala',
    label: 'Kampala, Uganda',
    keywords: ['uganda', 'entebbe', 'eat', 'east africa'],
  },
  {
    id: 'Asia/Karachi',
    label: 'Karachi, Pakistan',
    keywords: ['pakistan', 'lahore', 'islamabad', 'maldives', 'male', 'pkt', 'south asia'],
  },
  {
    id: 'Asia/Kathmandu',
    label: 'Kathmandu, Nepal',
    keywords: ['nepal', 'pokhara', 'npt', 'south asia'],
  },
  {
    id: 'Africa/Kinshasa',
    label: 'Kinshasa, DR Congo',
    keywords: ['dr congo', 'drc', 'democratic republic of the congo', 'congo', 'lubumbashi', 'wat', 'cat', 'central africa'],
  },
  {
    id: 'Asia/Kolkata',
    label: 'Kolkata, India (South Asia)',
    keywords: ['india', 'mumbai', 'bombay', 'delhi', 'new delhi', 'bangalore', 'bengaluru', 'chennai', 'hyderabad', 'calcutta', 'ist', 'south asia'],
  },
  {
    id: 'Asia/Kuala_Lumpur',
    label: 'Kuala Lumpur, Malaysia',
    keywords: ['malaysia', 'penang', 'johor', 'myt', 'southeast asia'],
  },
  {
    id: 'Europe/Kyiv',
    label: 'Kyiv, Ukraine',
    keywords: ['ukraine', 'kiev', 'kaliningrad', 'belarus', 'minsk', 'eet', 'eest', 'europe'],
  },
  {
    id: 'Africa/Lagos',
    label: 'Lagos, Nigeria (West Africa)',
    keywords: [
      'nigeria',
      'abuja',
      'port harcourt',
      'kano',
      'ibadan',
      'cameroon',
      'douala',
      'yaounde',
      'gabon',
      'libreville',
      'niger',
      'niamey',
      'benin',
      'cotonou',
      'chad',
      'ndjamena',
      'congo',
      'brazzaville',
      'equatorial guinea',
      'central african republic',
      'wat',
      'west africa',
    ],
  },
  {
    id: 'America/Lima',
    label: 'Lima, Peru',
    keywords: ['peru', 'cusco', 'pet', 'south america'],
  },
  {
    id: 'Europe/Lisbon',
    label: 'Lisbon, Portugal',
    keywords: ['portugal', 'porto', 'azores', 'ponta delgada', 'madeira', 'wet', 'west', 'europe'],
  },
  {
    id: 'Europe/London',
    label: 'London, United Kingdom',
    keywords: ['uk', 'britain', 'great britain', 'england', 'scotland', 'wales', 'northern ireland', 'manchester', 'birmingham', 'edinburgh', 'glasgow', 'cardiff', 'belfast', 'gmt', 'bst'],
  },
  {
    id: 'America/Los_Angeles',
    label: 'Los Angeles, United States (Pacific)',
    keywords: [
      'usa',
      'us',
      'america',
      'united states',
      'states',
      'san francisco',
      'seattle',
      'las vegas',
      'san diego',
      'portland',
      'california',
      'pacific',
      'pst',
      'pdt',
    ],
  },
  {
    id: 'Europe/Madrid',
    label: 'Madrid, Spain',
    keywords: ['spain', 'barcelona', 'valencia', 'seville', 'canary islands', 'cet', 'cest', 'europe'],
  },
  {
    id: 'America/Manaus',
    label: 'Manaus, Brazil',
    keywords: ['brazil', 'brasil', 'amazon', 'amt'],
  },
  {
    id: 'Asia/Manila',
    label: 'Manila, Philippines',
    keywords: ['philippines', 'cebu', 'davao', 'ph', 'pht', 'pst', 'southeast asia'],
  },
  {
    id: 'America/Mexico_City',
    label: 'Mexico City, Mexico',
    keywords: ['mexico', 'cdmx', 'guadalajara', 'monterrey', 'cst'],
  },
  {
    id: 'Europe/Moscow',
    label: 'Moscow, Russia',
    keywords: ['russia', 'msk', 'st petersburg', 'saint petersburg', 'kazan', 'sochi', 'samara'],
  },
  {
    id: 'Africa/Nairobi',
    label: 'Nairobi, Kenya (East Africa)',
    keywords: ['kenya', 'mombasa', 'ethiopia', 'somalia', 'mogadishu', 'djibouti', 'eritrea', 'south sudan', 'juba', 'madagascar', 'antananarivo', 'comoros', 'eat', 'east africa'],
  },
  {
    id: 'America/New_York',
    label: 'New York, United States (Eastern)',
    keywords: [
      'usa',
      'us',
      'america',
      'united states',
      'states',
      'nyc',
      'miami',
      'boston',
      'atlanta',
      'washington',
      'dc',
      'philadelphia',
      'detroit',
      'eastern',
      'est',
      'edt',
    ],
  },
  {
    id: 'Asia/Novosibirsk',
    label: 'Novosibirsk, Russia',
    keywords: ['russia', 'siberia', 'krasnoyarsk', 'novt'],
  },
  {
    id: 'Asia/Omsk',
    label: 'Omsk, Russia',
    keywords: ['russia', 'siberia', 'omst'],
  },
  {
    id: 'Europe/Paris',
    label: 'Paris, France (Central Europe)',
    keywords: [
      'france',
      'lyon',
      'marseille',
      'sweden',
      'stockholm',
      'switzerland',
      'zurich',
      'geneva',
      'norway',
      'oslo',
      'denmark',
      'copenhagen',
      'austria',
      'vienna',
      'belgium',
      'brussels',
      'czechia',
      'czech republic',
      'prague',
      'hungary',
      'budapest',
      'croatia',
      'zagreb',
      'slovakia',
      'slovenia',
      'serbia',
      'belgrade',
      'bosnia',
      'albania',
      'luxembourg',
      'monaco',
      'malta',
      'cet',
      'cest',
    ],
  },
  {
    id: 'Australia/Perth',
    label: 'Perth, Australia',
    keywords: ['australia', 'western australia', 'wa', 'awst'],
  },
  {
    id: 'Asia/Kamchatka',
    label: 'Petropavlovsk-Kamchatsky, Russia',
    keywords: ['russia', 'kamchatka', 'pett'],
  },
  {
    id: 'America/Phoenix',
    label: 'Phoenix, United States (Arizona)',
    keywords: ['usa', 'us', 'america', 'united states', 'states', 'arizona', 'tucson', 'mountain', 'mst'],
  },
  {
    id: 'Atlantic/Cape_Verde',
    label: 'Praia, Cabo Verde',
    keywords: ['cape verde', 'cabo verde', 'cvt', 'atlantic'],
  },
  {
    id: 'Atlantic/Reykjavik',
    label: 'Reykjavík, Iceland',
    keywords: ['iceland', 'reykjavik', 'greenland', 'gmt', 'atlantic'],
  },
  {
    id: 'America/Rio_Branco',
    label: 'Rio Branco, Brazil',
    keywords: ['brazil', 'brasil', 'acre', 'act'],
  },
  {
    id: 'Asia/Riyadh',
    label: 'Riyadh, Saudi Arabia (Arabia)',
    keywords: ['saudi arabia', 'ksa', 'jeddah', 'mecca', 'qatar', 'doha', 'kuwait', 'bahrain', 'manama', 'iraq', 'baghdad', 'yemen', 'sanaa', 'ast', 'arabia', 'middle east'],
  },
  {
    id: 'Europe/Rome',
    label: 'Rome, Italy',
    keywords: ['italy', 'italia', 'milan', 'naples', 'vatican', 'cet', 'cest', 'europe'],
  },
  {
    id: 'America/Santiago',
    label: 'Santiago, Chile',
    keywords: ['chile', 'valparaiso', 'clt', 'clst', 'south america'],
  },
  {
    id: 'America/Sao_Paulo',
    label: 'São Paulo, Brazil',
    keywords: ['brazil', 'brasil', 'sao paulo', 'rio', 'rio de janeiro', 'brasilia', 'fernando de noronha', 'brt'],
  },
  {
    id: 'Asia/Seoul',
    label: 'Seoul, South Korea',
    keywords: ['south korea', 'korea', 'busan', 'north korea', 'pyongyang', 'kst', 'east asia'],
  },
  {
    id: 'Asia/Shanghai',
    label: 'Shanghai, China (East Asia)',
    keywords: ['china', 'beijing', 'shenzhen', 'guangzhou', 'chengdu', 'mongolia', 'ulaanbaatar', 'cst', 'east asia'],
  },
  {
    id: 'Asia/Singapore',
    label: 'Singapore, Singapore (Southeast Asia)',
    keywords: ['singapore', 'sg', 'brunei', 'bandar seri begawan', 'bali', 'makassar', 'sgt', 'southeast asia'],
  },
  {
    id: 'America/St_Johns',
    label: "St. John's, Canada (Newfoundland)",
    keywords: ['canada', 'st johns', 'st. johns', 'newfoundland', 'labrador', 'nst', 'ndt'],
  },
  {
    id: 'Pacific/Fiji',
    label: 'Suva, Fiji (Pacific)',
    keywords: ['fiji', 'nadi', 'fjt', 'pacific'],
  },
  {
    id: 'Australia/Sydney',
    label: 'Sydney, Australia',
    keywords: ['australia', 'melbourne', 'canberra', 'hobart', 'nsw', 'victoria', 'tasmania', 'aest', 'aedt'],
  },
  {
    id: 'Asia/Taipei',
    label: 'Taipei, Taiwan',
    keywords: ['taiwan', 'kaohsiung', 'cst', 'east asia'],
  },
  {
    id: 'Asia/Tashkent',
    label: 'Tashkent, Uzbekistan',
    keywords: ['uzbekistan', 'kazakhstan', 'almaty', 'astana', 'turkmenistan', 'tajikistan', 'uzt', 'central asia'],
  },
  {
    id: 'Asia/Tehran',
    label: 'Tehran, Iran',
    keywords: ['iran', 'irst', 'middle east'],
  },
  {
    id: 'America/Tijuana',
    label: 'Tijuana, Mexico',
    keywords: ['mexico', 'baja california', 'mexicali', 'pst', 'pdt'],
  },
  {
    id: 'Asia/Tokyo',
    label: 'Tokyo, Japan',
    keywords: ['japan', 'osaka', 'kyoto', 'yokohama', 'jst', 'east asia'],
  },
  {
    id: 'America/Toronto',
    label: 'Toronto, Canada (Eastern)',
    keywords: ['canada', 'ontario', 'quebec', 'montreal', 'ottawa', 'eastern', 'est', 'edt'],
  },
  {
    id: 'Africa/Tunis',
    label: 'Tunis, Tunisia',
    keywords: ['tunisia', 'cet', 'north africa', 'maghreb'],
  },
  {
    id: 'UTC',
    label: 'UTC (Coordinated Universal Time)',
    keywords: ['utc', 'gmt', 'zulu', 'universal', 'greenwich'],
  },
  {
    id: 'America/Vancouver',
    label: 'Vancouver, Canada (Pacific)',
    keywords: ['canada', 'bc', 'british columbia', 'victoria', 'pacific', 'pst', 'pdt'],
  },
  {
    id: 'Asia/Vladivostok',
    label: 'Vladivostok, Russia',
    keywords: ['russia', 'khabarovsk', 'magadan', 'vlat', 'far east'],
  },
  {
    id: 'Europe/Warsaw',
    label: 'Warsaw, Poland',
    keywords: ['poland', 'krakow', 'gdansk', 'cet', 'cest', 'europe'],
  },
  {
    id: 'America/Winnipeg',
    label: 'Winnipeg, Canada (Central)',
    keywords: ['canada', 'manitoba', 'saskatchewan', 'regina', 'central', 'cst', 'cdt'],
  },
  {
    id: 'Asia/Yakutsk',
    label: 'Yakutsk, Russia',
    keywords: ['russia', 'siberia', 'yakt'],
  },
  {
    id: 'Asia/Yangon',
    label: 'Yangon, Myanmar',
    keywords: ['myanmar', 'burma', 'rangoon', 'naypyidaw', 'mmt', 'southeast asia'],
  },
  {
    id: 'Asia/Yekaterinburg',
    label: 'Yekaterinburg, Russia',
    keywords: ['russia', 'urals', 'perm', 'chelyabinsk', 'yekt'],
  },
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
