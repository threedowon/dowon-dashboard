from pathlib import Path
src=Path(r'D:\SourceTree\dowon-dashboard\output\memo-folder-motion')
dst=Path(r'C:\Users\g_yew\.codex\worktrees\memo-folder-motion\dowon-dashboard')
for name in ['memo.css','memo-transition.js']:
 (dst/'assets'/name).write_bytes((src/name).read_bytes())
p=dst/'index.html'
text=p.read_bytes().decode('utf-8')
start=text.index('<section id="memoPage"')
end=text.index('<section id="hardwarePage"',start)
text=text[:start]+(src/'memo-section.html').read_text(encoding='utf-8')+'\n'+text[end:]
text=text.replace('assets/memo.css?v=20261216','assets/memo.css?v=20261216-folder-1')
if 'assets/memo-transition.js' not in text:
 text=text.replace('<script defer src="assets/index-pull.js?v=2"></script>','<script defer src="assets/memo-transition.js?v=20261216-folder-1"></script>\n<script defer src="assets/index-pull.js?v=3-memo"></script>')
p.write_bytes(text.encode('utf-8'))
p=dst/'assets/index-pull.js'
text=p.read_bytes().decode('utf-8')
text=text.replace("if (!link || event.defaultPrevented", "if (!link || link.hash === '#memo' || event.defaultPrevented")
text=text.replace("const previous = new URL(event.oldURL).hash.split('/')[0];", "const previous = new URL(event.oldURL).hash.split('/')[0];\n    if (previous === '#memo') return;")
p.write_bytes(text.encode('utf-8'))
print('Applied Memo folder layout and motion.')
