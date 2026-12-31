package main
import ("fmt";"os";"strconv";"sync";"time")
const fnvO uint64 = 14695981039346656037; const fnvP uint64 = 1099511628211
func fnv(h,v uint64) uint64 { return (h ^ v) * fnvP }
func matRows(a,b []uint64, n, row0, rows int) uint64 {
  total := uint64(0)
  for local:=0; local<rows; local+=16 {
    iEnd := local+16; if iEnd>rows { iEnd=rows }
    for i:=local; i<iEnd; i++ {
      c := make([]uint64,n); abase := (row0+i)*n
      for kk:=0; kk<n; kk+=64 { kEnd:=kk+64; if kEnd>n {kEnd=n}
        for jj:=0; jj<n; jj+=64 { jEnd:=jj+64; if jEnd>n {jEnd=n}
          for k:=kk; k<kEnd; k++ { av:=a[abase+k]; bb:=k*n
            for j:=jj; j<jEnd; j++ { c[j]+=av*b[bb+j] } } } }
      h:=uint64(fnvO); for _,v:=range c { h=fnv(h,v) }; total+=h
    } }
  return total
}
func main(){
  threads,_:=strconv.Atoi(os.Args[1]); n,_:=strconv.Atoi(os.Args[2]); warmup,_:=strconv.Atoi(os.Args[3]); samples,_:=strconv.Atoi(os.Args[4])
  a:=make([]uint64,n*n); b:=make([]uint64,n*n)
  for i:=0;i<n;i++ { for j:=0;j<n;j++ { a[i*n+j]=uint64(((i*7+j*13+3)%11)+1); b[i*n+j]=uint64(((i*5+j*3+1)%7)+1) } }
  workers:=threads; if workers>n {workers=n}
  run:=func() uint64 {
    if workers<=1 { return matRows(a,b,n,0,n) }
    var wg sync.WaitGroup; parts:=make([]uint64,workers)
    for w:=0;w<workers;w++ { s:=(w*n)/workers; e:=((w+1)*n)/workers; wg.Add(1); go func(w,s,e int){ defer wg.Done(); parts[w]=matRows(a,b,n,s,e-s) }(w,s,e) }
    wg.Wait(); t:=uint64(0); for _,v:=range parts { t+=v }; return t
  }
  for i:=0;i<warmup;i++ { run() }
  times:=make([]int64,samples); var c uint64
  for i:=0;i<samples;i++ { t0:=time.Now(); c=run(); times[i]=time.Since(t0).Nanoseconds() }
  fmt.Printf("{\"checksum\":\"0x%016x\",\"samples_ns\":[",c); for i,v:=range times { if i>0 {fmt.Print(",")}; fmt.Print(v) }; fmt.Printf("],\"threads\":%d,\"size\":%d}\n",threads,n)
}
