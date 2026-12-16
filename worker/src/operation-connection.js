// Persist only the event-time identity of a connection, never its full profile.
export function connectionSnapshot(value){
 if(value===undefined||value===null)return null;
 const invalid=()=>{throw Object.assign(Error('Invalid connection context'),{status:400});};
 if(typeof value!=='object'||Array.isArray(value))invalid();
 const result={};
 for(const [key,max] of [['id',100],['name',160]]){
  if(value[key]!==undefined&&(typeof value[key]!=='string'||value[key].length>max))invalid();
  if(value[key])result[key]=value[key];
 }
 if(!result.id)invalid();
 if(value.type!==undefined){if(!['serial','enttec','udp','http'].includes(value.type))invalid();result.type=value.type;}
 if(value.port!==undefined){
  if(typeof value.port!=='string'||!/^COM[1-9][0-9]{0,8}$/i.test(value.port)||!['serial','enttec'].includes(value.type))invalid();
  result.port=value.port.toUpperCase();
 }
 return result;
}
export function withConnection(row){
 if(row.connection){try{row.connection=connectionSnapshot(typeof row.connection==='string'?JSON.parse(row.connection):row.connection);}catch{row.connection=null;}}
 return row;
}
export function connectionNotice(row){
 const c=withConnection(row).connection;
 if(!c)return row.target?'\n🔌 대상 ID: '+row.target:'';
 return '\n🔌 연결 이름: '+(c.name||'미수집')+'\nCOM 포트: '+(c.port||(c.type&&!['serial','enttec'].includes(c.type)?'해당 없음':'미수집'))+'\n연결 ID: '+c.id;
}
