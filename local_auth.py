"""Per-run loopback capability bootstrap; credentials never appear in JSON/logs/URLs."""
import hmac
from http.cookies import SimpleCookie, CookieError
import os
from pathlib import Path
import secrets
import urllib.parse
import uuid

class LocalSession:
    def __init__(self,parent,port):
        self.port=port;self.name='rw_session_'+str(port)
        self._bootstrap=secrets.token_urlsafe(32);self._session=secrets.token_urlsafe(32)
        self.directory=Path(parent)/('.session-'+str(os.getpid())+'-'+uuid.uuid4().hex)
        self.directory.mkdir(mode=0o700)
        self.path=self.directory/'open.html'
        page=('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="referrer" content="no-referrer">'
              '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; form-action http://127.0.0.1:'+str(port)+'; base-uri \'none\'">'
              '<title>연구 작업공간 연결</title><h1>로컬 연구 작업공간 연결</h1>'
              '<p>이 파일은 현재 OS 사용자 전용입니다. 공유하거나 웹에 올리지 마세요.</p>'
              '<form method="post" action="http://127.0.0.1:'+str(port)+'/session">'
              '<input type="hidden" name="capability" value="'+self._bootstrap+'">'
              '<button type="submit">작업공간 열기</button></form></html>')
        fd=os.open(self.path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,'w') as stream:stream.write(page)
    def permits(self,header):
        try:
            cookies=SimpleCookie();cookies.load(header or '')
            value=cookies[self.name].value
            return hmac.compare_digest(value,self._session)
        except (KeyError,ValueError,CookieError):return False
    def exchange(self,body):
        try:
            fields=urllib.parse.parse_qs(body.decode('ascii'),strict_parsing=True)
            if set(fields)!={'capability'} or len(fields['capability'])!=1:return None
            if not hmac.compare_digest(fields['capability'][0],self._bootstrap):return None
        except (UnicodeError,ValueError):return None
        return self.name+'='+self._session+'; HttpOnly; SameSite=Strict; Path=/'
    def close(self):
        self._bootstrap='';self._session=''
        self.path.unlink(missing_ok=True)
        try:self.directory.rmdir()
        except OSError:pass
