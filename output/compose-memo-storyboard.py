from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

out=Path('output/memo-storyboard')
canvas=Image.new('RGB',(1600,1910),'#f5f4ef')
d=ImageDraw.Draw(canvas)
regular='C:/Windows/Fonts/malgun.ttf'
bold='C:/Windows/Fonts/malgunbd.ttf'
def font(size,heavy=False): return ImageFont.truetype(bold if heavy else regular,size)
ink='#22251f'
muted='#666b61'
d.text((56,44),'HOME → MEMO',font=font(24,True),fill=muted)
d.text((56,86),'파일을 꺼내, 메모를 펼치기',font=font(54,True),fill=ink)
d.text((56,163),'페이지 전환 스토리보드 · 제안 길이 1.2초',font=font(27),fill=muted)
frames=[
 ('01  Memo 선택','0–120ms','선택한 탭이 살짝 올라옵니다.'),
 ('02  파일 꺼내기','120–300ms','주변 파일이 벌어지고 Memo가 앞으로 나옵니다.'),
 ('03  시계 방향 회전','300–650ms','파일이 90° 돌아 탭이 오른쪽으로 이동합니다.'),
 ('04  표지 펼치기','650–900ms','표지는 왼쪽으로, 메모지는 정면으로 펼쳐집니다.'),
 ('05  입력칸으로 연결','900–1,120ms','안쪽 종이가 넓어져 기존 Memo 입력칸이 됩니다.'),
 ('06  바로 입력','1,120–1,200ms','복사·저장 버튼과 커서가 나타납니다.')
]
for index,(title,timing,cue) in enumerate(frames):
 x=56+(index%2)*752
 y=236+(index//2)*530
 panel=Image.open(out/f'frame-{index+1}.png').convert('RGB')
 canvas.paste(panel,(x,y))
 d.text((x,y+422),title,font=font(32,True),fill=ink)
 box=d.textbbox((0,0),timing,font=font(23))
 d.text((x+736-(box[2]-box[0]),y+430),timing,font=font(23),fill=muted)
 d.text((x,y+470),cue,font=font(25),fill=muted)
d.line((56,1841,1544,1841),fill='#cecec6',width=2)
d.text((56,1861),'돌아가기: 종이를 접고 → 파일을 되돌려 → 홈의 원래 자리에 넣기',font=font(24),fill=muted)
canvas.save(out/'memo-transition-storyboard.png')
print(out/'memo-transition-storyboard.png')
