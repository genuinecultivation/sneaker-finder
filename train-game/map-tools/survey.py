# everything the map records beside the kept track, in game metres
import pyarrow.parquet as pq,shapely,numpy as np,pickle,re,collections
from path import prj
src=open('build.py').read();W=eval(re.search(r'^W=(\[.*?\])$',src,re.M).group(1))
s,X,Y,h,K,F,si=pickle.load(open('path.pkl','rb'));W=[(a,min(b,int(s[-1])-20)) for a,b in W];G=[0]
for a,b in W:G.append(G[-1]+b-a)
WL=[]
for (a,b),q in zip(W,G):
 rr=np.arange(max(a,0),b,5.);WL.append((q+max(a,0)-a,shapely.LineString(np.c_[np.interp(rr,s,X),np.interp(rr,s,Y)]),np.interp(rr,s,h)))
def loc(xy):
 S=np.full(len(xy),np.nan);L=np.full(len(xy),1e9);p=shapely.points(xy)
 for q,l,hh in WL:
  d=shapely.line_locate_point(l,p);c=np.asarray(shapely.get_coordinates(shapely.line_interpolate_point(l,d)));j=np.clip((d/5).round().astype(int),0,len(hh)-1);e=xy-c;la=e[:,0]*np.cos(hh[j])-e[:,1]*np.sin(hh[j]);al=e[:,0]*np.sin(hh[j])+e[:,1]*np.cos(hh[j]);k=(abs(al)<12)&(abs(la)<abs(L));S[k]=q+d[k];L[k]=la[k]
 return S,L
cor=shapely.union_all([shapely.buffer(l,170) for _,l,_ in WL]);shapely.prepare(cor)
out=[]
for f in('infra','bld','landuse','land','water'):
 t=pq.read_table(f+'.parquet');g=prj(shapely.from_wkb(t['geometry'].to_numpy()));idx=np.flatnonzero(shapely.intersects(cor,g))
 for i in idx:
  i=int(i);r={k:t[k][i].as_py() for k in('subtype','class') if k in t.schema.names};nm=(t['names'][i].as_py() or {}).get('primary') if 'names' in t.schema.names else None
  S,L=loc(shapely.get_coordinates(g[i]));k=~np.isnan(S)
  if not k.any():continue
  S,L=S[k],L[k];ht=t['height'][i].as_py() if 'height' in t.schema.names else None
  out.append((round(S.min()),round(S.max()),round(L.min()),round(L.max()),f,r.get('subtype'),r.get('class'),nm,round(shapely.area(g[i])),ht))
pickle.dump(out,open('survey.pkl','wb'));print(len(out),collections.Counter(o[6] for o in out if o[4]=='infra').most_common(70))
