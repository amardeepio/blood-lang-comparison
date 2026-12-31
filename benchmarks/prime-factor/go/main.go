package main
import ("fmt";"os";"strconv";"sync";"time")
const fnvO uint64 = 14695981039346656037; const fnvP uint64 = 1099511628211
func fnv(h,v uint64) uint64 { return (h ^ v) * fnvP }
func mix64(z uint64) uint64 { z+=0x9e3779b97f4a7c15; z=(z^(z>>30))*0xbf58476d1ce4e5b9; z=(z^(z>>27))*0x94d049bb133111eb; return z^(z>>31) }
func numAt(i uint64) uint64 { return (100000000000 + (mix64(i^0x243f6a8885a308d3)%899999999999)) | 1 }
func fhash(n uint64) uint64 { h:=uint64(fnvO)
  for n&1==0 { h=fnv(h,2); n>>=1 }; for n%3==0 { h=fnv(h,3); n/=3 }
  d,step:=uint64(5),uint64(2)
  for d*d<=n { for n%d==0 { h=fnv(h,d); n/=d }; d+=step; step=6-step }
  if n>1 { h=fnv(h,n) }; return h }
func main(){
  threads,_:=strconv.Atoi(os.Args[1]); size,_:=strconv.Atoi(os.Args[2]); warmup,_:=strconv.Atoi(os.Args[3]); samples,_:=strconv.Atoi(os.Args[4])
  workers:=threads; if workers>size {workers=size}
  run:=func() uint64 { part:=func(s,e int) uint64 { t:=uint64(0); for i:=s;i<e;i++ { t+=fhash(numAt(uint64(i))) }; return t }
    if workers<=1 { return part(0,size) }
    var wg sync.WaitGroup; res:=make([]uint64,workers)
    for w:=0;w<workers;w++ { s:=(w*size)/workers; e:=((w+1)*size)/workers; wg.Add(1); go func(w,s,e int){ defer wg.Done(); res[w]=part(s,e) }(w,s,e) }
    wg.Wait(); t:=uint64(0); for _,v:=range res {t+=v}; return t }
  for i:=0;i<warmup;i++ { run() }
  times:=make([]int64,samples); var c uint64
  for i:=0;i<samples;i++ { t0:=time.Now(); c=run(); times[i]=time.Since(t0).Nanoseconds() }
  fmt.Printf("{\"checksum\":\"0x%016x\",\"samples_ns\":[",c); for i,v:=range times { if i>0 {fmt.Print(",")}; fmt.Print(v) }; fmt.Printf("],\"threads\":%d,\"size\":%d}\n",threads,size)
}
