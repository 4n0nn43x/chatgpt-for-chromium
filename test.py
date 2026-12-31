import subprocess as sp,os,time,tempfile,ctypes,threading,http.server,json,signal
from pathlib import Path
import bridge
assert os.environ.get('BRAVE_TEST_DISPLAY')==os.environ['DISPLAY'] and os.environ['DISPLAY']!=':0'
if Path(bridge.SOCK).exists():
 import fcntl
 with open(bridge.STATE/'lock') as lock:
  fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
class Handler(http.server.BaseHTTPRequestHandler):
 def do_POST(self):
  assert self.path=='/attachment'
  self.server.received=self.rfile.read(int(self.headers['Content-Length']))
  self.send_response(204);self.end_headers()
 def do_GET(self):
  self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers()
  if self.path=='/workspace':
   self.wfile.write(f"""<button onclick="document.title=event.isTrusted?'native':'synthetic'">Check</button>
    <iframe src="http://localhost:{server.server_port}/application"></iframe>
    <a target="_blank" rel="noopener" href="/application">Apply now</a>
    <script>console.error("work-test token=do-not-keep");fetch('/pixel?private=hidden')</script>""".encode())
   return
  if self.path=='/resume':
   self.wfile.write(b"""<title>CV</title><input autofocus oninput="document.title='typing'">
   <button onclick="setTimeout(()=>location.href='about:blank',100)">Continue</button>""")
   return
  if self.path=='/application':
   self.wfile.write(b"""<label>Email<input></label><input type=file accept=".txt" onchange="document.title=this.files[0].name;fetch('/attachment',{method:'POST',body:this.files[0]})">
   <button onclick="document.title='clicked'">Save</button>
   <div style="height:80px;background:teal" onmousemove="if(event.buttons===1)document.title='dragging'" onmouseup="if(document.title==='dragging')document.title='dropped'">Drag</div>""")
   return
  self.wfile.write(b'<input placeholder="Job"><input type="password"><button onclick="document.title=document.querySelector(\'input\').value">Go</button><select><option>Office</option><option>Remote</option></select><iframe src="/application" style="width:700px;height:220px"></iframe>')
server=http.server.HTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
x=ctypes.CDLL('libX11.so.6')
xt=ctypes.CDLL('libXtst.so.6')
x.XOpenDisplay.restype=ctypes.c_void_p
d=ctypes.c_void_p(x.XOpenDisplay(None))
assert d
def key():
 for code in [37,50,29,-29,-50,-37]:xt.XTestFakeKeyEvent(d,abs(code),int(code>0),0)
 x.XFlush(d)
def panel_key():
 for code in [37,50,18,-18,-50,-37]:xt.XTestFakeKeyEvent(d,abs(code),int(code>0),0)
 x.XFlush(d)
def shot(name):
 time.sleep(2)
 sp.run(['import','-window','root',name],check=True)
def tap(xpos,ypos):
 xt.XTestFakeMotionEvent(d,0,xpos,ypos,0)
 for down in (1,0):xt.XTestFakeButtonEvent(d,1,down,0)
 x.XFlush(d)
 time.sleep(.6)
def call(name,**args):
 req={'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':name,'arguments':args}}
 out=sp.check_output(['./bridge.py'],input=json.dumps(req)+'\n',text=True)
 content=json.loads(out)['result']['content']
 if name=='screenshot' and len(content)>1:
  import base64
  assert content[1]['type']=='image' and base64.b64decode(content[1]['data']).startswith(bytes([255,216]))
 result=json.loads(content[0]['text']);print(name,str(result)[:85],flush=True);return result
public=os.environ.get('PUBLIC_TEST')
urls={'selenium':'https://www.selenium.dev/selenium/web/web-form.html',
      'ritual':'https://job-boards.greenhouse.io/ritual/jobs/4135918007'}
url=urls[public] if public else 'http://127.0.0.1:'+str(server.server_port)
with tempfile.TemporaryDirectory() as tmp:
 import shutil
 shutil.copytree(Path.home()/'.config/BraveSoftware/Brave-Browser/NativeMessagingHosts',Path(tmp)/'NativeMessagingHosts',ignore=lambda d,files:[f for f in files if f!='local.brave_codex.json'])
 log=open(tmp+'/log','w')
 p=sp.Popen(['brave-browser','--user-data-dir='+tmp,'--ozone-platform=x11','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--enable-logging=stderr','--v=1','--disable-extensions-except='+str(Path('extension').resolve()),'--load-extension='+str(Path('extension').resolve()),url],stderr=log,stdout=log,start_new_session=True)
 try:
  time.sleep(9 if public else 5)
  print(sp.getoutput("xwininfo -root -tree | head -9"))
  if not public:xt.XTestFakeMotionEvent(d,0,360,350,0);xt.XTestFakeButtonEvent(d,1,1,0);xt.XTestFakeButtonEvent(d,1,0,0);x.XFlush(d);time.sleep(.3)
  key();time.sleep(2)
  if not Path(bridge.SOCK).exists():
   print([l[:200] for l in Path(tmp+'/log').read_text().splitlines() if 'nkkklj' in l.lower() or 'native_messag' in l.lower()][-6:])
  tab=call('tabs')['tabs'][0]['tab']
  assert 'error' in call('preview',tab=tab,token='expired',styles={'color':'red'})
  if os.environ.get('RECONNECT_TEST'):
   import socket,struct
   with socket.socket(socket.AF_UNIX) as client:
    client.connect(bridge.SOCK)
    pid,uid,_=struct.unpack('3i',client.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
    assert uid==os.getuid() and str(Path('bridge.py').resolve()).encode() in Path(f'/proc/{pid}/cmdline').read_bytes().split(bytes([0]))
    ancestor=pid
    while ancestor>1 and ancestor!=p.pid:
     ancestor=int(Path(f'/proc/{ancestor}/status').read_text().split('PPid:')[1].split()[0])
    assert ancestor==p.pid
    os.kill(pid,signal.SIGTERM)
   for _ in range(20):
    time.sleep(.3)
    if call('tabs').get('tabs'):break
   assert call('tabs')['tabs'][0]['tab']==tab
   print('Native host reconnect verified',flush=True)
  if os.environ.get('PANEL_TEST'):
   call('navigate',tab=tab,url=url+'/workspace')
   time.sleep(1)
   panel_key()
   shot('panel-screen.png')
   tap(1020,454)
   assert 'Lecture seule' in call('click',tab=tab,ref=1).get('error','')
   assert call('read',tab=tab)['controls']
   tap(1026,184)
   shot('panel-light.png')
   tap(983,511)
   shot('panel-network.png')
   tap(730,511)
   tap(1020,454)
   assert call('click',tab=tab,ref=0)['ok']
   tap(994,564)
   assert call('tabs')['tabs']==[]
   print('Panel UI tested')
   raise SystemExit(0)
  if public:
   for attempt in range(12):
    page=call('read',tab=tab)
    if page.get('controls') and any(e['type']=='file' for e in page['controls']):break
    time.sleep(1)
   print(page.get('title'),len(page.get('controls',[])))
   assert any(e['type']=='file' for e in page['controls'])
   assert call('screenshot',tab=tab)['imageWidth']>100
   if public=='selenium':
    field=next(e for e in page['controls'] if e['type']=='text')
    assert call('fill',tab=tab,ref=field['ref'],text='Example')['ok']
    field=next(e for e in page['controls'] if e['type']=='file')
    with tempfile.NamedTemporaryFile(dir='uploads',suffix='.txt') as f:
     f.write(b'Demo');f.flush()
     assert call('upload',tab=tab,ref=field['ref'],filename=Path(f.name).name)['bytes']==4
   assert call('release',tab=tab)['released']
   raise SystemExit(0)
  assert len(call('read',tab=tab)['controls'])==3
  assert call('find',tab=tab,query='remote')['matches']
  assert 'error' in call('select',tab=tab,ref=2,label='Rem')
  assert call('select',tab=tab,ref=2,label='Remote')['ok']
  assert call('fill',tab=tab,ref=0,text='Test')['ok']
  assert call('click',tab=tab,ref=1)['ok']
  assert call('read',tab=tab)['title']=='Test'
  frames=call('frames',tab=tab)['frames']
  frame=next(f['frame'] for f in frames if not f['main'])
  target=dict(tab=tab,frame=frame)
  fields=call('read',**target)['controls']
  assert call('fill',**target,ref=0,text='test@example.org')['ok']
  assert 'error' in call('upload',**target,ref=1,filename='../README.md')
  with tempfile.NamedTemporaryFile(dir='uploads',suffix='.txt') as f:
   f.write(b'synthetic test');f.flush()
   filename=Path(f.name).name
   assert call('upload',**target,ref=1,filename=filename)['attached']==filename
   assert call('read',**target)['title']==filename
   assert server.received==b'synthetic test'
   print('Local HTTP upload verified byte for byte')
  assert call('screenshot',tab=tab)['imageWidth']>100
  b=fields[2]['box']
  coords=dict(x=b['x']+4,y=b['y']+4)
  for action in ['move','click']:
   assert call('mouse',**target,action=action,**coords)['ok']
  assert call('read',**target)['title']=='clicked'
  assert call('drag',**target,x=20,y=70,toX=120,toY=90)['ok']
  assert call('read',**target)['title']=='dropped'
  child=call('open',tab=tab,url=url+'/workspace')['tab']
  time.sleep(1.2)
  items=call('tabs')['tabs']
  assert len(items)==2 and items[0]['group']==items[1]['group']
  same=call('open',tab=tab,url=url+'/workspace')
  assert same['reused'] and same['tab']==child
  assert len(call('tabs')['tabs'])==2
  assert call('activate',tab=child)['active']==child
  frames=call('frames',tab=child)['frames']
  print('Frames',frames)
  other=next(f for f in frames if 'localhost' in f['origin'])
  cross=dict(tab=child,frame=other['frame'])
  assert call('read',**cross)['controls'][0]['label']=='Email'
  assert call('fill',**cross,ref=0,text='test@example.org')['ok']
  import attachments
  with tempfile.NamedTemporaryFile(suffix='.txt') as f:
   f.write(b'single use demo');f.flush()
   assert 'error' in call('upload',**cross,ref=1,filename=f.name)
   attachments.grant(Path(f.name))
   assert call('upload',**cross,ref=1,filename=f.name)['bytes']==15
   assert 'error' in call('upload',**cross,ref=1,filename=f.name)
   assert server.received==b'single use demo'
  assert 'error' in call('read',tab=child,frame='bogus')
  log=call('console',tab=child)['entries']
  assert 'work-test' in str(log) and 'do-not-keep' not in str(log)
  net=call('network',tab=child)['entries']
  assert any(r.get('status')==200 for r in net) and 'hidden' not in str(net)
  assert all(set(r)<=set(('origin','type','status','method','time','failed')) for r in net)
  button=call('read',tab=child)['controls'][0]['box']
  assert call('mouse',tab=child,x=button['x']+6,y=button['y']+6,action='click')['ok']
  assert call('read',tab=child)['title']=='native'
  link=next(c for c in call('read',tab=child)['controls'] if c['label']=='Apply now')
  assert call('click',tab=child,ref=link['ref'])['ok']
  for _ in range(12):
   time.sleep(.3)
   opened=[x for x in call('tabs')['tabs'] if x['tab'] not in (tab,child)]
   if opened:break
  assert len(opened)==1 and opened[0]['group']==items[0]['group'],opened
  popup=opened[0]['tab']
  assert call('read',tab=popup)['controls'][0]['label']=='Email'
  assert call('release',tab=popup)['released']
  assert len(call('tabs')['tabs'])==2
  assert 'error' in call('read',tab=popup)
  assert call('activate',tab=child)['active']==child
  assert call('navigate',tab=child,url=url+'/application')['navigating']
  time.sleep(.5)
  assert call('read',tab=child)['controls'][0]['label']=='Email'
  assert call('navigate',tab=child,url=url+'/resume')['navigating']
  time.sleep(.7)
  for code in (38,-38):xt.XTestFakeKeyEvent(d,abs(code),int(code>0),0)
  x.XFlush(d);time.sleep(.4)
  assert call('read',tab=child)['title']=='typing'
  assert call('click',tab=child,ref=1)['ok']
  time.sleep(.6)
  assert 'error' in call('read',tab=child)
  for code in (64,113,-113,-64):xt.XTestFakeKeyEvent(d,abs(code),int(code>0),0)
  x.XFlush(d);time.sleep(1)
  assert call('read',tab=child)['controls'][1]['label']=='Continue'
  key();time.sleep(.5)
  assert all(t['tab']!=child for t in call('tabs')['tabs'])
  key();time.sleep(.7)
  assert call('read',tab=child)['controls'][1]['label']=='Continue'
  assert call('clear_logs',tab=child)['cleared']
  assert call('console',tab=child)['entries']==[]
  stale=call('open',tab=tab,foreground=True,url=url+'/workspace')['tab']
  time.sleep(.8)
  assert call('read',tab=stale)['title']==''
  assert call('click',tab=stale,ref=0)['ok']
  title=call('read',tab=stale)['title']
  assert title and 'error' in call('close',tab=stale,title=title)
  assert call('activate',tab=tab)['active']==tab
  assert 'error' in call('close',tab=stale,title='wrong')
  assert call('close',tab=stale,title=title)['closed']==stale
  assert all(x['tab']!=stale for x in call('tabs')['tabs'])
  extra=call('open',tab=tab,fresh=True,url=url+'/application')['tab']
  assert extra!=child
  assert call('ungroup',tab=extra)['released']==extra
  assert 'error' in call('read',tab=extra)
  assert len(call('tabs')['tabs'])==2
  assert call('group_stop',tab=tab)['released']==2
  assert call('tabs')['tabs']==[]
  assert 'error' in call('read',tab=child)
  time.sleep(.4)
  assert 'error' in call('read',tab=tab)
 finally:
  if p.poll() is None:os.killpg(p.pid,signal.SIGTERM)
  p.wait();time.sleep(.7)
