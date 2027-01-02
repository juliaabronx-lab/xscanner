precision highp float;uniform vec2 R;uniform int M;uniform vec3 T;uniform vec2 J;
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fb(vec3 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*n3(p);p=p*2.03+7.1;a*=.5;}return s;}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float smax(float a,float b,float k){return -smin(-a,-b,k);}
float ell(vec3 p,vec3 r){float k=length(p/r),q=length(p/(r*r));return k*(k-1.)/q;}
float box(vec3 p,vec3 b,float r){vec3 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
mat2 ro(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float cap(vec3 p,vec3 a,vec3 b,float r1,float r2){vec3 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.);return length(pa-ba*h)-mix(r1,r2,h);}
float glow;
float skull(vec3 p){vec3 q=p;q.x=abs(q.x);
 float d=ell(q-vec3(0,.38,-.12),vec3(.80,.78,.95));
 d=smin(d,ell(q-vec3(0,.30,.42),vec3(.60,.44,.42)),.2);                       // brow
 d=smin(d,box(q-vec3(0,-.34,.40),vec3(.36,.36,.34),.16),.22);                  // upper jaw
 d=smin(d,cap(q,vec3(.30,-.16,.66),vec3(.72,-.06,.12),.11,.08),.10);            // cheekbone
 d=smax(d,-ell(q-vec3(.31,.10,.80),vec3(.235,.215,.42)),.07);                  // eyes
 d=smax(d,-ell(q-vec3(.58,-.02,-.05),vec3(.17,.34,.42)),.12);                  // temples
 d=smax(d,-ell(q-vec3(.52,-.44,.42),vec3(.20,.20,.45)),.12);
 vec3 n=q-vec3(.055,-.185,.80);n.xy*=ro(-.28);d=smax(d,-ell(n,vec3(.075,.165,.25)),.035);   // nose
 float br=cap(q,vec3(.08,.27,.83),vec3(.52,.36,.60),.07,.05);d=smin(d,br,.09);
 // teeth
 float a=atan(q.x,q.z-.22);float id=floor(a/.155);float fa=(id+.5)*.155;vec2 c=vec2(sin(fa),cos(fa))*.50+vec2(0,.22);
 float w=.042;float t1=box(vec3(q.x-c.x,q.y+.665,q.z-c.y),vec3(w,.115,.05),.035),t2=box(vec3(q.x-c.x,q.y+.905,q.z-c.y+.02),vec3(w*.95,.10,.05),.035);
 if(a<1.05){d=min(d,min(t1,t2));}
 // lower jaw
 float jr=length(vec2(length(q.xz-vec2(0,.20))-.45,max(abs(q.y+1.08)-.07,0.)))-.085;jr=smax(jr,-(q.z-.05),.08);
 jr=smin(jr,ell(q-vec3(0,-1.14,.60),vec3(.24,.13,.14)),.10);
 jr=smin(jr,cap(q,vec3(.46,-1.05,.16),vec3(.62,-.26,.02),.15,.13),.14);
 return min(d,jr);}
float helm(vec3 p){vec3 q=p;q.x=abs(q.x);
 float t=smoothstep(.3,-1.2,p.y);vec3 e=q;e.x/=mix(1.,.80,t);
 float o=ell(e-vec3(0,.12,-.05),vec3(.80,1.02,.98));
 float cy=max(length(e.xz-vec2(0,-.05))-.80+.0*p.y,abs(p.y+.55)-.72);o=smin(o,cy,.12);
 // pointed visor
 vec3 v=q-vec3(0,-.22,.52);v.xz*=ro(.72);float vz=box(v,vec3(.62,.62,.34),.06);vz=smax(vz,-(q.y+1.02+q.x*-.1),.03);vz=smax(vz,(p.y-.34),.03);
 float d=smin(o,vz,.05);
 float slit=box(q-vec3(.36,.13+.10*q.x,.9),vec3(.33,.040,.75),.015);d=smax(d,-slit,.02);
 for(int i=0;i<4;i++){float f=float(i);vec3 b=q-vec3(.27-.018*f,-.30-.125*f,.9);d=smax(d,-box(b,vec3(.15-.018*f,.018,.6),.012),.014);}
 d=smin(d,box(q-vec3(0,-.02,.80),vec3(.032,.93,.17),.03),.05);                      // ridge
 float crest=box(q-vec3(0,.98,-.1),vec3(.05,.20,.72),.04);d=smin(d,crest,.05);
 d=min(d,length(vec2(length(e.xz-vec2(0,-.05))-.80,p.y+1.22))-.075);
 for(int i=0;i<5;i++){float a=.55+float(i)*.36;d=min(d,length(e-vec3(sin(a)*.80,.44,cos(a)*.85-.05))-.04);}
 // horns
 vec3 a0=vec3(.66,.42,0),a1=vec3(1.18,.62,.10),a2=vec3(1.42,1.15,.22),a3=vec3(1.30,1.78,.40);
 float hn=cap(q,a0,a1,.23,.175);hn=smin(hn,cap(q,a1,a2,.175,.105),.05);hn=smin(hn,cap(q,a2,a3,.105,.008),.04);hn+=.010*sin(length(q-a0)*34.);
 return min(d,hn);}
float spikes(vec3 p){p.xy*=ro(.35);p.xz*=ro(.5);float d=length(p)-.36;
 for(int i=0;i<13;i++){float f=float(i);float y=1.-2.*(f+.5)/13.,r=sqrt(1.-y*y),a=f*2.39996;vec3 v=vec3(cos(a)*r,y,sin(a)*r);float L=1.25+.75*h1(vec2(f,3.));float t=clamp(dot(p,v)/L,0.,1.);vec3 bend=vec3(sin(t*3.+f),cos(t*2.6+f),0.)*.10*t;d=smin(d,length(p-v*L*t-bend)-.21*pow(1.-t,1.5),.16);}
 return d;}
float map(vec3 p){if(M==0){p.xz*=ro(.46);p.yz*=ro(.10);return skull(p)-.0;}
 if(M==1){p.xz*=ro(.50);p.yz*=ro(-.06);return helm(p);}
 return spikes(p);}
vec3 nor(vec3 p){vec2 e=vec2(.0012,0);return normalize(vec3(map(p+e.xyy)-map(p-e.xyy),map(p+e.yxy)-map(p-e.yxy),map(p+e.yyx)-map(p-e.yyx)));}
vec3 A(){return M==0?vec3(.35,.55,1.):M==1?T:vec3(.75,.85,1.);}
// studio: dark room, strip lights
vec3 env(vec3 d){vec3 c=vec3(.012,.014,.02);float s1=smoothstep(.10,.0,abs(d.x-.62+.2*d.y))*smoothstep(-.7,.2,d.y);float s2=smoothstep(.16,.02,abs(d.y-.72))*smoothstep(.9,.1,abs(d.x+.2));float s3=smoothstep(.09,.0,abs(d.x+.78))*smoothstep(-.9,-.1,d.y);
 c+=vec3(1.,.98,.95)*s1*2.0+vec3(.8,.88,1.)*s2*1.5+A()*s3*2.6;c+=A()*.55*pow(max(0.,-d.z),3.)*.6;c+=vec3(.10,.11,.13)*smoothstep(-.2,1.,d.y);c+=.05*fb(d*3.);return c;}
float ao(vec3 p,vec3 n){float s=0.,w=1.;for(int i=1;i<6;i++){float h=.05*float(i);s+=w*(h-map(p+n*h));w*=.72;}return clamp(1.-2.2*s,0.,1.);}
vec3 lava(vec2 u){ // cracked obsidian plates with fire underneath
 vec3 col=vec3(0);vec2 p=u*2.3+vec2(1.3,.4);p+=.22*vec2(fb(vec3(p*1.6,1.)),fb(vec3(p*1.6,5.)))-.1;vec2 g=floor(p),f=fract(p);float a=9.,b=9.;vec2 id=vec2(0),ra=vec2(0);
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 o=vec2(float(x),float(y)),r=o+.5+.42*sin(6.28*vec2(h1(g+o),h1(g+o+9.7)))-f;float d=dot(r,r);if(d<a){a=d;ra=r;id=g+o;}}
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){vec2 o=vec2(float(x),float(y)),r=o+.5+.42*sin(6.28*vec2(h1(g+o),h1(g+o+9.7)))-f;if(dot(r-ra,r-ra)>.0001)b=min(b,dot(.5*(r+ra),normalize(r-ra)));}
 float heat=smoothstep(-.35,.95,u.x+.30*sin(u.y*2.))*1.1;float w=.012+.045*heat;
 float e=.004;vec3 N=normalize(vec3(fb(vec3(p*3.+vec2(e*20.,0),2.))-fb(vec3(p*3.,2.)),fb(vec3(p*3.+vec2(0,e*20.),2.))-fb(vec3(p*3.,2.)),.10));N.xy+=(vec2(h1(id),h1(id+3.))-.5)*.9+normalize(ra)*.0;N.xy-=.7*smoothstep(.13,.0,b)*normalize(ra+.001);N=normalize(N);
 vec3 L=normalize(vec3(-.5,.75,.55));float df=max(dot(N,L),0.),sp=pow(max(dot(reflect(-L,N),vec3(0,0,1)),0.),26.);
 col=vec3(.018,.018,.022)+vec3(.075,.078,.09)*df+vec3(.55,.6,.7)*sp*.5;
 col*=smoothstep(0.,.07,b)*.9+.1;float c=smoothstep(w,w*.15,b),gl=exp(-b*9.)*heat;
 vec3 fire=mix(vec3(1.,.16,.02),vec3(1.,.72,.22),smoothstep(w*.55,0.,b)*heat);col=mix(col,fire*(.35+1.5*heat),c*min(1.,heat+.12));col+=vec3(1.,.17,.02)*gl*.42;
 return col;}
void main(){vec2 uv=(gl_FragCoord.xy+J-.5*R)/R.y;vec3 col;
 if(M==3){col=lava(uv);col*=mix(.42,1.,smoothstep(-.75,.12,uv.x));}
 else{vec2 c=uv-vec2(M==2?.34:M==0?.36:.35,M==0?-.01:M==1?-.03:.0);
 vec3 o=vec3(0,M==0?-.22:M==1?.10:0.,M==0?4.6:M==1?5.3:5.),d=normalize(vec3(c*(M==0?.60:M==1?.70:.66),-1.));
 // backdrop
 float sm=fb(vec3(uv*2.2+vec2(0,.3),M==0?1.:4.));float sm2=fb(vec3(uv*4.5+sm*2.,8.));float rd=length(c*vec2(1.,.9));
 col=vec3(.012,.013,.018)+A()*((M==2?.45:.95)*exp(-rd*rd*5.)*pow(sm2*sm*1.9,2.6)+.012*sm);
 if(M==1){col+=T*pow(max(0.,1.-abs(rd-.43)*2.2),6.)*.05*sm2;}
 if(M==2)col*=.55;
 float t=2.,hit=0.;glow=9.;for(int i=0;i<340;i++){float s=map(o+d*t);glow=min(glow,s);if(s<.0009){hit=1.;break;}t+=s*(M==2?.38:.72);if(t>9.)break;}
 if(hit>.5){vec3 p=o+d*t,n=nor(p);float g=fb(p*7.);if(M<2){float e=.02;n=normalize(n+(vec3(fb(p*9.+e),fb(p*9.+3.),fb(p*9.+7.))-.5)*(M==1?.26:.16));}
  vec3 r=reflect(d,n);float f=pow(1.-max(0.,dot(-d,n)),4.),k=ao(p,n);vec3 e=env(r);vec3 base=M==1?vec3(.33,.33,.36):M==0?vec3(.78,.80,.86):vec3(.95);
  vec3 L=normalize(vec3(-.35,.8,.75));float df=max(dot(n,L),0.);
  vec3 c2=e*base*(.75+.9*f)*mix(.12,1.,k);c2+=(M==1?.055:M==0?.14:.02)*df*base*k;
  vec3 B=normalize(vec3(.9,.25,-.65));c2+=A()*pow(max(dot(n,B),0.),1.6)*(M==2?.35:1.15)*k;B=normalize(vec3(-.95,.1,-.45));c2+=A()*pow(max(dot(n,B),0.),2.)*(M==2?.25:.75)*k;
  if(M<2){c2*=mix(1.,.45,smoothstep(.45,.75,g));float sc=smoothstep(.02,.0,abs(fract(fb(p*2.6)*6.)-.5))*.25;c2+=sc*base*.10*k;}
  // inside of sockets / slit burns
  if(M==1){vec3 q=p;q.xz*=ro(.50);q.yz*=ro(-.06);float in1=smoothstep(.09,.0,abs(q.y-.13-.10*abs(q.x)))*smoothstep(.72,.5,abs(q.x))*step(.2,q.z);c2+=(T.g>.5?vec3(.75,1.,.08):vec3(1.,.22,.04))*in1*2.6*(1.-k*.7);}
  if(M==0){vec3 q=p;q.xz*=ro(.46);q.yz*=ro(.10);float er=length(vec2(abs(q.x)-.30,q.y-.09));float so=smoothstep(.27,.13,er)*step(.1,q.z);c2*=1.-.97*so;c2+=(vec3(.05,.30,1.)*.55*exp(-er*er*70.)+vec3(.25,.6,1.)*3.*exp(-er*er*420.)+vec3(3.)*exp(-er*er*1500.))*step(.1,q.z);}
  col=c2;}
 else col+=A()*exp(-glow*22.)*(M==2?0.:.045);
 // haze in front, sparks
 float hz=fb(vec3(uv*3.+vec2(.0,-1.),2.5));col=mix(col,A()*.035+.004,smoothstep(.05,-.55,uv.y)*hz*(M==2?.35:1.1));
 vec2 q=uv*34.;vec2 i=floor(q),f2=fract(q)-.5;f2-=.35*(vec2(h1(i),h1(i+4.))-.5);float s=step(.93,h1(i+11.));col+=(M==0?vec3(.6,.8,1.):(M==1&&T.g>.5?vec3(.7,1.,.2):vec3(1.,.42,.12)))*(M==2?0.:1.)*s*exp(-dot(f2,f2)*(M==1?170.:260.))*smoothstep(.75,.1,length(c))*1.4;}
 col*=mix(.45,1.,smoothstep(-.78,-.05,uv.x));col*=1.-.35*dot(uv*.8,uv*.8);
 col=col*(2.51*col+.03)/(col*(2.43*col+.59)+.14);col=pow(clamp(col,0.,1.),vec3(1./2.2));col=max(col-.045,0.)*1.05;col=mix(col,col*col*(3.-2.*col),.45);gl_FragColor=vec4(col,1.);}
