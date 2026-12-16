const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const field=(value,max)=>typeof value==='string'&&value.length<=max;
function metadata(input,previous={}) {
 const p={};
 for(const [key,max] of Object.entries({name:80,location:160,description:1000,start_date:10,end_date:10,timezone:80})) {
  p[key]=input[key]??previous[key]??(key==='timezone'?'Asia/Tokyo':'');
  if(!field(p[key],max))fail('프로젝트 입력 내용을 확인하세요.');
  p[key]=p[key].trim();
 }
 if(!p.name)fail('프로젝트 이름을 입력하세요.');
 for(const key of ['start_date','end_date'])if(p[key]&&(!/^\d{4}-\d\d-\d\d$/.test(p[key])||!Number.isFinite(Date.parse(p[key]))||new Date(p[key]).toISOString().slice(0,10)!==p[key]))fail('운영 날짜를 확인하세요.');
 if(p.start_date&&p.end_date&&p.start_date>p.end_date)fail('종료일은 시작일 이후여야 합니다.');
 // Statistics currently use UTC+09. Do not offer a timezone the query cannot honor.
 if(!['Asia/Tokyo','Asia/Seoul'].includes(p.timezone))fail('현재 통계 시간대는 일본·한국(UTC+09)을 지원합니다.');
 if(typeof input.trackExperiences!=='boolean')fail('체험 통계 사용 여부를 확인하세요.');
 return {...p,track_experiences:input.trackExperiences?1:0};
}
export async function projectAdmin(route,req,db,readBody) {
 if(!['/projects','/project-settings','/project-archive','/content-settings'].includes(route)||req.method!=='POST')return null;
 const input=await readBody(req,8192),creating=route==='/projects';
 const current=creating?null:await db.prepare('SELECT * FROM operation_projects WHERE id=?').bind(typeof input.projectId==='string'?input.projectId:'').first();
 if(!creating&&!current)fail('프로젝트를 찾을 수 없습니다.');
 if(route==='/project-archive') {
  if(typeof input.archived!=='boolean')fail('운영 상태를 확인하세요.');
  const changed=await db.prepare(`UPDATE operation_projects SET archived_at=? WHERE id=? AND (?=0 OR NOT EXISTS(SELECT 1 FROM operation_devices WHERE project_id=? AND revoked=0) AND NOT EXISTS(SELECT 1 FROM operation_pcs WHERE project_id=operation_projects.id AND revoked=0)) RETURNING id`).bind(input.archived?new Date().toISOString():null,input.projectId,input.archived?1:0,input.projectId).first();
  if(!changed)fail('먼저 이 프로젝트의 PC와 프로그램을 모두 운영 종료·보관하세요.',409);
  return {ok:true};
 }
 if(route==='/content-settings') {
  if(!field(input.name,80)||!input.name.trim()||!field(input.contentId,80))fail('콘텐츠 이름을 확인하세요.');
  if(await db.prepare('SELECT id FROM operation_contents WHERE project_id=? AND name=? AND id!=?').bind(input.projectId,input.name.trim(),input.contentId).first())fail('같은 이름의 콘텐츠가 있습니다.',409);
  const updated=await db.prepare('UPDATE operation_contents SET name=? WHERE project_id=? AND id=? RETURNING id').bind(input.name.trim(),input.projectId,input.contentId).first();
  if(!updated)fail('콘텐츠를 찾을 수 없습니다.',404);
  return {ok:true};
 }
 const p=metadata(input,current||{});
 if(await db.prepare('SELECT id FROM operation_projects WHERE name=? AND id!=?').bind(p.name,current?.id||'').first())fail('같은 이름의 프로젝트가 있습니다.',409);
 if(creating) {
  if(!field(input.firstContent??'',80))fail('첫 콘텐츠 이름을 확인하세요.');
  p.id=crypto.randomUUID();p.created_at=new Date().toISOString();
  const statements=[db.prepare('INSERT INTO operation_projects(id,name,track_experiences,created_at,location,start_date,end_date,timezone,description) VALUES(?,?,?,?,?,?,?,?,?)').bind(p.id,p.name,p.track_experiences,p.created_at,p.location,p.start_date,p.end_date,p.timezone,p.description)];
  if(input.firstContent?.trim())statements.push(db.prepare('INSERT INTO operation_contents(project_id,id,name,created_at) VALUES(?,?,?,?)').bind(p.id,crypto.randomUUID(),input.firstContent.trim(),p.created_at));
  await db.batch(statements);
 } else {
  p.id=current.id;
  await db.prepare('UPDATE operation_projects SET name=?,track_experiences=?,location=?,start_date=?,end_date=?,timezone=?,description=? WHERE id=?').bind(p.name,p.track_experiences,p.location,p.start_date,p.end_date,p.timezone,p.description,p.id).run();
 }
 return p;
}
