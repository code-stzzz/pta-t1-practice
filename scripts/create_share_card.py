from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
root=Path(__file__).resolve().parents[1]
font='C:/Windows/Fonts/msyh.ttc'
f=lambda size: ImageFont.truetype(font,size)
im=Image.new('RGB',(1200,630),'#edf2ed');d=ImageDraw.Draw(im)
d.ellipse((820,-210,1450,420),outline='#dce4d9',width=2)
d.ellipse((870,-160,1400,370),outline='#dce4d9',width=2)
d.rounded_rectangle((65,65,135,135),radius=19,fill='#243b36')
d.text((77,72),'序',font=f(46),fill='white')
d.text((155,72),'知序',font=f(39),fill='#243b36')
d.text((68,190),'十届真题，循序掌握。',font=f(62),fill='#243b36')
d.text((70,280),'PTA T1 教学专业知识 · 免费练习',font=f(30),fill='#7c8f76')
for x,value,label in [(70,'300','道原题'),(360,'10','份试卷'),(650,'0','注册门槛')]:
 d.text((x,390),value,font=f(64),fill='#243b36')
 d.text((x,478),label,font=f(24),fill='#7c8f76')
d.line((70,555,1130,555),fill='#d2ddcf',width=1)
d.text((70,576),'自动判分 / 简短解析 / 整卷模拟 / 错题复习',font=f(19),fill='#a18369')
im.save(root/'dist/share-card.png')
print('Created share-card.png (1200x630)')
