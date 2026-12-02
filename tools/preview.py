import json, os, sys
from PIL import Image, ImageDraw
C={'K':'#16141a','X':'#34313b','W':'#f7f5f2','S':'#55505e','P':'#ecb7bd','E':'#0e0d11','N':'#2a2630','T':'#ef7f8c','R':'#c94f60','C':'#3b2fb5','G':'#f2c94c','D':'#7cc6f2','L':'#c9c4d0'}
d=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'pup.json')))
gw=len(d['idle'][0]); gh=len(d['idle'])
px=9; img=Image.new('RGB',(4*(gw*px+20)+20,gh*px+40),'#e8e5f1'); dr=ImageDraw.Draw(img)
for i,(k,g) in enumerate(d.items()):
    ox=20+i*(gw*px+20)
    for y,r in enumerate(g):
        for x,c in enumerate(r):
            if c not in '. ': dr.rectangle([ox+x*px,20+y*px,ox+x*px+px-1,20+y*px+px-1],fill=C[c])
img.save(sys.argv[1])
