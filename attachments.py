"""Attach preselected documents. No filesystem enumeration from the browser."""
import base64, os, stat, hashlib, time, secrets, sys
from pathlib import Path

DIRECTORY = Path(__file__).resolve().parent / 'uploads'
CONFIG = DIRECTORY.parent / 'documents.local'
configured = CONFIG.read_text().strip() if CONFIG.is_file() else ''
CV = Path(configured).expanduser() if configured else None
GRANTS = DIRECTORY.parent/'.approved'
LIMIT = 8 * 1024 * 1024
TYPES = {'.pdf':'application/pdf', '.png':'image/png', '.jpg':'image/jpeg',
         '.jpeg':'image/jpeg', '.txt':'text/plain', '.csv':'text/csv',
         '.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}

def document(path):
    mime=TYPES.get(path.suffix.lower())
    if not mime or not path.is_absolute() or any(p.startswith('.') for p in path.parts):
        raise ValueError('Select an ordinary supported document')
    folder=os.open('/',os.O_RDONLY|os.O_DIRECTORY)
    try:
        for part in path.parts[1:-1]:
            nextfd=os.open(part,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=folder)
            os.close(folder)
            folder=nextfd
        fd=os.open(path.name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=folder)
    finally:
        os.close(folder)
    with os.fdopen(fd,'rb') as f:
        meta=os.fstat(fd)
        if not stat.S_ISREG(meta.st_mode) or meta.st_nlink!=1 or meta.st_uid!=os.getuid():
            raise ValueError('Only regular user-owned documents without links')
        data=f.read(LIMIT+1)
        if not 0<len(data)<=LIMIT: raise ValueError('Document size must be 1 byte to 8 MiB')
    return data,mime

def grant(path):
    data,_=document(path)
    GRANTS.mkdir(mode=0o700,exist_ok=True)
    temp=GRANTS/secrets.token_hex(12)
    temp.write_text(hashlib.sha256(data).hexdigest())
    temp.replace(GRANTS/hashlib.sha256(os.fsencode(path)).hexdigest())

def attachment(filename,manual=False):
    if manual:
        from chooser import choose
        path=choose()
    else:
        if not isinstance(filename,str) or not filename:raise ValueError('Missing filename')
        path=Path(filename).expanduser()
        if not path.is_absolute():path=DIRECTORY/path
    if '..' in path.parts:raise ValueError('Parent path refused')
    allowed=manual or path.is_relative_to(DIRECTORY) or (CV is not None and CV.is_absolute() and CV != Path("/") and path.is_relative_to(CV) and path.suffix.lower() in {'.pdf','.docx'})
    if not allowed:
        approval=GRANTS/hashlib.sha256(os.fsencode(path)).hexdigest()
        if not approval.is_file() or time.time()-approval.stat().st_mtime>1800:
            raise ValueError('File not approved. Use attachments.py with the exact local path.')
        fingerprint=approval.read_text()
        approval.unlink()
    data,mime=document(path)
    if not allowed and fingerprint!=hashlib.sha256(data).hexdigest():
        raise ValueError('Document changed since approval')
    return dict(filename=path.name,mime=mime,data=base64.b64encode(data).decode('ascii'))

if __name__=='__main__':
    if len(sys.argv)!=2:sys.exit('Usage: python3 attachments.py DOCUMENT')
    path=Path(sys.argv[1]).expanduser().absolute()
    grant(path)
    print('Single use grant for 30 minutes:',path)
