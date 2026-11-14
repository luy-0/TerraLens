#!/usr/bin/env python3
"""Wait for successful regional extraction, atomically publish it, then verify live tiles."""
import argparse
import json
import os
import sqlite3
import subprocess
import sys
import time
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('source',type=Path)
p.add_argument('--extract-pid',required=True,type=int)
a=p.parse_args()
root=Path(__file__).resolve().parents[3]
service=root/'infrastructure/maptiler'
summary_path=a.source.with_suffix('.summary.json')
print('Waiting for successful complete extraction',flush=True)
while not summary_path.exists():
    try:os.kill(a.extract_pid,0)
    except ProcessLookupError:raise SystemExit('Extraction stopped without a completion summary; nothing published')
    time.sleep(30)
summary=json.loads(summary_path.read_text())
assert summary['features']==34
assert [z['zoom'] for z in summary['zooms']]==list(range(15))
db=sqlite3.connect(a.source.resolve().as_uri()+'?mode=ro',uri=True)
assert db.execute('PRAGMA quick_check').fetchone()[0]=='ok'
actual=list(db.execute('SELECT zoom_level,count(*),sum(length(tile_data)) FROM tiles GROUP BY zoom_level ORDER BY zoom_level'))
assert actual==[(z['zoom'],z['tiles'],z['bytes']) for z in summary['zooms']]
destination=service/'data/china-2020.mbtiles'
if destination.exists():raise SystemExit('Final data file already exists; refusing to overwrite')
temporary=destination.with_suffix('.mbtiles.pending')
backup=sqlite3.connect(temporary)
db.backup(backup,pages=256)
backup.close()
db.close()
with temporary.open('rb') as f:os.fsync(f.fileno())
temporary.replace(destination)
compose=['/opt/homebrew/bin/docker-compose','-f',str(service/'compose.yaml')]
subprocess.run(compose+['restart'],check=True)
# Server startup may take several seconds; the final verifier checks real tile contents.
time.sleep(8)
subprocess.run([sys.executable,str(service/'scripts/verify-server.py'),str(destination)],check=True,cwd=root)
# Remove the temporary low-zoom preview after full data passes verification.
subprocess.run(compose+['stop'],check=True)
preview=service/'data/china-preview.mbtiles'
if preview.exists():preview.unlink()
config_path=service/'data/config.json'
config=json.loads(config_path.read_text())
config['fileTiles']=[item for item in config.get('fileTiles',[]) if item.get('id') not in ('probe','china-preview')]
config_path.write_text(json.dumps(config,indent=2))
subprocess.run(compose+['up','-d'],check=True)
time.sleep(8)
subprocess.run([sys.executable,str(service/'scripts/verify-server.py'),str(destination)],check=True,cwd=root)
(service/'data/deployment-complete.json').write_text(json.dumps({'verified':True,'time':time.time(),'data':str(destination),'summary':summary},indent=2))
print('Full China incl. Hong Kong, Macao and Taiwan data published and verified',flush=True)
