import argparse
import subprocess,base64,json,hashlib
from pathlib import Path
profiles={'brave':'BraveSoftware/Brave-Browser','chrome':'google-chrome','chromium':'chromium'}
parser=argparse.ArgumentParser()
parser.add_argument('--browser',choices=profiles,default='brave')
parser.add_argument('--host-dir',type=Path,help='Custom NativeMessagingHosts directory')
args=parser.parse_args()
root=Path(__file__).resolve().parent
ext=root/'extension'
(root/'uploads').mkdir(mode=0o700,exist_ok=True)
manifest=ext/'manifest.json'
if manifest.exists():key=json.loads(manifest.read_text())['key']
else:
    private=subprocess.check_output(['openssl','genpkey','-algorithm','RSA','-pkeyopt','rsa_keygen_bits:2048'],stderr=subprocess.DEVNULL)
    key=base64.b64encode(subprocess.check_output(['openssl','pkey','-pubout','-outform','DER'],input=private)).decode()
eid=''.join(chr(97+int(x,16)) for x in hashlib.sha256(base64.b64decode(key)).hexdigest()[:32])
origin='chrome-extension://'+eid+'/'
(root/'origin').write_text(origin)
icons={str(n):f'icons/{n}.png' for n in (16,24,32,48,64,128,256)}
manifest.write_text(json.dumps(dict(icons=icons,side_panel={'default_path':'panel.html'},manifest_version=3,name='Chatgpt for Chromium',version='3.4.1',key=key,permissions=['activeTab','scripting','nativeMessaging','tabGroups','debugger','sidePanel'],action={'default_icon':icons,'default_title':'Chatgpt for Chromium · Ouvrir le panneau'},background={'service_worker':'worker.js'},commands={'show-panel':{'description':'Ouvrir le panneau','suggested_key':{'default':'Ctrl+Shift+9'}},'toggle-share':{'description':'Partager ou libérer cet onglet','suggested_key':{'default':'Ctrl+Shift+Y'}}}),indent=2))
where=args.host_dir or Path.home()/'.config'/profiles[args.browser]/'NativeMessagingHosts'
where.mkdir(exist_ok=True,parents=True)
for name,script in [('local.brave_codex','bridge.py'),('local.brave_codex_panel','dispatch.py')]:
    path=where/(name+'.json')
    path.write_text(json.dumps(dict(name=name,description='Local Chatgpt for Chromium bridge',type='stdio',path=str(root/script),allowed_origins=[origin]),indent=2))
    print(path)
print(origin)
