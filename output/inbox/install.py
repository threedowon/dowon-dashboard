from pathlib import Path
import shutil
root=Path(r'C:\Users\g_yew\.codex\worktrees\inbox\dowon-dashboard')
src=Path(r'D:\SourceTree\dowon-dashboard\output\inbox')
for name,target in [('inbox-worker.js','worker/src/inbox.js'),('inbox.js','assets/inbox.js'),('inbox.css','assets/inbox.css'),('inbox.svg','assets/tab-icons/inbox.svg'),('inbox.test.js','worker/inbox.test.js')]:
    if (src/name).exists(): shutil.copyfile(src/name,root/target)
p=root/'worker/src/index.js'; s=p.read_bytes().decode('utf-8')
if "import {inbox}" not in s:
    s="import {inbox} from './inbox.js';\n"+s
    s=s.replace(" if(telegramLogin)session.token=await repositoryToken(env);"," if(u.pathname==='/api/inbox'||u.pathname.startsWith('/api/inbox/'))return inbox(req,env,cors);\n if(telegramLogin)session.token=await repositoryToken(env);")
p.write_bytes(s.encode('utf-8'))
p=root/'index.html'; s=p.read_text(encoding='utf-8')
if 'id="inboxPage"' not in s:
    s=s.replace('</head>','<link rel="stylesheet" href="assets/inbox.css?v=20261217">\n<script src="assets/inbox.js?v=20261217" defer></script>\n</head>',1)
    s=s.replace('<section id="memoPage"',(src/'inbox.html').read_text(encoding='utf-8')+'\n<section id="memoPage"')
    s=s.replace('const pages={memo:', 'const pages={inbox:"Inbox",memo:')
    s=s.replace('<a class="workspace-link" href="#memo"','<a class="workspace-link" href="#inbox" data-page="inbox">Inbox</a>\n<a class="workspace-link" href="#memo"')
    needle='        <a class="index-row slot-middle" style="--layer:14" href="#memo"'
    line_start=s.index(needle); line_end=s.index('\n',line_start)
    s=s[:line_end]+'\n        <a class="index-row slot-right" style="--layer:15" href="#inbox"><img class="home-pixel-icon" src="assets/tab-icons/inbox.svg" alt="" decoding="async"><span class="index-tab"><small aria-hidden="true">12</small><span>Inbox</span></span><span class="index-preview" aria-hidden="true">Collect now. Sort later.</span></a>'+s[line_end:]
    s=s.replace('>Files<small aria-hidden="true">03</small>','>Files<small aria-hidden="true">04</small>')
    s=s.replace('<a class="retro-task" href="#memo"','<a class="retro-task" href="#inbox" data-page="inbox"><img src="assets/tab-icons/inbox.svg" alt=""><span>Inbox</span></a>\n<a class="retro-task" href="#memo"')
    s=s.replace('<a href="#memo"><img','<a href="#inbox"><img src="assets/tab-icons/inbox.svg" alt=""><span>Inbox</span></a>\n<a href="#memo"><img')
p.write_text(s,encoding='utf-8')
