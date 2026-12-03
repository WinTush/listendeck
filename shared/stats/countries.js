// Artist countries for the Music Map. ListenBrainz metadata gives each
// artist's MusicBrainz area as a name, which is a country, a region or a
// city. Countries and well-known music places are matched here; anything
// else is left off and counted, so Show the math can say how many.

/** ISO 3166-1 alpha-2 code and English name, for every current country. */
const COUNTRY_TABLE = [
  "AD:Andorra|AE:United Arab Emirates|AF:Afghanistan|AG:Antigua & Barbuda|AI:Anguilla|AL:Albania",
  "AM:Armenia|AO:Angola|AQ:Antarctica|AR:Argentina|AS:American Samoa|AT:Austria",
  "AU:Australia|AW:Aruba|AX:Åland Islands|AZ:Azerbaijan|BA:Bosnia & Herzegovina|BB:Barbados",
  "BD:Bangladesh|BE:Belgium|BF:Burkina Faso|BG:Bulgaria|BH:Bahrain|BI:Burundi",
  "BJ:Benin|BL:St. Barthélemy|BM:Bermuda|BN:Brunei|BO:Bolivia|BQ:Caribbean Netherlands",
  "BR:Brazil|BS:Bahamas|BT:Bhutan|BV:Bouvet Island|BW:Botswana|BY:Belarus",
  "BZ:Belize|CA:Canada|CC:Cocos (Keeling) Islands|CD:DR Congo|CF:Central African Republic|CG:Congo",
  "CH:Switzerland|CI:Côte d’Ivoire|CK:Cook Islands|CL:Chile|CM:Cameroon|CN:China",
  "CO:Colombia|CR:Costa Rica|CU:Cuba|CV:Cape Verde|CW:Curaçao|CX:Christmas Island",
  "CY:Cyprus|CZ:Czechia|DE:Germany|DJ:Djibouti|DK:Denmark|DM:Dominica",
  "DO:Dominican Republic|DZ:Algeria|EC:Ecuador|EE:Estonia|EG:Egypt|EH:Western Sahara",
  "ER:Eritrea|ES:Spain|ET:Ethiopia|FI:Finland|FJ:Fiji|FK:Falkland Islands",
  "FM:Micronesia|FO:Faroe Islands|FR:France|GA:Gabon|GB:United Kingdom|GD:Grenada",
  "GE:Georgia|GF:French Guiana|GG:Guernsey|GH:Ghana|GI:Gibraltar|GL:Greenland",
  "GM:Gambia|GN:Guinea|GP:Guadeloupe|GQ:Equatorial Guinea|GR:Greece|GS:South Georgia & South Sandwich Islands",
  "GT:Guatemala|GU:Guam|GW:Guinea-Bissau|GY:Guyana|HK:Hong Kong|HM:Heard & McDonald Islands",
  "HN:Honduras|HR:Croatia|HT:Haiti|HU:Hungary|ID:Indonesia|IE:Ireland",
  "IL:Israel|IM:Isle of Man|IN:India|IO:British Indian Ocean Territory|IQ:Iraq|IR:Iran",
  "IS:Iceland|IT:Italy|JE:Jersey|JM:Jamaica|JO:Jordan|JP:Japan",
  "KE:Kenya|KG:Kyrgyzstan|KH:Cambodia|KI:Kiribati|KM:Comoros|KN:St. Kitts & Nevis",
  "KP:North Korea|KR:South Korea|KW:Kuwait|KY:Cayman Islands|KZ:Kazakhstan|LA:Laos",
  "LB:Lebanon|LC:St. Lucia|LI:Liechtenstein|LK:Sri Lanka|LR:Liberia|LS:Lesotho",
  "LT:Lithuania|LU:Luxembourg|LV:Latvia|LY:Libya|MA:Morocco|MC:Monaco",
  "MD:Moldova|ME:Montenegro|MF:St. Martin|MG:Madagascar|MH:Marshall Islands|MK:North Macedonia",
  "ML:Mali|MM:Myanmar|MN:Mongolia|MO:Macao|MP:Northern Mariana Islands|MQ:Martinique",
  "MR:Mauritania|MS:Montserrat|MT:Malta|MU:Mauritius|MV:Maldives|MW:Malawi",
  "MX:Mexico|MY:Malaysia|MZ:Mozambique|NA:Namibia|NC:New Caledonia|NE:Niger",
  "NF:Norfolk Island|NG:Nigeria|NI:Nicaragua|NL:Netherlands|NO:Norway|NP:Nepal",
  "NR:Nauru|NU:Niue|NZ:New Zealand|OM:Oman|PA:Panama|PE:Peru",
  "PF:French Polynesia|PG:Papua New Guinea|PH:Philippines|PK:Pakistan|PL:Poland|PM:St. Pierre & Miquelon",
  "PN:Pitcairn Islands|PR:Puerto Rico|PS:Palestine|PT:Portugal|PW:Palau|PY:Paraguay",
  "QA:Qatar|RE:Réunion|RO:Romania|RS:Serbia|RU:Russia|RW:Rwanda",
  "SA:Saudi Arabia|SB:Solomon Islands|SC:Seychelles|SD:Sudan|SE:Sweden|SG:Singapore",
  "SH:St. Helena|SI:Slovenia|SJ:Svalbard & Jan Mayen|SK:Slovakia|SL:Sierra Leone|SM:San Marino",
  "SN:Senegal|SO:Somalia|SR:Suriname|SS:South Sudan|ST:São Tomé & Príncipe|SV:El Salvador",
  "SX:Sint Maarten|SY:Syria|SZ:Eswatini|TC:Turks & Caicos Islands|TD:Chad|TF:French Southern Territories",
  "TG:Togo|TH:Thailand|TJ:Tajikistan|TK:Tokelau|TL:Timor-Leste|TM:Turkmenistan",
  "TN:Tunisia|TO:Tonga|TR:Türkiye|TT:Trinidad & Tobago|TV:Tuvalu|TW:Taiwan",
  "TZ:Tanzania|UA:Ukraine|UG:Uganda|UM:US Outlying Islands|US:United States|UY:Uruguay",
  "UZ:Uzbekistan|VA:Vatican City|VC:St. Vincent & Grenadines|VE:Venezuela|VG:British Virgin Islands|VI:US Virgin Islands",
  "VN:Vietnam|VU:Vanuatu|WF:Wallis & Futuna|WS:Samoa|XK:Kosovo|YE:Yemen",
  "YT:Mayotte|ZA:South Africa|ZM:Zambia|ZW:Zimbabwe",];

/** @type {Map<string, string>} code -> name */
const COUNTRY_NAMES = new Map();
for (const line of COUNTRY_TABLE) {
  for (const entry of line.split("|")) {
    const [code, name] = entry.split(":");
    COUNTRY_NAMES.set(code, name);
  }
}

/** Lowercase, plain letters, "and" for "&", "saint" for "St.", no "the". */
export function placeKey(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\bst\.?(?=\s)/g, "saint")
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\bthe\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Other names MusicBrainz uses for countries, and places inside one. */
const PLACES = {
  US: "united states of america|usa|us|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia|washington dc|new york city|brooklyn|queens|bronx|manhattan|harlem|staten island|long island|los angeles|hollywood|compton|long beach|san francisco|oakland|san diego|san jose|sacramento|chicago|atlanta|seattle|nashville|memphis|detroit|houston|austin|dallas|san antonio|philadelphia|pittsburgh|boston|miami|orlando|tampa|new orleans|minneapolis|saint paul|portland|denver|phoenix|tucson|las vegas|salt lake city|baltimore|cleveland|columbus|cincinnati|st louis|saint louis|kansas city|milwaukee|indianapolis|louisville|richmond|charlotte|raleigh|athens georgia|omaha|albuquerque|honolulu|anchorage|olympia|tacoma|providence|buffalo|rochester|newark|jersey city|asbury park|chapel hill|gainesville|birmingham alabama",
  GB: "uk|united kingdom of great britain and northern ireland|great britain|britain|england|scotland|wales|northern ireland|london|manchester|liverpool|birmingham|glasgow|edinburgh|bristol|leeds|sheffield|cardiff|belfast|brighton|brighton and hove|oxford|cambridge|newcastle upon tyne|newcastle|nottingham|leicester|coventry|bath|reading|southampton|portsmouth|aberdeen|dundee|swansea|derry|croydon|camden|hackney|brixton|tottenham|salford|wigan|stockport|bolton|blackpool|sunderland|middlesbrough|hull|kingston upon hull|york|norwich|exeter|plymouth|wolverhampton",
  CA: "alberta|british columbia|manitoba|new brunswick|newfoundland and labrador|nova scotia|ontario|prince edward island|quebec|saskatchewan|yukon|northwest territories|nunavut|toronto|montreal|vancouver|ottawa|calgary|edmonton|winnipeg|halifax|quebec city|victoria british columbia|hamilton ontario|mississauga|brampton|saskatoon|regina",
  AU: "new south wales|victoria|queensland|western australia|south australia|tasmania|northern territory|australian capital territory|sydney|melbourne|brisbane|perth|adelaide|hobart|canberra|darwin|gold coast|newcastle new south wales|fremantle",
  NZ: "auckland|wellington|christchurch|dunedin",
  IE: "republic of ireland|dublin|cork|galway|limerick|belfast ireland",
  DE: "west germany|east germany|federal republic of germany|german democratic republic|berlin|hamburg|munich|munchen|cologne|koln|frankfurt|frankfurt am main|dusseldorf|stuttgart|leipzig|dresden|hanover|hannover|bremen|nuremberg|nurnberg|essen|dortmund|bonn|mannheim|bavaria|bayern|north rhine westphalia|nordrhein westfalen|baden wurttemberg|hesse|hessen|saxony|sachsen|lower saxony|niedersachsen|schleswig holstein|thuringia|brandenburg|rhineland palatinate",
  FR: "paris|marseille|lyon|bordeaux|toulouse|nantes|lille|nice|strasbourg|montpellier|rennes|ile de france|versailles|brittany|bretagne|normandy|provence|corsica",
  NL: "holland|amsterdam|rotterdam|hague|den haag|utrecht|eindhoven|groningen|nijmegen|haarlem|tilburg|north holland|south holland",
  BE: "brussels|bruxelles|antwerp|antwerpen|ghent|gent|liege|leuven|bruges|flanders|wallonia",
  ES: "madrid|barcelona|valencia|seville|sevilla|bilbao|malaga|zaragoza|granada|catalonia|catalunya|andalusia|andalucia|basque country|galicia|canary islands|majorca|mallorca|ibiza",
  PT: "lisbon|lisboa|porto|oporto|coimbra|braga|madeira|azores",
  IT: "rome|roma|milan|milano|naples|napoli|turin|torino|bologna|florence|firenze|venice|venezia|genoa|genova|palermo|bari|verona|sicily|sicilia|sardinia|sardegna|lombardy|lombardia|tuscany|toscana",
  CH: "zurich|geneva|geneve|basel|bern|berne|lausanne|lucerne|luzern",
  AT: "vienna|wien|graz|linz|salzburg|innsbruck",
  SE: "stockholm|gothenburg|goteborg|malmo|uppsala|umea|lund|orebro|linkoping",
  NO: "oslo|bergen|trondheim|stavanger|tromso",
  DK: "copenhagen|kobenhavn|aarhus|odense|aalborg",
  FI: "helsinki|tampere|turku|espoo|oulu",
  IS: "reykjavik",
  PL: "warsaw|warszawa|krakow|cracow|wroclaw|gdansk|poznan|lodz|katowice",
  CZ: "czech republic|bohemia|prague|praha|brno|ostrava",
  SK: "bratislava|kosice",
  HU: "budapest|debrecen|szeged",
  GR: "athens|thessaloniki",
  RU: "russian federation|moscow|moskva|saint petersburg|petersburg|leningrad|yekaterinburg|novosibirsk",
  UA: "kyiv|kiev|kharkiv|odesa|odessa|lviv|dnipro",
  BY: "minsk",
  EE: "tallinn|tartu",
  LV: "riga",
  LT: "vilnius|kaunas",
  RO: "bucharest|bucuresti|cluj napoca|timisoara",
  BG: "sofia|plovdiv",
  RS: "belgrade|beograd|novi sad",
  HR: "zagreb|split|rijeka",
  SI: "ljubljana",
  BA: "bosnia and herzegovina|sarajevo",
  MK: "macedonia|republic of macedonia|skopje",
  TR: "turkey|istanbul|ankara|izmir",
  IL: "tel aviv|tel aviv yafo|jerusalem|haifa",
  LB: "beirut",
  IR: "tehran",
  EG: "cairo|alexandria",
  MA: "casablanca|rabat|marrakesh|marrakech",
  NG: "lagos|abuja|ibadan",
  GH: "accra|kumasi",
  KE: "nairobi|mombasa",
  ZA: "johannesburg|cape town|durban|pretoria|soweto",
  SN: "dakar",
  ML: "bamako",
  CD: "democratic republic of congo|democratic republic of the congo|congo kinshasa|kinshasa|zaire",
  CG: "republic of congo|republic of the congo|congo brazzaville|brazzaville",
  CI: "ivory coast|cote divoire|cote d ivoire|abidjan",
  JP: "tokyo|osaka|kyoto|yokohama|kobe|nagoya|sapporo|fukuoka|sendai|hiroshima|kanagawa|saitama|chiba|hokkaido|okinawa",
  KR: "republic of korea|korea|seoul|busan|incheon|daegu|gwangju",
  KP: "democratic peoples republic of korea|pyongyang",
  CN: "peoples republic of china|beijing|shanghai|guangzhou|shenzhen|chengdu|wuhan",
  TW: "taipei|kaohsiung|taichung",
  HK: "hong kong sar china|hong kong sar",
  MO: "macau",
  IN: "mumbai|bombay|delhi|new delhi|chennai|kolkata|calcutta|bangalore|bengaluru|hyderabad|pune",
  PK: "karachi|lahore|islamabad",
  BD: "dhaka",
  LK: "colombo",
  TH: "bangkok|chiang mai",
  VN: "viet nam|hanoi|ho chi minh city|saigon",
  PH: "manila|quezon city|cebu",
  ID: "jakarta|bandung|surabaya|bali|yogyakarta",
  MY: "kuala lumpur",
  SG: "singapore city",
  MM: "burma|yangon|rangoon",
  LA: "lao pdr|lao",
  MX: "mexico city|ciudad de mexico|guadalajara|monterrey|tijuana|puebla",
  BR: "sao paulo|rio de janeiro|belo horizonte|salvador|recife|porto alegre|brasilia|curitiba|fortaleza|manaus|bahia|minas gerais|pernambuco",
  AR: "buenos aires|cordoba argentina|rosario|mendoza",
  CL: "santiago|santiago de chile|valparaiso",
  CO: "bogota|medellin|cali|barranquilla|cartagena",
  PE: "lima|cusco",
  VE: "caracas|maracaibo",
  UY: "montevideo",
  CU: "havana|la habana|santiago de cuba",
  DO: "santo domingo",
  PR: "san juan",
  JM: "kingston|kingston jamaica|montego bay",
  TT: "port of spain",
  CV: "cabo verde",
  ST: "sao tome and principe",
  SZ: "swaziland",
  TL: "east timor",
  VA: "vatican|holy see",
  PS: "palestinian territories|state of palestine|gaza|ramallah",
  FM: "federated states of micronesia",
  BS: "bahamas",
  GM: "gambia",
};

/** Areas that name more than one place: left off rather than guessed. */
const AMBIGUOUS = new Set(["georgia"]);

/** @type {Map<string, string>} placeKey -> country code */
const PLACE_INDEX = new Map();
for (const [code, name] of COUNTRY_NAMES) PLACE_INDEX.set(placeKey(name), code);
for (const [code, list] of Object.entries(PLACES)) {
  for (const place of list.split("|")) {
    const key = placeKey(place);
    if (key && !PLACE_INDEX.has(key)) PLACE_INDEX.set(key, code);
  }
}

/**
 * Country code for a MusicBrainz area name, or null when it can't be placed.
 * @param {string} area
 */
export function areaToCountry(area) {
  const key = placeKey(area);
  if (!key || AMBIGUOUS.has(key)) return null;
  return PLACE_INDEX.get(key) || null;
}

/** English name for a country code. */
export function countryName(code) {
  return COUNTRY_NAMES.get(String(code || "").toUpperCase()) || String(code || "");
}

/** Flag emoji for a country code. */
export function countryFlag(code) {
  const c = String(code || "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return "";
  return String.fromCodePoint(...Array.from(c).map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

/**
 * Listens and artists per country, from the recording pool and each
 * recording's first credited artist.
 * @param {{mbid: string, plays: number, artist: string, artistMbid?: string}[]} recordings
 * @param {Record<string, string>} areas MusicBrainz area name by artist MBID ("" when it has none)
 */
export function countryStats(recordings, areas) {
  /** @type {Map<string, {code: string, name: string, plays: number, artists: Map<string, number>}>} */
  const byCode = new Map();
  const unplacedAreas = new Map();
  const unplacedArtists = new Set();
  const noArea = new Set();
  const placedArtists = new Set();
  let placedPlays = 0;
  let checkedPlays = 0;
  for (const rec of recordings || []) {
    const mbid = rec.artistMbid;
    if (!mbid || !(mbid in (areas || {}))) continue;
    checkedPlays += rec.plays;
    const area = areas[mbid];
    if (!area) {
      noArea.add(mbid);
      continue;
    }
    const code = areaToCountry(area);
    if (!code) {
      unplacedArtists.add(mbid);
      unplacedAreas.set(area, (unplacedAreas.get(area) || 0) + rec.plays);
      continue;
    }
    placedPlays += rec.plays;
    placedArtists.add(mbid);
    let c = byCode.get(code);
    if (!c) {
      c = { code, name: countryName(code), plays: 0, artists: new Map() };
      byCode.set(code, c);
    }
    c.plays += rec.plays;
    c.artists.set(rec.artist, (c.artists.get(rec.artist) || 0) + rec.plays);
  }
  const countries = Array.from(byCode.values())
    .map((c) => ({
      code: c.code,
      name: c.name,
      flag: countryFlag(c.code),
      plays: c.plays,
      share: placedPlays ? c.plays / placedPlays : 0,
      artists: c.artists.size,
      top: Array.from(c.artists.entries())
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 3)
        .map(([name]) => name),
    }))
    .sort((a, b) => b.plays - a.plays || b.artists - a.artists || a.name.localeCompare(b.name));
  return {
    countries,
    placedArtists: placedArtists.size,
    placedPlays,
    checkedPlays,
    noArea: noArea.size,
    unplaced: unplacedArtists.size,
    unplacedAreas: Array.from(unplacedAreas.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name]) => name),
  };
}
