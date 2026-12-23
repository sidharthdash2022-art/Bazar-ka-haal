export interface FiiDerivativeStatRow {
  category: string;
  buyContracts: number | null;
  buyAmountCr: number | null;
  sellContracts: number | null;
  sellAmountCr: number | null;
  oiContracts: number | null;
  oiAmountCr: number | null;
  netAmountCr: number | null;
}

/**
 * Minimal OLE2 + BIFF8 XLS reader tailored to extract exact numeric rows
 * from NSE's official daily fii_stats_DD-Mon-YYYY.xls report without third-party deps.
 */
function readOle2Stream(buf: Buffer, targetName: string): Buffer | null {
  // Check OLE2 magic signature
  if (
    buf.length < 512 ||
    buf.readUInt32LE(0) !== 0xe011cfd0 ||
    buf.readUInt32LE(4) !== 0xe11ab1a1
  ) {
    return null;
  }

  const sectorShift = buf.readUInt16LE(30);
  const sectorSize = 1 << sectorShift;
  const firstDirSector = buf.readInt32LE(48);
  const miniStreamCutoff = buf.readUInt32LE(56);

  // Build FAT table from DIFAT entries in header (109 max)
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i += 1) {
    const s = buf.readInt32LE(76 + i * 4);
    if (s >= 0) fatSectors.push(s);
  }

  const fat: number[] = [];
  for (const s of fatSectors) {
    const off = (s + 1) * sectorSize;
    if (off + sectorSize > buf.length) break;
    for (let j = 0; j < sectorSize; j += 4) {
      fat.push(buf.readInt32LE(off + j));
    }
  }

  const readChain = (startSector: number): Buffer => {
    const chunks: Buffer[] = [];
    let s = startSector;
    let guard = 0;
    while (s >= 0 && s < fat.length && guard < 2048) {
      const off = (s + 1) * sectorSize;
      if (off + sectorSize <= buf.length) {
        chunks.push(buf.subarray(off, off + sectorSize));
      }
      s = fat[s];
      guard += 1;
    }
    return Buffer.concat(chunks);
  };

  const dirData = readChain(firstDirSector);
  for (let i = 0; i + 128 <= dirData.length; i += 128) {
    const nameLen = dirData.readUInt16LE(i + 64);
    if (nameLen < 2 || nameLen > 64) continue;
    const name = dirData.subarray(i, i + nameLen - 2).toString('utf16le');
    if (name.toLowerCase() === targetName.toLowerCase()) {
      const startSector = dirData.readInt32LE(i + 116);
      const size = dirData.readUInt32LE(i + 120);
      if (size >= miniStreamCutoff) {
        return readChain(startSector).subarray(0, size);
      }
      return readChain(startSector).subarray(0, size);
    }
  }

  return null;
}

function decodeRk(rk: number): number {
  const isFloat = (rk & 0x02) === 0;
  const div100 = (rk & 0x01) !== 0;
  let val: number;
  if (isFloat) {
    const tmp = Buffer.alloc(8);
    tmp.writeUInt32LE(rk & 0xfffffffc, 4);
    val = tmp.readDoubleLE(0);
  } else {
    val = rk >> 2;
  }
  return div100 ? val / 100 : val;
}

function readBiff8WorkbookGrid(stream: Buffer): Map<number, Map<number, string | number>> {
  const grid = new Map<number, Map<number, string | number>>();
  const sst: string[] = [];

  const setCell = (r: number, c: number, v: string | number) => {
    let row = grid.get(r);
    if (!row) {
      row = new Map();
      grid.set(r, row);
    }
    row.set(c, v);
  };

  // Assemble SST + CONTINUE chunks
  let offset = 0;
  const records: { id: number; data: Buffer }[] = [];
  while (offset + 4 <= stream.length) {
    const id = stream.readUInt16LE(offset);
    const len = stream.readUInt16LE(offset + 2);
    offset += 4;
    if (offset + len > stream.length) break;
    records.push({ id, data: stream.subarray(offset, offset + len) });
    offset += len;
  }

  // Parse SST (0x00FC) merging any immediately following CONTINUE (0x003C)
  for (let i = 0; i < records.length; i += 1) {
    if (records[i].id === 0x00fc) {
      const chunks = [records[i].data];
      while (i + 1 < records.length && records[i + 1].id === 0x003c) {
        i += 1;
        chunks.push(records[i].data);
      }
      const sstBuf = Buffer.concat(chunks);
      if (sstBuf.length < 8) break;
      const totalUnique = sstBuf.readUInt32LE(4);
      let p = 8;
      for (let s = 0; s < totalUnique && p + 3 <= sstBuf.length; s += 1) {
        const charCount = sstBuf.readUInt16LE(p);
        const flags = sstBuf[p + 2];
        p += 3;
        const isUtf16 = (flags & 0x01) !== 0;
        const hasExtended = (flags & 0x04) !== 0;
        const hasRich = (flags & 0x08) !== 0;
        let richRuns = 0;
        let extSize = 0;
        if (hasRich && p + 2 <= sstBuf.length) {
          richRuns = sstBuf.readUInt16LE(p);
          p += 2;
        }
        if (hasExtended && p + 4 <= sstBuf.length) {
          extSize = sstBuf.readUInt32LE(p);
          p += 4;
        }
        const byteLen = isUtf16 ? charCount * 2 : charCount;
        if (p + byteLen > sstBuf.length) break;
        const str = isUtf16
          ? sstBuf.subarray(p, p + byteLen).toString('utf16le')
          : sstBuf.subarray(p, p + byteLen).toString('latin1');
        sst.push(str.trim());
        p += byteLen + richRuns * 4 + extSize;
      }
      break;
    }
  }

  // Parse cell records
  for (const rec of records) {
    const d = rec.data;
    if (rec.id === 0x00fd && d.length >= 10) {
      // LABELSST
      const r = d.readUInt16LE(0);
      const c = d.readUInt16LE(2);
      const idx = d.readUInt32LE(6);
      if (idx < sst.length) setCell(r, c, sst[idx]);
    } else if (rec.id === 0x0203 && d.length >= 14) {
      // NUMBER
      const r = d.readUInt16LE(0);
      const c = d.readUInt16LE(2);
      setCell(r, c, d.readDoubleLE(6));
    } else if (rec.id === 0x027e && d.length >= 10) {
      // RK
      const r = d.readUInt16LE(0);
      const c = d.readUInt16LE(2);
      setCell(r, c, decodeRk(d.readUInt32LE(6)));
    } else if (rec.id === 0x00bd && d.length >= 8) {
      // MULRK
      const r = d.readUInt16LE(0);
      const cFirst = d.readUInt16LE(2);
      const cLast = d.readUInt16LE(d.length - 2);
      let p = 4;
      for (let c = cFirst; c <= cLast && p + 6 <= d.length - 2; c += 1) {
        const rk = d.readUInt32LE(p + 2);
        setCell(r, c, decodeRk(rk));
        p += 6;
      }
    } else if (rec.id === 0x0204 && d.length >= 8) {
      // LABEL (direct string)
      const r = d.readUInt16LE(0);
      const c = d.readUInt16LE(2);
      const len = d.readUInt16LE(6);
      if (8 + len <= d.length) {
        setCell(r, c, d.subarray(8, 8 + len).toString('latin1').trim());
      }
    }
  }

  return grid;
}

function asNum(v: string | number | undefined): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return Number(v.toFixed(2));
  if (typeof v === 'string') {
    const cleaned = v.replace(/,/g, '').trim();
    if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
      const n = Number(cleaned);
      return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
    }
  }
  return null;
}

export function parseFiiStatsXls(buffer: Buffer): {
  reportDate: string;
  rows: FiiDerivativeStatRow[];
} | null {
  const wbStream = readOle2Stream(buffer, 'Workbook') ?? readOle2Stream(buffer, 'Book');
  if (!wbStream) return null;

  const grid = readBiff8WorkbookGrid(wbStream);
  let reportDate = 'Unknown';
  const rows: FiiDerivativeStatRow[] = [];

  const rowIndices = Array.from(grid.keys()).sort((a, b) => a - b);
  for (const r of rowIndices) {
    const cols = grid.get(r)!;
    const first = String(cols.get(0) ?? '').trim();
    if (/FII DERIVATIVES STATISTICS FOR/i.test(first)) {
      const m = first.match(/FOR\s+([A-Za-z0-9\- ]+)$/i);
      if (m) reportDate = m[1].trim();
      continue;
    }

    if (/(FUTURES|OPTIONS)/i.test(first) && !/^NOTES/i.test(first)) {
      const buyContracts = asNum(cols.get(1));
      const buyAmountCr = asNum(cols.get(2));
      const sellContracts = asNum(cols.get(3));
      const sellAmountCr = asNum(cols.get(4));
      const oiContracts = asNum(cols.get(5));
      const oiAmountCr = asNum(cols.get(6));
      if (buyAmountCr !== null || sellAmountCr !== null || oiAmountCr !== null) {
        const netAmountCr =
          buyAmountCr !== null && sellAmountCr !== null
            ? Number((buyAmountCr - sellAmountCr).toFixed(2))
            : null;
        rows.push({
          category: first,
          buyContracts,
          buyAmountCr,
          sellContracts,
          sellAmountCr,
          oiContracts,
          oiAmountCr,
          netAmountCr,
        });
      }
    }
  }

  return rows.length > 0 ? { reportDate, rows } : null;
}
