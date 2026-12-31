package main
import ("fmt";"os";"strconv";"sync";"time")
const fnvO uint64 = 14695981039346656037; const fnvP uint64 = 1099511628211
func fnv(h,v uint64) uint64 { return (h ^ v) * fnvP }
//go:noinline
func fmul(a,b float64) float64 { return a*b }
//go:noinline
func fadd(a,b float64) float64 { return a+b }
//go:noinline
func fsub(a,b float64) float64 { return a-b }
func rows(n, row0, cnt int) uint64 {
  scale:=3.0/float64(n-1); if n==1 {scale=3.0}; total:=uint64(0)
  for local:=0;local<cnt;local++ { y:=row0+local; ci:=fsub(fmul(float64(y),scale),1.5); h:=uint64(fnvO)
    for x:=0;x<n;x++ { cr:=fsub(fmul(float64(x),scale),2.0); zr,zi:=0.0,0.0; it:=0
      for it<2000 { zr2:=fmul(zr,zr); zi2:=fmul(zi,zi); if fadd(zr2,zi2)>4.0 {break}; nzr:=fadd(fsub(zr2,zi2),cr); zi=fadd(fmul(fmul(2.0,zr),zi),ci); zr=nzr; it++ }
      h=fnv(h,uint64(it)) }
    total+=h }
  return total
}
func main(){
  threads,_:=strconv.Atoi(os.Args[1]); n,_:=strconv.Atoi(os.Args[2]); warmup,_:=strconv.Atoi(os.Args[3]); samples,_:=strconv.Atoi(os.Args[4])
  workers:=threads; if workers>n {workers=n}
  run:=func() uint64 { if workers<=1 { return rows(n,0,n) }
    var wg sync.WaitGroup; parts:=make([]uint64,workers)
    for w:=0;w<workers;w++ { s:=(w*n)/workers; e:=((w+1)*n)/workers; wg.Add(1); go func(w,s,e int){ defer wg.Done(); parts[w]=rows(n,s,e-s) }(w,s,e) }
    wg.Wait(); t:=uint64(0); for _,v:=range parts {t+=v}; return t }
  for i:=0;i<warmup;i++ { run() }
  times:=make([]int64,samples); var c uint64
  for i:=0;i<samples;i++ { t0:=time.Now(); c=run(); times[i]=time.Since(t0).Nanoseconds() }
  fmt.Printf("{\"checksum\":\"0x%016x\",\"samples_ns\":[",c); for i,v:=range times { if i>0 {fmt.Print(",")}; fmt.Print(v) }; fmt.Printf("],\"threads\":%d,\"size\":%d}\n",threads,n)
}
