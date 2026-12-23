import type { DiscoveredLink } from '../src/types/market.ts';
import {
  classifyDiscoveredLink,
  discoverLinksFromHtml,
  formatDateDDMMYYYY,
  getRecentWeekdays,
} from '../src/utils/nseParsers.ts';
import { downloadWithBackoff, isAllowedMarketSourceUrl } from './nseCsvDownloader.ts';

export interface DiscoveryResult {
  pageUrl: string | null;
  apiCurrentDate: string | null;
  apiPreviousDate: string | null;
  links: DiscoveredLink[];
  httpStatus: number;
  error?: string;
}

const REPORT_PAGES = [
  'https://www.nseindia.com/all-reports-derivatives',
  'https://www.nseindia.in/all-reports-derivatives',
];

const FO_API_URLS = [
  'https://www.nseindia.com/api/daily-reports?key=FO',
  'https://www.nseindia.in/api/daily-reports?key=FO',
];

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatDateDDMMYY(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yy = String(date.getUTCFullYear()).slice(-2);
  return `${dd}${mm}${yy}`;
}

export function formatDateYYYYMMDD(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(date.getUTCFullYear());
  return `${yyyy}${mm}${dd}`;
}

export function formatDateDDMonYYYY(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[date.getUTCMonth()];
  const yyyy = String(date.getUTCFullYear());
  return `${dd}-${mon}-${yyyy}`;
}

export function buildParticipantArchiveCandidates(
  kind: 'oi' | 'vol',
  baseDate = new Date(),
  daysBack = 10,
): string[] {
  const prefix = kind === 'oi' ? 'fao_participant_oi' : 'fao_participant_vol';
  const urls: string[] = [];
  for (const d of getRecentWeekdays(baseDate, daysBack)) {
    const token = formatDateDDMMYYYY(d);
    // Prioritize nsearchives.nseindia.com (verified reliable across cloud regions)
    urls.push(`https://nsearchives.nseindia.com/content/nsccl/${prefix}_${token}.csv`);
    urls.push(`https://nsearchives.nseindia.in/content/nsccl/${prefix}_${token}.csv`);
  }
  return urls;
}

export function buildBanArchiveCandidates(
  baseDate = new Date(Date.now() + 86400000),
  daysBack = 8,
): string[] {
  const urls: string[] = [];
  for (const d of getRecentWeekdays(baseDate, daysBack)) {
    const token = formatDateDDMMYYYY(d);
    urls.push(`https://nsearchives.nseindia.com/archives/fo/sec_ban/fo_secban_${token}.csv`);
  }
  urls.push('https://nsearchives.nseindia.com/content/fo/fo_secban.csv');
  return urls;
}

export function buildCombineOiArchiveCandidates(baseDate = new Date(), daysBack = 8): string[] {
  return getRecentWeekdays(baseDate, daysBack).map(
    (d) =>
      `https://nsearchives.nseindia.com/archives/nsccl/mwpl/combineoi_${formatDateDDMMYYYY(d)}.zip`,
  );
}

export function buildPrArchiveCandidates(baseDate = new Date(), daysBack = 8): string[] {
  return getRecentWeekdays(baseDate, daysBack).map(
    (d) =>
      `https://nsearchives.nseindia.com/archives/equities/bhavcopy/pr/PR${formatDateDDMMYY(d)}.zip`,
  );
}

export function buildCmBhavcopyCandidates(baseDate = new Date(), daysBack = 8): string[] {
  return getRecentWeekdays(baseDate, daysBack).map(
    (d) =>
      `https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_${formatDateYYYYMMDD(d)}_F_0000.csv.zip`,
  );
}

export function build52WeekCandidates(baseDate = new Date(), daysBack = 8): string[] {
  return getRecentWeekdays(baseDate, daysBack).map(
    (d) =>
      `https://nsearchives.nseindia.com/content/CM_52_wk_High_low_${formatDateDDMMYYYY(d)}.csv`,
  );
}

export function buildIndexCloseCandidates(baseDate = new Date(), daysBack = 8): string[] {
  return getRecentWeekdays(baseDate, daysBack).map(
    (d) =>
      `https://nsearchives.nseindia.com/content/indices/ind_close_all_${formatDateDDMMYYYY(d)}.csv`,
  );
}

export function buildFiiStatsCandidates(baseDate = new Date(), daysBack = 8): string[] {
  return getRecentWeekdays(baseDate, daysBack).map(
    (d) =>
      `https://nsearchives.nseindia.com/content/fo/fii_stats_${formatDateDDMonYYYY(d)}.xls`,
  );
}

export function buildMarketActivityCandidates(baseDate = new Date(), daysBack = 8): string[] {
  return getRecentWeekdays(baseDate, daysBack).map(
    (d) =>
      `https://nsearchives.nseindia.com/archives/equities/mkt/MA${formatDateDDMMYY(d)}.csv`,
  );
}

export async function discoverNseReportLinks(): Promise<DiscoveryResult> {
  const linkMap = new Map<string, DiscoveredLink>();
  let pageUrl: string | null = null;
  let apiCurrentDate: string | null = null;
  let apiPreviousDate: string | null = null;
  let bestHttp = 0;
  let lastError: string | undefined;

  for (const url of REPORT_PAGES) {
    const res = await downloadWithBackoff(url, { timeoutMs: 8000, maxRetries: 0 });
    bestHttp = res.status || bestHttp;
    if (res.ok && res.text.length > 5000) {
      pageUrl = res.finalUrl;
      for (const l of discoverLinksFromHtml(res.finalUrl, res.text)) {
        linkMap.set(l.url, l);
      }
      break;
    }
    lastError = res.error;
  }

  for (const apiUrl of FO_API_URLS) {
    const res = await downloadWithBackoff(apiUrl, {
      timeoutMs: 8000,
      maxRetries: 0,
      headers: { Accept: 'application/json,*/*' },
    });
    bestHttp = res.status || bestHttp;
    if (!res.ok) {
      lastError = res.error;
      continue;
    }
    try {
      const payload = JSON.parse(res.text) as Record<string, unknown>;
      apiCurrentDate = typeof payload.currentDate === 'string' ? payload.currentDate : null;
      apiPreviousDate = typeof payload.previousDate === 'string' ? payload.previousDate : null;
      const sections = ['CurrentDay', 'PreviousDay', 'FutureDay', 'foCumulativePer'] as const;
      for (const section of sections) {
        const list = payload[section];
        if (!Array.isArray(list)) continue;
        for (const raw of list) {
          if (!raw || typeof raw !== 'object') continue;
          const item = raw as Record<string, unknown>;
          const filePath = typeof item.filePath === 'string' ? item.filePath : '';
          const fileActlName = typeof item.fileActlName === 'string' ? item.fileActlName : '';
          const fileKey = typeof item.fileKey === 'string' ? item.fileKey : '';
          const displayName =
            typeof item.displayName === 'string'
              ? item.displayName.replace(/<[^>]+>/g, '').replace(/&reg;/gi, '').trim()
              : fileActlName;
          const fullUrl = `${filePath}${fileActlName}`;
          const combined = `${fullUrl} ${fileKey} ${displayName}`.toLowerCase();
          if (
            section === 'foCumulativePer' &&
            !/participant|secban|sec-ban|fii|ban|mwpl/i.test(combined)
          ) {
            continue;
          }
          if (!isAllowedMarketSourceUrl(fullUrl)) continue;
          const extMatch = fullUrl.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
          const matchType = classifyDiscoveredLink(fullUrl, displayName, fileKey);
          if (matchType !== 'Other Match' || section !== 'foCumulativePer') {
            linkMap.set(fullUrl, {
              url: fullUrl,
              label: displayName || fileActlName,
              source: 'NSE FO API',
              section,
              fileKey,
              tradingDate: typeof item.tradingDate === 'string' ? item.tradingDate : '',
              fileSize: typeof item.fileSize === 'string' ? item.fileSize : '',
              matchType,
              extension: extMatch ? extMatch[1].toUpperCase() : 'FILE',
            });
          }
        }
      }
      break;
    } catch {
      lastError = 'Invalid JSON from daily-reports FO API';
    }
  }

  // Always include verified official archive candidates for core reports
  const syntheticArchiveLinks: { url: string; label: string; type: DiscoveredLink['matchType'] }[] = [
    {
      url: buildParticipantArchiveCandidates('oi', new Date(), 1)[0],
      label: 'Official Archive: Participant-wise Open Interest (CSV)',
      type: 'Participant OI',
    },
    {
      url: buildParticipantArchiveCandidates('vol', new Date(), 1)[0],
      label: 'Official Archive: Participant-wise Trading Volume (CSV)',
      type: 'Participant Volume',
    },
    {
      url: 'https://nsearchives.nseindia.com/content/fo/fo_secban.csv',
      label: 'Official Archive: F&O Securities in Ban (CSV)',
      type: 'F&O Ban',
    },
    {
      url: 'https://nsearchives.nseindia.com/content/equities/bulk.csv',
      label: 'Official Archive: Daily Bulk Deals (CSV)',
      type: 'Other Match',
    },
    {
      url: 'https://nsearchives.nseindia.com/content/equities/block.csv',
      label: 'Official Archive: Daily Block Deals (CSV)',
      type: 'Other Match',
    },
    {
      url: buildCombineOiArchiveCandidates(new Date(), 1)[0],
      label: 'Official Archive: MWPL & Combined OI (ZIP)',
      type: 'Other Match',
    },
    {
      url: buildPrArchiveCandidates(new Date(), 1)[0],
      label: 'Official Archive: PR Bhavcopy Bundle (Results, Corp Actions, Announcements)',
      type: 'Other Match',
    },
    {
      url: buildCmBhavcopyCandidates(new Date(), 1)[0],
      label: 'Official Archive: CM Equity Bhavcopy (Breadth & Circuits)',
      type: 'Other Match',
    },
    {
      url: build52WeekCandidates(new Date(), 1)[0],
      label: 'Official Archive: 52-Week High / Low Report (CSV)',
      type: 'Other Match',
    },
    {
      url: 'https://nsearchives.nseindia.com/content/equities/sec_list.csv',
      label: 'Official Archive: Price Band / Circuit Limits (CSV)',
      type: 'Other Match',
    },
    {
      url: buildFiiStatsCandidates(new Date(), 1)[0],
      label: 'Official Archive: FII Derivatives Statistics (XLS)',
      type: 'FII Stats',
    },
    {
      url: 'https://www.fpi.nsdl.co.in/web/Reports/Latest.aspx',
      label: 'Official NSDL Portal: Daily FPI/FII Cash Investments',
      type: 'FII Stats',
    },
  ];

  for (const s of syntheticArchiveLinks) {
    if (!linkMap.has(s.url)) {
      const extMatch = s.url.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
      linkMap.set(s.url, {
        url: s.url,
        label: s.label,
        source: 'NSE FO API',
        section: 'OfficialArchive',
        fileKey: s.type.toUpperCase().replace(/\s+/g, '-'),
        tradingDate: apiCurrentDate ?? '',
        fileSize: '',
        matchType: s.type,
        extension: extMatch ? extMatch[1].toUpperCase() : 'HTML',
      });
    }
  }

  const links = Array.from(linkMap.values()).sort((a, b) => {
    const aKey = a.matchType === 'Other Match' ? 1 : 0;
    const bKey = b.matchType === 'Other Match' ? 1 : 0;
    if (aKey !== bKey) return aKey - bKey;
    return a.label.localeCompare(b.label);
  });

  return {
    pageUrl,
    apiCurrentDate,
    apiPreviousDate,
    links,
    httpStatus: bestHttp,
    error: lastError,
  };
}
