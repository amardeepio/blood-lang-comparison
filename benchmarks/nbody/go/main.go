package main
import ("fmt";"math";"os";"strconv";"sync";"time")
const fnvO uint64 = 14695981039346656037; const fnvP uint64 = 1099511628211
func fnv(h,v uint64) uint64 { return (h ^ v) * fnvP }
//go:noinline
func fmul(a,b float64) float64 { return a*b }
//go:noinline
func fadd(a,b float64) float64 { return a+b }
//go:noinline
func fsub(a,b float64) float64 { return a-b }
//go:noinline
func fdiv(a,b float64) float64 { return a/b }
type Sys struct { x,y,z,vx,vy,vz [5]float64 }
const dt=0.01; var pi=3.141592653589793; var sm=4.0*pi*pi; var days float64=365.24
var initSys Sys
func makeInit() Sys { var s Sys
  s.x=[5]float64{0,4.84143144246472090e+00,8.34336671824457987e+00,1.28943695621391310e+01,1.53796971148509165e+01}
  s.y=[5]float64{0,-1.16032004402742839e+00,4.12479856412430479e+00,-1.51111514016986312e+01,-2.59193146099879641e+01}
  s.z=[5]float64{0,-1.03622044471123109e-01,-4.03523417114321381e-01,-2.23307578892655734e-01,1.79258772950371181e-01}
  s.vx=[5]float64{0,1.66007664274403694e-03*days,-2.76742510726862411e-03*days,2.96460137564761618e-03*days,2.68067772490389322e-03*days}
  s.vy=[5]float64{0,7.69901118419740425e-03*days,4.99852801234917238e-03*days,2.37847173959480950e-03*days,1.62824170038242295e-03*days}
  s.vz=[5]float64{0,-6.90460016972063023e-05*days,2.30417297573763929e-05*days,-2.96589568540237556e-05*days,-9.51592254519715870e-05*days}
  mass:=[5]float64{sm,9.54791938424326609e-04*sm,2.85885980666130812e-04*sm,4.36624404335156298e-05*sm,5.15138902046611451e-05*sm}
  var px,py,pz float64; for i:=0;i<5;i++ { px=fadd(px,fmul(s.vx[i],mass[i])); py=fadd(py,fmul(s.vy[i],mass[i])); pz=fadd(pz,fmul(s.vz[i],mass[i])) }
  s.vx[0]=-px/sm; s.vy[0]=-py/sm; s.vz[0]=-pz/sm; return s }
type FullSys struct { Sys; Mass [5]float64 }
func sysHash(steps int) uint64 {
  x,y,z,vx,vy,vz,m := initSys.x,initSys.y,initSys.z,initSys.vx,initSys.vy,initSys.vz,initMass
  for st:=0;st<steps;st++ { for i:=0;i<5;i++ { xi,yi,zi,mi:=x[i],y[i],z[i],m[i]
      for j:=i+1;j<5;j++ { dx:=xi-x[j]; dy:=yi-y[j]; dz:=zi-z[j]; ds:=fadd(fadd(fmul(dx,dx),fmul(dy,dy)),fmul(dz,dz)); mag:=fdiv(dt,fmul(ds,math.Sqrt(ds))); mjm:=fmul(m[j],mag); mim:=fmul(mi,mag)
        vx[i]=fsub(vx[i],fmul(dx,mjm)); vy[i]=fsub(vy[i],fmul(dy,mjm)); vz[i]=fsub(vz[i],fmul(dz,mjm)); vx[j]=fadd(vx[j],fmul(dx,mim)); vy[j]=fadd(vy[j],fmul(dy,mim)); vz[j]=fadd(vz[j],fmul(dz,mim)) } }
    for i:=0;i<5;i++ { x[i]=fadd(x[i],fmul(dt,vx[i])); y[i]=fadd(y[i],fmul(dt,vy[i])); z[i]=fadd(z[i],fmul(dt,vz[i])) } }
  h:=uint64(fnvO); hash:=func(v float64) { h=fnv(h,math.Float64bits(v)) }
  for i:=0;i<5;i++ { hash(x[i]) }; for i:=0;i<5;i++ { hash(y[i]) }; for i:=0;i<5;i++ { hash(z[i]) }
  for i:=0;i<5;i++ { hash(vx[i]) }; for i:=0;i<5;i++ { hash(vy[i]) }; for i:=0;i<5;i++ { hash(vz[i]) }; return h }
var initMass [5]float64
func main(){
  threads,_:=strconv.Atoi(os.Args[1]); size,_:=strconv.Atoi(os.Args[2]); warmup,_:=strconv.Atoi(os.Args[3]); samples,_:=strconv.Atoi(os.Args[4]); variant:=0; if len(os.Args)>5 { variant,_=strconv.Atoi(os.Args[5]) }
  initSys=makeInit(); initMass=[5]float64{sm,9.54791938424326609e-04*sm,2.85885980666130812e-04*sm,4.36624404335156298e-05*sm,5.15138902046611451e-05*sm}
  steps:=1000000; if variant==1 { steps=50000 }
  workers:=threads; if workers>size {workers=size}
  run:=func() uint64 { part:=func(s,e int) uint64 { t:=uint64(0); for i:=s;i<e;i++ { t+=sysHash(steps) }; return t }
    if workers<=1 { return part(0,size) }
    var wg sync.WaitGroup; res:=make([]uint64,workers)
    for w:=0;w<workers;w++ { s:=(w*size)/workers; e:=((w+1)*size)/workers; wg.Add(1); go func(w,s,e int){ defer wg.Done(); res[w]=part(s,e) }(w,s,e) }
    wg.Wait(); t:=uint64(0); for _,v:=range res {t+=v}; return t }
  for i:=0;i<warmup;i++ { run() }
  times:=make([]int64,samples); var c uint64
  for i:=0;i<samples;i++ { t0:=time.Now(); c=run(); times[i]=time.Since(t0).Nanoseconds() }
  fmt.Printf("{\"checksum\":\"0x%016x\",\"samples_ns\":[",c); for i,v:=range times { if i>0 {fmt.Print(",")}; fmt.Print(v) }; fmt.Printf("],\"threads\":%d,\"size\":%d}\n",threads,size)
}
