"""
Builds the Summa pup pixel grids from simple shapes and writes pup.json.
Front view, sitting, chunky body, head sunk low into the shoulders.
Run: python3 tools/pup.py  (then paste the grids into pet.js)
"""
import json, os

W, H = 26, 24


def blank():
    return [['.'] * W for _ in range(H)]


def ell(g, cx, cy, rx, ry, c):
    for y in range(H):
        for x in range(W):
            if ((x + .5 - cx) / rx) ** 2 + ((y + .5 - cy) / ry) ** 2 <= 1:
                g[y][x] = c


def put(g, x, y, s):
    for i, ch in enumerate(s):
        if ch != ' ' and 0 <= x + i < W and 0 <= y < H:
            g[y][x + i] = ch


def outline(g):
    o = [r[:] for r in g]
    for y in range(H):
        for x in range(W):
            if g[y][x] == '.':
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    X, Y = x + dx, y + dy
                    if 0 <= X < W and 0 <= Y < H and g[Y][X] not in '.K':
                        o[y][x] = 'K'
                        break
    return o


def body(g):
    ell(g, 13, 17.2, 10.6, 6.6, 'X')          # fat body, wider than the head
    ell(g, 13, 19.4, 4.2, 3.8, 'W')            # white chest
    put(g, 4, 19, 'S'); put(g, 4, 20, 'S'); put(g, 21, 19, 'S'); put(g, 21, 20, 'S')  # haunches
    put(g, 8, 22, 'WWW'); put(g, 15, 22, 'WWW')                                       # front paws
    put(g, 3, 22, 'XXXX'); put(g, 19, 22, 'XXXX')                                     # back feet


def head(g):
    ell(g, 13, 9.6, 8.6, 6.4, 'X')
    # bat ears
    for i, (x, l) in enumerate([(6, 'XX'), (6, 'XPX'), (5, 'XPPX'), (5, 'XPPX')]):
        put(g, x, i + 1, l)
        put(g, 26 - x - len(l), i + 1, l[::-1])   # mirrored right ear
    # white blaze down the forehead and the muzzle
    put(g, 12, 4, 'WW'); put(g, 12, 5, 'WW'); put(g, 12, 6, 'WW'); put(g, 12, 7, 'WW'); put(g, 12, 8, 'WW')
    ell(g, 13, 12.4, 4.6, 2.9, 'W')
    # collar under the chin, tag in the middle
    put(g, 7, 15, 'CC'); put(g, 9, 16, 'CCCCCCCC'); put(g, 17, 15, 'CC')
    put(g, 12, 17, 'GG')


def face(g, state):
    def eye(x):
        if state == 'sleeping':
            put(g, x + 1, 9, 'LLL'); return
        if state == 'happy':
            put(g, x, 8, ' LLL '); put(g, x, 9, 'L   L'); return
        put(g, x, 7, ' KKK '); put(g, x, 8, 'KWWWK'); put(g, x, 9, 'KWWWK'); put(g, x, 10, 'KWWWK'); put(g, x, 11, ' KKK ')
        py = 8 if state == 'worried' else 9
        px = x + (2 if x < 13 else 1)              # pupils look slightly inwards
        put(g, px, py, 'EE'); put(g, px, py + 1, 'EE')
    eye(6); eye(15)

    # nose in the middle of the muzzle
    put(g, 11, 11, 'NNNN'); put(g, 12, 12, 'NN')
    # mouth under the nose
    if state in ('idle', 'hello', 'happy'):
        put(g, 12, 13, 'KK')                      # line down from the nose
        put(g, 10, 13, 'K'); put(g, 11, 14, 'K'); put(g, 14, 14, 'K'); put(g, 15, 13, 'K')  # smile
        put(g, 12, 14, 'TR')                      # tongue tip
    elif state == 'worried':
        put(g, 11, 14, 'K'); put(g, 12, 13, 'KK'); put(g, 14, 14, 'K')
        put(g, 23, 4, 'D'); put(g, 22, 5, 'DD')
    else:
        put(g, 12, 13, 'KK')
    if state == 'happy':
        put(g, 21, 0, ' T T'); put(g, 21, 1, 'TTTTT'); put(g, 21, 2, ' TTT'); put(g, 21, 3, '  T')


out = {}
for s in ['idle', 'happy', 'worried', 'sleeping']:
    g = blank(); body(g); head(g); face(g, s); g = outline(g)
    out[s] = [''.join(r) for r in g]

json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pup.json'), 'w'), indent=0)
