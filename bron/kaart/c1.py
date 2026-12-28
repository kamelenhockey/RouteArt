# Stap 3: heel Nederland in kaartstukken van ongeveer 2,5 bij 2,5 km
import numpy as np, json, pickle, gzip, os, time, math, shapely, sys, collections
from shapely import wkb
t0=time.time(); O='/home/claude/nl/'; OUT='/home/claude/nl/k/'; TA,TO=0.0225,0.0375; os.makedirs(OUT,exist_ok=True)
Z=np.load(O+'net.npz'); D=json.load(open(O+'dict.json')); lat=np.round(Z['lat']/10).astype(np.int64); lon=np.round(Z['lon']/10).astype(np.int64) # 1e-6 graad
inv=Z['inv'].astype(np.int64); off=Z['off']; wt=Z['wt']; wn=Z['wn']; ids=Z['ids']; have=Z['have']
KM=1000 # tegelsleutel: ty*1000+tx
ty=np.floor(lat/1e6/TA+1e-9).astype(np.int64); tx=np.floor(lon/1e6/TO+1e-9).astype(np.int64); tk=ty*KM+tx
n=len(inv); way=np.repeat(np.arange(len(off)-1),np.diff(off)); a=np.arange(n-1); seg=(way[:-1]==way[1:])&have[inv[:-1]]&have[inv[1:]]&(inv[:-1]!=inv[1:])
s=a[seg]; st=tk[inv[s]]; sw=way[s]
new=np.ones(len(s),bool); new[1:]=(st[1:]!=st[:-1])|(sw[1:]!=sw[:-1])|(s[1:]!=s[:-1]+1)
p0=np.flatnonzero(new); p1=np.append(p0[1:],len(s)); ptile=st[p0]; pway=sw[p0]; pa=s[p0]; plen=p1-p0+1 # aantal knopen in het stuk
print('stukken',len(p0),'tegels',len(np.unique(ptile)),round(time.time()-t0))
# knopen die in meer dan een tegel voorkomen
order=np.lexsort((ids[inv[pa]],ptile)); ptile=ptile[order]; pway=pway[order]; pa=pa[order]; plen=plen[order]
tot=plen.sum(); start=np.append(0,np.cumsum(plen)); ref=inv[np.repeat(pa,plen)+np.arange(tot)-np.repeat(start[:-1],plen)]; rt=np.repeat(ptile,plen)
u=np.unique(ref*1000000+rt); un=u//1000000; c=np.bincount(un,minlength=len(ids)); shared=c>1; print('gedeelde knopen',shared.sum(),round(time.time()-t0))
tag=np.full(len(ids),-1,np.int32); tag[Z['tagn']]=Z['tagi']
for k,v in dict(ptile=ptile,pway=pway.astype(np.int32),plen=plen.astype(np.int32),start=start,ref=ref.astype(np.int32),lat=lat.astype(np.int32),lon=lon.astype(np.int32),shared=shared,tagof=tag,wt=wt,wn=wn).items(): np.save(O+'p_'+k+'.npy',v)
print('klaar',round(time.time()-t0))
