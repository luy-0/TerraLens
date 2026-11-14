"""Read-only SQLite VFS over HTTP Range, with a bounded-block disk cache.
Only fetches database index pages and tile payload pages requested by SQLite.
Requires apsw and requests. No full-file download or prefetch.
"""
import hashlib
import time
import uuid
from pathlib import Path
import apsw
import requests

class RemoteFile:
    def __init__(self, url, size, cache):
        self.url, self.size, self.cache = url, size, cache
        self.session = requests.Session()
        self.blocksize = 65536
        self.downloaded = 0
    def xFileSize(self): return self.size
    def xRead(self, amount, offset):
        result = bytearray()
        while len(result) < amount:
            position = offset + len(result)
            block = position // self.blocksize
            path = self.cache / str(block)
            if not path.exists():
                start = block * self.blocksize
                end = min(start+self.blocksize, self.size)-1
                for attempt in range(6):
                    try:
                        response = self.session.get(self.url, headers={'Range': f'bytes={start}-{end}'}, timeout=(15,120))
                        response.raise_for_status()
                        expected = f'bytes {start}-{end}/{self.size}'
                        if response.status_code != 206 or response.headers.get('Content-Range') != expected or len(response.content) != end-start+1:
                            raise RuntimeError('Invalid HTTP Range response')
                        temporary = path.with_suffix('.'+uuid.uuid4().hex+'.tmp')
                        temporary.write_bytes(response.content)
                        temporary.replace(path)
                        self.downloaded += len(response.content)
                        break
                    except Exception:
                        if attempt == 5: raise
                        time.sleep(min(2**attempt,30))
            data = path.read_bytes()
            part = data[position % self.blocksize:position % self.blocksize + amount-len(result)]
            if not part: raise apsw.IOError('Unexpected end of remote database')
            result.extend(part)
        return bytes(result)
    def xClose(self): self.session.close()
    def xLock(self, *args): pass
    def xUnlock(self, *args): pass
    def xCheckReservedLock(self): return False
    def xFileControl(self, *args): return False
    def xSectorSize(self): return 4096
    def xDeviceCharacteristics(self): return apsw.SQLITE_IOCAP_IMMUTABLE

class RemoteVFS(apsw.VFS):
    def __init__(self, url, size, cache):
        self.url, self.size, self.cache = url,size,Path(cache)
        self.cache.mkdir(parents=True,exist_ok=True)
        self.name = 'terralens-http-'+uuid.uuid4().hex
        super().__init__(self.name,'')
    def xOpen(self, name, flags): return RemoteFile(self.url,self.size,self.cache)

def connect(url, size, cache):
    vfs = RemoteVFS(url,size,cache)
    db = apsw.Connection('remote',flags=apsw.SQLITE_OPEN_READONLY,vfs=vfs.name)
    db.execute('PRAGMA cache_size=-16384')
    return db,vfs
