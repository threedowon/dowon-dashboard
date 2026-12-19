from pathlib import Path

source = Path(r'D:\SourceTree\dowon-dashboard')
target = Path(r'C:\Users\g_yew\.codex\worktrees\memo-deploy\dowon-dashboard')
for name in ['assets/memo.css', 'assets/memo.js', 'worker/src/memo.js', 'worker/memo.test.js']:
    (target / name).write_bytes((source / name).read_bytes())

def update(name, changes):
    path = target / name
    value = path.read_bytes().decode('utf-8')
    for old, new in changes:
        if value.count(old) != 1:
            raise ValueError(f'{name}: expected exactly one anchor: {old[:100]}')
        value = value.replace(old, new, 1)
    path.write_bytes(value.encode('utf-8'))

original = (source / 'index.html').read_text(encoding='utf-8')
section = original.split('<section id="memoPage"', 1)[1].split('<section id="hardwarePage"', 1)[0]
section = ('<section id="memoPage"' + section).replace('id="memoConnect" hidden>GitHub 연결', 'id="memoConnect" hidden>로그인')
update('index.html', [
    ('<link rel="stylesheet" href="assets/folio-home.css?v=index-pull-2">', '<link rel="stylesheet" href="assets/folio-home.css?v=index-pull-2">\n<link rel="stylesheet" href="assets/memo.css?v=20261216">\n<script src="assets/memo.js?v=20261216" defer></script>'),
    ('<a class="workspace-link" href="#milestones"', '<a class="workspace-link" href="#memo" data-page="memo">Memo</a>\n<a class="workspace-link" href="#milestones"'),
    ('<h2 id="index-files" class="index-row" style="--layer:11"><span class="index-tab">Files<small aria-hidden="true">02</small>', '<h2 id="index-files" class="index-row" style="--layer:11"><span class="index-tab">Files<small aria-hidden="true">03</small>'),
    ('<span class="index-preview" aria-hidden="true">Files shared between workspaces</span></a>', '<span class="index-preview" aria-hidden="true">Files shared between workspaces</span></a>\n        <a class="index-row slot-middle" style="--layer:14" href="#memo"><span class="index-tab"><small aria-hidden="true">11</small><span>Memo</span></span><span class="index-preview" aria-hidden="true">Copy and paste between devices</span></a>'),
    ('<section id="hardwarePage"', section + '<section id="hardwarePage"'),
    ('<a class="retro-task" href="#archive"', '<a class="retro-task" href="#memo" data-page="memo"><img src="assets/tab-icons/memo.svg" alt=""><span>Memo</span></a>\n<a class="retro-task" href="#archive"'),
    ('<a href="#milestones"><img', '<a href="#memo"><img src="assets/tab-icons/memo.svg" alt=""><span>Memo</span></a>\n<a href="#milestones"><img'),
    ('const pages={operations:', 'const pages={memo:"Memo",operations:')
])
update('worker/src/index.js', [
    ("import {sketchbook} from './sketchbook.js';", "import {sketchbook} from './sketchbook.js';\nimport {memo} from './memo.js';"),
    ("if(u.pathname==='/api/sketchbook')return sketchbook(req,session.token,gh,cors);", "if(u.pathname==='/api/sketchbook')return sketchbook(req,session.token,gh,cors);\n if(u.pathname==='/api/memo')return memo(req,session.token,gh,cors);")
])
update('assets/workspace-taskbar.js', [("['home','Home','computer'],", "['home','Home','computer'], ['memo','Memo','library'],")])
(target / 'assets/tab-icons/memo.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="5" y="3" width="22" height="26" rx="2" fill="#fafaf5" stroke="#22251f" stroke-width="2"/><path d="M10 10h12M10 16h12M10 22h8" stroke="#22251f" stroke-width="2"/></svg>\n', encoding='utf-8')
print('Prepared Memo on latest production baseline.')
