import pyarrow.parquet as pq,shapely,numpy as np,pickle,collections
from path import prj,ST
s,X,Y,h,K,F,si=pickle.load(open('path.pkl','rb'))
line=shapely.LineString(np.c_[X,Y]);shapely.prepare(line)
t=pq.read_table('seg.parquet',filters=[('subtype','in',['road','water'])] if 0 else [('subtype','=','road')],columns=['geometry','class','road_flags','names']).to_pylist()
G=prj(shapely.from_wkb([r['geometry'] for r in t]));hit=np.flatnonzero(shapely.intersects(G,line));out=[]
for i in hit:
 r=t[i];p=shapely.intersection(G[i],line);p=p if p.geom_type=='Point' else p.representative_point();q=line.project(p);m=G[i].project(p)/G[i].length
 fl=[v for f in (r['road_flags'] or []) for v in f['values'] if (f['between'] or [0,1])[0]-.02<=m<=(f['between'] or [0,1])[1]+.02]
 j=min(int(q/5),len(F)-1);rb=F[max(0,j-3):j+4].max();kind='over' if 'is_bridge' in fl else 'under' if (rb&1) or 'is_tunnel' in fl else 'tun' if rb&2 else 'grade'
 a=np.asarray(G[i].interpolate([max(0,m-.01),min(1,m+.01)],normalized=True).tolist() if 0 else [G[i].interpolate(max(0,m-.01),normalized=True).coords[0],G[i].interpolate(min(1,m+.01),normalized=True).coords[0]]);ang=np.degrees(np.arctan2(*(a[1]-a[0]))-h[j])%180
 out.append((round(q),kind,r['class'],(r['names'] or {}).get('primary'),round(ang)))
out.sort();pickle.dump(out,open('cross.pkl','wb'))
if __name__=='__main__':
 for k in('grade','over','under'):
  print(k,'|',' ; '.join(f"{a} {n or ''}[{c}]" for a,kk,c,n,_ in out if kk==k and c not in('footway','path','steps','cycleway','track') and not(k!='grade' and c in('service','residential') and not n)))
