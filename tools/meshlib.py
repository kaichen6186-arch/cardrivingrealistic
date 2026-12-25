import numpy as np, re, os, cv2, numba as nb
def ply(f):
    b=open(f,'rb').read(); h=b.index(b'end_header\n')+11; H=b[:h].decode(); 
    fmt=re.search(r'format (\S+)',H).group(1); nv=int(re.search(r'element vertex (\d+)',H).group(1)); nf=int(re.search(r'element face (\d+)',H).group(1))
    vs=H[H.index('element vertex'):H.index('element face')]; props=[l.split() for l in vs.split('\n') if l.startswith('property')]
    T={'float':'f4','float32':'f4','double':'f8','uchar':'u1','uint8':'u1','int':'i4','uint':'u4','int32':'i4','uint32':'u4'}
    if not fmt.startswith('binary'): raise Exception(fmt)
    e='<' if 'little' in fmt else '>'
    dt=np.dtype([(p[2],e+T[p[1]]) for p in props]); v=np.frombuffer(b,dt,nv,h); o=h+dt.itemsize*nv
    fl=[l.split() for l in H[H.index('element face'):].split('\n') if l.startswith('property')]; 
    P=np.stack([v['x'],v['y'],v['z']],1).astype('f8'); N=np.stack([v['nx'],v['ny'],v['nz']],1).astype('f8') if 'nx' in v.dtype.names else None
    ct=np.dtype(e+T[fl[0][2]]); it=np.dtype(e+T[fl[0][3]]); extra=sum(np.dtype(T[l[1]]).itemsize for l in fl[1:])
    tri=[]; mv=memoryview(b); raw=np.frombuffer(b,'u1',-1,o)
    # try uniform
    out=parse(raw.astype('u1'),nf,ct.itemsize,it.itemsize,extra); return P,N,out
@nb.njit
def parse(r,nf,cs,isz,ex):
    out=[]; o=0
    def rd(o,s):
        v=0
        for k in range(s): v|=int(r[o+k])<<(8*k)
        return v
    for i in range(nf):
        n=rd(o,cs); o+=cs; a=rd(o,isz); p=rd(o+isz,isz)
        for k in range(2,n):
            c=rd(o+k*isz,isz); out.append((a,p,c)); p=c
        o+=n*isz+ex
    return np.array(out,dtype=np.int64)
@nb.njit
def rast(S,N,C,F,W,H,img,zb,L,refl):
    for t in range(F.shape[0]):
        a,b,c=F[t]; x0,y0,z0=S[a];x1,y1,z1=S[b];x2,y2,z2=S[c]
        if z0<=.05 or z1<=.05 or z2<=.05: continue
        ar=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0)
        if abs(ar)<1e-9: continue
        lx=max(0,int(np.floor(min(x0,x1,x2)))); hx=min(W-1,int(np.ceil(max(x0,x1,x2)))); ly=max(0,int(np.floor(min(y0,y1,y2)))); hy=min(H-1,int(np.ceil(max(y0,y1,y2))))
        for y in range(ly,hy+1):
            for x in range(lx,hx+1):
                px=x+.5;py=y+.5
                w0=((x1-px)*(y2-py)-(x2-px)*(y1-py))/ar; w1=((x2-px)*(y0-py)-(x0-px)*(y2-py))/ar; w2=1-w0-w1
                if w0<0 or w1<0 or w2<0: continue
                iz=w0/z0+w1/z1+w2/z2
                if iz<=zb[y,x]: continue
                zb[y,x]=iz
                n0=(w0*N[a,0]+w1*N[b,0]+w2*N[c,0]); n1=(w0*N[a,1]+w1*N[b,1]+w2*N[c,1]); n2=(w0*N[a,2]+w1*N[b,2]+w2*N[c,2]); l=(n0*n0+n1*n1+n2*n2)**.5+1e-9
                n0/=l;n1/=l;n2/=l
                d=n0*L[0]+n1*L[1]+n2*L[2]; d=max(d,0.)
                am=.35+.35*n1
                # striped env reflection to judge surface smoothness
                g=refl*(.5+.5*np.sin(n1*18+n0*9))*.25
                for k in range(3): img[y,x,k]=C[t,k]*(am+.8*d)+g*(1 if refl>0 else 0)
def look(eye,at,up=(0,1,0)):
    f=np.array(at,float)-eye; f/=np.linalg.norm(f); r=np.cross(f,up); r/=np.linalg.norm(r); u=np.cross(r,f); return r,u,f
def render(parts,eye,at,fov=30,W=900,H=520,up=(0,1,0),refl=.6,bg=.8):
    img=np.full((H,W,3),bg); zb=np.zeros((H,W)); eye=np.array(eye,float); r,u,f=look(eye,at,up); k=H/2/np.tan(np.radians(fov/2))
    L=np.array([.5,.7,-.5]); L=L if np.dot(L,-f)>0 else np.array([-.4,.7,.6]); L/=np.linalg.norm(L)
    for P,N,F,col in parts:
        if len(F)==0: continue
        d=P-eye; z=d@f; S=np.stack([W/2+(d@r)*k/np.maximum(z,1e-3),H/2-(d@u)*k/np.maximum(z,1e-3),z],1)
        if N is None: N=normals(P,F)
        # face the viewer
        C=np.broadcast_to(np.array(col,float),(len(F),3)).copy()
        rast(S,N,C,F,W,H,img,zb,L,refl)
    return (np.clip(img,0,1)**(1/2.2)*255).astype('u1')[:,:,::-1]
def normals(P,F,w=True):
    n=np.cross(P[F[:,1]]-P[F[:,0]],P[F[:,2]]-P[F[:,0]]); N=np.zeros_like(P)
    for k in range(3): np.add.at(N,F[:,k],n)
    return N/(np.linalg.norm(N,axis=1,keepdims=True)+1e-12)

# ---------------------------------------------------------------- mesh processing helpers
import struct, json, subprocess
def comps(P, F):
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    u, inv = np.unique(P.round(5), axis=0, return_inverse=True); G = inv.ravel()[F]; n = len(u); c = connected_components(coo_matrix((np.ones(len(F) * 2), (np.r_[G[:, 0], G[:, 1]], np.r_[G[:, 1], G[:, 2]])), (n, n)), False)[1]; return np.unique(c[G[:, 0]], return_inverse=True)[1].ravel()
def compact(P, N, F): u, inv = np.unique(F.ravel(), return_inverse=True); return P[u], N[u], inv.reshape(-1, 3)
def simplify(recs, node, here):
    b = [struct.pack('<I', len(recs))]
    for P, N, F, e, cap in recs: b += [struct.pack('<IIfI', len(P), F.size, e, cap), P.astype('<f4').tobytes(), N.astype('<f4').tobytes(), F.astype('<u4').tobytes()]
    open('/tmp/simp_in.bin', 'wb').write(b''.join(b)); import shutil; shutil.copy(here + '/simplify.mjs', node + '/simplify.mjs'); subprocess.check_call(['node', '--max-old-space-size=2500', 'simplify.mjs', '/tmp/simp_in.bin', '/tmp/simp_out.bin'], cwd=node)
    r = open('/tmp/simp_out.bin', 'rb').read(); o = 4; out = []
    for _ in recs: n = struct.unpack_from('<I', r, o)[0]; out.append(np.frombuffer(r, '<u4', n, o + 4).reshape(-1, 3).astype('i8')); o += 4 + n * 4
    return out
@nb.njit
def zrast(S, F, W, zb):  # nearest depth, orthographic (S in pixels, z = distance along view)
    for t in range(F.shape[0]):
        a, b, c = F[t]; x0, y0, z0 = S[a]; x1, y1, z1 = S[b]; x2, y2, z2 = S[c]; ar = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(ar) < 1e-9: continue
        for y in range(max(0, int(np.floor(min(y0, y1, y2)))), min(W - 1, int(np.ceil(max(y0, y1, y2)))) + 1):
            for x in range(max(0, int(np.floor(min(x0, x1, x2)))), min(W - 1, int(np.ceil(max(x0, x1, x2)))) + 1):
                px = x + .5; py = y + .5; w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / ar; w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / ar; w2 = 1 - w0 - w1
                if w0 < -1e-6 or w1 < -1e-6 or w2 < -1e-6: continue
                z = w0 * z0 + w1 * z1 + w2 * z2
                if z < zb[y, x]: zb[y, x] = z
def _dirs(n): i = np.arange(n) + .5; y = 1 - 2 * i / n; r = np.sqrt(1 - y * y); a = i * 2.399963; return np.stack([r * np.cos(a), y, r * np.sin(a)], 1)
def _depth(occ, d, W, c, R):
    u = np.array([0, 1, 0.]) if abs(d[1]) < .95 else np.array([1., 0, 0]); x = np.cross(u, d); x /= np.linalg.norm(x); y = np.cross(d, x); B = np.stack([x, y, -d], 1); zb = np.full((W, W), 1e9)
    f = lambda P: np.stack([((P - c) @ B[:, 0]) / R * W / 2 + W / 2, ((P - c) @ B[:, 1]) / R * W / 2 + W / 2, (P - c) @ B[:, 2]], 1)
    for P, F in occ: zrast(f(P), F, W, zb)
    return f, zb
def _bounds(occ): A = np.concatenate([p[0][p[1].ravel()] for p in occ]); lo, hi = A.min(0), A.max(0); return (lo + hi) / 2, np.linalg.norm(hi - lo) / 2 * 1.01
def _look(f, zb, Q, W, bias): S = f(Q); x = np.clip(S[:, 0].astype(int), 0, W - 1); y = np.clip(S[:, 1].astype(int), 0, W - 1); return S[:, 2] < zb[y, x] + bias
def visible(occ, pts, n=90, W=1400, eyes=()):
    c, R = _bounds(occ); out = [np.zeros(len(p), int) for p in pts]
    for d in _dirs(n):
        if d[1] < -.35: continue
        f, zb = _depth(occ, d, W, c, R)
        for o, p in zip(out, pts): o += _look(f, zb, p, W, .004)
    for e in eyes:  # perspective cube faces from inside the cabin
        e = np.array(e)
        for ax in range(3):
            for s in (-1, 1):
                g = lambda P: (lambda q, w: np.stack([q[:, (ax + 1) % 3] / w * 700 + 700, q[:, (ax + 2) % 3] / w * 700 + 700, w], 1))(P - e, np.where((P - e)[:, ax] * s > .02, (P - e)[:, ax] * s, 1e-3)); zb = np.full((1400, 1400), 1e9)
                for P, F in occ: k = ((P[F] - e)[:, :, ax] * s > .02).all(1); zrast(g(P), F[k], 1400, zb)
                for o, p in zip(out, pts): S = g(p); ok = ((p - e)[:, ax] * s > .02) & (S[:, 0] > 0) & (S[:, 0] < 1400) & (S[:, 1] > 0) & (S[:, 1] < 1400); q = np.where(ok)[0]; o[q] += S[q, 2] < zb[S[q, 1].astype(int), S[q, 0].astype(int)] + .006
    return out
def occlusion(occ, pts, n=150, W=900):
    c, R = _bounds(occ); num = [np.zeros(len(p[0])) for p in pts]; den = [np.full(len(p[0]), 1e-6) for p in pts]
    for d in _dirs(n):
        f, zb = _depth(occ, d, W, c, R)
        for a, b, (P, N) in zip(num, den, pts): w = np.maximum(N @ d, 0); b += w; a += w * _look(f, zb, P + N * .006, W, R / W * 1.6 + .003)
    return [a / b for a, b in zip(num, den)]
def surf_z(M, x, y, front):  # outermost body surface at (x, y) looking along z
    best = None
    for (g, m), (P, N, F) in M.items():
        if g != 'Body': continue
        T = P[F]; lo, hi = T.min(1), T.max(1); k = (lo[:, 0] <= x) & (hi[:, 0] >= x) & (lo[:, 1] <= y) & (hi[:, 1] >= y)
        for a, b, c in T[k]:
            ar = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
            if abs(ar) < 1e-12: continue
            w0 = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / ar; w1 = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / ar; w2 = 1 - w0 - w1
            if min(w0, w1, w2) < 0: continue
            z = w0 * a[2] + w1 * b[2] + w2 * c[2]
            if best is None or (z < best if front else z > best): best = z
    return best
def glb(path, groups):
    """groups: name -> [[material, P, N, F, ao, uv]]"""
    B = bytearray(); acc = []; bv = []; mats = []; meshes = []; nodes = []
    def add(arr, comp, typ, target, norm=False, mm=False):
        while len(B) % 4: B.append(0)
        o = len(B); B.extend(arr.tobytes()); bv.append(dict(buffer=0, byteOffset=o, byteLength=arr.nbytes, target=target, **({'byteStride': arr.strides[0]} if target == 34962 else {}))); a = dict(bufferView=len(bv) - 1, componentType=comp, count=len(arr) if typ != 'SCALAR' or target == 34962 else arr.size, type=typ)
        if norm: a['normalized'] = True
        if mm: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        acc.append(a); return len(acc) - 1
    for g, L in groups.items():
        pr = []
        for m, P, N, F, ao, uv in L:
            if m not in mats: mats.append(m)
            n = np.zeros((len(N), 4), '<i2'); n[:, :3] = (N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-9) * 32767).round(); a = np.zeros((len(P), 4), 'u1'); a[:, 0] = (np.clip(ao, 0, 1) * 255).round(); at = dict(POSITION=add(P.astype('<f4'), 5126, 'VEC3', 34962, mm=True), NORMAL=add(n, 5122, 'VEC3', 34962, True), _AO=add(a, 5121, 'SCALAR', 34962, True))
            if uv is not None: at['TEXCOORD_0'] = add(uv.astype('<f4'), 5126, 'VEC2', 34962)
            ix = F.astype('<u2' if len(P) < 65536 else '<u4').ravel(); pr.append(dict(attributes=at, indices=add(ix, 5123 if len(P) < 65536 else 5125, 'SCALAR', 34963), material=mats.index(m)))
        meshes.append(dict(name=g, primitives=pr)); nodes.append(dict(name=g, mesh=len(meshes) - 1))
    while len(B) % 4: B.append(0)
    J = json.dumps(dict(asset=dict(version='2.0', generator='build_cars.py'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes, materials=[dict(name=m) for m in mats], accessors=acc, bufferViews=bv, buffers=[dict(byteLength=len(B))]), separators=(',', ':')).encode(); J += b' ' * (-len(J) % 4)
    open(path, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(J) + len(B)) + struct.pack('<II', len(J), 0x4E4F534A) + J + struct.pack('<II', len(B), 0x004E4942) + bytes(B))
COL = dict(Paint=(.45, .03, .03), Badge=(.5, .5, .5), Gloss=(.02, .02, .02), Carbon=(.04, .04, .045), Trim=(.03, .03, .03), Rubber=(.03, .03, .03), Rim=(.35, .35, .37), Chrome=(.7, .7, .7), Metal=(.4, .4, .42), Mech=(.12, .12, .13), Disc=(.4, .4, .4), Caliper=(.6, .35, .02), Head=(1, 1, .9), Tail=(.9, .02, .02), TailLens=(.35, .01, .01), Amber=(.8, .3, .02), Glass=(.08, .10, .12), Lens=(.5, .55, .6), LensRed=(.5, .05, .05), Leather=(.06, .05, .05), LeatherHi=(.3, .05, .03), Interior=(.04, .04, .04), InteriorHi=(.4, .4, .4), Screen=(.05, .2, .3), Dashboard=(.05, .3, .4), Mirror=(.8, .8, .8), License=(.8, .8, .8), Mesh=(.05, .05, .05))
def preview(G, C, out, lo=False):
    ps = []
    for g, L in G.items():
        if g.endswith('_lo') != lo: continue
        m = __import__('re').match(r'(?:Wheel|Caliper)([FR])\w*?([LR])$', g.replace('_lo', '')); c = np.zeros(3)
        if m: h = C['hub'][m.group(1)]; c = np.array([h[0] * (1 if m.group(2) == 'R' else -1), h[1], h[2]])
        for p in L:
            if p[0] in ('Glass', 'Lens', 'LensRed'): continue
            ps.append((p[1] + c, p[2], p[3], COL.get(p[0], (1, 0, 1)), p[4]))
    v = lambda e, a, f=30: rendao(ps, e, a, f)
    if 'eye' in C: e = np.array(C['eye']); cv2.imwrite(out + '_in.jpg', cv2.hconcat([v(e, e + [0, -.12, -1], 66), v(e, e + [-.5, -.35, -1], 66)]))
    cv2.imwrite(out + '.jpg', cv2.vconcat([cv2.hconcat([v((2.6, 1.3, 4.6), (0, .5, .6)), v((-2.6, 1.3, -4.6), (0, .5, -.6))]), cv2.hconcat([v((0, 1.0, 6), (0, .55, 0), 24), v((6, 1, 0), (0, .55, 0), 34)])]))
def rendao(ps, e, a, f=30, W=900, H=520): return render([(P, N, F, col) for P, N, F, col, ao in ps], e, a, f, W, H, refl=.3)

# ---------------------------------------------------------------- GLB reading
def readglb(f):
    b=open(f,'rb').read(); jl=struct.unpack_from('<I',b,12)[0]; J=json.loads(b[20:20+jl]); B=b[28+jl:]; return J,bytearray(B)
CT={5120:'i1',5121:'u1',5122:'<i2',5123:'<u2',5125:'<u4',5126:'<f4'}; NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
def acc(J,B,i):
    a=J['accessors'][i]; v=J['bufferViews'][a['bufferView']]; dt=np.dtype(CT[a['componentType']]); n=NC[a['type']]; st=v.get('byteStride',dt.itemsize*n); o=v.get('byteOffset',0)+a.get('byteOffset',0)
    r=np.ndarray((a['count'],n),dt,bytes(B),o,(st,dt.itemsize)).copy()
    if a.get('normalized'): r=np.maximum(r.astype('f8')/np.iinfo(dt).max,-1)
    return r
def mat(n):
    if 'matrix' in n: return np.array(n['matrix']).reshape(4,4).T
    t=n.get('translation',[0,0,0]);q=n.get('rotation',[0,0,0,1]);s=n.get('scale',[1,1,1]); x,y,z,w=q
    R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])*s; M=np.eye(4);M[:3,:3]=R;M[:3,3]=t;return M
