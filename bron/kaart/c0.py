import pickle, numpy as np, shapely, json, time, gc
t=time.time(); O='/home/claude/nl/'; A,rail,coast,pl=pickle.load(open(O+'bg.pkl','rb')); pickle.dump((rail,coast,pl),open(O+'line.pkl','wb')); print(len(A),round(time.time()-t),flush=True)
f=open(O+'area.wkb','wb'); off=[0]; K=[]; N={'':0}; ni=[]; bb=[]
for i in range(0,len(A),40000):
    raw=[bytes.fromhex(q[3]) if isinstance(q[3],str) else bytes(q[3]) for q in A[i:i+40000]]; g=shapely.from_wkb(raw); b=shapely.bounds(g); bb.append(b)
    for q,r in zip(A[i:i+40000],raw): f.write(r); off.append(off[-1]+len(r)); K.append(q[0]); ni.append(N.setdefault(q[1],len(N)))
    A[i:i+40000]=[None]*len(raw); del raw,g; gc.collect()
f.close(); np.savez(O+'area.npz',off=np.array(off),kind=np.array(K,np.int8),name=np.array(ni,np.int32),b=np.concatenate(bb)); json.dump(list(N),open(O+'aname.json','w'),ensure_ascii=False); print(off[-1]/1e6,'MB',round(time.time()-t))
