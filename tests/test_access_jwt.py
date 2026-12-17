"""Offline generated RSA fixtures; no JWT, key or identity is printed/persisted."""
import http.client
import json
import tempfile
import threading
import time
import unittest
from email.message import Message
from pathlib import Path
from unittest.mock import patch
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
import remote_auth
import server as app

AUD='a'*64
ISSUER='https://broken-shadow-551a.cloudflareaccess.com'

class AccessTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
        cls.other=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    def setUp(self):
        self.jwk=json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(self.key.public_key()))
        self.jwk.update(kid='fixture',alg='RS256',use='sig')
        self.auth=remote_auth.AccessSession(AUD)
        self.fetch=patch.object(self.auth,'fetch_jwks',return_value={'keys':[self.jwk]}).start()
        self.addCleanup(patch.stopall)
    def token(self,changes=None,headers=None,key=None):
        now=int(time.time())
        claims=dict(iss=ISSUER,aud=[AUD],exp=now+120,nbf=now-1,iat=now-1,type='app',sub='fixture-human',email='fixture@example.invalid',identity_nonce='fixture')
        claims.update(changes or {})
        return jwt.encode(claims,key or self.key,algorithm='RS256',headers=headers or {'kid':'fixture'})
    def headers(self,token=None):
        h=Message();h['Cf-Access-Jwt-Assertion']=token or self.token();return h
    def test_valid_without_pairing_and_no_cookie_session(self):
        self.assertTrue(self.auth.permits(self.headers()))
        h=Message();h['Cookie']='CF_Authorization=not-trusted; __Host-rw_session=not-trusted'
        self.assertFalse(self.auth.permits(h))
        self.assertFalse(remote_auth.AccessSession(None).permits(self.headers()))
    def test_negative_claims_signatures_and_identity(self):
        for changes in [{'iss':ISSUER+'/'},{'aud':['b'*64]},{'exp':int(time.time())-1},{'nbf':int(time.time())+120},{'type':'org'},{'sub':''},{'email':''},{'common_name':'service.access'},{'exp':None},{'nbf':None},{'aud':[]},{'exp':True}]:
            with self.subTest(case=list(changes)):
                self.assertFalse(self.auth.permits(self.headers(self.token(changes))))
        self.assertFalse(self.auth.permits(self.headers(self.token(key=self.other))))
        self.assertFalse(self.auth.permits(self.headers(jwt.encode({'iss':ISSUER},key='',algorithm='none'))))
        self.assertFalse(self.auth.permits(self.headers(jwt.encode({'iss':ISSUER},'fixture-only-not-a-real-secret',algorithm='HS256',headers={'kid':'fixture'}))))
    def test_duplicate_oversize_algorithm_and_key_headers(self):
        h=self.headers();h['Cf-Access-Jwt-Assertion']=self.token()
        self.assertFalse(self.auth.permits(h))
        for value in ['x'*16385,'not-a-token',self.token(headers={'kid':'fixture','jku':'https://evil.invalid'}),self.token(headers={'kid':'fixture','crit':['x']})]:
            self.assertFalse(self.auth.permits(self.headers(value)))
    def test_cache_rotation_unknown_kid_once_and_outage(self):
        self.assertTrue(self.auth.permits(self.headers()));self.assertTrue(self.auth.permits(self.headers()))
        self.assertEqual(self.fetch.call_count,1)
        rotated={**self.jwk,'kid':'rotated'};self.fetch.return_value={'keys':[rotated]}
        self.auth.next_refresh=0 # model cooldown having elapsed
        self.assertTrue(self.auth.permits(self.headers(self.token(headers={'kid':'rotated'}))))
        self.assertEqual(self.fetch.call_count,2)
        self.auth.next_refresh=0
        self.assertFalse(self.auth.permits(self.headers(self.token(headers={'kid':'absent'}))))
        self.assertEqual(self.fetch.call_count,3)
        self.assertFalse(self.auth.permits(self.headers(self.token(headers={'kid':'another-absent'}))))
        self.assertEqual(self.fetch.call_count,3)
        self.fetch.side_effect=OSError('offline')
        self.auth.expires=0;self.auth.next_refresh=0
        self.assertFalse(self.auth.permits(self.headers()))
    def test_signed_duplicate_claims_and_missing_required_claims(self):
        claims=self.auth.jwt.decode(self.token(),self.key.public_key(),algorithms=['RS256'],audience=AUD,issuer=ISSUER)
        duplicate=json.dumps(claims)[:-1]+',"aud":["'+AUD+'"]}'
        token=jwt.api_jws.encode(duplicate.encode(),self.key,algorithm='RS256',headers={'kid':'fixture'})
        self.assertFalse(self.auth.permits(self.headers(token)))
        for field in ('exp','nbf','iat','iss','aud','type','sub','email'):
            missing={k:v for k,v in claims.items() if k!=field}
            token=jwt.encode(missing,self.key,algorithm='RS256',headers={'kid':'fixture'})
            self.assertFalse(self.auth.permits(self.headers(token)))
    def test_jwks_constraints_and_response_bounds(self):
        from unittest.mock import MagicMock
        for keys in [[],[self.jwk,self.jwk],[{**self.jwk,'kty':'EC'}],[{**self.jwk,'alg':'HS256'}],[{**self.jwk,'use':'enc'}]]:
            self.auth.expires=0;self.auth.next_refresh=0;self.fetch.return_value={'keys':keys}
            self.assertFalse(self.auth.permits(self.headers()))
        # Exercise the actual fixed URL/timeout/size-bound transport seam offline.
        response=MagicMock();response.__enter__.return_value=response;response.status=200
        response.read.return_value=b'x'*(remote_auth.MAX_JWKS+1)
        opener=MagicMock();opener.open.return_value=response
        with patch('remote_auth.urllib.request.build_opener',return_value=opener):
            with self.assertRaises(ValueError):remote_auth.AccessSession.fetch_jwks(self.auth)
        args,kw=opener.open.call_args
        self.assertEqual(args[0].full_url,remote_auth.JWKS_URL);self.assertEqual(kw['timeout'],5)
        response.read.assert_called_once_with(remote_auth.MAX_JWKS+1)
    def test_http_autoentry_save_restore_and_guards(self):
        # Fixture DB only; never initialize the operational DB.
        scratch=Path(__import__('os').environ['TMPDIR'])
        with tempfile.TemporaryDirectory(prefix='access-test-',dir=scratch) as folder:
            old=app.DB;app.DB=Path(folder)/'fixture.sqlite3';app.init_db()
            srv=app.ThreadingHTTPServer(('127.0.0.1',0),app.Handler);srv.remote_origin=remote_auth.REMOTE_ORIGIN;srv.auth=self.auth
            thread=threading.Thread(target=srv.serve_forever,daemon=True);thread.start()
            def request(path='/',body=None,token=True,extra=None):
                c=http.client.HTTPConnection('127.0.0.1',srv.server_port,timeout=5)
                h={'Host':'whoknows.lipstiktubes.uk','Origin':remote_auth.REMOTE_ORIGIN}
                if token:h['Cf-Access-Jwt-Assertion']=self.token()
                if body is not None:h.update({'Content-Type':'application/json','X-Workspace-Request':'1'})
                h.update(extra or {});c.request('POST' if body is not None else 'GET',path,json.dumps(body) if body is not None else None,h)
                r=c.getresponse();result=r.status,dict(r.getheaders()),r.read();c.close();return result
            try:
                self.assertEqual(request()[0],200)
                self.assertEqual(request(token=False)[0],401)
                self.assertEqual(request('/api/state',token=False,extra={'Cookie':'CF_Authorization=untrusted; __Host-rw_session=untrusted','Cf-Access-Authenticated-User-Email':'owner@example.invalid','X-Forwarded-Host':'whoknows.lipstiktubes.uk'})[0],401)
                self.assertEqual(request('/api/state',extra={'cf-access-jwt-assertion':self.token()})[0],401)
                self.assertEqual(request('/login')[0],303)
                self.assertEqual(request('/session/start',{})[0],404)
                # v39 requires an explicit registered agent; JWT/Host/Origin guards unchanged.
                _,_,agent=request('/api/agents',{'project_id':'home','name':'fixture','role':'fixture','provider':'claude-code','model':app.MODEL,'credential_ref':app.CREDENTIAL,'allowed_tools':[],'request_key':'agent-fixture'})
                a=json.loads(agent)
                created,_,project=request('/api/projects',{'project_id':'home','title':'fixture project','agent_scope':'home','agent_id':a['id'],'agent_revision':a['revision'],'request_key':'project-fixture'})
                self.assertEqual(created,200)
                scope_id=json.loads(project)['id']
                body={'project_id':scope_id,'title':'fixture','content':'restored','request_key':'fixture'}
                status,_,data=request('/api/documents',body);self.assertEqual(status,200)
                self.assertEqual(request('/api/documents',body)[2],data)
                self.assertEqual(json.loads(request('/api/state?project_id='+scope_id)[2])['documents'][0]['content'],'restored')
                self.assertEqual(request('/api/documents',{**body,'request_key':'conflict','id':json.loads(data)['id'],'base_revision':0})[0],409)
                self.assertEqual(request('/api/documents',body,extra={'Origin':'https://evil.invalid'})[0],403)
                self.assertEqual(request('/api/documents',body,extra={'origin':remote_auth.REMOTE_ORIGIN})[0],403)
                self.assertEqual(request('/api/documents',body,extra={'X-Workspace-Request':''})[0],403)
                self.assertEqual(request('/api/documents',body,extra={'Content-Type':'text/plain'})[0],415)
                self.assertEqual(request('/api/documents',body,extra={'Content-Length':'250001'})[0],413)
                self.assertEqual(request(extra={'Host':'evil.invalid'})[0],403)
                self.assertEqual(request(extra={'host':'whoknows.lipstiktubes.uk'})[0],403)
                self.assertIn("frame-ancestors 'none'",request()[1]['Content-Security-Policy'])
                self.assertEqual(json.loads(request('/session/logout',{})[2])['logout_url'],'/cdn-cgi/access/logout')
            finally:
                srv.shutdown();srv.server_close();thread.join();app.DB=old

if __name__=='__main__':unittest.main()
