import json,sys,subprocess
d=json.load(open('lines.json'))
keys=[k for g in d.values() for k in g]
B='https://d8j0ntlcm91z4.cloudfront.net/user_3L5ba31zFcnITnl6pYpa6g0lIJg/'
for a in sys.argv[1:]:
  i,f=a.split('=')
  r=subprocess.run(['curl','-sf','-o',f'raw/voice/{keys[int(i)]}.mp3',B+f]); print(keys[int(i)], 'ok' if r.returncode==0 else 'FAIL')
