import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import type { IntelSectionId } from './src/types/intel.ts';
import type {
  DiagnosticLogEntry,
  MarketHistoryDay,
  MarketQuoteRow,
  ScanSnapshot,
  StatusEntry,
} from './src/types/market.ts';
import { downloadWithBackoff } from './backend/nseCsvDownloader.ts';
import { discoverNseReportLinks } from './backend/nseReportDiscovery.ts';
import {
  getParticipantOI,
  getParticipantReportStatus,
  getParticipantVolume,
  ingestBanCsvsFromBridge,
  ingestParticipantCsvsFromBridge,
  refreshParticipantReports,
  startParticipantScheduler,
} from './backend/nseParticipantService.ts';
import {
  getAllIntel,
  ingestCmBundleFromBridge,
  ingestCombineOiZipFromBridge,
  ingestDealsCsvFromBridge,
  ingestFiiStatsXlsFromBridge,
  ingestPrZipFromBridge,
  refreshAllIntel,
  refreshIntelSection,
} from './backend/marketIntelService.ts';
import {
  getOptionChainResponse,
  getPremiumMatrixResponse,
  ingestFoBhavcopyZipFromBridge,
} from './backend/optionChainService.ts';
import { startLiveOptionChainScheduler } from './backend/nseLiveOptionChainFetcher.ts';
import {
  getBridgeStatus,
  parseNseOptionChainJson,
  recordArchiveBridgePush,
  saveBridgeOptionChain,
  verifyBridgeAuth,
} from './backend/bridgeService.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const YAHOO_SYMBOLS: { name: string; symbol: string }[] = [
  { name: 'NIFTY 50', symbol: '^NSEI' },
  { name: 'BANK NIFTY', symbol: '^NSEBANK' },
  { name: 'INDIA VIX', symbol: '^INDIAVIX' },
];

const VALID_INTEL_SECTIONS = new Set<IntelSectionId>([
  'fii_dii',
  'bulk_deals',
  'block_deals',
  'mwpl',
  'results_calendar',
  'corporate_actions',
  'insider_trading',
  'share_pledges',
  'market_breadth',
  'circuit_stocks',
]);

const scanHistory: ScanSnapshot[] = [];
const MAX_HISTORY = 20;
let runCounter = 0;

function nowIso(): string {
  return new Date().toISOString();
}

function logStep(
  logs: DiagnosticLogEntry[],
  step: string,
  level: DiagnosticLogEntry['level'],
  message: string,
): void {
  logs.push({ step, level, message, timestamp: nowIso() });
}

async function fetchYahooSymbol(
  name: string,
  symbol: string,
  logs: DiagnosticLogEntry[],
): Promise<{ quote: MarketQuoteRow | null; status: StatusEntry }> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`;
  const res = await downloadWithBackoff(url, {
    timeoutMs: 10000,
    maxRetries: 1,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    logStep(logs, '4. Yahoo Market Data', 'error', `${name} (${symbol}) -> ${res.error ?? `HTTP ${res.status}`}`);
    return {
      quote: null,
      status: {
        key: `yahoo_${symbol}`,
        name,
        status: 'FAILED',
        detail: res.error ?? `HTTP ${res.status}`,
      },
    };
  }

  try {
    const json = JSON.parse(res.text) as {
      chart?: {
        result?: Array<{
          meta?: {
            currency?: string;
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            regularMarketDayHigh?: number;
            regularMarketDayLow?: number;
            regularMarketTime?: number;
          };
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: (number | null)[];
              high?: (number | null)[];
              low?: (number | null)[];
              close?: (number | null)[];
              volume?: (number | null)[];
            }>;
          };
        }>;
      };
    };

    const result = json.chart?.result?.[0];
    if (!result) throw new Error('Empty chart result');
    const meta = result.meta ?? {};
    const timestamps = result.timestamp ?? [];
    const q = result.indicators?.quote?.[0] ?? {};

    const history: MarketHistoryDay[] = timestamps
      .map((ts, i) => ({
        date: new Date(ts * 1000).toISOString().slice(0, 10),
        open: q.open?.[i] ?? null,
        high: q.high?.[i] ?? null,
        low: q.low?.[i] ?? null,
        close: q.close?.[i] ?? null,
        volume: q.volume?.[i] ?? null,
      }))
      .filter((d) => d.close !== null);

    const closes = history.map((d) => d.close).filter((c): c is number => c !== null);
    const ltp =
      typeof meta.regularMarketPrice === 'number'
        ? meta.regularMarketPrice
        : closes[closes.length - 1] ?? null;
    const previousClose =
      closes.length > 1
        ? closes[closes.length - 2]
        : typeof meta.chartPreviousClose === 'number'
          ? meta.chartPreviousClose
          : null;
    const change = ltp !== null && previousClose !== null ? ltp - previousClose : null;
    const changePct =
      change !== null && previousClose !== null && previousClose !== 0
        ? (change / previousClose) * 100
        : null;

    const quote: MarketQuoteRow = {
      name,
      symbol,
      ltp,
      previousClose,
      change,
      changePct,
      dayHigh: meta.regularMarketDayHigh ?? history[history.length - 1]?.high ?? null,
      dayLow: meta.regularMarketDayLow ?? history[history.length - 1]?.low ?? null,
      currency: meta.currency ?? 'INR',
      marketTime: meta.regularMarketTime
        ? new Date(meta.regularMarketTime * 1000).toISOString()
        : nowIso(),
      status: 'EOD / Yahoo',
      history,
    };

    logStep(
      logs,
      '4. Yahoo Market Data',
      'ok',
      `${name} (${symbol}) LTP ${ltp !== null ? ltp.toFixed(2) : '—'} (${changePct !== null ? `${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%` : '—'})`,
    );

    return {
      quote,
      status: {
        key: `yahoo_${symbol}`,
        name,
        status: 'CONNECTED',
        detail: `${symbol} · ${history.length} daily sessions loaded`,
        sourceUrl: url,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid Yahoo response';
    logStep(logs, '4. Yahoo Market Data', 'error', `${name} (${symbol}) -> ${msg}`);
    return {
      quote: null,
      status: {
        key: `yahoo_${symbol}`,
        name,
        status: 'FAILED',
        detail: msg,
      },
    };
  }
}

async function runFullScan(): Promise<ScanSnapshot> {
  const logs: DiagnosticLogEntry[] = [];
  const startedAt = nowIso();
  runCounter += 1;

  logStep(logs, '0. Scan Started', 'info', `Automatic Run #${runCounter} initiated`);

  const [discovery, participants, yahooResults] = await Promise.all([
    discoverNseReportLinks(),
    refreshParticipantReports(),
    Promise.all(YAHOO_SYMBOLS.map((s) => fetchYahooSymbol(s.name, s.symbol, logs))),
  ]);

  logStep(
    logs,
    '1. Report Discovery',
    discovery.links.length > 0 ? 'ok' : 'warn',
    `${discovery.links.length} report links discovered (${discovery.apiCurrentDate ?? 'archive mode'})`,
  );
  logStep(
    logs,
    '2. Participant OI',
    participants.oi.meta.status === 'CONNECTED' ? 'ok' : 'warn',
    `${participants.oi.filename || 'none'} · ${participants.oi.meta.note}`,
  );
  logStep(
    logs,
    '2. Participant Volume',
    participants.volume.meta.status === 'CONNECTED' ? 'ok' : 'warn',
    `${participants.volume.filename || 'none'} · ${participants.volume.meta.note}`,
  );
  logStep(
    logs,
    '3. F&O Ban',
    participants.ban.meta.status === 'CONNECTED' ? 'ok' : 'warn',
    participants.ban.meta.note,
  );

  const mapHealth = (s: string): StatusEntry['status'] => {
    if (s === 'CONNECTED') return 'CONNECTED';
    if (s === 'PARTIAL' || s === 'STALE') return 'PARTIAL';
    if (s === 'UNAVAILABLE') return 'UNAVAILABLE';
    return 'FAILED';
  };

  const statuses: StatusEntry[] = [
    {
      key: 'nse_discovery',
      name: 'NSE Report Discovery',
      status: discovery.links.length > 0 ? 'CONNECTED' : 'FAILED',
      detail: `${discovery.links.length} official report links discovered`,
      sourceUrl: discovery.pageUrl ?? undefined,
    },
    {
      key: 'participant_oi',
      name: 'Participant OI',
      status: mapHealth(participants.oi.meta.status),
      detail: participants.oi.meta.note,
      sourceUrl: participants.oi.reportUrl || undefined,
    },
    {
      key: 'participant_vol',
      name: 'Participant Volume',
      status: mapHealth(participants.volume.meta.status),
      detail: participants.volume.meta.note,
      sourceUrl: participants.volume.reportUrl || undefined,
    },
    {
      key: 'fo_ban',
      name: 'F&O Ban List',
      status: mapHealth(participants.ban.meta.status),
      detail: participants.ban.meta.note,
      sourceUrl: participants.ban.meta.endpoint || undefined,
    },
    ...yahooResults.map((y) => y.status),
  ];

  const marketData = yahooResults
    .map((y) => y.quote)
    .filter((q): q is MarketQuoteRow => q !== null);

  logStep(
    logs,
    '9. Finished',
    'ok',
    `Completed scan #${runCounter}: ${statuses.filter((s) => s.status === 'CONNECTED').length}/${statuses.length} core sources connected`,
  );

  const snapshot: ScanSnapshot = {
    id: `scan_${Date.now()}_${runCounter}`,
    runNumber: runCounter,
    timestamp: startedAt,
    nsePageUrl: discovery.pageUrl,
    nseApiCurrentDate: discovery.apiCurrentDate,
    nseApiPreviousDate: discovery.apiPreviousDate,
    statuses,
    discoveredLinks: discovery.links,
    marketData,
    participantOI: participants.oi.rawCurrent,
    previousParticipantOI: participants.oi.rawPrevious,
    participantVolume: participants.volume.rawCurrent,
    previousParticipantVolume: participants.volume.rawPrevious,
    foBan: participants.ban.current,
    previousFoBan: participants.ban.previous,
    logs,
  };

  scanHistory.unshift(snapshot);
  if (scanHistory.length > MAX_HISTORY) scanHistory.length = MAX_HISTORY;

  return snapshot;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api/bridge/push', express.json({ limit: '15mb' }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', time: nowIso(), historyCount: scanHistory.length });
  });

  // -------- Live Bridge (PC / Android Termux -> NSE) --------
  app.get('/api/bridge/status', (_req, res) => {
    res.json(getBridgeStatus());
  });

  app.get('/api/bridge/script', (_req, res) => {
    const scriptPath = path.resolve(__dirname, 'bridge', 'nse_live_bridge.py');
    if (!fs.existsSync(scriptPath)) {
      res.status(404).json({ error: 'Bridge script not found' });
      return;
    }
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nse_live_bridge.py"');
    res.sendFile(scriptPath);
  });

  app.post('/api/bridge/push/option-chain', (req, res) => {
    const auth = verifyBridgeAuth(req.header('X-Bridge-Key'));
    if (!auth.ok) {
      res.status(401).json({ error: auth.reason ?? 'Unauthorized' });
      return;
    }
    const rawSymbol = req.body?.symbol;
    const rawPayload = req.body?.payload ?? req.body;
    const parsed = parseNseOptionChainJson(rawSymbol, rawPayload);
    if (!parsed) {
      res.status(400).json({ error: 'Invalid option chain symbol or payload' });
      return;
    }
    saveBridgeOptionChain(parsed);
    res.json({
      ok: true,
      symbol: parsed.symbol,
      strikes: parsed.rows.length,
      expiries: parsed.expiries.length,
      tradeDate: parsed.tradeDate,
    });
  });

  app.post('/api/bridge/push/participant', (req, res) => {
    const auth = verifyBridgeAuth(req.header('X-Bridge-Key'));
    if (!auth.ok) {
      res.status(401).json({ error: auth.reason ?? 'Unauthorized' });
      return;
    }
    const kind = req.body?.kind;
    if (kind !== 'oi' && kind !== 'volume') {
      res.status(400).json({ error: "kind must be 'oi' or 'volume'" });
      return;
    }
    const files = req.body?.files;
    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'files must be a non-empty array of CSV entries' });
      return;
    }
    const result = ingestParticipantCsvsFromBridge(kind, files);
    if (!result) {
      res.status(400).json({ error: 'No valid NSE Participant CSV entries found' });
      return;
    }
    res.json({
      ok: true,
      kind,
      reportDate: result.reportDate,
      historyDays: result.historyDates.length,
      rows: result.rowCount,
    });
  });

  app.post('/api/bridge/push/archive', (req, res) => {
    const auth = verifyBridgeAuth(req.header('X-Bridge-Key'));
    if (!auth.ok) {
      res.status(401).json({ error: auth.reason ?? 'Unauthorized' });
      return;
    }
    const kind = String(req.body?.kind ?? '').trim();
    const sourceUrl =
      typeof req.body?.sourceUrl === 'string' && req.body.sourceUrl.startsWith('https://')
        ? req.body.sourceUrl
        : undefined;
    const filename = typeof req.body?.filename === 'string' ? req.body.filename : undefined;

    const decodeB64 = (val: unknown): Buffer | null => {
      if (typeof val !== 'string' || val.length < 16) return null;
      try {
        return Buffer.from(val, 'base64');
      } catch {
        return null;
      }
    };

    try {
      if (kind === 'bulk_deals' || kind === 'block_deals') {
        const csv = req.body?.csv;
        if (typeof csv !== 'string' || csv.length < 10) {
          res.status(400).json({ error: 'Missing csv text' });
          return;
        }
        const result = ingestDealsCsvFromBridge(
          kind === 'bulk_deals' ? 'bulk' : 'block',
          csv,
          sourceUrl,
        );
        if (!result) {
          res.status(400).json({ error: 'Failed to parse deals CSV' });
          return;
        }
        res.json({ ok: true, kind, rows: result.rows.length, reportDate: result.meta.reportDate });
        return;
      }

      if (kind === 'fo_ban') {
        const files = req.body?.files;
        if (!Array.isArray(files) || files.length === 0) {
          res.status(400).json({ error: 'files must be a non-empty array' });
          return;
        }
        const result = ingestBanCsvsFromBridge(files);
        if (!result) {
          res.status(400).json({ error: 'No valid F&O ban CSVs found' });
          return;
        }
        res.json({
          ok: true,
          kind,
          reportDate: result.current.tradeDate,
          symbols: result.current.symbols.length,
        });
        return;
      }

      if (kind === 'mwpl') {
        const buf = decodeB64(req.body?.zipBase64);
        if (!buf) {
          res.status(400).json({ error: 'Missing valid zipBase64' });
          return;
        }
        const result = ingestCombineOiZipFromBridge(buf, sourceUrl);
        if (!result) {
          res.status(400).json({ error: 'Failed to parse combineoi ZIP' });
          return;
        }
        res.json({ ok: true, kind, rows: result.rows.length, reportDate: result.meta.reportDate });
        return;
      }

      if (kind === 'pr_bundle') {
        const buf = decodeB64(req.body?.zipBase64);
        if (!buf) {
          res.status(400).json({ error: 'Missing valid zipBase64' });
          return;
        }
        const result = ingestPrZipFromBridge(buf, filename, sourceUrl);
        if (!result) {
          res.status(400).json({ error: 'Failed to parse PR ZIP bundle' });
          return;
        }
        res.json({ ok: true, kind, ...result });
        return;
      }

      if (kind === 'cm_bundle') {
        const cmBuf = decodeB64(req.body?.cmBhavcopyZipBase64);
        if (!cmBuf) {
          res.status(400).json({ error: 'Missing valid cmBhavcopyZipBase64' });
          return;
        }
        const result = ingestCmBundleFromBridge({
          cmBhavcopyZip: cmBuf,
          secListCsv: typeof req.body?.secListCsv === 'string' ? req.body.secListCsv : undefined,
          highLow52wCsv:
            typeof req.body?.highLow52wCsv === 'string' ? req.body.highLow52wCsv : undefined,
          indexCloseCsv:
            typeof req.body?.indexCloseCsv === 'string' ? req.body.indexCloseCsv : undefined,
          sourceUrl,
        });
        if (!result) {
          res.status(400).json({ error: 'Failed to parse CM Bhavcopy bundle' });
          return;
        }
        res.json({ ok: true, kind, ...result });
        return;
      }

      if (kind === 'fii_stats_xls') {
        const buf = decodeB64(req.body?.xlsBase64);
        if (!buf) {
          res.status(400).json({ error: 'Missing valid xlsBase64' });
          return;
        }
        const result = ingestFiiStatsXlsFromBridge(buf, sourceUrl);
        if (!result) {
          res.status(400).json({ error: 'Failed to parse fii_stats XLS' });
          return;
        }
        res.json({ ok: true, kind, ...result });
        return;
      }

      if (kind === 'fo_bhavcopy') {
        const buf = decodeB64(req.body?.zipBase64);
        if (!buf) {
          res.status(400).json({ error: 'Missing valid zipBase64' });
          return;
        }
        const result = ingestFoBhavcopyZipFromBridge(buf, sourceUrl);
        if (!result) {
          res.status(400).json({ error: 'Failed to parse F&O Bhavcopy ZIP' });
          return;
        }
        recordArchiveBridgePush();
        res.json({ ok: true, kind, ...result });
        return;
      }

      res.status(400).json({ error: 'Unsupported archive kind' });
    } catch {
      res.status(500).json({ error: 'Failed to ingest archive payload' });
    }
  });

  // -------- Mandatory Automatic NSE Participant Endpoints --------
  app.get('/api/nse/participant-oi', async (_req, res) => {
    try {
      const data = await getParticipantOI();
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Failed to load Participant OI report' });
    }
  });

  app.get('/api/nse/participant-volume', async (_req, res) => {
    try {
      const data = await getParticipantVolume();
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Failed to load Participant Volume report' });
    }
  });

  app.get('/api/nse/report-status', (_req, res) => {
    res.json(getParticipantReportStatus());
  });

  app.post('/api/nse/refresh', async (_req, res) => {
    try {
      const [participants, intel] = await Promise.all([
        refreshParticipantReports(),
        refreshAllIntel(true),
      ]);
      res.json({
        refreshedAt: nowIso(),
        participantOI: participants.oi.meta,
        participantVolume: participants.volume.meta,
        foBan: participants.ban.meta,
        intelDiagnostics: intel.diagnostics,
      });
    } catch {
      res.status(500).json({ error: 'Automatic refresh failed' });
    }
  });

  // -------- AOC Index Option Chain & Smart Premium Analysis --------
  app.get('/api/nse/option-chain', async (req, res) => {
    try {
      const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : undefined;
      const expiry = typeof req.query.expiry === 'string' ? req.query.expiry : undefined;
      const force = req.query.live === '1';
      const data = await getOptionChainResponse(symbol, expiry, force);
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Failed to load Index Option Chain' });
    }
  });

  app.post('/api/nse/option-chain/refresh', async (req, res) => {
    try {
      const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol : undefined;
      const expiry = typeof req.body?.expiry === 'string' ? req.body.expiry : undefined;
      const data = await getOptionChainResponse(symbol, expiry, true);
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Failed to refresh Index Option Chain' });
    }
  });

  app.get('/api/nse/premium-matrix', async (req, res) => {
    try {
      const force = req.query.live === '1';
      const data = await getPremiumMatrixResponse(force);
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Failed to load Premium Analysis matrix' });
    }
  });

  // -------- 10 Additional Market Intelligence Section Endpoints --------
  app.get('/api/intel/all', async (_req, res) => {
    try {
      const data = await getAllIntel();
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Failed to fetch market intelligence bundle' });
    }
  });

  app.get('/api/intel/diagnostics', async (_req, res) => {
    try {
      const intel = await getAllIntel();
      const status = getParticipantReportStatus();
      res.json({
        generatedAt: nowIso(),
        schedulerActive: status.schedulerActive,
        schedulerIntervalMinutes: status.schedulerIntervalMinutes,
        sources: [
          status.participantOI,
          status.participantVolume,
          status.foBan,
          ...intel.diagnostics,
        ].filter(Boolean),
      });
    } catch {
      res.status(500).json({ error: 'Failed to read source diagnostics' });
    }
  });

  app.post('/api/intel/:sectionId/refresh', async (req, res) => {
    const sectionId = req.params.sectionId as IntelSectionId;
    if (!VALID_INTEL_SECTIONS.has(sectionId)) {
      res.status(400).json({ error: 'Invalid market intelligence section ID' });
      return;
    }
    try {
      const data = await refreshIntelSection(sectionId);
      res.json({ sectionId, data });
    } catch {
      res.status(500).json({ error: `Failed to refresh section ${sectionId}` });
    }
  });

  app.get('/api/scan', async (_req, res) => {
    try {
      const snapshot = await runFullScan();
      const previousScan = scanHistory.length > 1 ? scanHistory[1] : null;
      res.json({
        snapshot,
        previousScanId: previousScan?.id ?? null,
        historyCount: scanHistory.length,
      });
    } catch {
      res.status(500).json({ error: 'Scan pipeline encountered an unexpected error' });
    }
  });

  app.get('/api/history', (_req, res) => {
    res.json({
      items: scanHistory.map((s) => ({
        id: s.id,
        runNumber: s.runNumber,
        timestamp: s.timestamp,
        oiDate: s.participantOI?.asOfDate ?? null,
        volDate: s.participantVolume?.asOfDate ?? null,
        banDate: s.foBan?.tradeDate ?? null,
        connectedCount: s.statuses.filter((st) => st.status === 'CONNECTED').length,
        totalCount: s.statuses.length,
      })),
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  // Start automatic scheduled refresh every 30 minutes
  startParticipantScheduler(30);
  // Start direct live NSE Option Chain auto-updater every 60 seconds (graceful backoff on cloud 403)
  startLiveOptionChainScheduler(60);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Quantaxial server listening on http://localhost:${PORT}`);
    // Pre-warm Participant OI, Volume, and F&O Ban asynchronously at startup
    void refreshParticipantReports().catch(() => {});
  });
}

startServer();
