#!/usr/bin/env python3
"""Offline handover verification. No network requests or API calls."""
from pathlib import Path
import hashlib,json,re
root=Path(__file__).resolve().parent
expected=set()
for line in (root/'MANIFEST.sha256').read_text().splitlines():
 digest,name=line.split('  ',1);relative=Path(name)
 assert not relative.is_absolute() and '..' not in relative.parts,'Unsafe path'
 p=root/relative
 assert p.is_file() and not p.is_symlink(),name
 assert hashlib.sha256(p.read_bytes()).hexdigest()==digest,'Hash mismatch: '+name
 expected.add(name)
actual={str(p.relative_to(root)) for p in root.rglob('*') if p.is_file() and p.name!='MANIFEST.sha256'}
assert actual==expected,'Missing or unexpected files'
for name in expected:
 if name.endswith('.json'):json.loads((root/name).read_text())
spec=json.loads((root/'openapi.json').read_text())
schema=json.loads((root/'schemas/capa-api.schema.json').read_text())
def refs(node,doc):
 if isinstance(node,dict):
  if '$ref' in node:
   assert node['$ref'].startswith('#/'),'External reference not allowed'
   target=doc
   for segment in node['$ref'][2:].split('/'):target=target[segment.replace('~1','/').replace('~0','~')]
  for v in node.values():refs(v,doc)
 elif isinstance(node,list):
  for v in node:refs(v,doc)
refs(spec,spec);refs(schema,schema)
fields=set(schema['$defs']['CapaReport']['properties']);assert len(fields)==37
for name in ['detail-response.json','list-response.json']:
 data=json.loads((root/'examples'/name).read_text())['data']
 for row in data if isinstance(data,list) else [data]:assert set(row)==fields
cfg=json.loads((root/'config/management-backend.example.json').read_text())
assert cfg['LENOG_CAPA_ENABLED'] is False and cfg['templateOnly'] is True
assert cfg['LENOG_CAPA_AUTH_MODE']=='blocked_pending_delegated_auth'
for key in ['LENOG_OPS_CAPA_BASE_URL','LENOG_CAPA_OIDC_ISSUER','LENOG_CAPA_CLIENT_ID','LENOG_CAPA_CREDENTIAL_REFERENCE']:assert cfg[key] is None
patterns=[r'-----BEGIN (?:[A-Z ]+)?PRIVATE KEY-----',r'postgres(?:ql)?://',r'Bearer\s+[A-Za-z0-9_-]{20,}',r'session=[A-Za-z0-9_-]{20,}',r'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}']
for name in expected:
 if name=='verify-package.py':continue
 content=(root/name).read_text()
 for pattern in patterns:assert not re.search(pattern,content),'Credential pattern: '+name
print(f'PASS: {len(expected)} payload files verified; JSON/local references valid; configuration disabled; no blocked credential patterns.')
