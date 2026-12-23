import { useCallback, useEffect, useMemo, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { OverviewView } from './components/OverviewView';
import { MarketTableView } from './components/MarketTableView';
import { ParticipantMatrixView } from './components/ParticipantMatrixView';
import { BanListView } from './components/BanListView';
import { DiscoveredLinksView } from './components/DiscoveredLinksView';
import { DiagnosticsView } from './components/DiagnosticsView';
import {
  CorporateView,
  DealsView,
  DisclosuresView,
  FiiDiiView,
  MwplView,
} from './components/MarketIntelViews';
import { BreadthCircuitsView } from './components/BreadthCircuitsView';
import { OptionChainView } from './components/OptionChainView';
import { PremiumAnalysisView } from './components/PremiumAnalysisView';
import { serializeTableToCsv } from './utils/nseParsers';
import type { CompareTarget, NavTab, ScanSnapshot } from './types/market';
import type {
  AllIntelResponse,
  AutoParticipantReportResponse,
  BridgeStatus,
  IndexOptionSymbol,
  IntelSectionId,
  OptionChainResponse,
  PremiumMatrixResponse,
  SourceMeta,
} from './types/intel';

const STORAGE_KEY = 'quantaxial_scan_history_v1';
const MAX_STORED_RUNS = 8;

function loadStoredHistory(): ScanSnapshot[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStoredHistory(history: ScanSnapshot[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(0, MAX_STORED_RUNS)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [history, setHistory] = useState<ScanSnapshot[]>(() => loadStoredHistory());
  const [loadingScan, setLoadingScan] = useState(false);
  const [loadingParticipant, setLoadingParticipant] = useState(false);
  const [loadingIntelAll, setLoadingIntelAll] = useState(false);
  const [loadingIntelSection, setLoadingIntelSection] = useState<Record<string, boolean>>({});
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [compareTarget, setCompareTarget] = useState<CompareTarget>('official_prev');
  const [selectedPrevScanId, setSelectedPrevScanId] = useState<string | null>(null);

  const [oiReport, setOiReport] = useState<AutoParticipantReportResponse | null>(null);
  const [volReport, setVolReport] = useState<AutoParticipantReportResponse | null>(null);
  const [intel, setIntel] = useState<AllIntelResponse | null>(null);
  const [diagnosticsList, setDiagnosticsList] = useState<SourceMeta[]>([]);
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus | null>(null);

  const [optionChain, setOptionChain] = useState<OptionChainResponse | null>(null);
  const [premiumMatrix, setPremiumMatrix] = useState<PremiumMatrixResponse | null>(null);
  const [loadingOptionChain, setLoadingOptionChain] = useState(false);
  const [selectedOptionSymbol, setSelectedOptionSymbol] =
    useState<IndexOptionSymbol>('NIFTY');
  const [selectedOptionExpiry, setSelectedOptionExpiry] = useState<string>('');
  const [liveEnabled, setLiveEnabled] = useState(true);
  const [countdownSec, setCountdownSec] = useState(60);

  const latestSnapshot = history[0] ?? null;

  const previousScan = useMemo(() => {
    if (!latestSnapshot || history.length < 2) return null;
    if (selectedPrevScanId) {
      const found = history.find((h) => h.id === selectedPrevScanId && h.id !== latestSnapshot.id);
      if (found) return found;
    }
    return history[1] ?? null;
  }, [history, latestSnapshot, selectedPrevScanId]);

  const fetchParticipantReports = useCallback(async (forceRefresh = false) => {
    setLoadingParticipant(true);
    try {
      if (forceRefresh) {
        await fetch('/api/nse/refresh', { method: 'POST' });
      }
      const [oiRes, volRes] = await Promise.all([
        fetch('/api/nse/participant-oi'),
        fetch('/api/nse/participant-volume'),
      ]);
      if (oiRes.ok) {
        setOiReport((await oiRes.json()) as AutoParticipantReportResponse);
      }
      if (volRes.ok) {
        setVolReport((await volRes.json()) as AutoParticipantReportResponse);
      }
    } catch {
      // Handled honestly via status metadata
    } finally {
      setLoadingParticipant(false);
    }
  }, []);

  const fetchIntelAndDiagnostics = useCallback(async () => {
    setLoadingIntelAll(true);
    try {
      const [intelRes, diagRes, bridgeRes] = await Promise.all([
        fetch('/api/intel/all'),
        fetch('/api/intel/diagnostics'),
        fetch('/api/bridge/status'),
      ]);
      if (intelRes.ok) {
        const data = (await intelRes.json()) as AllIntelResponse;
        setIntel(data);
        if (!diagRes.ok && Array.isArray(data.diagnostics)) {
          setDiagnosticsList(data.diagnostics);
        }
      }
      if (diagRes.ok) {
        const d = (await diagRes.json()) as {
          sources?: SourceMeta[];
          diagnostics?: SourceMeta[];
        };
        const list = Array.isArray(d.sources)
          ? d.sources
          : Array.isArray(d.diagnostics)
            ? d.diagnostics
            : null;
        if (list) {
          setDiagnosticsList(list);
        }
      }
      if (bridgeRes.ok) {
        setBridgeStatus((await bridgeRes.json()) as BridgeStatus);
      }
    } catch {
      // Individual sections display honest unavailable state
    } finally {
      setLoadingIntelAll(false);
    }
  }, []);

  const runScan = useCallback(async () => {
    setLoadingScan(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/scan');
      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as { snapshot: ScanSnapshot };
      setHistory((prev) => {
        const nextRunNum =
          prev.length > 0 ? Math.max(...prev.map((p) => p.runNumber)) + 1 : data.snapshot.runNumber;
        const normalized: ScanSnapshot = {
          ...data.snapshot,
          runNumber: nextRunNum,
        };
        const updated = [normalized, ...prev].slice(0, MAX_STORED_RUNS);
        saveStoredHistory(updated);
        return updated;
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach scan service';
      setErrorBanner(msg);
    } finally {
      setLoadingScan(false);
    }
  }, []);

  const fetchPremiumMatrix = useCallback(async (forceLive = false) => {
    try {
      const res = await fetch(`/api/nse/premium-matrix${forceLive ? '?live=1' : ''}`);
      if (res.ok) {
        const data = (await res.json()) as PremiumMatrixResponse;
        setPremiumMatrix(data);
      }
    } catch {
      // Handled honestly via status metadata
    }
  }, []);

  const fetchOptionChain = useCallback(
    async (
      symbol: IndexOptionSymbol,
      expiry = '',
      forceRefresh = false,
      liveTick = false,
    ) => {
      setLoadingOptionChain(true);
      try {
        let res: Response;
        if (forceRefresh) {
          res = await fetch('/api/nse/option-chain/refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              symbol,
              ...(expiry ? { expiry } : {}),
            }),
          });
        } else {
          const qs = new URLSearchParams({ symbol });
          if (expiry) qs.set('expiry', expiry);
          if (liveTick) qs.set('live', '1');
          res = await fetch(`/api/nse/option-chain?${qs.toString()}`);
        }
        if (res.ok) {
          const data = (await res.json()) as OptionChainResponse;
          setOptionChain(data);
          setSelectedOptionSymbol(data.selectedSymbol);
          if (data.selectedExpiry) {
            setSelectedOptionExpiry(data.selectedExpiry);
          }
        }
      } catch {
        // Handled honestly via status metadata
      } finally {
        setLoadingOptionChain(false);
      }
    },
    [],
  );

  const handleSelectOptionSymbol = useCallback(
    (symbol: IndexOptionSymbol) => {
      setSelectedOptionSymbol(symbol);
      setSelectedOptionExpiry('');
      void fetchOptionChain(symbol, '', false);
    },
    [fetchOptionChain],
  );

  const handleSelectOptionExpiry = useCallback(
    (expiry: string) => {
      setSelectedOptionExpiry(expiry);
      void fetchOptionChain(selectedOptionSymbol, expiry, false);
    },
    [fetchOptionChain, selectedOptionSymbol],
  );

  const refreshAll = useCallback(async () => {
    setCountdownSec(60);
    await Promise.all([
      runScan(),
      fetchParticipantReports(true),
      fetchIntelAndDiagnostics(),
      fetchOptionChain(selectedOptionSymbol, selectedOptionExpiry, true),
      fetchPremiumMatrix(true),
    ]);
  }, [
    runScan,
    fetchParticipantReports,
    fetchIntelAndDiagnostics,
    fetchOptionChain,
    fetchPremiumMatrix,
    selectedOptionSymbol,
    selectedOptionExpiry,
  ]);

  const retryIntelSection = useCallback(async (sectionId: IntelSectionId) => {
    setLoadingIntelSection((prev) => ({ ...prev, [sectionId]: true }));
    try {
      await fetch(`/api/intel/${encodeURIComponent(sectionId)}/refresh`, {
        method: 'POST',
      });
      await fetchIntelAndDiagnostics();
    } finally {
      setLoadingIntelSection((prev) => ({ ...prev, [sectionId]: false }));
    }
  }, [fetchIntelAndDiagnostics]);

  // Automatic initial load — zero manual intervention
  useEffect(() => {
    void runScan();
    void fetchParticipantReports(false);
    void fetchIntelAndDiagnostics();
    void fetchOptionChain('NIFTY', '', false);
    void fetchPremiumMatrix(false);
  }, [
    runScan,
    fetchParticipantReports,
    fetchIntelAndDiagnostics,
    fetchOptionChain,
    fetchPremiumMatrix,
  ]);

  // Live 1-minute auto-update loop for AOC Option Chain & Premium Analysis
  useEffect(() => {
    if (!liveEnabled) return;
    const isLiveTab = activeTab === 'option_chain' || activeTab === 'premium_analysis';
    const timer = window.setInterval(() => {
      setCountdownSec((prev) => {
        if (prev <= 1) {
          if (isLiveTab) {
            void fetchOptionChain(selectedOptionSymbol, selectedOptionExpiry, false, true);
            if (activeTab === 'premium_analysis') {
              void fetchPremiumMatrix(true);
            }
          }
          return 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    liveEnabled,
    activeTab,
    selectedOptionSymbol,
    selectedOptionExpiry,
    fetchOptionChain,
    fetchPremiumMatrix,
  ]);

  const handleClearHistory = () => {
    if (!latestSnapshot) return;
    const kept = [latestSnapshot];
    setHistory(kept);
    setSelectedPrevScanId(null);
    saveStoredHistory(kept);
  };

  const currentOI = oiReport?.rawCurrent ?? latestSnapshot?.participantOI ?? null;
  const previousOI =
    compareTarget === 'previous_scan'
      ? previousScan?.participantOI ?? null
      : oiReport?.rawPrevious ??
        latestSnapshot?.previousParticipantOI ??
        previousScan?.participantOI ??
        null;

  const currentVol = volReport?.rawCurrent ?? latestSnapshot?.participantVolume ?? null;
  const previousVol =
    compareTarget === 'previous_scan'
      ? previousScan?.participantVolume ?? null
      : volReport?.rawPrevious ??
        latestSnapshot?.previousParticipantVolume ??
        previousScan?.participantVolume ??
        null;

  const currentBan = latestSnapshot?.foBan ?? null;
  const previousBan =
    compareTarget === 'previous_scan'
      ? previousScan?.foBan ?? null
      : latestSnapshot?.previousFoBan ?? previousScan?.foBan ?? null;

  const banMeta = diagnosticsList.find((d) => d.sectionId === 'fo_ban') ?? null;

  const isGlobalBusy =
    loadingScan || loadingParticipant || loadingIntelAll || loadingOptionChain;
  const connectedCount = diagnosticsList.filter((d) => d.status === 'CONNECTED').length;

  const lastRunLabel = latestSnapshot
    ? `UTC ${latestSnapshot.timestamp.slice(11, 19)}`
    : isGlobalBusy
      ? 'Auto-fetching...'
      : 'No run yet';

  const handleExportSummary = () => {
    if (diagnosticsList.length > 0) {
      const csv = serializeTableToCsv(
        ['Section', 'Provider', 'Status', 'Report Date', 'Rows', 'HTTP Status', 'Note'],
        diagnosticsList.map((d) => [
          d.title,
          d.provider,
          d.status,
          d.reportDate ?? '',
          d.recordCount,
          d.httpStatus,
          d.lastError || d.note,
        ]),
      );
      downloadText('quantaxial_source_diagnostics.csv', csv);
    } else if (latestSnapshot) {
      const csv = serializeTableToCsv(
        ['Source', 'Status', 'Detail'],
        latestSnapshot.statuses.map((s) => [s.name, s.status, s.detail]),
      );
      downloadText('quantaxial_connection_status.csv', csv);
    }
  };

  return (
    <div className="min-h-screen flex bg-[#0B1220] text-[#E6EDF7]">
      <Sidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        openMobile={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        counts={{
          market: latestSnapshot?.marketData.length ?? 0,
          ban: currentBan?.symbols.length ?? 0,
          mwpl: intel?.mwpl.inBanCount ?? 0,
          deals: (intel?.bulkDeals.rows.length ?? 0) + (intel?.blockDeals.rows.length ?? 0),
          links: latestSnapshot?.discoveredLinks.length ?? 0,
          connected: connectedCount,
          totalStatuses: diagnosticsList.length,
        }}
        lastRunLabel={lastRunLabel}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeTab={activeTab}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onRunScan={refreshAll}
          loading={isGlobalBusy}
          runNumber={latestSnapshot?.runNumber ?? null}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {errorBanner && (
            <div
              role="alert"
              className="mb-6 px-4 py-3 rounded-md bg-[#2A181D] border border-[#EF4444]/40 text-sm text-[#FCA5A5]"
            >
              Scan error: {errorBanner}
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewView
              snapshot={latestSnapshot}
              previousScan={previousScan}
              currentOI={currentOI}
              previousOI={previousOI}
              currentBan={currentBan}
              previousBan={previousBan}
              diagnostics={diagnosticsList}
              loading={isGlobalBusy}
              onNavigate={setActiveTab}
              onRunScan={refreshAll}
              onExportSummary={handleExportSummary}
            />
          )}

          {activeTab === 'market' && (
            <MarketTableView
              currentQuotes={latestSnapshot?.marketData ?? []}
              previousQuotes={previousScan?.marketData ?? []}
              currentRunLabel={
                latestSnapshot
                  ? `Run ${latestSnapshot.runNumber} (${latestSnapshot.timestamp.slice(11, 19)} UTC)`
                  : '—'
              }
              previousRunLabel={
                previousScan
                  ? `Run ${previousScan.runNumber} (${previousScan.timestamp.slice(11, 19)} UTC)`
                  : ''
              }
              onRunScan={refreshAll}
              loading={loadingScan}
            />
          )}

          {activeTab === 'oi' && (
            <ParticipantMatrixView
              title="Official NSE Participant OI — Auto-Fetch & 2D Matrix"
              filename="quantaxial_participant_oi.csv"
              report={oiReport}
              current={currentOI}
              previous={previousOI}
              onRetry={() => fetchParticipantReports(true)}
              loading={loadingParticipant}
            />
          )}

          {activeTab === 'volume' && (
            <ParticipantMatrixView
              title="Official NSE Participant Volume — Auto-Fetch & 2D Matrix"
              filename="quantaxial_participant_volume.csv"
              report={volReport}
              current={currentVol}
              previous={previousVol}
              onRetry={() => fetchParticipantReports(true)}
              loading={loadingParticipant}
            />
          )}

          {activeTab === 'option_chain' && (
            <OptionChainView
              data={optionChain}
              loading={loadingOptionChain}
              selectedSymbol={selectedOptionSymbol}
              onSelectSymbol={handleSelectOptionSymbol}
              onSelectExpiry={handleSelectOptionExpiry}
              onRefresh={() => {
                setCountdownSec(60);
                void fetchOptionChain(selectedOptionSymbol, selectedOptionExpiry, true);
              }}
              liveEnabled={liveEnabled}
              onToggleLive={() => setLiveEnabled((v) => !v)}
              countdownSec={countdownSec}
            />
          )}

          {activeTab === 'premium_analysis' && (
            <PremiumAnalysisView
              data={optionChain}
              matrix={premiumMatrix}
              loading={loadingOptionChain}
              selectedSymbol={selectedOptionSymbol}
              onSelectSymbol={handleSelectOptionSymbol}
              onSelectExpiry={handleSelectOptionExpiry}
              onRefresh={() => {
                setCountdownSec(60);
                void fetchOptionChain(selectedOptionSymbol, selectedOptionExpiry, true);
                void fetchPremiumMatrix(true);
              }}
              liveEnabled={liveEnabled}
              onToggleLive={() => setLiveEnabled((v) => !v)}
              countdownSec={countdownSec}
            />
          )}

          {activeTab === 'ban' && (
            <BanListView
              current={currentBan}
              previous={previousBan}
              meta={banMeta}
              onRetry={refreshAll}
              loading={loadingScan || loadingParticipant}
            />
          )}

          {activeTab === 'fii_dii' && (
            <FiiDiiView
              data={intel?.fiiDii ?? null}
              loading={loadingIntelAll || Boolean(loadingIntelSection.fii_dii)}
              onRetry={retryIntelSection}
            />
          )}

          {activeTab === 'deals' && (
            <DealsView
              bulkDeals={intel?.bulkDeals ?? null}
              blockDeals={intel?.blockDeals ?? null}
              loadingBulk={loadingIntelAll || Boolean(loadingIntelSection.bulk_deals)}
              loadingBlock={loadingIntelAll || Boolean(loadingIntelSection.block_deals)}
              onRetry={retryIntelSection}
            />
          )}

          {activeTab === 'mwpl' && (
            <MwplView
              data={intel?.mwpl ?? null}
              loading={loadingIntelAll || Boolean(loadingIntelSection.mwpl)}
              onRetry={retryIntelSection}
            />
          )}

          {activeTab === 'corporate' && (
            <CorporateView
              resultsCalendar={intel?.resultsCalendar ?? null}
              corporateActions={intel?.corporateActions ?? null}
              loadingResults={
                loadingIntelAll || Boolean(loadingIntelSection.results_calendar)
              }
              loadingActions={
                loadingIntelAll || Boolean(loadingIntelSection.corporate_actions)
              }
              onRetry={retryIntelSection}
            />
          )}

          {activeTab === 'disclosures' && (
            <DisclosuresView
              insiderTrading={intel?.insiderTrading ?? null}
              sharePledges={intel?.sharePledges ?? null}
              loadingInsider={
                loadingIntelAll || Boolean(loadingIntelSection.insider_trading)
              }
              loadingPledges={
                loadingIntelAll || Boolean(loadingIntelSection.share_pledges)
              }
              onRetry={retryIntelSection}
            />
          )}

          {activeTab === 'breadth' && (
            <BreadthCircuitsView
              breadth={intel?.marketBreadth ?? null}
              circuits={intel?.circuitStocks ?? null}
              loadingBreadth={
                loadingIntelAll || Boolean(loadingIntelSection.market_breadth)
              }
              loadingCircuits={
                loadingIntelAll || Boolean(loadingIntelSection.circuit_stocks)
              }
              onRetry={retryIntelSection}
            />
          )}

          {activeTab === 'links' && (
            <DiscoveredLinksView
              links={latestSnapshot?.discoveredLinks ?? []}
              previousLinks={previousScan?.discoveredLinks ?? []}
              onRunScan={refreshAll}
              loading={loadingScan}
            />
          )}

          {activeTab === 'diagnostics' && (
            <DiagnosticsView
              snapshot={latestSnapshot}
              history={history}
              diagnostics={diagnosticsList}
              bridgeStatus={bridgeStatus}
              loadingIntel={loadingIntelSection}
              onRetryIntel={retryIntelSection}
              onRetryParticipant={() => fetchParticipantReports(true)}
              compareTarget={compareTarget}
              onChangeCompareTarget={setCompareTarget}
              selectedPrevScanId={selectedPrevScanId}
              onSelectPrevScanId={setSelectedPrevScanId}
              onClearHistory={handleClearHistory}
              onRunScan={refreshAll}
              loading={isGlobalBusy}
            />
          )}
        </main>
      </div>
    </div>
  );
}
