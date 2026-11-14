#!/usr/bin/env python3
"""Extract whole tiles intersecting China's 34 provincial geometries from MapTiler MBTiles.
Requires Python 3 and shapely; remote mode also needs apsw and requests.
Keeps source tile bytes and attribution; border tiles may contain adjacent areas.
"""
import argparse
import json
import math
import sqlite3
import time
import threading
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
from pathlib import Path
from shapely.geometry import shape, box
from shapely.ops import unary_union
from shapely.prepared import prep

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', help='Local file path or public HTTP Range URL')
parser.add_argument('--remote-size', type=int)
parser.add_argument('--cache', type=Path, default=Path('/tmp/terralens-maptiler/region-cache'))
parser.add_argument('output', type=Path)
parser.add_argument('--workers', type=int, default=8)
parser.add_argument('--resume', action='store_true', help='Resume a previously interrupted extraction using the same source and boundary')
parser.add_argument('--boundary', type=Path, default=Path('pre-test-mapcn/public/maps/china-provinces.geojson'))
args = parser.parse_args()
existing = args.output.exists()
if existing and not args.resume:
    raise SystemExit('Output already exists; use a new path to avoid overwriting data.')
features = [f for f in json.loads(args.boundary.read_text())['features'] if f['properties'].get('level') == 'province']
codes = {str(f['properties']['adcode']) for f in features}
assert len(features) == 34 and {'710000', '810000', '820000'} <= codes
region = unary_union([shape(f['geometry']).buffer(0) for f in features])
prepared = prep(region)
west, south, east, north = region.bounds
if args.source.startswith('https://'):
    if not args.remote_size: raise SystemExit('--remote-size is required')
    from remote_sqlite import connect
    source, remote_vfs = connect(args.source, args.remote_size, args.cache)
else:
    source = sqlite3.connect(Path(args.source).resolve().as_uri() + '?mode=ro&immutable=1', uri=True)
output = sqlite3.connect(args.output,timeout=60)
output.executescript('''
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS metadata (name TEXT, value TEXT);
CREATE TABLE IF NOT EXISTS omtm (name TEXT, value TEXT);
CREATE TABLE IF NOT EXISTS tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
CREATE UNIQUE INDEX IF NOT EXISTS tile_index ON tiles(zoom_level,tile_column,tile_row);
''')
if not existing:
    for table in ('metadata', 'omtm'):
        output.executemany('INSERT INTO '+table+' VALUES (?,?)', source.execute('SELECT * FROM '+table))
else:
    saved = dict(output.execute('SELECT * FROM metadata'))
    original = dict(source.execute('SELECT * FROM metadata'))
    assert saved.get('version') == original.get('version') and saved.get('planettime') == original.get('planettime'), 'Source version changed'
    assert saved.get('bounds') == f'{west},{south},{east},{north}', 'Boundary changed'
changes = {'bounds': f'{west},{south},{east},{north}', 'center': '104.6,35.4,4',
           'name': 'China incl. Hong Kong, Macao and Taiwan (OSM 2020)',
           'description': 'MapTiler OSM 2020; whole tiles intersecting 34 provincial geometries. Border tiles retain neighbouring features.'}
for name, value in changes.items():
    output.execute('UPDATE metadata SET value=? WHERE name=?', (value, name))
output.commit()
metadata = dict(source.execute('SELECT * FROM metadata'))
summary = []
start = time.monotonic()
local = threading.local()
def worker_source():
    if not hasattr(local, 'db'):
        if args.source.startswith('https://'):
            local.db, local.vfs = connect(args.source,args.remote_size,args.cache)
        else:
            local.db = sqlite3.connect(Path(args.source).resolve().as_uri()+'?mode=ro&immutable=1',uri=True)
        local.output = sqlite3.connect(args.output.resolve().as_uri()+'?mode=ro',uri=True)
    return local.db

def extract_column(z,x,ymin,ymax):
    db = worker_source()
    existing_rows = dict(local.output.execute('SELECT tile_row,length(tile_data) FROM tiles WHERE zoom_level=? AND tile_column=?',(z,x)))
    n = 2**z
    def lat(y):return math.degrees(math.atan(math.sinh(math.pi*(1-2*y/n))))
    result=[]
    count=total=0
    for y_tms,tile_id in db.execute('SELECT tile_row,tile_id FROM map WHERE zoom_level=? AND tile_column=? AND tile_row BETWEEN ? AND ?',(z,x,n-1-ymax,n-1-ymin)):
        y=n-1-y_tms
        if not prepared.intersects(box(x/n*360-180,lat(y+1),(x+1)/n*360-180,lat(y))):continue
        count+=1
        if y_tms in existing_rows:
            total+=existing_rows[y_tms]
            continue
        data=db.execute('SELECT tile_data FROM images WHERE tile_id=?',(tile_id,)).fetchone()[0]
        total+=len(data)
        result.append((z,x,y_tms,data))
    return result,count,total

def store_rows(rows):
    global output
    for attempt in range(5):
        try:
            output.executemany('INSERT OR IGNORE INTO tiles VALUES (?,?,?,?)',rows)
            output.commit()
            return
        except sqlite3.OperationalError as error:
            print(json.dumps({'write_retry':attempt+1,'error':str(error)}),flush=True)
            try:output.rollback()
            except sqlite3.Error:pass
            output.close()
            if attempt==4:raise
            time.sleep(2**attempt)
            output=sqlite3.connect(args.output,timeout=60)
            output.execute('PRAGMA synchronous=NORMAL')

with ThreadPoolExecutor(max_workers=args.workers) as pool:
    for z in range(int(metadata['minzoom']), int(metadata['maxzoom'])+1):
        n=2**z
        def tx(lon):return max(0,min(n-1,int((lon+180)/360*n)))
        def ty(lat):return max(0,min(n-1,int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n)))
        columns=iter(range(tx(west),tx(east)+1))
        pending={}
        def submit_next():
            x=next(columns,None)
            if x is None:return False
            pending[pool.submit(extract_column,z,x,ty(north),ty(south))]=x
            return True
        for _ in range(args.workers):submit_next()
        count=total_bytes=done_columns=0
        while pending:
            done,_=wait(pending,return_when=FIRST_COMPLETED)
            for future in done:
                x=pending.pop(future)
                rows,subtotal,byte_count=future.result()
                store_rows(rows)
                count+=subtotal;total_bytes+=byte_count;done_columns+=1
                print(json.dumps({'zoom':z,'x':x,'columns':done_columns,'tiles':count,'bytes':total_bytes,'elapsed':round(time.monotonic()-start)}),flush=True)
                submit_next()
        summary.append({'zoom':z,'tiles':count,'bytes':total_bytes})
        print(json.dumps(summary[-1]),flush=True)
output.execute('PRAGMA wal_checkpoint(TRUNCATE)')
assert output.execute('PRAGMA quick_check').fetchone()[0] == 'ok'
output.close()
args.output.with_suffix('.summary.json').write_text(json.dumps({'source':str(args.source),'boundary':str(args.boundary),'features':34,'bounds':region.bounds,'zooms':summary},indent=2))
print('Extraction complete',flush=True)
