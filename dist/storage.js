import { emptyState, validateState } from './core.js';
export const STORAGE_KEY = 'zhixu-pta-t1:v1';
export function storageAdapter(byId, onWarning, storage) {
  let available = true, corrupted = false;
  try { storage = storage || globalThis.localStorage; storage.setItem(`${STORAGE_KEY}:check`, '1'); storage.removeItem(`${STORAGE_KEY}:check`); }
  catch { available = false; onWarning('浏览器无法保存数据。本次仍可练习，离开前请导出备份。'); }
  return {
    load() {
      if (!available) return emptyState();
      try { const raw = storage.getItem(STORAGE_KEY); return raw ? validateState(JSON.parse(raw), byId) : emptyState(); }
      catch { corrupted = true; onWarning('本地记录无法读取，已保留原数据。请导出原始备份后恢复；本次练习暂不覆盖原记录。'); return emptyState(); }
    },
    save(state) {
      if (!available || corrupted) return false;
      try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); return true; }
      catch { available = false; onWarning('练习记录保存失败，可能是空间不足。请立即导出备份，避免进度丢失。'); return false; }
    },
    raw() { try { return storage.getItem(STORAGE_KEY); } catch { return null; } },
    restore(state) { corrupted = false; available = true; return this.save(state); },
  };
}
