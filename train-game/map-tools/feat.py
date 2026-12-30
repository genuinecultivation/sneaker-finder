# trackside things the map records that are not buildings or streets -> feat.json
import json
exec(open('survey.py').read().split("out=[]")[0])
t=pq.read_table('infra.parquet');g=prj(shapely.from_wkb(t['geometry'].to_numpy()));cl=np.array(t['class'].to_pylist());hh_=t['height'].to_pylist()
want={'substation','power_tower','power_line','retaining_wall','wall','fence','guard_rail','water_tower','storage_tank','silo','mobile_phone_tower','communication_tower'}
idx=np.flatnonzero(np.isin(cl,list(want))&shapely.intersects(cor,g));o={k:[] for k in('sub','tow','line','wall','fence','tank','mast')}
def head(S):
 for q,l,h in WL:
  if q<=S<=q+shapely.length(l)+5:return h[min(len(h)-1,int((S-q)/5))]
for i in idx:
 c=cl[i];G_=g[i];ce=shapely.get_coordinates(shapely.centroid(G_));S,L=loc(ce)
 if c in('substation','water_tower','storage_tank','silo'):
  if np.isnan(S[0]) or abs(L[0])>165:continue
  if c=='substation':
   R=shapely.get_coordinates(shapely.oriented_envelope(G_))
   if len(R)<4:continue
   e1,e2=R[1]-R[0],R[2]-R[1];w,d=np.hypot(*e1),np.hypot(*e2)
   if w*d<100 or w*d>16000:continue
   an=np.degrees(np.arctan2(*e2)-head(S[0]))%180;ex=(abs(w*np.cos(np.radians(an)))+abs(d*np.sin(np.radians(an))))/2;l=L[0]
   lim=7.6+(1.6 if l<0 else 0)
   if abs(l)-ex<lim:l=np.sign(l)*(lim+ex)
   o['sub'].append([round(S[0]),round(float(l),1),round(w,1),round(d,1),round(float(an))])
  else:o['tank'].append([round(S[0]),round(L[0]),round(max(1.5,(shapely.area(G_)/3.14)**.5),1),hh_[i] or {'water_tower':34,'silo':16}.get(c,11),c[0]])
 elif c in('power_tower','mobile_phone_tower','communication_tower'):
  if not np.isnan(S[0]) and 7<abs(L[0])<165:o['tow' if c=='power_tower' else 'mast'].append([round(S[0]),round(L[0])])
 else:
  if c!='power_line':G_=shapely.segmentize(shapely.simplify(G_ if shapely.get_dimensions(G_)==1 else shapely.boundary(G_),.7),12)
  S,L=loc(shapely.get_coordinates(G_));run=[];lim=240 if c=='power_line' else 130
  def fl():
   if len(run)>1:o['line' if c=='power_line' else 'fence' if c in('fence','guard_rail') else 'wall'].append([v for p in run for v in p])
   run.clear()
  for a,b in zip(S,L):
   bad=np.isnan(a) or abs(b)>lim or (c!='power_line' and abs(b)<7.4+(2 if b<0 else 0))
   if bad or run and np.hypot(a-run[-1][0],b-run[-1][1])>(400 if c=='power_line' else 30):fl()
   if not bad:run.append((round(float(a),1),round(float(b),1)))
  fl()
wt=pq.read_table('water.parquet',columns=['geometry','subtype','class']);wg=prj(shapely.from_wkb(wt['geometry'].to_numpy()));o['brook']=[]
sb=np.array([c in('stream','river','canal') for c in wt['subtype'].to_pylist()])&(shapely.get_dimensions(wg)==1)&shapely.intersects(cor,wg)
for G0 in wg[sb]:
 for G_ in shapely.get_parts(G0):
  S,L=loc(shapely.get_coordinates(shapely.segmentize(shapely.simplify(G_,1),12)));run=[]
  def fl():
   if len(run)>1:o['brook'].append([v for p in run for v in p])
   run.clear()
  for a,b in zip(S,L):
   bad=np.isnan(a) or abs(b)>130
   if bad or run and np.hypot(a-run[-1][0],b-run[-1][1])>30:fl()
   if not bad:run.append((round(float(a)),round(float(b),1)))
  fl()
json.dump(o,open('feat.json','w'),separators=(',',':'));print({k:len(v) for k,v in o.items()},len(json.dumps(o)));print([x for x in o['sub'] if 9000<x[0]<20000])
