"""Regenerate the application's original macOS artwork. Needs Pillow and numpy."""
from PIL import Image, ImageDraw, ImageFilter, ImageChops
from pathlib import Path
import numpy as np
import subprocess, tempfile

size = 2048
g = size / 1024
axis = (np.arange(size, dtype=np.float32) + .5) / g
x, y = axis[None,:], axis[:,None]
canvas = Image.new('RGBA',(size,size))
def mask(radius,cx=512,cy=505,power=4.45):
    v = (np.abs((x-cx)/radius)**power + np.abs((y-cy)/radius)**power)**(1/power)
    return Image.fromarray(np.clip(.5+(1-v)*(radius*g),0,1).__mul__(255).astype('uint8'))
def gradient(a,b,t):
    f = np.clip(t,0,1)
    shape = (size,size)
    colors = np.stack([np.broadcast_to((1-f)*start+f*end,shape) for start,end in zip(a,b)],axis=2)
    return Image.fromarray(colors.astype('uint8')).convert('RGBA')
def layer(color,alpha):
    base = Image.new('RGBA',canvas.size,color) if not isinstance(color,Image.Image) else color
    base.putalpha(alpha)
    canvas.alpha_composite(base)
def outline(vertices):
    result=Image.new('L',canvas.size)
    ImageDraw.Draw(result).polygon([(round(a*g),round(b*g)) for a,b in vertices],fill=255)
    return result
def shadow(m,dy,blur,amount):
    moved=Image.new('L',canvas.size)
    moved.paste(m,(0,round(dy*g)))
    layer('#0e2544',moved.filter(ImageFilter.GaussianBlur(blur*g)).point(lambda x:round(x*amount)))

base=mask(414)
shadow(base,19,24,.21)
shadow(base,4,4,.17)
layer(gradient((255,255,255),(174,185,199),(y-70)/890),base)
layer(gradient((253,254,255),(219,226,238),(y-280)/635),mask(411,cy=501))
layer(gradient((255,255,255),(234,239,246),(y+x*.2-205)/800),mask(405,cy=498))
# Folded navy page and a sky-blue bookmark.
left=[(232,709),(232,303),(333,303),(452,492),(571,303),(670,303),(670,709),(562,709),(562,500),(455,661),(448,661),(340,500),(340,709)]
bookmark=[(702,226),(794,226),(794,721),(748,679),(702,721)]
shape=outline(left)
tab=outline(bookmark)
shadow(shape,7,6,.16)
shadow(tab,8,7,.18)
layer(gradient((55,76,105),(17,30,53),(y-285)/462),shape)
layer(gradient((42,61,89),(13,26,52),(y-295)/394),outline([(232,303),(340,500),(340,709),(232,709)]))
layer(gradient((77,94,123),(28,45,71),(x+y-570)/618),outline([(232,303),(333,303),(506,575),(455,661),(448,661)]))
layer(gradient((60,82,113),(19,35,59),(y-285)/423),outline([(571,303),(670,303),(562,500),(506,575),(452,492)]))
layer(gradient((82,176,251),(18,100,205),(y-215)/535),tab)
layer(gradient((136,204,255),(53,146,230),(y-220)/488),outline([(702,226),(711,226),(711,713),(702,721)]))
layer(gradient((48,142,229),(23,89,184),(y-225)/507),outline([(787,226),(794,226),(794,721),(787,715)]))

target=Path('assets')
target.mkdir(exist_ok=True)
canvas.resize((1024,1024),Image.Resampling.LANCZOS).save(target/'studio.png')
with tempfile.TemporaryDirectory() as tmp:
    folder=Path(tmp)/'studio.iconset'
    folder.mkdir()
    for res in (16,32,128,256,512):
        for ratio in (1,2):
            path=folder/f"icon_{res}x{res}{'@2x' if ratio==2 else ''}.png"
            canvas.resize((res*ratio,res*ratio),Image.Resampling.LANCZOS).save(path)
    subprocess.run(['iconutil','-c','icns',str(folder),'-o',str(target/'studio.icns')],check=True)
