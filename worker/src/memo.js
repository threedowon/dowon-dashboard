const path = '/repos/threedowon/dowon-dashboard-data/contents/memo.json';
const bytes = text => new TextEncoder().encode(text);
const fail = (message, status) => { throw Object.assign(new Error(message), {status}); };

export async function memo(req, token, gh, cors) {
  const json = (value, status = 200) => Response.json(value, {status, headers: {...cors, 'cache-control': 'no-store'}});
  async function read() {
    const response = await gh(path, token);
    if (response.status === 404) return {text: '', sha: null, updatedAt: null};
    if (!response.ok) fail('메모를 불러오지 못했습니다.', 502);
    const file = await response.json();
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g, '')), c => c.charCodeAt(0))));
    if (data.version !== 1 || typeof data.text !== 'string') fail('저장된 메모 형식을 확인해주세요.', 502);
    return {text: data.text, sha: file.sha, updatedAt: data.updatedAt};
  }
  try {
    if (req.method === 'GET') return json(await read());
    if (req.method !== 'POST') return json({error: 'Method not allowed'}, 405);
    if (!req.headers.get('content-type')?.includes('application/json')) fail('JSON required', 415);
    const raw = await req.text();
    if (bytes(raw).length > 800000) fail('메모는 최대 200KB까지 저장할 수 있습니다.', 413);
    let body; try { body = JSON.parse(raw); } catch { fail('올바른 JSON이 아닙니다.', 400); }
    if (!body || typeof body.text !== 'string' || !(body.sha === null || (typeof body.sha === 'string' && body.sha.length > 0))) fail('메모 내용과 버전을 확인해주세요.', 400);
    if (bytes(body.text).length > 200000) fail('메모는 최대 200KB까지 저장할 수 있습니다.', 413);
    const current = await read();
    if (current.sha !== body.sha) fail('다른 기기에서 메모가 변경됐습니다. 작성 내용을 복사한 뒤 최신 메모를 불러와주세요.', 409);
    const updatedAt = new Date().toISOString();
    const data = bytes(JSON.stringify({version: 1, text: body.text, updatedAt}));
    let binary = '';
    for (let i = 0; i < data.length; i += 8192) binary += String.fromCharCode(...data.subarray(i, i + 8192));
    const response = await gh(path, token, {method: 'PUT', headers: {'content-type': 'application/json'}, body: JSON.stringify({message: 'Save memo', content: btoa(binary), ...(current.sha ? {sha: current.sha} : {})})});
    if ([409, 422].includes(response.status)) fail('다른 기기의 저장과 겹쳤습니다. 작성 내용을 복사한 뒤 최신 메모를 불러와주세요.', 409);
    if (!response.ok) fail('메모를 저장하지 못했습니다. 다시 시도해주세요.', 502);
    const result = await response.json();
    return json({sha: result.content.sha, updatedAt});
  } catch (error) {
    return json({error: error.status ? error.message : '메모 요청을 처리하지 못했습니다.'}, error.status || 500);
  }
}
