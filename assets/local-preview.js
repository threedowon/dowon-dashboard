/* Private preview snapshots stay on this computer; this module never writes to the API. */
globalThis.LocalMilestonePreview = {
  enabled(hostname, readonly = false) {
    return !readonly && ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  },
  async load({ storage, key, normalize, fetcher, force = false }) {
    const response = await fetcher('.local-preview/projects.json', { cache: 'no-store' });
    if (!response.ok) throw Error('로컬용 운영 일정 사본을 찾을 수 없습니다.');
    const snapshot = await response.json();
    if (!snapshot.revision || !Array.isArray(snapshot.data?.projects)) throw Error('일정 사본을 읽을 수 없습니다.');
    const next = normalize(snapshot.data), saved = storage.getItem(key);
    if (!force && saved && storage.getItem(key + ':preview-revision') === snapshot.revision) return null;
    if (saved) storage.setItem(key + ':before-preview', saved);
    storage.setItem(key, JSON.stringify(next));
    storage.setItem(key + ':preview-revision', snapshot.revision);
    return next;
  }
};
