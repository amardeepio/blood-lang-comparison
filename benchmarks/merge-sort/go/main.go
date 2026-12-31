package main
import ("fmt";"os";"strconv";"sync";"time")
const fnvO uint64 = 14695981039346656037; const fnvP uint64 = 1099511628211
func fnv(h,v uint64) uint64 { return (h ^ v) * fnvP }
func mix64(z uint64) uint64 { z=(z^(z>>30))*0xbf58476d1ce4e5b9; z=(z^(z>>27))*0x94d049bb133111eb; return z^(z>>31) }
func merge(a,b []uint64) []uint64 { out:=make([]uint64,0,len(a)+len(b)); i,j:=0,0
  for i<len(a)&&j<len(b) { if a[i]<=b[j] {out=append(out,a[i]); i++} else {out=append(out,b[j]); j++} }; out=append(out,a[i:]...); out=append(out,b[j:]...); return out }
func ms(a []uint64) []uint64 { if len(a)<=1 {return a}; m:=len(a)/2; return merge(ms(a[:m]),ms(a[m:])) }
func main(){
  threads,_:=strconv.Atoi(os.Args[1]); n,_:=strconv.Atoi(os.Args[2]); warmup,_:=strconv.Atoi(os.Args[3]); samples,_:=strconv.Atoi(os.Args[4])
  keys:=make([]uint64,n); for i:=0;i<n;i++ { keys[i]=mix64(0x123456789abcdef0+uint64(i)*0x9e3779b97f4a7c15) }
  workers:=threads; if workers>n {workers=n}
  run:=func() []uint64 { if workers<=1 { return ms(append([]uint64(nil),keys...)) }
    runs:=make([][]uint64,workers); var wg sync.WaitGroup
    for w:=0;w<workers;w++ { s:=(w*n)/workers; e:=((w+1)*n)/workers; wg.Add(1); go func(w,s,e int){ defer wg.Done(); runs[w]=ms(keys[s:e]) }(w,s,e) }
    wg.Wait(); for len(runs)>1 { nxt:=[][]uint64{}; for i:=0;i<len(runs);i+=2 { if i+1==len(runs) {nxt=append(nxt,runs[i])} else {nxt=append(nxt,merge(runs[i],runs[i+1]))} }; runs=nxt }; return runs[0] }
  for i:=0;i<warmup;i++ { run() }
  times:=make([]int64,samples); var sorted []uint64
  for i:=0;i<samples;i++ { t0:=time.Now(); sorted=run(); times[i]=time.Since(t0).Nanoseconds() }
  h:=uint64(fnvO); for _,v:=range sorted { h=fnv(h,v) }
  fmt.Printf("{\"checksum\":\"0x%016x\",\"samples_ns\":[",h); for i,v:=range times { if i>0 {fmt.Print(",")}; fmt.Print(v) }; fmt.Printf("],\"threads\":%d,\"size\":%d}\n",threads,n)
}
