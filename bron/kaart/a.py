# Stap 1: wegen en knopen uit het uittreksel van Nederland
import osmium, numpy as np, json, time, pickle, re
from array import array
t0=time.time(); F='/home/claude/nl/netherlands.osm.pbf'; O='/home/claude/nl/'
WK=['highway','foot','access','motorroad','sidewalk','sidewalk:both','sidewalk:left','sidewalk:right','oneway','oneway:foot','foot:forward','foot:backward','foot:conditional','access:conditional','service','indoor','conveying','bicycle','maxspeed','tunnel','area']
NK=['barrier','access','foot','locked','opening_hours','highway','crossing']
refs=array('q'); off=array('q',[0]); wt=array('i'); wn=array('i'); wid=array('q'); wd={}; nd={}
for w in osmium.FileProcessor(F,osmium.osm.WAY).with_filter(osmium.filter.KeyFilter('highway')):
    T=w.tags; h=T.get('highway')
    if h in ('proposed','elevator','corridor') or len(w.nodes)<2: continue
    d={k:v for k,v in T}
    k=json.dumps({q:d[q] for q in WK if q in d},ensure_ascii=False,separators=(',',':')); wt.append(wd.setdefault(k,len(wd)))
    n=d.get('name'); wn.append(nd.setdefault(n,len(nd))+1 if n else 0); wid.append(w.id)
    refs.extend([x.ref for x in w.nodes]); off.append(len(refs))
refs=np.frombuffer(refs,np.int64); print('wegen',len(wt),'refs',len(refs),'tags',len(wd),'namen',len(nd),round(time.time()-t0)); 
ids,inv=np.unique(refs,return_inverse=True); print('knopen',len(ids))
want=osmium.IdTracker() if False else None
lat=np.full(len(ids),0,np.int64); lon=np.full(len(ids),0,np.int64); nt={}
# knopen lopen op id-volgorde door het bestand: blokken vergelijken
pos=0; buf_i=[];buf_a=[];buf_o=[]
flt=osmium.filter.IdFilter(ids.tolist())
tagd={}; tagn=array('q'); tagi=array('i')
bi=array('q'); ba=array('i'); bo=array('i')
NS=set(NK)
for n in osmium.FileProcessor(F,osmium.osm.NODE).with_filter(flt):
    l=n.location; bi.append(n.id); ba.append(l.y); bo.append(l.x)
    if len(n.tags):
        d={k:v for k,v in n.tags if k in NS}
        if d: tagn.append(n.id); k=json.dumps({q:d[q] for q in NK if q in d},ensure_ascii=False,separators=(',',':')); tagi.append(tagd.setdefault(k,len(tagd)))
bi=np.frombuffer(bi,np.int64); ba=np.frombuffer(ba,np.int32); bo=np.frombuffer(bo,np.int32)
p=np.searchsorted(ids,bi); assert (ids[p]==bi).all(); have=np.zeros(len(ids),bool); have[p]=1; lat[p]=ba; lon[p]=bo; print('gevonden',have.sum(),'mist',(~have).sum(),round(time.time()-t0))
np.savez(O+'net.npz',ids=ids,lat=lat,lon=lon,have=have,inv=inv.astype(np.int32),off=np.frombuffer(off,np.int64),wt=np.frombuffer(wt,np.int32),wn=np.frombuffer(wn,np.int32),wid=np.frombuffer(wid,np.int64),tagn=np.searchsorted(ids,np.frombuffer(tagn,np.int64)),tagi=np.frombuffer(tagi,np.int32))
json.dump({'wt':list(wd),'wn':list(nd),'nt':list(tagd)},open(O+'dict.json','w'),ensure_ascii=False); print('klaar',round(time.time()-t0))
