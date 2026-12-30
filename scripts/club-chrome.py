# Draws the chrome boat, car, wheel and plane of /members-club (site/js/keys-world.js) as sheets of transparent frames:
#   python3 scripts/club-chrome.py [boat car wheel plane]      SIZE=<frame px> FRAMES=<n>   (needs playwright and Pillow)
import base64, io, os, sys
from playwright.sync_api import sync_playwright
from PIL import Image
OUT = 'site/img/world/'
LIB = '''precision highp float;uniform vec2 R;uniform float A;
mat3 ry(float a){float c=cos(a),s=sin(a);return mat3(c,0,s,0,1,0,-s,0,c);}mat3 rx(float a){float c=cos(a),s=sin(a);return mat3(1,0,0,0,c,-s,0,s,c);}mat3 rz(float a){float c=cos(a),s=sin(a);return mat3(c,-s,0,s,c,0,0,0,1);}
float sm(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}float sx(float a,float b,float k){return -sm(-a,-b,k);}
float seg(vec3 p,vec3 a,vec3 b){vec3 q=p-a,d=b-a;return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.));}float cone(vec3 p,vec3 a,vec3 b,float r,float s){vec3 q=p-a,d=b-a;float h=clamp(dot(q,d)/dot(d,d),0.,1.);return length(q-d*h)-mix(r,s,h);}
float box2(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float tri(vec2 p,vec2 a,vec2 b,vec2 c){vec2 e0=b-a,e1=c-b,e2=a-c,v0=p-a,v1=p-b,v2=p-c;vec2 q0=v0-e0*clamp(dot(v0,e0)/dot(e0,e0),0.,1.),q1=v1-e1*clamp(dot(v1,e1)/dot(e1,e1),0.,1.),q2=v2-e2*clamp(dot(v2,e2)/dot(e2,e2),0.,1.);float s=sign(e0.x*e2.y-e0.y*e2.x);vec2 d=min(min(vec2(dot(q0,q0),s*(v0.x*e0.y-v0.y*e0.x)),vec2(dot(q1,q1),s*(v1.x*e1.y-v1.y*e1.x))),vec2(dot(q2,q2),s*(v2.x*e2.y-v2.y*e2.x)));return -sqrt(d.x)*sign(d.y);}
float slab(float d,float z,float h){vec2 w=vec2(d,abs(z)-h);return min(max(w.x,w.y),0.)+length(max(w,0.));}
'''
MAPS = {
 # hull, two full sails, mast; A turns it left and right
 'boat': ('''float map(vec3 p){p=rx(.10)*ry(A)*p;p.y+=1.02;float x=p.x/1.32;float w=.36*pow(max(1.-pow(abs(x*.96+.05),2.6),0.),.7);
 float hull=length(vec3(p.x/1.34,(p.y-.10)/.44,p.z/.37))-1.;hull*=.34;float deck=p.y-(.12+.07*x*x);hull=sx(hull,deck,.05);
 hull=sm(hull,length(vec3((p.x+.22)/.42,(p.y-.12)/.13,p.z/.17))*.13-.13,.05);
 float d=min(hull,cone(p,vec3(.12,.1,0),vec3(.12,2.36,0),.026,.014));d=min(d,seg(p,vec3(.12,.34,0),vec3(-1.0,.32,.10))-.018);
 float b1=.26*sin(clamp((.12-p.x)/1.12,0.,1.)*3.1416)*(1.-.35*clamp((p.y-.4)/2.,0.,1.));float m=tri(p.xy,vec2(.09,.40),vec2(.09,2.30),vec2(-1.0,.40))-.012;m-=.05*sin(clamp((p.y-.4)/1.9,0.,1.)*3.1416)*step(p.x,.0);
 d=min(d,slab(m,p.z-b1,.008)*.75);float b2=.22*sin(clamp((p.x-.12)/1.1,0.,1.)*3.1416);d=min(d,slab(tri(p.xy,vec2(.18,.34),vec2(.17,2.02),vec2(1.20,.26))-.012,p.z-b2,.008)*.75);
 d=min(d,seg(p,vec3(.12,2.3,0),vec3(1.24,.20,0))-.007);return d*.8;}''', 1.12, (-.75, .75), 0.0),
 # a coupe seen from the side, puffed like a balloon
 'car': ('''float prof(vec2 p){float b=box2(p-vec2(.02,-.15),vec2(1.66,.21),.19);b=sm(b,length((p-vec2(-1.02,-.10))/vec2(1.5,1.))-.31,.26);b=sm(b,length((p-vec2(1.06,-.12))/vec2(1.45,1.))-.29,.26);
 float c=length((p-vec2(-.34,-.10))/vec2(1.95,1.))-.52;b=sm(b,max(c,-(p.y+.02)),.13);b=max(b,-(length(p-vec2(-1.02,-.36))-.325));b=max(b,-(length(p-vec2(1.06,-.36))-.325));return b;}
 float map(vec3 p){p=rx(.10)*p;float d=prof(p.xy);float t=clamp(-d/.30,0.,1.);float h=.44*sqrt(max(1.-(1.-t)*(1.-t),0.));
 float w=length((p.xy-vec2(-.34,-.06))/vec2(2.0,1.))-.385;w=max(w,-(p.y-.10));w=max(w,-(abs(p.x+.24)-.03));h-=.07*smoothstep(.02,-.04,w);
 h+=.030*smoothstep(.05,.0,abs(p.y+.09))*smoothstep(1.5,1.1,abs(p.x));float dl=max(abs(p.x-.36+.10*(p.y+.1))-.004,abs(p.y+.12)-.21);dl=min(dl,max(abs(p.x+.62)-.004,abs(p.y+.12)-.21));h-=.02*smoothstep(.016,.0,dl);
 float q=max(d,abs(p.z)-h);q=min(q,length((p-vec3(1.55,-.12,.16))/vec3(.55,1.,1.))-.085);q=min(q,seg(p,vec3(.02,.02,.44),vec3(.17,.02,.44))-.017);return q*.42;}''', 1.12, (0, 0), 0.0),
 'wheel': ('''float map(vec3 p){float r=length(p.xy);float d=length(vec2(r-.78,p.z))-.17;d=min(d,length(vec2(r-.56,p.z+.02))-.05);float a=atan(p.y,p.x);float k=6.2832/5.;a=mod(a+k*.5,k)-k*.5;vec2 s=r*vec2(cos(a),sin(a));d=sm(d,cone(vec3(s,p.z-.03),vec3(.12,0,.05),vec3(.60,0,0),.085,.06),.06);d=sm(d,length(p-vec3(0,0,.05))-.17,.05);return d*.8;}''', .92, (0, 0), 0.0),
 # a small jet from behind and above; A rolls it
 'plane': ('''float map(vec3 p){p=rz(.30)*p;p=vec3(p.x,p.y*.80-p.z*.60,p.y*.60+p.z*.80);p=ry(A)*p; /* x wing, y nose, z up */
 float y=p.y;float r=.17*smoothstep(1.36,.95,y)*mix(1.,.42,smoothstep(-.35,-1.3,y));r=max(r,.02);float d=length(vec2(p.x,p.z))-r;d=max(d,abs(y)-1.36);d=sm(d,length((p-vec3(0,1.02,0))/vec3(.165,.36,.165))*.165-.165,.05);
 float ax=abs(p.x);vec2 w=vec2(ax,y);float wing=tri(w,vec2(.0,.34),vec2(.0,-.30),vec2(1.42,-.42))-.03;wing=min(wing,tri(w,vec2(.0,.34),vec2(1.42,-.42),vec2(1.40,-.28))-.03);d=sm(d,slab(wing,p.z+.05-.10*ax,.012+.02*(1.-ax/1.5))*.8,.07);
 d=min(d,seg(vec3(ax,y,p.z),vec3(1.42,-.36,.10),vec3(1.50,-.50,.32))-.022);
 d=sm(d,cone(vec3(ax,y,p.z),vec3(.29,-.36,.10),vec3(.29,-.82,.10),.105,.08),.04);d=max(d,-(length(vec2(ax-.29,p.z-.10))-.06+step(-.76,y)));
 vec2 f=vec2(y,p.z);float fin=tri(f,vec2(-.78,.08),vec2(-1.28,.62),vec2(-1.34,.06))-.03;d=sm(d,slab(fin,p.x,.014),.04);float tl=tri(w,vec2(0.,-1.08),vec2(0.,-1.32),vec2(.52,-1.42))-.025;d=min(d,slab(tl,p.z-.60,.012));
 float cp=length((p-vec3(0,.98,.11))/vec3(.11,.17,.08))-1.;d=min(d,max(cp*.07,-9.));return d*.7;}''', 1.12, (-.62, .62), 0.0),
}
FS = '''
vec3 env(vec3 d){float a=atan(d.x,d.z);vec3 c=mix(vec3(.20,.165,.14),vec3(.80,.76,.73),smoothstep(-.55,.75,d.y));c=mix(c,vec3(.98,.66,.36),.55*smoothstep(.20,.0,abs(d.y-.02)));
c+=vec3(1.,.97,.93)*1.1*smoothstep(.42,.20,abs(a-.80))*smoothstep(-.5,.1,d.y);c+=vec3(1.,.97,.93)*.8*smoothstep(.20,.08,abs(a+.55))*smoothstep(-.6,-.1,d.y);c+=vec3(1.)*.55*smoothstep(.45,.8,d.y);
c=mix(c,vec3(.44,.33,.26)+vec3(.5,.42,.36)*smoothstep(.25,.0,abs(d.x-.15)),smoothstep(-.35,-.75,d.y));return c;}
void main(){vec2 u=(gl_FragCoord.xy-.5*R)/R.y;vec3 o=vec3(0,0,9.),r=normalize(vec3(u*ZOOM*.40,-1.));float t=5.5,d=1.;for(int i=0;i<260;i++){d=map(o+r*t);if(d<.0004||t>13.)break;t+=d*.8;}if(t>13.||d>.004){gl_FragColor=vec4(0.);return;}
vec3 p=o+r*t;vec2 e=vec2(.0014,0);vec3 n=normalize(vec3(map(p+e.xyy)-map(p-e.xyy),map(p+e.yxy)-map(p-e.yxy),map(p+e.yyx)-map(p-e.yyx)));vec3 q=reflect(r,n);float f=pow(1.-max(dot(n,-r),0.),4.),ao=clamp(map(p+n*.12)/.07,0.,1.);
vec3 c=env(normalize(q+p*.16));float s=.04;for(int i=0;i<36;i++){float h=map(p+q*s);if(h<.002){c*=.55;break;}s+=max(h,.02);if(s>2.)break;}c=c*mix(.5,1.,ao)*(.96+.4*f);c=c/(1.+c*.20);gl_FragColor=vec4(pow(c,vec3(.80)),1.);}'''
JS = '''([fs,W,H,A])=>{const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('webgl',{preserveDrawingBuffer:true,antialias:false});const p=g.createProgram();for(const [t,s] of [[g.VERTEX_SHADER,'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'],[g.FRAGMENT_SHADER,fs]]){const h=g.createShader(t);g.shaderSource(h,s);g.compileShader(h);if(!g.getShaderParameter(h,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(h));g.attachShader(p,h)}
g.linkProgram(p);g.useProgram(p);g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer());g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),g.STATIC_DRAW);const l=g.getAttribLocation(p,'a');g.enableVertexAttribArray(l);g.vertexAttribPointer(l,2,g.FLOAT,false,0,0);g.viewport(0,0,W,H);g.uniform2f(g.getUniformLocation(p,'R'),W,H);g.uniform1f(g.getUniformLocation(p,'A'),A);g.enable(g.SCISSOR_TEST);for(let y=0;y<H;y+=120){g.scissor(0,y,W,120);g.drawArrays(g.TRIANGLES,0,3);g.finish()}const u=c.toDataURL();g.getExtension('WEBGL_lose_context').loseContext();return u}'''
if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); S = int(os.environ.get('SIZE', 640)); F = int(os.environ.get('FRAMES', 13))
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-gl=swiftshader', '--ignore-gpu-blocklist'])
        for k in sys.argv[1:] or list(MAPS):
            src, zoom, (a0, a1), _ = MAPS[k]; n = 1 if a0 == a1 else F; ims = []; H = S // 2 if k == 'car' else S; z = zoom / 2 if k == 'car' else zoom; W = S * 2 if False else S
            for i in range(n):
                g = b.new_page(); a = a0 if n == 1 else a0 + (a1 - a0) * i / (n - 1); u = g.evaluate(JS, [(LIB + src + FS).replace('ZOOM', '%.4f' % z), W * 2, H * 2, a]); g.close()
                ims.append(Image.open(io.BytesIO(base64.b64decode(u.split(',')[1]))).convert('RGBA').resize((W, H), Image.LANCZOS))
            sheet = Image.new('RGBA', (W * n, H)); [sheet.paste(m, (i * W, 0)) for i, m in enumerate(ims)]; sheet.save(OUT + k + '.webp', quality=86, method=6); print(k, sheet.size, ims[0].getbbox(), os.path.getsize(OUT + k + '.webp'), flush=True)
