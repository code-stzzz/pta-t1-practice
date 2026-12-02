const prefix = 'zhixu-pta-t1:api-key:';

export function validApiKey(value) {
  return typeof value === 'string' && /^[!-~]{8,256}$/.test(value);
}

export function savedApiKey(providerId, storage) {
  try {
    const value = (storage ?? globalThis.localStorage).getItem(prefix + providerId);
    return validApiKey(value) ? value : '';
  } catch {
    return '';
  }
}

export function saveApiKey(providerId, value, storage) {
  if (value && !validApiKey(value)) return false;
  try {
    const target = storage ?? globalThis.localStorage;
    if (value) target.setItem(prefix + providerId, value);
    else target.removeItem(prefix + providerId);
    return true;
  } catch {
    return false;
  }
}
