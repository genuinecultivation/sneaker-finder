import pyarrow.parquet as pq,shapely,numpy as np,pickle,base64,json,time,collections
from path import prj,ST
import dem
T0=time.time();s,X,Y,h,K,F,si=pickle.load(open('path.pkl','rb'));XX=pickle.load(open('cross.pkl','rb'))
OFF=130;HEAD=170 # game s = real s + 130 at the start; train head starts at real 170
W=[(-130,1750),(2700,3100),(3800,4450),(6100,6800),(7850,8350),(11050,12900),(13350,14050),(15150,15950),(16500,28900),(29400,29750),(30250,30600),(31050,33300),(34100,38800),(39700,41100),(42700,44500),(45300,46250),(49300,51700),(52300,54100),(54700,55800),(56750,59600),(63500,65900),(66250,66900),(67900,68700),(71800,73400),(74700,77500),(78200,78700),(79800,81900),(82900,84700),(85000,85300),(87700,88500),(92900,93400),(94100,98200)]
W=[(a,min(b,int(s[-1])-20)) for a,b in W]
G=[0]
for a,b in W:G.append(G[-1]+b-a)
def g(r): # real -> game, None if trimmed
 for (a,b),q in zip(W,G):
  if a<=r<=b:return q+r-a
real=np.concatenate([np.arange(a,b,5.) for a,b in W]);n=len(real);GS=np.arange(n)*5.
ri=lambda a:np.interp(real,s,a)
hx=np.interp(real,s,h);px=np.interp(real,s,X);py=np.interp(real,s,Y);neg=real<0
px[neg]=X[0]+real[neg]*np.sin(h[8]);py[neg]=Y[0]+real[neg]*np.cos(h[8]);hx[neg]=h[8]
k=np.clip(np.interp(real,s,K),-1/190,1/190);k[neg]=0
fl=F[np.clip((real/5).round().astype(int),0,len(F)-1)];fl[real<100]=0
# stations
stn=[]
for i,(nm,_,_) in enumerate(ST):
 r=HEAD if i==0 else si[i]*5+66;stn.append([nm,round(g(r))])
PUB={'motorway','trunk','primary','secondary','tertiary','residential','unclassified'}
cr=sorted(q for r,kd,c,nm,ang in XX if kd=='grade' and c in PUB and r<96000 for q in [g(r)] if q is not None)
plen={}
for z in stn[1:]: # the stop moves, not the street: train head short of the crossing ahead, platform starts past the one behind
 o=z[1];a=[q for q in cr if z[1]-60<q<z[1]+16]
 if a:z[1]=round(min(a)-16)
 b_=[q for q in cr if z[1]-150<q<z[1]-20];L=round(z[1]-max(b_)-9) if b_ else 140
 z.append(L);print(z,'moved',z[1]-o)
stn[0].append(140);print('length',GS[-1],'stations',stn)
# rail level: bare earth along the track, bridged across gaps
z=dem.sample(X,Y);bad=np.zeros(len(X),bool)
for i in np.flatnonzero(F>0):bad[max(0,i-9):i+10]=1
bad[:30]=0
okk=~bad;z=np.interp(s,s[okk],z[okk]);kk=np.exp(-.5*(np.arange(-40,41)/16.)**2);kk/=kk.sum();z=np.convolve(np.pad(z,40,'edge'),kk,'valid');rz=np.interp(real,s,z)
LAT=[-1800,-900,-420,-260,-180,-130,-95,-70,-50,-35,-24,-15,15,24,35,50,70,95,130,180,260,420,900,1800]
ii=np.arange(0,n,4);la=np.array(LAT,float);H=dem.sample(px[ii,None]+la*np.cos(hx[ii,None]),py[ii,None]-la*np.sin(hx[ii,None]))-rz[ii,None]
enc=lambda a:np.clip(np.round(np.sign(a)*np.sqrt(np.abs(a))*9),-127,127).astype(np.int8)
Hb=enc(H)
def polys(f,flt,cls):
 out=[]
 for r in pq.read_table(f+'.parquet',columns=['geometry','subtype','class'] if f!='cover' else ['geometry','subtype']).to_pylist():
  c=flt(r)
  if c is not None:out.append((r['geometry'],c))
 G=prj(shapely.from_wkb([a for a,_ in out]));m=shapely.get_dimensions(G)==2
 return G[m],np.array([c for _,c in out])[m]
# 0 lawn 1 woods 2 water 3 marsh 4 paved 5 crops 6 park/pitch 7 railyard 8 cemetery
cl=np.arange(-245,250,10.);ic=np.arange(0,n-1,2);cx=(px[ic+1,None]+cl*np.cos(hx[ic+1,None]));cy=(py[ic+1,None]-cl*np.sin(hx[ic+1,None]))
P=shapely.points(cx.ravel(),cy.ravel());cov=np.zeros(P.size,np.uint8)
def paint(G,c):
 t=shapely.STRtree(P);a,b=t.query(G,'contains');cov[b]=c[a]
LC={'forest':1,'crop':5,'wetland':3,'barren':0,'shrub':0,'urban':0};paint(*polys('cover',lambda r:LC.get(r['subtype']),0))
def lu(r):
 c,q=r['subtype'],r['class']
 if c in('developed','construction') and q!='works':return 4
 if q in('farmland','meadow','farmyard'):return 5
 if q in('cemetery','grave_yard'):return 8
 if c in('recreation','park','golf','cemetery') and q not in('water_hazard','lateral_water_hazard'):return 6
 if q=='railway':return 7
 if q=='residential':return 0
pg,pc=polys('landuse',lu,0);o=np.argsort(-shapely.area(pg));paint(pg[o],pc[o])
paint(*polys('land',lambda r:1 if r['class'] in('wood','forest') else 3 if r['subtype']=='wetland' else 0 if r['class']=='scrub' else None,0))
paint(*polys('infra',lambda r:4 if r['class']=='parking' else None,0));paint(*polys('water',lambda r:2 if r['class'] not in('swimming_pool','fairway','wastewater','cape') else None,0))
cov=cov.reshape(cx.shape);print('cover',collections.Counter(cov.ravel().tolist()),round(time.time()-T0))
def rle(a):
 a=a.ravel();e=np.flatnonzero(np.diff(a))+1;b=np.r_[0,e];l=np.diff(np.r_[b,len(a)]);o=[]
 for v,c in zip(a[b],l):
  while c>0:q=min(c,28);o.append(int(v)*28+q-1);c-=q
 return np.array(o,np.uint8)
CR=rle(cov.T)
# windows as lines for projecting features
WL=[]
for (a,b),q in zip(W,G):
 m=slice(int(round(q/5)),int(round((q+b-a)/5)));WL.append((q,shapely.LineString(np.c_[px[m],py[m]]),m))
def proj(x,y):
 """points -> game s, lateral (nan when not beside a kept stretch)"""
 p=shapely.points(x,y);S=np.full(len(x),np.nan);L=np.full(len(x),1e9)
 for q,l,m in WL:
  d=shapely.line_locate_point(l,p);j=np.clip((d/5).round().astype(int),0,m.stop-m.start-1)+m.start;dx=x-px[j];dy=y-py[j];la=dx*np.cos(hx[j])-dy*np.sin(hx[j]);al=dx*np.sin(hx[j])+dy*np.cos(hx[j]);okk=(np.abs(al)<9)&(np.abs(la)<np.abs(L));kj=k[j]*la;okk&=kj<.8
  S[okk]=q+d[okk];L[okk]=la[okk]
 return S,L
# buildings
b=pq.read_table('bld.parquet',columns=['geometry','height','num_floors','subtype','class']);BG=prj(shapely.from_wkb(b['geometry'].to_numpy()));cor=shapely.union_all([shapely.buffer(l,250) for _,l,_ in WL]);shapely.prepare(cor)
m=np.flatnonzero(shapely.intersects(cor,shapely.centroid(BG)));BG=BG[m];ht=b['height'].to_numpy()[m];nf=b['num_floors'].to_numpy()[m].astype(float);cc=[b['class'][int(i)].as_py() for i in m]
ar=shapely.area(BG);R=shapely.oriented_envelope(BG);ce=shapely.centroid(R);S_,L_=proj(shapely.get_x(ce),shapely.get_y(ce));B=[]
stz=[(q-155,q+16) for _,q,_ in stn];drop=0
for i in np.flatnonzero(~np.isnan(S_)):
 if ar[i]<38 or cc[i] in('roof','shed','garage','garages','greenhouse','carport'):continue
 c=np.asarray(R[i].exterior.coords);e1=c[1]-c[0];e2=c[2]-c[1];w,d=np.hypot(*e1),np.hypot(*e2);j=min(n-1,int(S_[i]/5));an=np.arctan2(e2[0],e2[1])-hx[j];q=S_[i];l=L_[i]
 fill=ar[i]/max(1,w*d)
 if fill<.75:f=(fill/.85)**.5;w*=f;d*=f
 ext=(abs(w*np.cos(an))+abs(d*np.sin(an)))/2;inst=any(a<q+15 and q-15<b_ for a,b_ in stz);lim=(13 if inst else 8)+(4.4 if l<0 else 0)
 if q<700:lim=22+(4 if l<0 else 0)
 if cc[i]=='train_station':
  if q<700:continue
  l=float(np.sign(l)*max(abs(l),ext+(9.8 if l>0 else 14.2)));B.append((q,l,w,d,float(np.clip(ht[i] if ht[i]==ht[i] and ht[i] else 5,4,8)),np.degrees(an)%180,6));print('station bldg',round(q),round(l),round(w),round(d),b['class'][int(m[i])]);continue
 if abs(l)-ext<lim: # boxes are rougher than real outlines: ease big ones clear of the rails rather than lose them
  c_=np.asarray(BG[i].exterior.coords) if BG[i].geom_type=='Polygon' else c;gap=np.min(np.abs((c_[:,0]-px[j])*np.cos(hx[j])-(c_[:,1]-py[j])*np.sin(hx[j])))
  if ar[i]<150 or gap<5 or ext>45:drop+=1;continue
  f=max(.62,min(1,(abs(l)+4-lim)/ext));w*=f;d*=f;ext*=f;l=float(np.sign(l)*max(abs(l),lim+ext))
 if any(fl[max(0,j-4):j+5]&2) and abs(l)<14:continue
 H_=ht[i] if ht[i]==ht[i] and ht[i] is not None else nf[i]*3.1 if nf[i]==nf[i] else (6.5 if ar[i]<260 else 8 if ar[i]<900 else 9);H_=float(np.clip(H_,3,110))
 ty=0 if (ar[i]<330 and H_<12.5 and cc[i] not in('commercial','retail','industrial')) else 2 if (cc[i] in('industrial','warehouse','hangar') or (ar[i]>2200 and H_<13)) else 3 if cc[i]=='parking' else 4 if cc[i] in('church','chapel') else 1
 if S_[i]>stn[10][1]-60 and S_[i]<stn[11][1]+250 and ty==1:ty=5 # Montclair State: white walls, red tile
 B.append((q,l,w,d,H_,np.degrees(an)%180,ty))
B=[x for x in B if x[6]==1 and x[4]>25 or abs(x[1])<215];B.sort();print('buildings',len(B),'dropped',drop,collections.Counter(x[6] for x in B),round(time.time()-T0))
bb=bytearray()
for q,l,w,d,H_,an,ty in B:bb+=np.array([round(q)],'<u2').tobytes()+np.array([round(l*10)],'<i2').tobytes()+bytes([min(255,round(w)),min(255,round(d)),min(255,round(H_*2)),round(an/180*255)%256,ty,0])
# roads
rt=pq.read_table('seg.parquet',filters=[('subtype','=','road')],columns=['geometry','class','road_flags']);RG=prj(shapely.from_wkb(rt['geometry'].to_numpy()));cor2=shapely.union_all([shapely.buffer(l,215) for _,l,_ in WL]);shapely.prepare(cor2)
WD={'motorway':15,'trunk':12,'primary':12,'secondary':10.5,'tertiary':9.5,'residential':8,'unclassified':7.5,'living_street':7,'service':5};rb=bytearray();nr=np_=0
for i in np.flatnonzero(shapely.intersects(cor2,RG)):
 c=rt['class'][int(i)].as_py()
 if c not in WD or (c=='service' and shapely.length(RG[i])<70):continue
 if any(v=='is_tunnel' for f in (rt['road_flags'][int(i)].as_py() or []) for v in f['values']):continue
 l=shapely.segmentize(shapely.simplify(RG[i],1),25);xy=np.asarray(l.coords);S1,L1=proj(xy[:,0],xy[:,1]);br=int(any('is_bridge' in f['values'] for f in (rt['road_flags'][int(i)].as_py() or [])))
 run=[]
 def flush():
  global nr,np_
  if len(run)>1:
   rb.extend(bytes([round(WD[c]*10),br,min(255,len(run))]))
   for q,la in run[:255]:rb.extend(np.array([round(q)],'<u2').tobytes()+np.array([round(la*10)],'<i2').tobytes())
   nr+=1;np_+=len(run)
  run.clear()
 for q,la in zip(S1,L1):
  if np.isnan(q) or abs(la)>240 or (run and np.hypot(q-run[-1][0],la-run[-1][1])>60):flush()
  if not np.isnan(q) and abs(la)<=240:run.append((q,la))
 flush()
print('roads',nr,np_,round(time.time()-T0))
# crossings
pub={'motorway','trunk','primary','secondary','tertiary','residential','unclassified'};xing=[];over=[];under=[]
for r,kd,c,nm,ang in XX:
 q=g(r)
 if q is None or c not in pub or r>96000:continue
 a=ang-180 if ang>90 else ang
 if kd=='grade':
  if not xing or q-xing[-1]>30:xing.append(round(q))
 elif kd=='over' :over.append([round(q),round(WD[c]),round(ang)])
 elif kd=='under':
  w=WD[c]/2+2
  if under and q-w<under[-1][1]+4:under[-1][1]=round(max(under[-1][1],q+w))
  else:under.append([round(q-w),round(q+w)])
def runs(bit):
 e=np.flatnonzero(np.diff(np.r_[0,(fl&bit)>0,0].astype(int)));return [[int(a)*5,int(b_)*5] for a,b_ in zip(e[::2],e[1::2])]
tun=runs(2);br=[x for x in runs(1) if x[1]-x[0]>=40]
# speed limits from curvature (4 in. superelevation + 3 in. unbalance), capped by district
def cap(r):
 return 20 if r<700 else 45 if r<2900 else 60 if r<11000 else 40 if r<13000 else 50 if r<20500 else 45 if r<27000 else 55 if r<33000 else 60 if r<50000 else 65 if r<64000 else 45 if r<65800 else 75 if r<94500 else 45
v=[]
for a in range(0,n,40):
 kk_=np.sort(np.abs(k[max(0,a-6):a+46]))[-4];D=max(kk_,1e-6)*1746;v.append(min(cap(real[min(n-1,a+10)]),(7/(.0007*D))**.5))
v=[max(20,int(x//5)*5) for x in v];lim=[]
v=[min(v[max(0,i-1):i+2]) for i in range(len(v))]
for i,x in enumerate(v):
 if not lim or lim[-1][1]!=x:
  if lim and i*200-lim[-1][0]<=400 and x>lim[-1][1]:
   if i+2<len(v) and min(v[i:i+3])<x:continue
  lim.append([i*200,x])
print('tunnels',tun,'bridges',br,'xing',len(xing),'over',len(over),'under',len(under),'limits',lim)
LM=[(1500,'Bergen Tunnels, under Jersey City Heights'),(3800,'Hackensack River, Lower Hack lift bridge'),(6120,'Meadows Maintenance Complex'),(7860,'New Jersey Turnpike'),(8170,'Under the Northeast Corridor'),(11600,'Passaic River, Newark Drawbridge'),(13500,'Interstate 280'),(15700,"Branch Brook Park"),(17730,'Garden State Parkway'),(18010,'Watsessing Park'),(19640,'The Glen'),(20190,'Bloomfield Avenue'),(23870,'Anderson Park'),(26250,'Montclair State campus'),(28050,'Great Notch Yard'),(30380,'Peckman River'),(34180,'Route 46'),(34560,'Interstate 80'),(38250,'Pompton River'),(45960,'Interstate 287'),(50560,'Grace Lord Park'),(52450,'Rockaway River'),(55350,'Twilight Lake'),(56800,'Interstate 80'),(58250,'Indian Lake'),(59000,'Lake Estling'),(65280,'Rockaway River'),(67980,'Washington Pond'),(74900,'Interstate 80'),(76450,'Landing Road, Lake Hopatcong'),(81150,'Interstate 80'),(87750,'Allamuchy Mountain State Park'),(93050,'Musconetcong River'),(94150,'Mars Wrigley plant')]
LM=[[round(g(a)),t] for a,t in LM if g(a) is not None]
FE=json.load(open('feat.json'))
# wire supports end at Great Notch
E=lambda a:base64.b64encode(bytes(a)).decode()
J=dict(end=stn[-1][1],n=n,st=stn,lat=LAT,tun=tun,br=br,xing=xing,over=over,under=under,lim=lim,lm=LM,f=FE,wireEnd=round(g(28500)),cuts=[int(q) for q in G[1:-1]],
 k=E(np.clip(np.round(k*20000),-127,127).astype(np.int8).tobytes()),h=E(Hb.tobytes()),c=E(CR.tobytes()),b=E(bb),r=E(rb))
print({a:len(v) for a,v in J.items() if isinstance(v,str)},round(time.time()-T0),'s')
open('/home/user/sneaker-finder/train-game/montclair-data.js','w').write('/* Montclair-Boonton Line surroundings at true scale.\n   Map data (c) OpenStreetMap contributors (ODbL) and Overture Maps Foundation, release 2026-12-16; elevation from public Terrain Tiles (USGS).\n   Distances are metres along the track; packed arrays are base64. See README.md. */\nwindow.MONTCLAIR='+json.dumps(J,separators=(',',':'))+';\n')
pickle.dump(dict(H=H,cov=cov,B=B),open('dbg.pkl','wb'))
