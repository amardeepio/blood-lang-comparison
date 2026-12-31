package main
import ("fmt";"os";"strconv";"sync";"time")
func mix64(z uint64) uint64 { z+=0x9e3779b97f4a7c15; z=(z^(z>>30))*0xbf58476d1ce4e5b9; z=(z^(z>>27))*0x94d049bb133111eb; return z^(z>>31) }
func parse(buf []byte, start, end int) uint64 { total:=uint64(0); for i:=start;i<end;i++ { base:=i*11; v:=uint64(0); for j:=0;j<10;j++ { v=v*10+uint64(buf[base+j]-48) }; total+=v }; return total }
func main(){
  threads,_:=strconv.Atoi(os.Args[1]); size,_:=strconv.Atoi(os.Args[2]); warmup,_:=strconv.Atoi(os.Args[3]); samples,_:=strconv.Atoi(os.Args[4])
  buf:=make([]byte,size*11)
  for i:=0;i<size;i++ { x:=mix64(uint64(i)^0x13198a2e03707344)%10000000000; base:=i*11; for j:=9;j>=0;j-- { buf[base+j]=byte(48+x%10); x/=10 }; buf[base+10]=10 }
  workers:=threads; if workers>size {workers=size}
  run:=func() uint64 { if workers<=1 { return parse(buf,0,size) }
    var wg sync.WaitGroup; res:=make([]uint64,workers)
    for w:=0;w<workers;w++ { s:=(w*size)/workers; e:=((w+1)*size)/workers; wg.Add(1); go func(w,s,e int){ defer wg.Done(); res[w]=parse(buf,s,e) }(w,s,e) }
    wg.Wait(); t:=uint64(0); for _,v:=range res {t+=v}; return t }
  for i:=0;i<warmup;i++ { run() }
  times:=make([]int64,samples); var c uint64
  for i:=0;i<samples;i++ { t0:=time.Now(); c=run(); times[i]=time.Since(t0).Nanoseconds() }
  fmt.Printf("{\"checksum\":\"0x%016x\",\"samples_ns\":[",c); for i,v:=range times { if i>0 {fmt.Print(",")}; fmt.Print(v) }; fmt.Printf("],\"threads\":%d,\"size\":%d}\n",threads,size)
}
