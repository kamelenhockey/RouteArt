# Stap 3b: kaartstukken schrijven voor een strook: python3 c2.py ZUID NOORD [WEST OOST]
import numpy as np, json, pickle, gzip, os, time, math, shapely, sys, collections, mmap
t0=time.time(); O='/home/claude/nl/'; OUT='/home/claude/nl/k/'; TA,TO=0.0225,0.0375; KM=1000
S,NN=float(sys.argv[1]),float(sys.argv[2]); WW,EE=(float(sys.argv[3]),float(sys.argv[4])) if len(sys.argv)>4 else (3.0,7.5); r0,r1=math.floor(S/TA+1e-9),math.ceil(NN/TA-1e-9); c0,c1=math.floor(WW/TO+1e-9),math.ceil(EE/TO-1e-9)
ptile,pway,plen,start,ref,lat,lon,shared,tagof,wt,wn=[np.load(O+'p_'+k+'.npy',mmap_mode='r') for k in 'ptile pway plen start ref lat lon shared tagof wt wn'.split()]; D=json.load(open(O+'dict.json'))
def zz(v): return np.where(v<0,-2*v-1,2*v).astype(np.uint64)
def vi(v): # varints, zoals de lezer in de app ze verwacht
    v=np.asarray(v,np.uint64); 
    if not len(v): return b''
    nb=np.ones(len(v),np.int64); w=v>>np.uint64(7)
    while w.any(): nb+=(w>0); w>>=np.uint64(7)
    e=np.cumsum(nb); out=np.zeros(e[-1],np.uint8); st=e-nb; m=nb.max()
    for k in range(m):
        q=nb>k; out[st[q]+k]=((v[q]>>np.uint64(7*k))&np.uint64(127)).astype(np.uint8)|np.where(nb[q]>k+1,128,0).astype(np.uint8)
    return out.tobytes()
d1=lambda v:np.diff(v,prepend=0)
# achtergrond per tegel
rail,coast,pl=pickle.load(open(O+'line.pkl','rb')); kx=111320*math.cos(math.radians(52.2)); ky=111290
Q=np.load(O+'area.npz'); AN=json.load(open(O+'aname.json')); bb=Q['b']; pick=np.flatnonzero((bb[:,3]>=r0*TA-.001)&(bb[:,1]<=r1*TA+.001)&(bb[:,2]>=c0*TO-.001)&(bb[:,0]<=c1*TO+.001)); ao=Q['off']; F=open(O+'area.wkb','rb'); mm=mmap.mmap(F.fileno(),0,access=mmap.ACCESS_READ)
G=shapely.from_wkb([mm[ao[q]:ao[q+1]] for q in pick]); kind=Q['kind'][pick]; nm=[AN[q] for q in Q['name'][pick]]
sc=lambda g:shapely.transform(g,lambda x:x*[kx,ky]); G=sc(G); ar=shapely.area(G); keep=ar>=np.where(kind==0,150,1500); G=G[keep]; kind=kind[keep]; nm=[q for q,k in zip(nm,keep) if k]
G=shapely.simplify(G,1.4,preserve_topology=False); ok=~shapely.is_empty(G); G=G[ok]; kind=kind[ok]; nm=[q for q,k in zip(nm,ok) if k]; print('vlakken',len(G),round(time.time()-t0),flush=True)
bg=collections.defaultdict(list); TX,TY=TO*kx,TA*ky; MG=2.0
tiles=set(q for q in np.unique(ptile).tolist() if r0<=q//KM<r1 and c0<=q%KM<c1)
def put(g,k,name):
    x0,y0,x1,y1=g.bounds; i0,i1,j0,j1=max(r0,int((y0-MG)//TY)),min(r1-1,int((y1+MG)//TY)),max(c0,int((x0-MG)//TX)),min(c1-1,int((x1+MG)//TX));
    if i1<i0 or j1<j0: return
    whole=y0>=i0*TY and y1<=(i0+1)*TY and x0>=j0*TX and x1<=(j0+1)*TX; many=not whole
    if many and (i1-i0+1)*(j1-j0+1)>60: shapely.prepare(g)
    for i in range(i0,i1+1):
        # grote vlakken eerst per rij knippen
        row=g if not many else shapely.clip_by_rect(g,x0-1,i*TY-MG,x1+1,(i+1)*TY+MG) 
        if row.is_empty: continue
        for j in range(j0,j1+1):
            key=i*KM+j
            if key not in tiles: continue
            q=row if not many else shapely.clip_by_rect(row,j*TX-MG,i*TY-MG,(j+1)*TX+MG,(i+1)*TY+MG)
            if q.is_empty: continue
            for part in getattr(q,'geoms',[q]):
                if k==3:
                    if part.geom_type=='LineString' and part.length>4: bg[key].append((3,'',[np.asarray(part.coords)]))
                elif part.geom_type=='Polygon' and part.area>(25 if many else 0):
                    bg[key].append((k,name,[np.asarray(part.exterior.coords)]+[np.asarray(h.coords) for h in part.interiors if abs(shapely.area(shapely.Polygon(h)))>150]))
for i in range(len(G)): put(G[i],int(kind[i]),nm[i])
print('achtergrond',round(time.time()-t0))
for w,sv,tu in rail:
    if sv or tu=='yes': continue
    put(shapely.simplify(sc(shapely.from_wkb(bytes.fromhex(w) if isinstance(w,str) else w)),1.2),3,'')
# zee: land ligt links van de kustlijn
L=[sc(shapely.from_wkb(bytes.fromhex(w) if isinstance(w,str) else w)) for w,_,_ in coast]; ct=shapely.STRtree(L); sea=0
for key in tiles:
    i,j=divmod(key,KM); box=shapely.box(j*TX-MG,i*TY-MG,(j+1)*TX+MG,(i+1)*TY+MG); hit=[L[q] for q in ct.query(box,predicate='intersects')]
    if not hit: continue
    lines=shapely.union_all([box.exterior]+[q.intersection(box) for q in hit]); segs=[]
    for q in hit:
        c2=np.asarray(q.intersection(box.buffer(400)).coords) if q.intersection(box.buffer(400)).geom_type=='LineString' else np.asarray(q.coords); segs+=list(zip(c2[:-1],c2[1:]))
    for f in shapely.polygonize([lines]).geoms:
        pt=f.representative_point(); x,y=pt.x,pt.y; bd=1e18; side=0
        for p,q in segs:
            dx,dy=q[0]-p[0],q[1]-p[1]; l2=dx*dx+dy*dy
            if not l2: continue
            t=((x-p[0])*dx+(y-p[1])*dy)/l2; tt=min(1,max(0,t)); d=math.hypot(x-p[0]-tt*dx,y-p[1]-tt*dy); cr=dx*(y-p[1])-dy*(x-p[0])
            if d<bd-1e-6 or abs(d-bd)<1e-6 and abs(cr)/math.sqrt(l2)>abs(side): bd=d; side=cr/math.sqrt(l2)
        if side<0: bg[key].insert(0,(0,'',[np.asarray(shapely.simplify(f,1.4).exterior.coords)])); sea+=1
print('zee',sea,round(time.time()-t0))
RK={'city':0,'town':0,'village':0,'hamlet':1,'suburb':1,'quarter':1,'neighbourhood':2}
places=collections.defaultdict(list)
for name,pk,la,lo,_ in pl: places[int(la//TA)*KM+int(lo//TO)].append([name,la,lo,RK[pk]])
tb=np.array(sorted(tiles)); i0=np.searchsorted(ptile,tb); i1=np.searchsorted(ptile,tb,'right'); size=0; big=[]; wtj=[json.loads(q) for q in D['wt']]; ntj=[json.loads(q) for q in D['nt']]; idx={}
for t,x,y in zip(tb.tolist(),i0,i1):
    i,j=divmod(t,KM); r=np.asarray(ref[start[x]:start[y]]); N,fi,iv=np.unique(r,return_index=True,return_inverse=True); rank=np.argsort(np.argsort(fi)); loc=rank[iv]; nodes=N[np.argsort(fi)]
    first=np.zeros(len(r),bool); first[fi]=1; nx=np.cumsum(first)-first; code=np.where(first,0,nx-loc) # 0 = nieuwe knoop, anders zoveel terug
    la0=round(i*TA*1e6); lo0=round(j*TO*1e6); sh=np.flatnonzero(shared[nodes]); tg=np.flatnonzero(tagof[nodes]>=0); tv=tagof[nodes][tg]; tu,tl=np.unique(tv,return_inverse=True)
    pw=pway[x:y]; wu,wl=np.unique(wt[pw],return_inverse=True); nn=wn[pw]; nu=np.unique(nn[nn>0]); nl=np.where(nn>0,np.searchsorted(nu,nn)+1,0)
    out=[vi([len(nodes)]),vi(zz(d1(lat[nodes].astype(np.int64)-la0))),vi(zz(d1(lon[nodes].astype(np.int64)-lo0))),vi([len(sh)]),vi(d1(sh)),vi([len(tg)]),vi(d1(tg)),vi(tl),vi([y-x]),vi(wl),vi(nl),vi(plen[x:y]),vi(code)]
    I=bg.get(t,[]); I.sort(key=lambda q:q[0]); h=[len(I)]; X=[]; Y=[]; parks=[]
    for q,(kd,name,rings) in enumerate(I):
        h+=[kd,len(rings)]+[len(R) for R in rings]
        for R in rings: X.append(np.diff(np.round(R[:,0]/kx*1e6-lo0).astype(np.int64),prepend=0)); Y.append(np.diff(np.round(R[:,1]/ky*1e6-la0).astype(np.int64),prepend=0))
        if name and kd in(1,2): parks.append([name,q])
    out+=[vi(h)]+([vi(zz(np.concatenate(Y))),vi(zz(np.concatenate(X)))] if X else [])
    J=json.dumps({'nt':[ntj[q] for q in tu],'wt':[wtj[q] for q in wu],'n':[D['wn'][q-1] for q in nu],'pk':parks,'pl':places.get(t,[])},ensure_ascii=False,separators=(',',':')).encode()
    raw=len(J).to_bytes(4,'little')+J+b''.join(out); gz=gzip.compress(raw,9,mtime=0); os.makedirs(OUT+str(i),exist_ok=True); open(f'{OUT}{i}/{j}.bin','wb').write(gz); size+=len(gz); big.append(len(gz)); idx.setdefault(i,[]).append(j)
print('tegels',len(big),'MB',size/1e6,'grootste KB',max(big)/1e3,'mediaan KB',np.median(big)/1e3,round(time.time()-t0))
