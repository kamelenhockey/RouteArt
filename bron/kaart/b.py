# Stap 2: water, groen, spoor, kust en plaatsnamen
import osmium, json, time, pickle, shapely, sys
from osmium.filter import KeyFilter, TagFilter
t0=time.time(); F='/home/claude/nl/netherlands.osm.pbf'; O='/home/claude/nl/'
fab=osmium.geom.WKBFactory()
TF=TagFilter(('natural','water'),('natural','wood'),('waterway','dock'),('leisure','park'),('leisure','nature_reserve'),('landuse','cemetery'),('landuse','recreation_ground'),('landuse','forest'))
ALL=TagFilter(('natural','water'),('natural','wood'),('waterway','dock'),('leisure','park'),('leisure','nature_reserve'),('landuse','cemetery'),('landuse','recreation_ground'),('landuse','forest'),('railway','rail'),('natural','coastline'),('place','city'),('place','town'),('place','village'),('place','hamlet'),('place','suburb'),('place','quarter'),('place','neighbourhood'))
def kind(t):
    g=t.get
    if g('natural')=='water' or g('waterway')=='dock': return 0
    if g('leisure') in('park','nature_reserve'): return 1
    if g('landuse') in('cemetery','recreation_ground'): return 4
    if g('landuse')=='forest' or g('natural')=='wood': return 2
    return -1
A=[];rail=[];coast=[];pl=[];bad=0;n=0
fp=osmium.FileProcessor(F).with_locations('sparse_file_array,/tmp/nodes.cache').with_areas(TF).with_filter(ALL)
for o in fp:
    t=o.tags
    if o.is_area():
        k=kind(t)
        if k<0: continue
        try: A.append((k,t.get('name') or '' if k else '',1 if t.get('leisure')=='nature_reserve' else 0,fab.create_multipolygon(o)))
        except Exception: bad+=1
        n+=1
        if n%200000==0: print(n,round(time.time()-t0),flush=True)
    elif o.is_way():
        r=t.get('railway')=='rail'; c=t.get('natural')=='coastline'
        if r or c:
            try: (coast if c else rail).append((fab.create_linestring(o,use_nodes=osmium.geom.use_nodes.UNIQUE), t.get('service') or '', t.get('tunnel') or ''))
            except Exception: bad+=1
    elif o.is_node() and t.get('place') and t.get('name'): pl.append((t.get('name'),t.get('place'),round(o.location.lat,5),round(o.location.lon,5),t.get('population') or ''))
print('vlakken',len(A),'spoor',len(rail),'kust',len(coast),'plaatsen',len(pl),'fout',bad,round(time.time()-t0))
pickle.dump((A,rail,coast,pl),open(O+'bg.pkl','wb'))
