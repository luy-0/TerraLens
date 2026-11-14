#!/usr/bin/env python3
"""Audit every retained tile against the 34 provincial geometries (whole-tile selection)."""
import argparse
import hashlib
import json
import sqlite3
from pathlib import Path
import numpy as np
import shapely
from shapely.geometry import shape
from shapely.ops import unary_union
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('mbtiles',type=Path)
p.add_argument('--report',type=Path,default=Path('/tmp/terralens-maptiler/footprint-verification.json'))
a=p.parse_args()
boundary=Path(__file__).resolve().parents[3]/'pre-test-mapcn/public/maps/china-provinces.geojson'
features=[f for f in json.loads(boundary.read_text())['features'] if f['properties'].get('level')=='province']
codes={str(f['properties']['adcode']) for f in features}
assert len(features)==34 and {'710000','810000','820000'}<=codes
region=unary_union([shape(f['geometry']).buffer(0) for f in features])
shapely.prepare(region)
db=sqlite3.connect(a.mbtiles.resolve().as_uri()+'?mode=ro',uri=True)
cur=db.execute('SELECT zoom_level,tile_column,tile_row FROM tiles')
total=outside=0
while True:
    rows=cur.fetchmany(8192)
    if not rows:break
    values=np.array(rows,dtype=np.int64)
    n=np.exp2(values[:,0]);x=values[:,1];y=n-1-values[:,2]
    west=x/n*360-180;east=(x+1)/n*360-180
    north=np.degrees(np.arctan(np.sinh(np.pi*(1-2*y/n))))
    south=np.degrees(np.arctan(np.sinh(np.pi*(1-2*(y+1)/n))))
    hits=shapely.intersects(region,shapely.box(west,south,east,north))
    outside+=int(np.count_nonzero(~hits));total+=len(rows)
assert outside==0,f'{outside} retained tiles do not intersect the target region'
report={'tiles_checked':total,'outside_tiles':outside,'provincial_regions':34,'boundary_sha256':hashlib.sha256(boundary.read_bytes()).hexdigest(),'bounds':region.bounds,'selection':'whole tiles intersecting the target region; boundary and low-zoom tiles retain neighbouring features'}
a.report.write_text(json.dumps(report,indent=2))
print(f'Passed footprint audit: {total} tiles; no unrelated tiles retained')
