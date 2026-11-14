#!/usr/bin/env python3
"""Check complete regional MBTiles and live MapTiler tile responses. Standard library only."""
import argparse
import gzip
import hashlib
import json
import math
import sqlite3
import urllib.request
from pathlib import Path
def varint(data,offset):
    value=shift=0
    while True:
        byte=data[offset];offset+=1;value|=(byte&127)<<shift
        if byte<128:return value,offset
        shift+=7
        if shift>63:raise ValueError('Invalid protobuf varint')

def fields(data):
    offset=0
    while offset<len(data):
        tag,offset=varint(data,offset);wire=tag&7
        if wire==0:value,offset=varint(data,offset)
        elif wire==2:
            length,offset=varint(data,offset);value=data[offset:offset+length];offset+=length
        elif wire in (1,5):
            length=8 if wire==1 else 4;value=data[offset:offset+length];offset+=length
        else:raise ValueError('Unsupported protobuf wire type')
        assert offset<=len(data),'Truncated protobuf field'
        yield tag>>3,wire,value

def layer_inventory(data):
    layers=[]
    for tag,wire,layer in fields(data):
        if tag!=3 or wire!=2:continue
        values=list(fields(layer))
        name=next(value.decode() for key,kind,value in values if key==1)
        count=sum(key==2 and kind==2 for key,kind,value in values)
        layers.append({'layer':name,'features':count})
    assert sum(layer['features'] for layer in layers)>0,'No vector features in tile'
    return layers

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('mbtiles',type=Path)
p.add_argument('--base-url',default='http://localhost:3650')
p.add_argument('--tiles-id',default='china-2020')
p.add_argument('--report',type=Path,default=Path('/tmp/terralens-maptiler/verification.json'))
a=p.parse_args()
db=sqlite3.connect(a.mbtiles.resolve().as_uri()+'?mode=ro',uri=True)
assert db.execute('PRAGMA quick_check').fetchone()[0]=='ok'
metadata=dict(db.execute('SELECT * FROM metadata'))
summary=list(db.execute('SELECT zoom_level,count(*),sum(length(tile_data)) FROM tiles GROUP BY zoom_level ORDER BY zoom_level'))
assert [r[0] for r in summary]==list(range(15)), 'Not all source zoom levels (0–14) are present'
assert int(metadata['maxzoom'])==14
url=f'{a.base_url}/api/tiles/{a.tiles_id}'
with urllib.request.urlopen(url+'/tiles.json',timeout=30) as r:
    tilejson=json.load(r)
assert tilejson['maxzoom']==14
checks=[]
points={'北京':(116.4074,39.9042),'上海':(121.4737,31.2304),'乌鲁木齐':(87.6168,43.8256),'拉萨':(91.1322,29.6604),'海口':(110.1983,20.044),'香港':(114.1694,22.3193),'澳门':(113.5439,22.1987),'台北':(121.5654,25.033)}
locations=[(name,lon,lat,[4,8,12,14]) for name,(lon,lat) in points.items()]
boundary=Path(__file__).resolve().parents[3]/'pre-test-mapcn/public/maps/china-provinces.geojson'
provinces=[f for f in json.loads(boundary.read_text())['features'] if f['properties'].get('level')=='province']
assert len(provinces)==34
for feature in provinces:
    properties=feature['properties'];lon,lat=properties['center']
    locations.append((properties['name'],lon,lat,[14]))
for name,lon,lat,zooms in locations:
    for z in zooms:
        n=2**z;x=int((lon+180)/360*n);y=int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n)
        row=db.execute('SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?',(z,x,n-1-y)).fetchone()
        assert row, f'Missing {name} z{z}'
        with urllib.request.urlopen(f'{url}/{z}/{x}/{y}',timeout=30) as r:
            content=r.read();assert r.status==200
        # Some HTTP clients/servers decompress transparently; compare actual PBF bytes.
        raw=lambda b:gzip.decompress(b) if b[:2]==b'\x1f\x8b' else b
        assert raw(content)==raw(row[0]), f'HTTP data differs: {name} z{z}'
        inventory=layer_inventory(raw(content))
        checks.append({'place':name,'z':z,'x':x,'y':y,'bytes':len(content),'sha256':hashlib.sha256(content).hexdigest(),'layers':inventory})
report={'server':a.base_url,'tilejson':tilejson,'levels':summary,'checks':checks}
a.report.write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(f'Passed: 15 zoom levels, {len(checks)} live tile checks; report: {a.report}')
