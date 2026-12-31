package main
import ("fmt";"os";"strconv";"sync";"time")
const fnvO uint64 = 14695981039346656037; const fnvP uint64 = 1099511628211
func fnv(h,v uint64) uint64 { return (h ^ v) * fnvP }
type Node struct { value uint64; left,right *Node }
func build(depth int, seed uint64) *Node { n:=&Node{}; if depth==0 { n.value=seed; return n }; l:=build(depth-1,seed); r:=build(depth-1,seed); n.left=l; n.right=r; n.value=l.value+r.value+1; return n }
func count(n *Node) uint64 { c:=uint64(1); if n.left!=nil {c+=count(n.left)}; if n.right!=nil {c+=count(n.right)}; return c }
func treeHash(i uint64) uint64 { root:=build(16,i+1); h:=fnv(uint64(fnvO),root.value); h=fnv(h,131071); c:=count(root); _=c; return h }
func main(){
  threads,_:=strconv.Atoi(os.Args[1]); size,_:=strconv.Atoi(os.Args[2]); warmup,_:=strconv.Atoi(os.Args[3]); samples,_:=strconv.Atoi(os.Args[4])
  workers:=threads; if workers>size {workers=size}
  run:=func() uint64 { part:=func(s,e int) uint64 { t:=uint64(0); for i:=s;i<e;i++ { t+=treeHash(uint64(i)) }; return t }
    if workers<=1 { return part(0,size) }
    var wg sync.WaitGroup; res:=make([]uint64,workers)
    for w:=0;w<workers;w++ { s:=(w*size)/workers; e:=((w+1)*size)/workers; wg.Add(1); go func(w,s,e int){ defer wg.Done(); res[w]=part(s,e) }(w,s,e) }
    wg.Wait(); t:=uint64(0); for _,v:=range res {t+=v}; return t }
  for i:=0;i<warmup;i++ { run() }
  times:=make([]int64,samples); var c uint64
  for i:=0;i<samples;i++ { t0:=time.Now(); c=run(); times[i]=time.Since(t0).Nanoseconds() }
  fmt.Printf("{\"checksum\":\"0x%016x\",\"samples_ns\":[",c); for i,v:=range times { if i>0 {fmt.Print(",")}; fmt.Print(v) }; fmt.Printf("],\"threads\":%d,\"size\":%d}\n",threads,size)
}
