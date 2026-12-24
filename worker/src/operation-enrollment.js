const bad=message=>{throw Object.assign(Error(message),{status:400});};
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
const text=(value,max)=>typeof value==='string'&&value.length<=max;
const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('');
export async function validatePcAssignment(db,pcId,projectId){
 if(pcId===null)return;
 if(typeof pcId!=='string'||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(pcId)||!await db.prepare('SELECT id FROM operation_pcs WHERE id=? AND project_id=? AND revoked=0').bind(pcId,projectId).first())bad('이 프로젝트에서 사용 중인 PC를 선택하세요.');
}
// Prepare first; the caller commits the PC and all programs in one D1 batch.
export async function prepareProgram(db,input,origin,newPc=null){
 const projectId=input.projectId??'dfesta-japan',contentId=input.contentId??null;
 if(!['player','signal-tester','c1-studio','custom'].includes(input.source)||!identifier(projectId)||(contentId!==null&&!identifier(contentId))||!text(input.label,80)||!input.label.trim())bad('프로젝트·프로그램·장치 이름을 확인하세요.');
 const project=await db.prepare('SELECT * FROM operation_projects WHERE id=?').bind(projectId).first();
 if(!project)bad('프로젝트를 찾을 수 없습니다.');
 if(project.archived_at)bad('운영 종료된 프로젝트입니다. 설정에서 다시 열어주세요.');
 const content=contentId?await db.prepare('SELECT name FROM operation_contents WHERE project_id=? AND id=?').bind(projectId,contentId).first():null;
 if(contentId&&!content)bad('선택한 프로젝트의 콘텐츠를 찾을 수 없습니다.');
 const pcId=input.pcId??null;
 if(!newPc||newPc.id!==pcId||newPc.project_id!==projectId)await validatePcAssignment(db,pcId,projectId);
 const defaults={player:['Player','체험 재생'],'signal-tester':['Signal Tester','신호·센서'],'c1-studio':['C1 Studio','공간 감지'],custom:['','']};
 const programName=input.programName??defaults[input.source][0],programRole=input.programRole??defaults[input.source][1];
 if(!text(programName,80)||!programName.trim()||!text(programRole,80))bad('프로그램 이름을 확인하세요.');
 const counts=input.countsExperiences??(input.source==='player'&&!!project.track_experiences);
 if(typeof counts!=='boolean'||(['c1-studio','signal-tester'].includes(input.source)&&counts))bad('센서 프로그램은 체험 횟수를 집계하지 않습니다.');
 if(!text(input.location||'',160))bad('설치 위치를 확인하세요.');
 const id=crypto.randomUUID(),token=newToken();
 const c1=input.source==='c1-studio';
 const statement=db.prepare('INSERT INTO operation_devices(id,source,project_id,content_id,label,token_hash,created_at,program_name,program_role,counts_experiences,location,pc_id,app_id,c1_status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,c1?'custom':input.source,projectId,contentId,input.label.trim(),await sha(token),new Date().toISOString(),programName.trim(),programRole.trim(),counts?1:0,(input.location||'').trim(),pcId,c1?'c1-studio':null,c1?'{}':null);
 return {statement,connection:{version:1,deviceId:id,source:input.source,projectId,projectName:project.name,contentId,contentName:content?.name||null,programName:programName.trim(),programRole:programRole.trim(),experienceEnabled:counts,label:input.label.trim(),pcId,endpoint:origin,token}};
}

function newToken(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');}

export async function reissueConnection(db,d,origin){
 const token=newToken();
 const updated=await db.prepare('UPDATE operation_devices SET token_hash=? WHERE id=? AND revoked=0 RETURNING id').bind(await sha(token),d.id).first();
 if(!updated)bad('운영 중인 프로그램을 선택하세요.');
 return {version:1,deviceId:d.id,source:d.source,projectId:d.project_id,projectName:d.project_name,
  contentId:d.content_id,contentName:d.content_name,programName:d.program_name,programRole:d.program_role,
  experienceEnabled:!!d.counts_experiences,label:d.label,pcId:d.pc_id,endpoint:origin,token};
}
