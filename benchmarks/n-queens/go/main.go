package main
import ("fmt";"os";"strconv";"sync";"sync/atomic";"time")
func countFrom(row, n int, cols, d1, d2, mask uint64) uint64 { if row==n { return 1 }; avail:=mask & ^(cols|d1|d2); total:=uint64(0)
  for avail!=0 { bit:=avail & -avail; avail-=bit; total+=countFrom(row+1,n,cols|bit,((d1|bit)<<1)&mask,(d2|bit)>>1,mask) }; return total }
func solve(code uint64, n int, mask uint64) uint64 { cols:=code&0x1fffff; d1:=(code>>21)&0x1fffff; d2:=(code>>42)&0x1fffff; return countFrom(2,n,cols,d1,d2,mask) }
func main(){
  threads,_:=strconv.Atoi(os.Args[1]); n,_:=strconv.Atoi(os.Args[2]); warmup,_:=strconv.Atoi(os.Args[3]); samples,_:=strconv.Atoi(os.Args[4])
  mask:=uint64((1<<n)-1); tasks:=[]uint64{}
  for c1:=0;c1<n;c1++ { b1:=uint64(1)<<c1; x1:=(b1<<1)&mask; y1:=b1>>1; avail:=mask & ^(b1|x1|y1)
    for avail!=0 { b2:=avail & -avail; avail-=b2; cols:=b1|b2; d1:=((x1|b2)<<1)&mask; d2:=(y1|b2)>>1; tasks=append(tasks,cols|(d1<<21)|(d2<<42)) } }
  workers:=threads; if workers>len(tasks) {workers=len(tasks)}
  run:=func() uint64 { if workers<=1 { t:=uint64(0); for _,code:=range tasks {t+=solve(code,n,mask)}; return t }
    var next atomic.Uint64; parts:=make([]uint64,workers); var wg sync.WaitGroup
    for w:=0;w<workers;w++ { wg.Add(1); go func(w int){ defer wg.Done(); t:=uint64(0); for { i:=next.Add(1)-1; if int(i)>=len(tasks) {break}; t+=solve(tasks[i],n,mask) }; parts[w]=t }(w) }
    wg.Wait(); t:=uint64(0); for _,v:=range parts {t+=v}; return t }
  for i:=0;i<warmup;i++ { run() }
  times:=make([]int64,samples); var c uint64
  for i:=0;i<samples;i++ { t0:=time.Now(); c=run(); times[i]=time.Since(t0).Nanoseconds() }
  fmt.Printf("{\"checksum\":\"0x%016x\",\"samples_ns\":[",c); for i,v:=range times { if i>0 {fmt.Print(",")}; fmt.Print(v) }; fmt.Printf("],\"threads\":%d,\"size\":%d}\n",threads,n)
}
