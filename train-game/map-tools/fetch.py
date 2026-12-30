# usage: fetch.py theme type out xmin ymin xmax ymax cols...
import sys,time,pyarrow as pa,pyarrow.dataset as ds,pyarrow.compute as pc,pyarrow.parquet as pq,pyarrow.fs as fs
fs.initialize_s3 if 0 else None
th,ty,out,x0,y0,x1,y1,*cols=sys.argv[1:];x0,y0,x1,y1=map(float,(x0,y0,x1,y1))
t=time.time()
s3=fs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options='http://127.0.0.1:40385',tls_ca_file_path='/root/.ccr/ca-bundle.crt')
d=ds.dataset(f'overturemaps-us-west-2/release/2026-12-16.0/theme={th}/type={ty}/',filesystem=s3,format='parquet')
f=(ds.field('bbox','xmin')<x1)&(ds.field('bbox','xmax')>x0)&(ds.field('bbox','ymin')<y1)&(ds.field('bbox','ymax')>y0)
if cols==['?']: print(d.schema.names);print(d.schema);sys.exit()
tb=d.to_table(filter=f,columns=cols);pq.write_table(tb,out+'.parquet');print(out,tb.num_rows,round(time.time()-t),'s')
