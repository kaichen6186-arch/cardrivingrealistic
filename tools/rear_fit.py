"""Fits the Hayate rear skin used by tools/hayate_tail.py.

Reads the source body (Paint material, rear-facing triangles only: normal +z, y 0.3-1.0, z > 1.2),
fits z = sum c * (x^2)^i * y^j with robust outlier rejection, and prints the coefficients.
Usage: python3 tools/rear_fit.py base.glb
"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from meshlib import *
J, B = readglb(sys.argv[1]); mats = [m['name'] for m in J['materials']]
body = next(n for n in J['nodes'] if n['name'] == 'Body'); M = mat(body)
C, NC = [], []
for p in J['meshes'][body['mesh']]['primitives']:
    if mats[p['material']] != 'Paint': continue
    A = p['attributes']; P = acc(J, B, A['POSITION'])[:, :3] @ M[:3, :3].T + M[:3, 3]
    N = acc(J, B, A['NORMAL'])[:, :3] @ M[:3, :3].T; N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    F = acc(J, B, p['indices']).reshape(-1, 3).astype('i8')
    C.append(P[F].mean(1)); NC.append(N[F].mean(1))
C = np.concatenate(C); NC = np.concatenate(NC)
sel = (NC[:, 2] > .6) & (C[:, 1] > .3) & (C[:, 1] < 1.) & (C[:, 2] > 1.2) & (np.abs(C[:, 0]) < 1.1)
x, y, z = C[sel, 0], C[sel, 1], C[sel, 2]
terms = [(i, j) for i in range(3) for j in range(4) if i + j <= 4]
def basis(x, y): return np.stack([(x ** 2) ** i * y ** j for i, j in terms], 1)
keep = np.ones(len(x), bool)
for it in range(6):
    c, *_ = np.linalg.lstsq(basis(x[keep], y[keep]), z[keep], rcond=None)
    r = z - basis(x, y) @ c
    keep = np.abs(r) < max(.03, 2.5 * np.std(r[keep]))
print('rms', np.sqrt((r[keep] ** 2).mean()), 'max', np.abs(r[keep]).max())
print('coef', ', '.join(f'{v:.6f}' for v in c)); print('terms', terms)
