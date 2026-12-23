#!/usr/bin/env python3
"""
Quantaxial — Live NSE Bridge (ALL 13+ Official NSE Feeds)
----------------------------------------------------------
Runs on Windows/Mac PC or Android Termux using your own home/mobile IP so
ALL dashboard sections turn HTTP 200 CONNECTED even when cloud servers hit
NSE HTTP 403 blocks. Zero broker API keys or logins required.

What it syncs automatically:
  Every 60s:    Live Option Chains (NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY)
  Every 30 min: Participant OI & Volume CSVs (last 5 trading days)
                F&O Ban List CSVs (latest + previous)
                Bulk Deals & Block Deals CSVs
                MWPL Utilisation (combineoi_*.zip)
                PR Archive (PR*.zip -> Results, Corporate Actions, PIT, Pledges)
                CM Bhavcopy + sec_list + 52W High/Low + Index Close (Breadth & Circuits)
                FII Derivatives Stats (fii_stats_*.xls)
                F&O Bhavcopy (BhavCopy_NSE_FO_*.csv.zip -> Futures & EOD chain)

Install dependency:
    pip install requests

Run:
    python nse_live_bridge.py --url "https://YOUR-APP-URL"
    python nse_live_bridge.py --url "https://YOUR-APP-URL" --key "OPTIONAL_BRIDGE_KEY"
"""

import argparse
import base64
import datetime
import os
import sys
import time
from typing import Dict, List, Optional, Tuple

try:
    import requests
except ImportError:
    print("Missing 'requests'. Install it with: pip install requests", file=sys.stderr)
    sys.exit(1)

SYMBOLS = ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY"]
NSE_HOME = "https://www.nseindia.com/"
NSE_OC_PAGE = "https://www.nseindia.com/option-chain"
NSE_ARCHIVE = "https://nsearchives.nseindia.com"

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)


def log(msg: str) -> None:
    ts = datetime.datetime.now().strftime("%H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def make_nse_session() -> requests.Session:
    s = requests.Session()
    s.headers.update(
        {
            "User-Agent": USER_AGENT,
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "en-US,en;q=0.9",
            "Accept-Encoding": "gzip, deflate, br",
            "Referer": NSE_OC_PAGE,
            "Connection": "keep-alive",
        }
    )
    return s


def warm_cookies(session: requests.Session) -> bool:
    try:
        r1 = session.get(NSE_HOME, timeout=12)
        time.sleep(0.8)
        r2 = session.get(NSE_OC_PAGE, timeout=12)
        ok = r1.status_code == 200 or r2.status_code == 200
        if not ok:
            log(f"NSE cookie warm-up returned HTTP {r1.status_code}/{r2.status_code}")
        return ok
    except Exception as exc:
        log(f"NSE cookie warm-up failed: {exc}")
        return False


def push_json(url: str, payload: Dict, api_key: str) -> Optional[Dict]:
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["X-Bridge-Key"] = api_key
    try:
        r = requests.post(url, json=payload, headers=headers, timeout=45)
        if r.status_code == 200:
            return r.json()
        log(f"Push to {url} failed: HTTP {r.status_code} {r.text[:160]}")
    except Exception as exc:
        log(f"Push to {url} error: {exc}")
    return None


def recent_weekdays(count: int = 12, include_tomorrow: bool = False) -> List[datetime.date]:
    days: List[datetime.date] = []
    cur = datetime.date.today() + (datetime.timedelta(days=1) if include_tomorrow else datetime.timedelta(0))
    while len(days) < count:
        if cur.weekday() < 5:
            days.append(cur)
        cur -= datetime.timedelta(days=1)
    return days


def fetch_first_ok(
    session: requests.Session, urls: List[str], binary: bool = False, min_len: int = 100
) -> Optional[Tuple[str, bytes, str]]:
    hdrs = {"Accept": "*/*", "Referer": NSE_HOME}
    for url in urls:
        try:
            r = session.get(url, timeout=20, headers=hdrs)
            if r.status_code == 200 and len(r.content) >= min_len:
                text = "" if binary else r.text
                return (url, r.content, text)
        except Exception:
            continue
        time.sleep(0.15)
    return None


def fetch_option_chain_json(session: requests.Session, symbol: str) -> Optional[Dict]:
    legacy_url = f"https://www.nseindia.com/api/option-chain-indices?symbol={symbol}"
    try:
        r = session.get(legacy_url, timeout=15)
        if r.status_code == 200:
            data = r.json()
            if isinstance(data, dict) and data.get("records", {}).get("data"):
                return data
        if r.status_code in (401, 403):
            log(f"{symbol}: HTTP {r.status_code} on legacy endpoint — refreshing cookies & trying v3")
            warm_cookies(session)
    except Exception as exc:
        log(f"{symbol}: legacy endpoint error: {exc}")

    try:
        info_url = f"https://www.nseindia.com/api/option-chain-contract-info?symbol={symbol}"
        ri = session.get(info_url, timeout=15)
        if ri.status_code == 200:
            expiries = (ri.json() or {}).get("expiryDates") or []
            if expiries:
                v3_url = (
                    "https://www.nseindia.com/api/option-chain-v3"
                    f"?type=Indices&symbol={symbol}&expiry={expiries[0]}"
                )
                rv = session.get(v3_url, timeout=15)
                if rv.status_code == 200:
                    data = rv.json()
                    if isinstance(data, dict) and data.get("records", {}).get("data"):
                        return data
    except Exception as exc:
        log(f"{symbol}: v3 fallback error: {exc}")

    return None


def sync_option_chains(
    session: requests.Session, app_url: str, api_key: str, symbols: List[str]
) -> int:
    ok_count = 0
    for sym in symbols:
        payload = fetch_option_chain_json(session, sym)
        if not payload:
            log(f"{sym}: skipped (no option chain payload returned)")
            time.sleep(1.0)
            continue
        res = push_json(
            f"{app_url}/api/bridge/push/option-chain",
            {"symbol": sym, "payload": payload},
            api_key,
        )
        if res and res.get("ok"):
            ok_count += 1
            log(f"{sym}: LIVE pushed {res.get('strikes')} rows (date {res.get('tradeDate')})")
        time.sleep(1.0)
    return ok_count


def sync_participant_csvs(session: requests.Session, app_url: str, api_key: str) -> None:
    for kind, prefix in (("oi", "fao_participant_oi"), ("volume", "fao_participant_vol")):
        files: List[Dict[str, str]] = []
        for d in recent_weekdays(14):
            if len(files) >= 5:
                break
            filename = f"{prefix}_{d.strftime('%d%m%Y')}.csv"
            csv_url = f"{NSE_ARCHIVE}/content/nsccl/{filename}"
            try:
                r = session.get(
                    csv_url,
                    timeout=12,
                    headers={"Accept": "text/csv,text/plain,*/*", "Referer": NSE_HOME},
                )
                if r.status_code == 200 and "Client" in r.text and "FII" in r.text:
                    files.append({"filename": filename, "sourceUrl": csv_url, "csv": r.text})
            except Exception:
                continue
            time.sleep(0.2)

        if not files:
            log(f"Participant {kind.upper()}: no valid CSV files fetched")
            continue

        res = push_json(
            f"{app_url}/api/bridge/push/participant",
            {"kind": kind, "files": files},
            api_key,
        )
        if res and res.get("ok"):
            log(
                f"Participant {kind.upper()}: HTTP 200 ({len(files)} days, latest {res.get('reportDate')})"
            )


def sync_all_archives(session: requests.Session, app_url: str, api_key: str) -> None:
    push_archive = f"{app_url}/api/bridge/push/archive"
    days = recent_weekdays(8)

    # 1. F&O Ban List (latest + previous so comparison shows Added/Exited/Stayed)
    ban_urls = [
        f"{NSE_ARCHIVE}/archives/fo/sec_ban/fo_secban_{d.strftime('%d%m%Y')}.csv"
        for d in recent_weekdays(8, include_tomorrow=True)
    ] + [f"{NSE_ARCHIVE}/content/fo/fo_secban.csv"]
    ban_files: List[Dict[str, str]] = []
    for u in ban_urls:
        if len(ban_files) >= 2:
            break
        try:
            r = session.get(u, timeout=12, headers={"Accept": "text/csv,*/*", "Referer": NSE_HOME})
            if r.status_code == 200 and len(r.text) >= 20 and "NIFTY" not in r.text[:20].upper():
                ban_files.append({"filename": u.split("/")[-1], "sourceUrl": u, "csv": r.text})
        except Exception:
            continue
        time.sleep(0.15)
    if ban_files:
        res = push_json(push_archive, {"kind": "fo_ban", "files": ban_files}, api_key)
        if res and res.get("ok"):
            log(f"F&O Ban: HTTP 200 ({res.get('reportDate')}, {res.get('symbols')} symbols)")

    # 2. Bulk Deals & Block Deals
    for kind, fname in (("bulk_deals", "bulk.csv"), ("block_deals", "block.csv")):
        hit = fetch_first_ok(session, [f"{NSE_ARCHIVE}/content/equities/{fname}"], min_len=20)
        if hit:
            url, _raw, text = hit
            res = push_json(push_archive, {"kind": kind, "csv": text, "sourceUrl": url}, api_key)
            if res and res.get("ok"):
                log(f"{kind}: HTTP 200 ({res.get('rows')} rows)")

    # 3. MWPL Utilisation (combineoi_*.zip)
    mwpl_urls = [f"{NSE_ARCHIVE}/archives/nsccl/mwpl/combineoi_{d.strftime('%d%m%Y')}.zip" for d in days]
    hit = fetch_first_ok(session, mwpl_urls, binary=True, min_len=500)
    if hit:
        url, raw, _ = hit
        b64 = base64.b64encode(raw).decode("ascii")
        res = push_json(push_archive, {"kind": "mwpl", "zipBase64": b64, "sourceUrl": url}, api_key)
        if res and res.get("ok"):
            log(f"MWPL: HTTP 200 ({res.get('rows')} securities, {res.get('reportDate')})")

    # 4. PR Archive Bundle (Results, Corporate Actions, Insider PIT, Share Pledges)
    pr_urls = [f"{NSE_ARCHIVE}/archives/equities/bhavcopy/pr/PR{d.strftime('%d%m%y')}.zip" for d in days]
    hit = fetch_first_ok(session, pr_urls, binary=True, min_len=1000)
    if hit:
        url, raw, _ = hit
        fname = url.split("/")[-1]
        b64 = base64.b64encode(raw).decode("ascii")
        res = push_json(
            push_archive,
            {"kind": "pr_bundle", "filename": fname, "zipBase64": b64, "sourceUrl": url},
            api_key,
        )
        if res and res.get("ok"):
            log(f"PR Bundle ({fname}): HTTP 200 -> {', '.join(res.get('sections', []))}")

    # 5. CM Bhavcopy + sec_list + 52W High/Low + Index Close (Breadth & Circuits)
    cm_urls = [
        f"{NSE_ARCHIVE}/content/cm/BhavCopy_NSE_CM_0_0_0_{d.strftime('%Y%m%d')}_F_0000.csv.zip"
        for d in days
    ]
    cm_hit = fetch_first_ok(session, cm_urls, binary=True, min_len=5000)
    if cm_hit:
        cm_url, cm_raw, _ = cm_hit
        sec_hit = fetch_first_ok(session, [f"{NSE_ARCHIVE}/content/equities/sec_list.csv"], min_len=500)
        wk_hit = fetch_first_ok(
            session, [f"{NSE_ARCHIVE}/content/CM_52_wk_High_low_{d.strftime('%d%m%Y')}.csv" for d in days], min_len=500
        )
        idx_hit = fetch_first_ok(
            session, [f"{NSE_ARCHIVE}/content/indices/ind_close_all_{d.strftime('%d%m%Y')}.csv" for d in days], min_len=200
        )
        payload = {
            "kind": "cm_bundle",
            "sourceUrl": cm_url,
            "cmBhavcopyZipBase64": base64.b64encode(cm_raw).decode("ascii"),
        }
        if sec_hit:
            payload["secListCsv"] = sec_hit[2]
        if wk_hit:
            payload["highLow52wCsv"] = wk_hit[2]
        if idx_hit:
            payload["indexCloseCsv"] = idx_hit[2]
        res = push_json(push_archive, payload, api_key)
        if res and res.get("ok"):
            log(
                f"Breadth & Circuits: HTTP 200 ({res.get('totalStocks')} stocks, {res.get('circuits')} circuits)"
            )

    # 6. FII Derivatives Stats (fii_stats_*.xls)
    fii_urls = [f"{NSE_ARCHIVE}/content/fo/fii_stats_{d.strftime('%d-%b-%Y')}.xls" for d in days]
    fii_hit = fetch_first_ok(session, fii_urls, binary=True, min_len=1000)
    if fii_hit:
        url, raw, _ = fii_hit
        res = push_json(
            push_archive,
            {"kind": "fii_stats_xls", "xlsBase64": base64.b64encode(raw).decode("ascii"), "sourceUrl": url},
            api_key,
        )
        if res and res.get("ok"):
            log(f"FII Derivatives XLS: HTTP 200 ({res.get('rows')} rows, {res.get('reportDate')})")

    # 7. F&O Bhavcopy ZIP (real IDF Futures + fallback EOD Option Chain)
    fo_urls = [
        f"{NSE_ARCHIVE}/content/fo/BhavCopy_NSE_FO_0_0_0_{d.strftime('%Y%m%d')}_F_0000.csv.zip"
        for d in days
    ]
    fo_hit = fetch_first_ok(session, fo_urls, binary=True, min_len=5000)
    if fo_hit:
        url, raw, _ = fo_hit
        res = push_json(
            push_archive,
            {"kind": "fo_bhavcopy", "zipBase64": base64.b64encode(raw).decode("ascii"), "sourceUrl": url},
            api_key,
        )
        if res and res.get("ok"):
            log(
                f"F&O Bhavcopy: HTTP 200 ({res.get('options')} options, {res.get('futures')} futures)"
            )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Push live NSE option chains & ALL official NSE archives to Quantaxial."
    )
    parser.add_argument(
        "--url",
        default=os.environ.get("APP_URL", ""),
        help="Your Quantaxial app URL (e.g. https://your-app.run.app)",
    )
    parser.add_argument(
        "--key",
        default=os.environ.get("BRIDGE_API_KEY", ""),
        help="Optional X-Bridge-Key secret matching BRIDGE_API_KEY on the server",
    )
    parser.add_argument(
        "--interval",
        type=int,
        default=60,
        help="Option chain refresh interval in seconds (default: 60)",
    )
    parser.add_argument(
        "--archive-interval",
        type=int,
        default=1800,
        help="Full NSE archive sync interval in seconds (default: 1800)",
    )
    parser.add_argument(
        "--symbols",
        default=",".join(SYMBOLS),
        help="Comma-separated NSE index symbols (default: NIFTY,BANKNIFTY,FINNIFTY,MIDCPNIFTY)",
    )
    parser.add_argument(
        "--skip-archives",
        action="store_true",
        help="Only push live option chains (skip CSV/ZIP archive sync)",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Run a single full sync cycle and exit",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    app_url = args.url.strip().rstrip("/")
    if not app_url.startswith(("http://", "https://")):
        print(
            "Error: pass your dashboard URL with --url https://your-app-url (or set APP_URL).",
            file=sys.stderr,
        )
        sys.exit(1)

    symbols = [s.strip().upper() for s in args.symbols.split(",") if s.strip()]
    interval = max(30, args.interval)
    archive_interval = max(300, args.archive_interval)
    api_key = args.key.strip()

    log(f"Starting Quantaxial Full Live Bridge -> {app_url}")
    log(f"Symbols: {', '.join(symbols)} | OC: {interval}s | All Archives: {archive_interval}s | Key: {'SET' if api_key else 'OPEN'}")

    session = make_nse_session()
    warm_cookies(session)
    last_archive_sync = 0.0

    while True:
        now = time.time()
        try:
            ok = sync_option_chains(session, app_url, api_key, symbols)
            if ok == 0:
                log("0 option chains updated — refreshing NSE cookies")
                session = make_nse_session()
                warm_cookies(session)

            if not args.skip_archives and (now - last_archive_sync >= archive_interval):
                log("Syncing ALL NSE archives (Participant OI/Vol, Ban, Bulk/Block, MWPL, PR, Breadth, Circuits, FII XLS, F&O Bhavcopy)...")
                sync_participant_csvs(session, app_url, api_key)
                sync_all_archives(session, app_url, api_key)
                last_archive_sync = now
        except KeyboardInterrupt:
            log("Bridge stopped by user.")
            break
        except Exception as exc:
            log(f"Unexpected loop error: {exc}")

        if args.once:
            break

        time.sleep(interval)


if __name__ == "__main__":
    main()
