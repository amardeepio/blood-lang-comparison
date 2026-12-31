package main
import ("fmt";"math";"os";"strconv";"sync";"time")
const fnvO uint64 = 14695981039346656037; const fnvP uint64 = 1099511628211
func fnv(h,v uint64) uint64 { return (h ^ v) * fnvP }
func initArr(a,b,c []float64) { for i:=range a { a[i]=float64(i%1000)*0.125; b[i]=float64((i*7)%1000)*0.25; c[i]=float64((i*13)%1000)*0.5 } }
func pass(dst,s1,s2 []float64, threads int) { n:=len(dst)
  if threads<=1 { for i:=0;i<n;i++ { dst[i]=s1[i]+1.25*s2[i] }; return }
  workers:=threads; if workers>n {workers=n}; var wg sync.WaitGroup
  for w:=0;w<workers;w++ { s:=(w*n)/workers; e:=((w+1)*n)/workers; wg.Add(1); go func(s,e int){ defer wg.Done(); for i:=s;i<e;i++ { dst[i]=s1[i]+1.25*s2[i] } }(s,e) }; wg.Wait() }
func main(){
  threads,_:=strconv.Atoi(os.Args[1]); n,_:=strconv.Atoi(os.Args[2]); warmup,_:=strconv.Atoi(os.Args[3]); samples,_:=strconv.Atoi(os.Args[4]); variant:=0; if len(os.Args)>5 { variant,_=strconv.Atoi(os.Args[5]) }
  a,b,c:=make([]float64,n),make([]float64,n),make([]float64,n)
  cycles:=16; if variant==1 { cycles=4 }
  run:=func(){ for cy:=0;cy<cycles;cy++ { pass(a,b,c,threads); pass(b,c,a,threads); pass(c,a,b,threads) } }
  for i:=0;i<warmup;i++ { initArr(a,b,c); run() }
  times:=make([]int64,samples)
  for i:=0;i<samples;i++ { initArr(a,b,c); t0:=time.Now(); run(); times[i]=time.Since(t0).Nanoseconds() }
  h:=uint64(fnvO); for array:=0; array<3; array++ { arr:=a; if array==1 {arr=b}; if array==2 {arr=c}; for _,v:=range arr { h=fnv(h,math.Float64bits(v)) } }
  fmt.Printf("{\"checksum\":\"0x%016x\",\"samples_ns\":[",h); for i,v:=range times { if i>0 {fmt.Print(",")}; fmt.Print(v) }; fmt.Printf("],\"threads\":%d,\"size\":%d}\n",threads,n)
}
