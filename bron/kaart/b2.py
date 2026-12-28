# Plaatsenlijst: naam, gemeente/provincie, plek
import osmium, json, numpy as np, shapely, pickle, time, mmap, math
from osmium.filter import TagFilter
t0=time.time(); F='/home/claude/nl/netherlands.osm.pbf'; O='/home/claude/nl/'; fab=osmium.geom.WKBFactory(); AD=TagFilter(('admin_level','8'),('admin_level','4')); G=[];M=[]
class H(osmium.SimpleHandler): pass
fp=osmium.FileProcessor(F).with_locations('sparse_file_array,/tmp/nodes2.cache').with_areas(TagFilter(('boundary','administrative'))).with_filter(AD)
for o in fp:
    if o.is_area() and o.tags.get('boundary')=='administrative' and o.tags.get('admin_level') in('4','8') and o.tags.get('name'):
        try: G.append(shapely.simplify(shapely.from_wkb(bytes.fromhex(fab.create_multipolygon(o))),0.0003)); M.append((o.tags['admin_level'],o.tags['name']))
        except Exception as e: print('x',o.tags['name'],e)
print(len(G),round(time.time()-t0)); T=shapely.STRtree(G)
def ctx(la,lo):
    h=T.query(shapely.Point(lo,la),predicate='within'); g=[M[i][1] for i in h if M[i][0]=='8']; p=[M[i][1] for i in h if M[i][0]=='4']; return (g or [''])[0],(p or [''])[0]
_,_,pl=pickle.load(open(O+'line.pkl','rb')); R={'city':0,'town':1,'village':2,'hamlet':4,'suburb':3,'quarter':4,'neighbourhood':5}; out=[]
for n,k,la,lo,_ in pl:
    g,p=ctx(la,lo)
    if not p: continue
    out.append([n,(g+', ' if g and g!=n else '')+p,round(la,4),round(lo,4),R[k]])
Q=np.load(O+'area.npz'); AN=json.load(open(O+'aname.json')); ks=np.flatnonzero((Q['kind']==1)&(Q['name']>0)); f=open(O+'area.wkb','rb'); mm=mmap.mmap(f.fileno(),0,access=mmap.ACCESS_READ); by={}
for i in ks:
    g=shapely.from_wkb(mm[Q['off'][i]:Q['off'][i+1]]); a=g.area*111290*68200
    if a<30000: continue
    c=g.representative_point() if not g.contains(g.centroid) else g.centroid; n=AN[Q['name'][i]]; L=by.setdefault(n,[])
    for q in L:
        if math.hypot((q[1]-c.y)*111290,(q[2]-c.x)*68200)<2500:
            if a>q[0]: q[:]=[a,c.y,c.x]
            break
    else: L.append([a,c.y,c.x])
np_=0
for n,L in by.items():
    for a,la,lo in L:
        g,p=ctx(la,lo)
        if p: out.append([n,(g+', ' if g else '')+p,round(la,4),round(lo,4),6,-a]); np_+=1
out.sort(key=lambda q:(q[4],q[5] if len(q)>5 else 0,q[0])); out=[q[:5] for q in out]; json.dump(out,open(O+'plaatsen.json','w'),ensure_ascii=False,separators=(',',':')); print(len(out),'parken',np_,round(time.time()-t0)); print([q for q in out if q[0] in('De Bilt','Bilthoven','Vondelpark','Haren','Utrecht','Rijnsweerd')])
