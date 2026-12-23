import fs from 'node:fs';
import path from 'node:path';

const CACHE_DIR = path.resolve(process.cwd(), '.cache');

function safeCacheFile(key: string): string {
  const sanitized = key.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!sanitized || sanitized.includes('..')) {
    throw new Error('Invalid cache key');
  }
  return path.join(CACHE_DIR, `${sanitized}.json`);
}

function ensureCacheDir(): void {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

export function writeDiskCache<T>(key: string, value: T): boolean {
  try {
    ensureCacheDir();
    const target = safeCacheFile(key);
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ savedAt: new Date().toISOString(), value }), 'utf8');
    fs.renameSync(tmp, target);
    return true;
  } catch {
    return false;
  }
}

export function readDiskCache<T>(key: string): { savedAt: string; value: T } | null {
  try {
    const target = safeCacheFile(key);
    if (!fs.existsSync(target)) return null;
    const raw = fs.readFileSync(target, 'utf8');
    const parsed = JSON.parse(raw) as { savedAt?: string; value?: T };
    if (!parsed || typeof parsed !== 'object' || !('value' in parsed)) return null;
    return {
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      value: parsed.value as T,
    };
  } catch {
    return null;
  }
}

export function listDiskCacheKeys(): { key: string; savedAt: string; bytes: number }[] {
  try {
    if (!fs.existsSync(CACHE_DIR)) return [];
    return fs
      .readdirSync(CACHE_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const full = path.join(CACHE_DIR, f);
        const stat = fs.statSync(full);
        return {
          key: f.replace(/\.json$/, ''),
          savedAt: stat.mtime.toISOString(),
          bytes: stat.size,
        };
      })
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}
