# Letters en cijfers: 'lijn' (één streek, Van A naar B) en 'blok' (gesloten omtrek, Rondje)
import math, json
from shapely.geometry import LineString
from shapely.ops import unary_union
def arc(cx,cy,rx,ry,a,b,n=None):
    n=n or max(6,int(abs(b-a)/15)); return [(cx+rx*math.cos(math.radians(a+(b-a)*i/n)),cy+ry*math.sin(math.radians(a+(b-a)*i/n))) for i in range(n+1)]
G={
'A':[(0,100),(35,0),(57.4,64),(12.6,64),(57.4,64),(70,100)],
'B':[(0,100),(0,0),(32,0)]+arc(32,24,26,24,-90,75)+[(14,49)]+arc(36,75,30,25,-75,90)+[(0,100)],
'C':arc(40,50,40,50,-45,-315),
'D':[(0,100),(0,0),(24,0)]+arc(24,50,48,50,-90,90)+[(0,100)],
'E':[(62,0),(0,0),(0,50),(50,50),(0,50),(0,100),(62,100)],
'F':[(62,0),(0,0),(0,48),(48,48),(0,48),(0,100)],
'G':arc(40,50,40,50,-45,-332)+[(75,52),(42,52)],
'H':[(0,0),(0,100),(0,50),(62,50),(62,0),(62,100)],
'I':[(4,0),(56,0),(30,0),(30,100),(4,100),(56,100)],
'J':[(20,0),(58,0),(58,70)]+arc(29,70,29,30,0,170),
'K':[(0,0),(0,100),(0,62),(60,0),(20,41),(64,100)],
'L':[(0,0),(0,100),(58,100)],
'M':[(0,100),(0,0),(42,64),(84,0),(84,100)],
'N':[(0,100),(0,0),(68,100),(68,0)],
'O':arc(46,50,46,50,90,450),
'P':[(0,100),(0,0),(34,0)]+arc(34,29,30,29,-90,90)+[(0,58)],
'Q':[(94,104)]+arc(46,50,46,50,45,405,28)+[(56,62)],
'R':[(0,100),(0,0),(34,0)]+arc(34,28,30,28,-90,90)+[(0,56),(66,100)],
'S':arc(35,26,32,26,-30,-270)+arc(35,75,35,25,-90,150)[1:],
'T':[(0,0),(72,0),(36,0),(36,100)],
'U':[(0,0),(0,64)]+arc(34,64,34,36,180,0)+[(68,0)],
'V':[(0,0),(37,100),(74,0)],
'W':[(0,0),(24,100),(50,30),(76,100),(100,0)],
'X':[(0,0),(34,50),(68,100),(34,50),(68,0),(34,50),(0,100)],
'Y':[(0,0),(35,50),(70,0),(35,50),(35,100)],
'Z':[(0,0),(66,0),(0,100),(68,100)],
'0':arc(35,50,35,50,90,450),
'1':[(4,28),(34,0),(34,100)],
'2':arc(33,30,32,30,195,385)+[(0,100),(68,100)],
'3':arc(31,25,30,25,205,450)+arc(31,74,36,26,270,515)[1:],
'4':[(82,66),(0,66),(56,0),(56,100)],
'5':[(62,0),(8,0),(4,46)]+arc(31,68,37,32,222,500),
'6':[(58,2),(30,16),(10,40)]+arc(35,68,35,32,190,-170,24),
'7':[(0,0),(68,0),(24,100)],
'8':arc(35,24,27,24,90,-270,24)+arc(35,74,35,26,-90,270,24)[1:],
}
G['9']=[(70-x,100-y) for x,y in G['6']]
LOOP=set('BDO08'); H=11.5; EXTRA={'1':[[(8,100),(60,100)]]}
def r(p): return [round(p[0],1),round(p[1],1)]
HAND={'N':[(0,100),(0,0),(23,0),(53,60),(53,0),(76,0),(76,100),(53,100),(23,40),(23,100)],
'R':[(0,100),(0,0),(42,0)]+arc(42,29,32,29,-90,75)+[(78,100),(51,100),(32,60),(22,60),(22,100)],
'K':[(0,100),(0,0),(22,0),(22,40),(52,0),(80,0),(43,48),(82,100),(54,100),(28,63),(22,70),(22,100)]}
line={k:[r(p) for p in v] for k,v in G.items()}; block={}
for k,v in G.items():
    if k in HAND: block[k]=[r(p) for p in HAND[k]+[HAND[k][0]]]; continue
    if k in LOOP: block[k]=line[k]; continue
    w=9.5 if k in 'MW' else H
    parts=[LineString([a,b]).buffer(w,cap_style=3 if False else 2,join_style=2) for a,b in zip(v,v[1:]) if a!=b]
    # ronde overgang in bogen, scherpe hoek bij echte hoeken
    body=LineString(v).buffer(w,cap_style=2,join_style=2,mitre_limit=2.2)
    for e in EXTRA.get(k,[]): body=body.union(LineString(e).buffer(w,cap_style=2,join_style=2))
    if body.geom_type!='Polygon': body=max(body.geoms,key=lambda g:g.area)
    o=LineString(body.exterior.coords).simplify(0.7); c=list(o.coords)
    i=max(range(len(c)-1),key=lambda i:c[i][1]-c[i][0]*.5); c=c[i:-1]+c[:i]; block[k]=[r(p) for p in c+[c[0]]]
f=lambda d:'{'+','.join("'%s':'%s'"%(k,' '.join('%g,%g'%tuple(p) for p in v)) for k,v in d.items())+'}'
open('glyphs.json','w').write(json.dumps({'line':f(line),'block':f(block)}))
print(len(f(line)),len(f(block)))
