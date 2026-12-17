"""Cloudflare Access assertion verification; no independent remote app session.

Only fixed configuration selects issuer, audience and HTTPS key endpoint. JWT
headers are inspected solely for key selection; claims are used only after PyJWT
signature and claim validation. No credentials or identities are logged/stored.
"""
import json
import re
import sys
import threading
from datetime import datetime, timezone
import time
import urllib.request

REMOTE_ORIGIN='https://whoknows.lipstiktubes.uk'
ACCESS_ISSUER='https://broken-shadow-551a.cloudflareaccess.com'
JWKS_URL=ACCESS_ISSUER+'/cdn-cgi/access/certs'
MAX_JWT=16384
MAX_JWKS=131072

# Temporary incident diagnostics: fixed enums only, shared process-wide budget.
_DIAGNOSTIC_REASONS=frozenset(('assertion_missing','header_shape','issuer_audience',
    'expired_or_future','required_claim','jwks_unavailable','signature_invalid',
    'configuration','validation_failed','assertion_duplicate','compact_format',
    'routing_json','routing_algorithm','routing_type','routing_allowlist',
    'routing_identifier','required_temporal','required_binding','required_identity'))
_diagnostic_lock=threading.Lock()
_diagnostic_next=0


def deny(reason):
    global _diagnostic_next
    try:
        with _diagnostic_lock:
            now=time.monotonic()
            if now<_diagnostic_next:return False
            _diagnostic_next=now+30
            # Never interpolate caller data, exceptions, headers or claim names.
            safe=reason if reason in _DIAGNOSTIC_REASONS else 'validation_failed'
            stamp=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
            print(stamp+' access_auth_reason='+safe,file=sys.stderr,flush=True)
    except Exception:
        pass # Logging failure cannot change the authentication decision.
    return False


def unique_object(pairs):
    result={}
    for key,value in pairs:
        if key in result:raise ValueError('Duplicate JSON member')
        result[key]=value
    return result


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):raise ValueError('JWKS redirect refused')


class AccessSession:
    def __init__(self,audience):
        # Import only in remote mode, preserving dependency-free local bootstrap.
        import jwt
        self.jwt=jwt
        self.audience=audience if isinstance(audience,str) and re.fullmatch(r'[0-9a-f]{64}',audience) else None
        self.keys={};self.expires=0;self.next_refresh=0;self.lock=threading.RLock()
        class StrictJWT(jwt.PyJWT):
            def _decode_payload(self,decoded):
                value=json.loads(decoded['payload'],object_pairs_hook=unique_object)
                if not isinstance(value,dict):raise ValueError('JWT claims must be an object')
                return value
        self.decoder=StrictJWT()
    def fetch_jwks(self):
        request=urllib.request.Request(JWKS_URL,headers={'Accept':'application/json'})
        # No proxy-supplied key locations, redirects or unbounded response reads.
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect)
        with opener.open(request,timeout=5) as response:
            if response.status!=200:raise ValueError('JWKS unavailable')
            raw=response.read(MAX_JWKS+1)
        if len(raw)>MAX_JWKS:raise ValueError('JWKS response too large')
        return json.loads(raw,object_pairs_hook=unique_object)
    def refresh(self):
        # On failure invalidate old keys; failure never extends cached validity.
        self.keys={};self.expires=0;self.next_refresh=time.monotonic()+5
        document=self.fetch_jwks()
        entries=document.get('keys') if isinstance(document,dict) else None
        if not isinstance(entries,list) or not 1<=len(entries)<=16:raise ValueError('Invalid JWKS')
        keys={}
        for entry in entries:
            if not isinstance(entry,dict):raise ValueError('Invalid JWK')
            kid=entry.get('kid')
            if not isinstance(kid,str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}',kid) or kid in keys:raise ValueError('Invalid key ID')
            if entry.get('kty')!='RSA' or entry.get('alg')!='RS256' or entry.get('use')!='sig':raise ValueError('Invalid key type')
            if any(k in entry for k in ('d','p','q','dp','dq','qi')):raise ValueError('Private JWK refused')
            key=self.jwt.algorithms.RSAAlgorithm.from_jwk(json.dumps(entry))
            if key.key_size<2048:raise ValueError('Weak RSA key')
            keys[kid]=key
        self.keys=keys;self.expires=time.monotonic()+300
    def permits(self,headers):
        if not self.audience:return deny('configuration')
        stage='header_shape'
        try:
            values=headers.get_all('Cf-Access-Jwt-Assertion',[])
            if not values:return deny('assertion_missing')
            if len(values)!=1:return deny('assertion_duplicate')
            token=values[0]
            if not isinstance(token,str) or len(token)>MAX_JWT or not re.fullmatch(r'[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+',token):return deny('compact_format')
            # Header only, never unsigned claims: reject duplicate routing members.
            stage='routing_json'
            header=json.loads(self.jwt.utils.base64url_decode(token.split('.')[0]),object_pairs_hook=unique_object)
            if not isinstance(header,dict):return deny('routing_json')
            if header.get('alg')!='RS256':return deny('routing_algorithm')
            # RFC 7519 section 5.1: optional; wrong explicit types remain denied.
            if 'typ' in header and header['typ']!='JWT':return deny('routing_type')
            if set(header)-{'alg','kid','typ'}:return deny('routing_allowlist')
            kid=header.get('kid')
            if not isinstance(kid,str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}',kid):return deny('routing_identifier')
            stage='jwks_unavailable'
            with self.lock:
                now=time.monotonic()
                if now>=self.expires:
                    if now<self.next_refresh:return deny('jwks_unavailable')
                    self.refresh()
                elif kid not in self.keys and now>=self.next_refresh:
                    # At most one bounded refresh; cooldown limits attacker-triggered fetches.
                    self.refresh()
                key=self.keys.get(kid)
            if key is None:return deny('signature_invalid')
            stage='validation_failed'
            try:
                claims=self.decoder.decode(token,key,algorithms=['RS256'],issuer=ACCESS_ISSUER,audience=self.audience,
                    options={'require':['exp','nbf','iat','iss','aud','type','sub','email']})
            except (self.jwt.InvalidIssuerError,self.jwt.InvalidAudienceError):
                return deny('issuer_audience')
            except (self.jwt.ExpiredSignatureError,self.jwt.ImmatureSignatureError,self.jwt.InvalidIssuedAtError):
                return deny('expired_or_future')
            except self.jwt.MissingRequiredClaimError as error:
                # Map only known names internally; never print exception or name.
                if error.claim in ('exp','nbf','iat'):return deny('required_temporal')
                if error.claim in ('iss','aud'):return deny('required_binding')
                if error.claim in ('type','sub','email'):return deny('required_identity')
                return deny('required_claim')
            except self.jwt.InvalidSignatureError:
                return deny('signature_invalid')
            stage='required_claim'
            if any(type(claims.get(k)) not in (int,float) for k in ('exp','nbf','iat')):return deny('required_temporal')
            if claims['exp']<=claims['nbf']:return deny('expired_or_future')
            if claims.get('type')!='app' or any(k in claims for k in ('common_name','service_token_id','service_token_status')):return deny('required_identity')
            if not isinstance(claims.get('sub'),str) or not claims['sub'].strip():return deny('required_identity')
            email=claims.get('email')
            if not (isinstance(email,str) and 3<=len(email)<=320 and bool(re.fullmatch(r'[^\s@]+@[^\s@]+',email))):return deny('required_identity')
            return True
        except Exception:
            # Never include raw library exceptions, token, headers or keys in output.
            return deny(stage)
    def close(self):
        with self.lock:self.keys={};self.expires=0;self.audience=None
