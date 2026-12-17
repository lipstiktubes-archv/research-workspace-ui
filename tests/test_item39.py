"""Explicit registered agent selection, offline only."""
import json
from pathlib import Path
import tempfile
import threading
import urllib.request
import urllib.error
import unittest
from unittest.mock import patch, Mock
import server as app

class SelectionTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory(dir='/home/openclaw/.hermes/cache/scratch',prefix='item39-');self.old=app.DB;app.DB=Path(self.tmp.name)/'fixture.sqlite3';app.init_db();app.workspace_catalog()
  with app.project_scope('home'):
   self.a=app.mutate('/api/agents',{'name':'Registered companion','role':'SELECTED ROLE','provider':'claude-code','model':app.MODELS[1],'credential_ref':app.CREDENTIAL,'allowed_tools':[]})
 def tearDown(self):app.DB=self.old;self.tmp.cleanup()
 def project(self,key='project'):
  with app.project_scope('home'):return app.mutate('/api/projects',{'title':'Knowledge','agent_id':self.a['id'],'agent_scope':'home','agent_revision':self.a['revision'],'request_key':key})
 def test_explicit_project_atomic_replay(self):
  with app.project_scope('home'):
   with self.assertRaises(app.Fault):app.mutate('/api/projects',{'title':'No selection'})
   with self.assertRaises(app.Fault):app.mutate('/api/projects',{'title':'Bad','agent_id':self.a['id'],'agent_scope':'other','agent_revision':1})
  p=self.project();self.assertEqual(p,self.project())
  with app.project_scope(p['id']),app.connect() as c:
   a=app.get(c,p['agent_id']);self.assertEqual(a['role'],'SELECTED ROLE');self.assertEqual(a['model'],self.a['model']);self.assertNotEqual(a['id'],self.a['id'])
  with patch.object(app,'save',side_effect=app.Fault('rollback')):
   with self.assertRaises(app.Fault):self.project('rollback')
  self.assertEqual(len(app.workspace_catalog()['projects']),1)
 def test_thread_selection_execution_and_isolation(self):
  p=self.project()
  with app.project_scope(p['id']):
   b=app.mutate('/api/agents',{'name':'Second profile, same engine','role':'SECOND ROLE','provider':'claude-code','model':app.MODELS[0],'credential_ref':app.CREDENTIAL,'allowed_tools':[]})
   t=app.mutate('/api/threads',{'title':'Topic','agent_id':b['id'],'request_key':'topic'})
   self.assertEqual(t,app.mutate('/api/threads',{'title':'Topic','agent_id':b['id'],'request_key':'topic'}))
   with self.assertRaises(app.Fault):app.mutate('/api/threads',{'title':'Foreign','agent_id':self.a['id']})
   with patch('threading.Thread.start',autospec=True) as launch:
    j=app.start_job({'action':'chat','thread_id':t['id'],'agent_id':b['id'],'text':'Offline','idempotency_key':'job'})
   agent=launch.call_args.args[0]._args[1];context=launch.call_args.args[0]._args[2]
   self.assertEqual(j['agent_id'],b['id']);self.assertEqual(j['model_requested'],b['model'])
   app.mutate('/api/jobs/cancel',{'id':j['id']})
   with self.assertRaises(app.Fault):app.start_job({'action':'chat','thread_id':t['id'],'agent_id':p['agent_id'],'text':'Mismatch','idempotency_key':'bad'})
   self.assertEqual(app.read_scope('/api/state')['dedicated_agent_id'],p['agent_id'])
   with app.connect() as c:self.assertEqual(app.get(c,t['id'])['agent_id'],b['id'])
  fake=Mock();fake.pid=999999;fake.returncode=0;fake.communicate.return_value=(json.dumps({'subtype':'success','result':'offline','modelUsage':{b['model']:{'canonicalModel':b['model'],'provider':'firstParty'}}}),'')
  with app.project_scope(p['id']),app.connect() as c:
   j.update(id=app.uid(),state='queued');c.execute('INSERT INTO jobs VALUES(?,?,?,?,?)',(j['id'],p['id'],app.uid(),'queued',app.dump(j)))
  with patch('subprocess.Popen',return_value=fake) as popen:app.run_job(j,agent,context)
  argv=popen.call_args.args[0];self.assertEqual(argv[argv.index('--model')+1],b['model']);self.assertIn('SECOND ROLE',argv[argv.index('--system-prompt')+1])
 def test_validation_and_legacy_no_rewrite(self):
  p=self.project()
  with app.project_scope(p['id']),app.connect() as c:
   t=app.save(c,'thread',{'title':'Legacy'},0);before=list(map(tuple,c.execute('SELECT * FROM revisions')))
  app.init_db();app.workspace_catalog()
  with app.project_scope(p['id']),app.connect() as c:
   self.assertNotIn('agent_id',app.get(c,t['id']));self.assertTrue(all(r in list(map(tuple,c.execute('SELECT * FROM revisions'))) for r in before))
   for field,val in [('provider','codex'),('model','fake')]:
    with self.assertRaises(app.Fault):app.mutate('/api/agents',{**self.a,'id':app.uid(),field:val,'base_revision':0})
 def test_http_selection_guards(self):
  p=self.project();srv=app.ThreadingHTTPServer(('127.0.0.1',0),app.Handler);srv.auth=app.LocalSession(Path(self.tmp.name),srv.server_port)
  cookie=srv.auth.exchange(('capability='+srv.auth._bootstrap).encode()).split(';')[0]
  th=threading.Thread(target=srv.serve_forever,daemon=True);th.start();base=f'http://127.0.0.1:{srv.server_port}'
  def post(path,body):
   req=urllib.request.Request(base+path,data=json.dumps({'request_key':app.uid(),**body}).encode(),headers={'Origin':base,'Cookie':cookie,'Content-Type':'application/json','X-Workspace-Request':'1'})
   try:
    with urllib.request.urlopen(req) as r:return r.status,json.load(r)
   except urllib.error.HTTPError as e:return e.code,json.load(e)
  try:
   self.assertEqual(post('/api/threads',{'project_id':p['id'],'title':'missing'})[0],400)
   self.assertEqual(post('/api/threads',{'project_id':p['id'],'id':app.uid(),'title':'missing with client id'})[0],400)
   self.assertEqual(post('/api/threads',{'project_id':p['id'],'title':'foreign','agent_id':self.a['id']})[0],404)
   self.assertEqual(post('/api/threads',{'project_id':p['id'],'title':'fake','agent_id':p['agent_id'],'model':'fake'})[0],400)
   self.assertEqual(post('/api/projects',{'project_id':'home','title':'stale','agent_scope':'home','agent_id':self.a['id'],'agent_revision':999})[0],409)
   self.assertEqual(post('/api/projects',{'project_id':p['id'],'title':'wrong scope','agent_scope':'home','agent_id':self.a['id'],'agent_revision':1})[0],400)
   body={'project_id':p['id'],'title':'selected','agent_id':p['agent_id'],'request_key':'http-replay'}
   code,t=post('/api/threads',body);self.assertEqual(code,200);self.assertEqual(post('/api/threads',body)[1],t)
   self.assertEqual(post('/api/threads',{**body,'agent_id':self.a['id']})[0],409)
  finally:srv.shutdown();srv.server_close();srv.auth.close();th.join()
if __name__=='__main__':unittest.main(verbosity=2)
