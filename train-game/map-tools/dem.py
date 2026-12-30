import numpy as np,pickle,os,math,io,concurrent.futures as cf,urllib.request as u
from PIL import Image
from path import LAT0,KX,KY
Z=15;os.makedirs('dem',exist_ok=True)
def px(x,y):
 lon=x/KX-74.4;lat=np.radians(y/KY+LAT0);n=2**Z*256;return (lon+180)/360*n,(1-np.arcsinh(np.tan(lat))/math.pi)/2*n
def get(k):
 f=f'dem/{k[0]}_{k[1]}.png'
 if not os.path.exists(f):
  for _ in range(4):
   try:b=u.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{k[0]}/{k[1]}.png',timeout=15).read();open(f,'wb').write(b);break
   except Exception as e:er=e
  else:raise er
 a=np.asarray(Image.open(f).convert('RGB')).astype(float);return a[...,0]*256+a[...,1]+a[...,2]/256-32768
C={}
def sample(x,y):
 a,b=px(np.asarray(x,float),np.asarray(y,float));a-=.5;b-=.5;sh=a.shape;a=a.ravel();b=b.ravel();out=np.zeros(len(a));i=np.floor(a).astype(int);j=np.floor(b).astype(int)
 need=set(zip((np.r_[i,i+1]//256).tolist(),(np.r_[j,j+1]//256).tolist()))|set(zip((i//256).tolist(),((j+1)//256).tolist()))|set(zip(((i+1)//256).tolist(),(j//256).tolist()))
 miss=[k for k in need if k not in C]
 with cf.ThreadPoolExecutor(24) as ex:
  for k,v in zip(miss,ex.map(get,miss)):C[k]=v
 for di in(0,1):
  for dj in(0,1):
   I=i+di;J=j+dj;w=(1-abs(a-I))*(1-abs(b-J));tx=I//256;ty=J//256;v=np.zeros(len(a))
   for k in set(zip(tx.tolist(),ty.tolist())):
    m=(tx==k[0])&(ty==k[1]);v[m]=C[k][J[m]%256,I[m]%256]
   out+=w*v
 return out.reshape(sh)
if __name__=='__main__':
 import time;t=time.time();s,X,Y,h,K,F,si=pickle.load(open('path.pkl','rb'))
 lat=np.array([-1800,-900,0,900,1800.]);i=np.arange(0,len(X),40);sample(X[i,None]+lat*np.cos(h[i,None]),Y[i,None]-lat*np.sin(h[i,None]));print(len(C),'tiles',round(time.time()-t),'s')
 z=sample(X,Y);print([ (n,round(float(z[k]),1)) for n,k in zip(range(26),si)])
