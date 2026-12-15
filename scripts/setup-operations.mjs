// Explicit provisioning helper. No resource or deployed code is changed without --provision.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
if(!process.argv.includes('--provision')){
 console.log('After Cloudflare login with D1 write access: node scripts/setup-operations.mjs --provision');
 process.exit(0);
}
function wrangler(...args){
 const r=spawnSync(process.execPath,[fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js',import.meta.url)),...args],{cwd:root,encoding:'utf8',windowsHide:true});
 if(r.status!==0){console.error(r.stderr||r.stdout||'Wrangler failed');process.exit(r.status||1);}return r.stdout;
}
const config=new URL('../wrangler.toml',import.meta.url),name='dowon-operations';
let toml=readFileSync(config,'utf8');
if(!toml.includes('binding = "OPERATIONS_DB"')){
 let list=JSON.parse(wrangler('d1','list','--json')),database=list.find(v=>v.name===name);
 if(!database){console.log(wrangler('d1','create',name,'--update-config','false','--location','apac'));list=JSON.parse(wrangler('d1','list','--json'));database=list.find(v=>v.name===name);}
 if(!database||!/^[a-f0-9-]{36}$/.test(database.uuid)){throw Error('Cannot identify the operations database. wrangler.toml was not changed.');}
 // Re-read in case Wrangler itself added a binding while creating the database.
 toml=readFileSync(config,'utf8');
 if(!toml.includes('binding = "OPERATIONS_DB"'))writeFileSync(config,toml+`\n[[d1_databases]]\nbinding = "OPERATIONS_DB"\ndatabase_name = "${name}"\ndatabase_id = "${database.uuid}"\nmigrations_dir = "worker/migrations"\n`);
}
console.log(wrangler('d1','migrations','apply','OPERATIONS_DB','--remote'));
console.log('Operations DB ready. Set Telegram secrets, then deploy the Worker and publish the dashboard frontend.');
