import pyarrow.parquet as pq,shapely,numpy as np,heapq,math,pickle,collections
LAT0=40.85;KX=111320*math.cos(math.radians(LAT0));KY=111050
def prj(g): return shapely.transform(g,lambda a:np.c_[(a[:,0]+74.4)*KX,(a[:,1]-LAT0)*KY])
ST=[('Hoboken',-74.0290,40.7343),('Newark Broad Street',-74.17188,40.74762),('Watsessing Avenue',-74.19833,40.78278),('Bloomfield',-74.2,40.79279),('Glen Ridge',-74.20461,40.8003),('Bay Street',-74.20874,40.80819),('Walnut Street',-74.20969,40.81701),('Watchung Avenue',-74.207,40.82961),('Upper Montclair',-74.2094,40.84211),('Mountain Avenue',-74.20546,40.84884),('Montclair Heights',-74.20258,40.85762),('Montclair State University',-74.19748,40.86958),('Little Falls',-74.23525,40.88065),('Wayne/Route 23',-74.25661,40.89981),('Mountain View',-74.26774,40.91395),('Lincoln Park',-74.30231,40.92423),('Towaco',-74.3434,40.92305),('Boonton',-74.40824,40.90316),('Mountain Lakes',-74.43364,40.88588),('Denville',-74.481,40.88381),('Dover',-74.55549,40.88363),('Mount Arlington',-74.63279,40.89652),('Lake Hopatcong',-74.66545,40.90401),('Netcong',-74.70736,40.89769),('Mount Olive',-74.73078,40.90744),('Hackettstown',-74.83471,40.85194)]
S=[((x+74.4)*KX,(y-LAT0)*KY) for _,x,y in ST]
if __name__=='__main__':
 rows=pq.read_table('seg.parquet',filters=[('subtype','=','rail')]).to_pylist()
 adj=collections.defaultdict(list);pos={}
 for r in rows:
  if r['class'] not in('standard_gauge','unknown'):continue
  fl=r['rail_flags'] or [];vals=[(v,f['between'] or [0,1]) for f in fl for v in f['values']]
  if any(v in('is_abandoned','is_disused') for v,_ in vals):continue
  n=(r['names'] or {}).get('primary') or '';w=1 if n in('Morristown Line','Montclair Line','Montclair-Boonton Line','Boonton Line') else 1.6 if 'Yard' not in n and 'Complex' not in n else 6
  g=shapely.segmentize(prj(shapely.from_wkb(r['geometry'])),25);c=np.asarray(g.coords);L=np.r_[0,np.cumsum(np.hypot(*np.diff(c,axis=0).T))];T=L[-1] or 1
  for i in range(len(c)-1):
   a=tuple(np.round(c[i],1));b=tuple(np.round(c[i+1],1));pos[a]=c[i];pos[b]=c[i+1];m=(L[i]+L[i+1])/2/T
   f=''.join(k for k,q in(('B','is_bridge'),('T','is_tunnel')) if any(v==q and B[0]<=m<=B[1] for v,B in vals));d=L[i+1]-L[i]
   adj[a].append((b,d*w,f));adj[b].append((a,d*w,f))
 keys=list(pos);P=np.array(keys)
 def near(p):
  d=np.hypot(P[:,0]-p[0],P[:,1]-p[1]);return {keys[i]:d[i]*3 for i in np.argsort(d)[:60] if d[i]<60}
 # layered shortest path over (node, previous node) so the train never reverses
 layer={(k,None):(c,None) for k,c in near(S[0]).items()};hist=[]
 for i in range(1,len(S)):
  D={k:c for k,(c,_) in layer.items()};prev={k:None for k in D};q=[(d,n,k) for n,(k,d) in enumerate(D.items())];heapq.heapify(q);n=len(q);dst=near(S[i]);res={};done=set();lim=1e18
  while q:
   d,_,k=heapq.heappop(q)
   if k in done:continue
   done.add(k)
   if d>lim:break
   u,p=k
   if u in dst and k not in layer or (u in dst and i==0):
    res[k]=(d+dst[u],None);lim=min(lim,d+1500)
   for v,w,f in adj[u]:
    if p is not None:
     ax,ay=u[0]-p[0],u[1]-p[1];bx,by=v[0]-u[0],v[1]-u[1]
     if ax*bx+ay*by<-.2*math.hypot(ax,ay)*math.hypot(bx,by):continue
    if u==v:continue
    z=(v,u)
    if d+w<D.get(z,1e18):D[z]=d+w;prev[z]=(k,f);n+=1;heapq.heappush(q,(d+w,n,z))
  hist.append(prev);layer=res;print(ST[i][0],len(res),round(min([c for c,_ in res.values()],default=-1)))
 k=min(layer,key=lambda z:layer[z][0]);full=[]
 for prev in hist[::-1]:
  while prev[k] is not None:
   full.append((k[0],prev[k][1]));k=prev[k][0]
 full.append((k[0],''));full=full[::-1]
 u=full[-1][0];p=full[-2][0];d=0
 while d<2500: # carry on down the track beyond the terminal
  h=math.atan2(u[0]-p[0],u[1]-p[1]);c=[(abs((math.atan2(v[0]-u[0],v[1]-u[1])-h+math.pi)%(2*math.pi)-math.pi),v,f) for v,w,f in adj[u] if v!=u and v!=p]
  if not c or min(c)[0]>.8:print('track ends',d);break
  _,v,f=min(c);d+=math.dist(u,v);full.append((v,f));p,u=u,v
 # extend past the end
 xy=np.array([k for k,_ in full]);fl=[f for _,f in full]
 keep=np.r_[True,np.hypot(*np.diff(xy,axis=0).T)>.05];xy=xy[keep];fl=[f for f,k in zip(fl,keep) if k]
 L=np.r_[0,np.cumsum(np.hypot(*np.diff(xy,axis=0).T))]
 s=np.arange(0,L[-1],5.);X=np.interp(s,L,xy[:,0]);Y=np.interp(s,L,xy[:,1])
 idx=np.clip(np.searchsorted(L,s),0,len(fl)-1);F=np.array([(1 if 'B' in fl[i] else 0)|(2 if 'T' in fl[i] else 0) for i in idx])
 k=np.exp(-.5*(np.arange(-14,15)/5.)**2);k/=k.sum();pad=lambda a:np.convolve(np.r_[2*a[0]-a[14:0:-1],a,2*a[-1]-a[-2:-16:-1]],k,'valid')
 X=pad(X);Y=pad(Y);h=np.unwrap(np.arctan2(np.gradient(X),np.gradient(Y)));K=np.gradient(h)/5
 print('total',L[-1],'min radius',1/np.abs(K).max(),'tight pts',[(round(s[i]),round(1/K[i])) for i in range(0,len(K),20) if abs(K[i])>1/220][:20])
 si=[int(np.argmin(np.hypot(X-a,Y-b))) for a,b in S];print([(ST[i][0],si[i]*5,round(float(np.hypot(X[si[i]]-S[i][0],Y[si[i]]-S[i][1])))) for i in range(26)])
 for bit,n in((2,'tunnel'),(1,'bridge')):
  e=np.flatnonzero(np.diff(np.r_[0,(F&bit)>0,0].astype(int)));print(n,[(int(a)*5,int(b-a)*5) for a,b in zip(e[::2],e[1::2])])
 pickle.dump((s,X,Y,h,K,F,si),open('path.pkl','wb'))
