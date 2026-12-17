"""Runner-first creation; isolated SQLite and offline executor acceptance only."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import server as app

class RunnerCreationTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory(dir='/home/openclaw/.hermes/cache/scratch',prefix='item39r2-')
  self.old=app.DB;app.DB=Path(self.tmp.name)/'fixture.sqlite3';app.init_db();app.workspace_catalog()
 def tearDown(self):app.DB=self.old;self.tmp.cleanup()
 def create(self,key='new'):
  with app.project_scope('home'):
   return app.mutate('/api/projects',{'title':'Knowledge','engine_id':'claude-code','model':app.MODELS[1],'request_key':key})
 def test_no_registration_detour_and_atomic_replay(self):
  p=self.create();self.assertEqual(p,self.create())
  with app.project_scope(p['id']),app.connect() as c:
   a=app.get(c,p['agent_id'],'agent');self.assertEqual(a['provider'],'claude-code');self.assertEqual(a['allowed_tools'],[])
   t=app.mutate('/api/threads',{'title':'Topic','engine_id':'claude-code','model':app.MODELS[1]})
   self.assertEqual(t['agent_id'],a['id']);self.assertEqual(len(app.listing(c,'agent')),1)
  with patch.object(app,'save',side_effect=app.Fault('rollback')):
   with self.assertRaises(app.Fault):self.create('rollback')
  self.assertEqual(len(app.workspace_catalog()['projects']),1)
 def test_disabled_executors_fail_closed_without_writes(self):
  for engine in ('codex','hermes','unknown'):
   with app.project_scope('home'),app.connect() as c:
    before=[tuple(r) for r in c.execute('SELECT * FROM objects')]
    for route in ('/api/projects','/api/threads'):
     with self.assertRaises(app.Fault):app.mutate(route,{'title':'No','engine_id':engine,'model':app.MODELS[1]})
    self.assertEqual(before,[tuple(r) for r in c.execute('SELECT * FROM objects')])
  catalog=app.execution_catalog();self.assertEqual([x['id'] for x in catalog if x['enabled']],['claude-code'])
 def test_profiles_are_optional_scoped_version_checked_and_not_mutated(self):
  p=self.create()
  with app.project_scope(p['id']):
   a=app.mutate('/api/agents',{'name':'Review role','role':'SAFE ROLE','provider':'claude-code','model':app.MODELS[0],'credential_ref':app.CREDENTIAL,'allowed_tools':[]})
   with self.assertRaises(app.Fault):app.mutate('/api/threads',{'title':'stale','engine_id':'claude-code','model':app.MODELS[1],'profile_id':a['id'],'agent_revision':99})
  with app.project_scope('home'):
   q=app.mutate('/api/projects',{'title':'Second','engine_id':'claude-code','model':app.MODELS[1],'profile_id':a['id'],'agent_scope':p['id'],'agent_revision':a['revision']})
  with app.project_scope(q['id']),app.connect() as c:
   cloned=app.get(c,q['agent_id'],'agent');self.assertEqual(cloned['role'],'SAFE ROLE');self.assertEqual(cloned['model'],app.MODELS[1])
   with self.assertRaises(app.Fault):app.mutate('/api/threads',{'title':'foreign','engine_id':'claude-code','model':app.MODELS[0],'profile_id':a['id'],'agent_scope':p['id'],'agent_revision':a['revision']})
  with app.project_scope(p['id']),app.connect() as c:self.assertEqual(app.get(c,a['id'],'agent'),a)
 def test_existing_rows_and_revisions_unchanged(self):
  p=self.create()
  with app.project_scope(p['id']),app.connect() as c:
   d=app.save(c,'document',{'title':'Existing','content':'Private fixture only'},0)
   app.save(c,'thread',{'title':'Legacy thread'},0)
   objects=[tuple(r) for r in c.execute('SELECT * FROM objects')];revisions=[tuple(r) for r in c.execute('SELECT * FROM revisions')]
  app.init_db();app.workspace_catalog()
  with app.connect() as c:
   self.assertTrue(all(r in [tuple(x) for x in c.execute('SELECT * FROM objects')] for r in objects))
   self.assertEqual(revisions,[tuple(r) for r in c.execute('SELECT * FROM revisions')])
   self.assertEqual(c.execute('PRAGMA integrity_check').fetchone()[0],'ok')

if __name__=='__main__':unittest.main(verbosity=2)
