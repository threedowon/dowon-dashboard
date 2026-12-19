(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const editor = $('memoText');
  const key = 'dowon:memo:v1', base = 'https://api.3dowon.com';
  const readonly = document.documentElement.dataset.readonly === 'true';
  const local = location.hostname !== 'dashboard.3dowon.com';
  let savedText = '', sha = null, updatedAt = null, ready = false, busy = false, storageOK = true;
  const dirty = () => editor.value !== savedText;
  const status = text => { $('memoStatus').textContent = text; };
  function render() {
    $('memoCopy').disabled = !editor.value;
    $('memoSave').disabled = readonly || local || busy || !ready || !dirty();
    $('memoRefresh').disabled = readonly || local || busy;
    $('memoConnect').hidden = readonly || local || ready;
    $('memoConnect').disabled = busy;
    editor.readOnly = readonly;
    $('memoCount').textContent = editor.value.length.toLocaleString('ko-KR') + '자';
    $('memoDraft').textContent = readonly ? '읽기 전용' : !storageOK ? '임시 저장 불가 · 내용을 복사해 보관해주세요' : dirty() ? '이 브라우저에 임시 저장됨' : updatedAt ? '저장됨 · ' + new Date(updatedAt).toLocaleString('ko-KR') : '붙여넣고 저장하면 다른 기기에서도 볼 수 있어요';
  }
  function persist() {
    if (readonly) return;
    try { localStorage.setItem(key, JSON.stringify({text: editor.value, savedText, sha, updatedAt})); storageOK = true; }
    catch { storageOK = false; }
  }
  async function request(options = {}) {
    const response = await fetch(base + '/api/memo', {credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(20000), ...options});
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 401) ready = false;
      throw Error(data.error || '메모 요청에 실패했습니다. 다시 시도해주세요.');
    }
    return data;
  }
  async function load(replace = false) {
    if (readonly || local || busy) return;
    if (replace && dirty() && !confirm('저장하지 않은 내용을 최신 메모로 바꿀까요? 필요한 내용은 먼저 복사해주세요.')) return;
    const before = editor.value;
    const preserve = dirty() && !replace;
    busy = true; render(); status('메모를 불러오는 중…');
    try {
      const data = await request(); ready = true;
      // A response arriving while the user types must never replace their draft.
      if (preserve || editor.value !== before) {
        if (data.sha === sha) status('작성 중인 내용을 유지했어요. 저장하면 다른 기기에서도 볼 수 있어요.');
        else status('다른 기기의 메모가 있습니다. 작성 내용을 복사한 뒤 최신 메모를 불러와주세요.');
      } else {
        editor.value = data.text; savedText = data.text; sha = data.sha; updatedAt = data.updatedAt;
        status(data.updatedAt ? '최신 메모를 불러왔어요.' : '텍스트를 붙여넣고 저장해보세요.');
      }
      persist();
    } catch (error) { status(error.message); }
    finally { busy = false; render(); }
  }
  async function save() {
    if (readonly || local || busy || !ready || !dirty()) return;
    const text = editor.value;
    if (new TextEncoder().encode(text).length > 200000) { status('메모는 최대 200KB까지 저장할 수 있어요.'); return; }
    busy = true; render(); status('다른 기기에서 볼 수 있도록 저장 중…');
    try {
      const data = await request({method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({text, sha})});
      savedText = text; sha = data.sha; updatedAt = data.updatedAt; persist();
      status(dirty() ? '저장했어요. 이후에 입력한 내용은 한 번 더 저장해주세요.' : '저장했어요. 다른 기기에서 Memo를 열어 복사하세요.');
    } catch (error) { status(error.message); }
    finally { busy = false; render(); }
  }
  editor.addEventListener('input', () => { persist(); render(); });
  editor.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); save(); }
  });
  $('memoCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(editor.value); status('전체 텍스트를 복사했어요.'); }
    catch { editor.focus(); editor.select(); status('텍스트를 선택했어요. Ctrl+C 또는 복사 메뉴로 복사해주세요.'); }
  };
  $('memoSave').onclick = save;
  $('memoRefresh').onclick = () => load(true);
  $('memoConnect').onclick = () => {
    persist();
    if (!storageOK && dirty()) { status('임시 저장을 할 수 없어요. 로그인 전에 내용을 복사해주세요.'); return; }
    try { sessionStorage.setItem('dowon:open-memo', '1'); } catch {}
    location.href = base + '/auth/login';
  };
  if (!readonly) {
    try {
      const draft = JSON.parse(localStorage.getItem(key));
      if (draft && typeof draft.text === 'string' && typeof draft.savedText === 'string' && (draft.sha === null || typeof draft.sha === 'string')) {
        editor.value = draft.text; savedText = draft.savedText; sha = draft.sha; updatedAt = draft.updatedAt;
      }
    } catch { storageOK = false; }
    try {
      if (sessionStorage.getItem('dowon:open-memo')) { sessionStorage.removeItem('dowon:open-memo'); location.hash = 'memo'; }
    } catch {}
  }
  window.addEventListener('hashchange', () => { if (location.hash === '#memo') load(); });
  window.addEventListener('focus', () => { if (location.hash === '#memo' && !dirty()) load(); });
  window.addEventListener('beforeunload', event => { if (!storageOK && dirty()) { event.preventDefault(); event.returnValue = ''; } });
  render();
  if (readonly) status('공유 스냅샷에는 개인 메모가 포함되지 않습니다.');
  else if (local) status('로컬 미리보기 · 작성 내용은 이 브라우저에 보관됩니다. 기기 간 저장은 배포 후 사용할 수 있어요.');
  else if (location.hash === '#memo') load();
})();
