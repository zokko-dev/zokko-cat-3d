"""pose_sheet.py の画像に動作名とコマ番号を書き込む: python qa/label.py 画像.png [出力.png]（画像.png.json は読み終えたら消す）"""
import sys,json,os; from PIL import Image,ImageDraw,ImageFont
p=sys.argv[1]; o=sys.argv[2] if len(sys.argv)>2 else p; d=json.load(open(p+'.json')); im=Image.open(p).convert('RGB'); D=ImageDraw.Draw(im); f=ImageFont.load_default(15)
for i,t in enumerate(d['labels']): D.text((i%d['cols']*d['px']+8,i//d['cols']*d['px']+6),t,font=f,fill='white',stroke_width=2,stroke_fill='black')
im.save(o); os.remove(p+'.json'); print(o,im.size)
