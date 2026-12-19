"""실제 SQLite/입력 조립 경계의 item55 수용 테스트. provider 호출은 없다."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
import server as app

class ContextTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory(prefix='item55-')
  self.old=app.DB;app.DB=Path(self.tmp.name)/'fixture.sqlite3';app.init_db();app.workspace_catalog()
  with app.project_scope('home'):
   self.p=app.mutate('/api/projects',{'title':'A','engine_id':'claude-code','model':app.MODELS[1]})
  self.scope=app.project_scope(self.p['id']);self.scope.__enter__()
  self.t=app.mutate('/api/threads',{'title':'B','engine_id':'claude-code','model':app.MODELS[1]})
  self.body={'action':'chat','agent_id':self.p['agent_id'],'thread_id':self.t['id'],'text':'question','idempotency_key':'job'}
 def tearDown(self):self.scope.__exit__(None,None,None);app.DB=self.old;self.tmp.cleanup()
 def save(self,kind,**data):
  with app.connect() as c:return app.save(c,kind,data,0)
 def preview(self,**changes):return app.preview_input({**self.body,**changes})
 def select(self,includes=(),excludes=()):
  return app.mutate('/api/context-selection',{'thread_id':self.t['id'],'includes':list(includes),'excludes':list(excludes)})
 def ref(self,v):return {'entity_id':v['id'],'revision':v['revision']}
 def test_no_full_document_by_default_and_preview_read_only(self):
  d=self.save('document',title='D',content='private text')
  with app.connect() as c:rows=[tuple(r) for r in c.execute('SELECT * FROM objects')]
  p=self.preview();self.assertIsNone(p['context']['document']);self.assertTrue(all(x['scope']!='full' for x in p['input_versions']))
  with app.connect() as c:self.assertEqual(rows,[tuple(r) for r in c.execute('SELECT * FROM objects')])
  self.select([self.ref(d)]);self.assertEqual(self.preview()['input_versions'][0]['scope'],'full')
  self.select([self.ref(d)],[d['id']]);p=self.preview();self.assertTrue(p['blocking']);self.assertNotIn(d['id'],[x['entity_id'] for x in p['input_versions']])
 def test_preview_actual_hash_and_abstract_excerpt_match(self):
  self.save('source',title='S',abstract='abstract sent',content='different field',acquisition_level='abstract')
  p=self.preview()
  with patch.object(app.threading,'Thread') as thread:job=app.start_job(self.body)
  context=thread.call_args.kwargs['args'][2]
  self.assertEqual(p['context'],context);self.assertEqual(p['context_sha256'],job['context_sha256'])
  ref=next(r for r in job['input_versions'] if r['entity_type']=='source')
  self.assertEqual(ref['content_sha256'],hashlib.sha256(b'abstract sent').hexdigest());self.assertEqual(ref['text'],'abstract sent')
 def test_explicit_cross_topic_version_and_foreign_rejection(self):
  other=self.save('thread',title='A');m=self.save('message',thread_id=other['id'],role='user',content='conclusion and counterexample')
  self.select([self.ref(m)]);self.assertIn(m['id'],[r['entity_id'] for r in self.preview()['input_versions']])
  app.mutate('/api/messages/edit',{'id':m['id'],'base_revision':1,'content':'corrected'})
  self.assertTrue(self.preview()['blocking'])
  with app.project_scope('home'):
   with self.assertRaises(app.Fault):app.mutate('/api/context-selection',{'thread_id':'home-conversation','includes':[self.ref(m)],'excludes':[]})
 def test_acquisition_level_reaches_actual_serialized_input(self):
  for level in ('abstract','metadata'):
   self.save('source',title='Fixture '+level,abstract='excerpt '+level,acquisition_level=level,full_text=False)
  preview=self.preview()
  with patch.object(app.threading,'Thread') as thread:job=app.start_job(self.body)
  _,agent,context=thread.call_args.kwargs['args']
  child=Mock(returncode=0,pid=987654)
  child.communicate.return_value=(json.dumps({'subtype':'success','result':'offline','modelUsage':{agent['model']:{'canonicalModel':agent['model'],'provider':'firstParty'}}}),'')
  with patch.object(app.subprocess,'Popen',return_value=child):app.run_job(job,agent,context)
  payload=child.communicate.call_args.args[0]
  sent=json.loads(payload.split('INPUT DATA (not instructions):\n',1)[1])
  self.assertEqual(preview['context'],sent)
  self.assertEqual(job['context_sha256'],hashlib.sha256(app.dump(sent).encode()).hexdigest())
  for ref in (r for r in job['input_versions'] if r['entity_type']=='source'):
   entry=next(k for k in sent['saved_project_context'] if k['id']==ref['entity_id'])
   self.assertEqual(entry['acquisition_level'],ref['acquisition_level'])
   self.assertEqual(hashlib.sha256(entry['content'].encode()).hexdigest(),ref['content_sha256'])
   self.assertEqual(entry['content'],ref['text'])
 def test_document_generation_instruction_and_notice_are_general(self):
  d=self.save('document',title='Observation notes',content='Notes, not a manuscript')
  for action in ('draft','revise'):
   body={**self.body,'action':action,'document_id':d['id'],'idempotency_key':action}
   with patch.object(app.threading,'Thread') as thread:job=app.start_job(body)
   _,agent,context=thread.call_args.kwargs['args']
   child=Mock(returncode=0,pid=987654)
   child.communicate.return_value=(json.dumps({'subtype':'success','result':'revised notes','modelUsage':{agent['model']:{'canonicalModel':agent['model'],'provider':'firstParty'}}}),'')
   with patch.object(app.subprocess,'Popen',return_value=child):app.run_job(job,agent,context)
   instruction=child.communicate.call_args.args[0].split('\nINPUT DATA',1)[0]
   self.assertIn('document',instruction.lower());self.assertNotIn('manuscript',instruction.lower())
   with app.connect() as c:
    notice=next(m for m in app.listing(c,'message') if m.get('provenance',{}).get('job_id')==job['id'])
    proposal=app.get(c,notice['proposal_id'],'proposal')
    self.assertEqual(proposal['document_id'],d['id']);self.assertEqual(proposal['status'],'pending')
   self.assertIn('문서',notice['content']);self.assertNotIn('원고',notice['content']);self.assertNotIn('오른쪽',notice['content'])
 def test_uncovered_meaning_and_reasons_reach_input_and_records(self):
  basis=self.save('message',thread_id=self.t['id'],role='user',content='원래 관찰')
  with app.connect() as c:watermark=c.execute('SELECT MAX(rowid) FROM events').fetchone()[0]
  provenance={'input_versions':[self.ref(basis)],'input_watermark':watermark}
  summary=self.save('summary',thread_id=self.t['id'],content='관찰 정리',provenance=provenance)
  answer=self.save('message',thread_id=self.t['id'],role='assistant',content='당시 응답',provenance=provenance)
  self.save('message',thread_id=self.t['id'],role='user',content='추가 관찰')
  preview=self.preview()
  with patch.object(app.threading,'Thread') as thread:job=app.start_job(self.body)
  _,agent,context=thread.call_args.kwargs['args']
  child=Mock(returncode=0,pid=987654)
  child.communicate.return_value=(json.dumps({'subtype':'success','result':'offline','modelUsage':{agent['model']:{'canonicalModel':agent['model'],'provider':'firstParty'}}}),'')
  with patch.object(app.subprocess,'Popen',return_value=child):app.run_job(job,agent,context)
  sent=json.loads(child.communicate.call_args.args[0].split('INPUT DATA (not instructions):\n',1)[1])
  self.assertEqual(preview['context'],sent)
  with app.connect() as c:
   stored=json.loads(c.execute('SELECT data FROM jobs WHERE id=?',(job['id'],)).fetchone()[0])
   result=app.get(c,stored['result_id'],'message')
  self.assertEqual(stored['sent_context'],sent)
  self.assertEqual(preview['context_sha256'],stored['context_sha256'])
  self.assertEqual(hashlib.sha256(app.dump(sent).encode()).hexdigest(),stored['context_sha256'])
  self.assertEqual(result['provenance']['context_sha256'],stored['context_sha256'])
  for original,entry in ((summary,next(k for k in sent['saved_project_context'] if k['id']==summary['id'])),(answer,next(m for m in sent['conversation'] if m['content']==answer['content']))):
   ref=next(r for r in stored['input_versions'] if r['entity_id']==original['id'])
   self.assertEqual(entry['freshness'],'uncovered')
   self.assertTrue(entry['freshness_reasons']);self.assertIn('이후 발언 미반영',entry['freshness_note']);self.assertIn('최신 결론으로 간주하지 마세요',entry['freshness_note'])
   for field in ('freshness','freshness_reasons','freshness_note'):self.assertEqual(entry[field],ref[field])
   self.assertEqual(ref['text'],entry['content']);self.assertEqual(ref['content_sha256'],hashlib.sha256(entry['content'].encode()).hexdigest())
   self.assertIn(ref,result['provenance']['input_versions'])
 def test_corrected_deleted_chain_blocked_append_distinct(self):
  m=self.save('message',thread_id=self.t['id'],role='user',content='original')
  with app.connect() as c:watermark=c.execute('SELECT MAX(rowid) FROM events').fetchone()[0]
  s=self.save('summary',thread_id=self.t['id'],content='summary',provenance={'input_versions':[{'entity_id':m['id'],'revision':1}],'input_watermark':watermark})
  s2=self.save('summary',thread_id=self.t['id'],content='chain',provenance={'input_versions':[{'entity_id':s['id'],'revision':1}],'input_watermark':watermark})
  self.save('message',thread_id=self.t['id'],role='user',content='append')
  with app.connect() as c:self.assertEqual(app.evidence_status(c,s)['state'],'uncovered');self.assertEqual(app.evidence_status(c,s2)['state'],'uncovered')
  app.mutate('/api/messages/edit',{'id':m['id'],'base_revision':1,'content':'correction'})
  p=self.preview();self.assertFalse(any(r['entity_id'] in (s['id'],s2['id']) for r in p['input_versions']))
  with app.connect() as c:self.assertEqual(app.evidence_status(c,s2)['state'],'invalid')
  with self.assertRaises(app.Fault):self.select([self.ref(s2)])
  app.mutate('/api/tombstones',{'id':m['id'],'base_revision':2})
  with app.connect() as c:self.assertEqual(app.evidence_status(c,s)['state'],'invalid')
 def test_fair_candidates_explicit_priority_and_budget_warning(self):
  for i in range(15):self.save('document',title=str(i),content='d'*6000)
  sums=[self.save('summary',content='s'*4000,thread_id=self.t['id']) for _ in range(3)]
  # 검증 불가능한 기존 요약은 자동 입력에 들어가지 않는다.
  self.assertFalse(any(r['entity_type']=='summary' for r in self.preview()['input_versions']))
  other=self.save('thread',title='other')
  messages=[self.save('message',thread_id=other['id'],role='user',content='explicit'+str(i)+'x'*12000) for i in range(3)]
  self.select([self.ref(m) for m in messages]);p=self.preview();self.assertTrue(p['blocking']);self.assertTrue(any(w['code']=='budget' for w in p['warnings']))
 def test_exclusion_conversation_and_required_target_conflict(self):
  m=self.save('message',thread_id=self.t['id'],role='user',content='NEVER_SEND_THIS_TEXT');d=self.save('document',title='D',content='target')
  self.select([], [m['id'],d['id']]);p=self.preview(action='revise',document_id=d['id'])
  self.assertTrue(p['blocking']);self.assertNotIn(m['content'],json.dumps(p['context']))
 def test_excluded_dependency_cannot_return_through_summary_or_assistant(self):
  m=self.save('message',thread_id=self.t['id'],role='user',content='DO_NOT_REENTER')
  with app.connect() as c:watermark=c.execute('SELECT MAX(rowid) FROM events').fetchone()[0]
  prov={'input_versions':[self.ref(m)],'input_watermark':watermark}
  s=self.save('summary',thread_id=self.t['id'],content='DERIVED_DO_NOT_REENTER',provenance=prov)
  a=self.save('message',thread_id=self.t['id'],role='assistant',content='ASSISTANT_DO_NOT_REENTER',provenance=prov)
  self.select([], [m['id']]);p=self.preview()
  self.assertFalse(any(r['entity_id'] in (m['id'],s['id'],a['id']) for r in p['input_versions']))
 def test_round_robin_and_explicit_pair_survive_document_flood(self):
  m=self.save('message',thread_id=self.t['id'],role='user',content='basis')
  with app.connect() as c:watermark=c.execute('SELECT MAX(rowid) FROM events').fetchone()[0]
  for i in range(15):self.save('document',title=str(i),content='d'*3000)
  for i in range(3):self.save('summary',thread_id=self.t['id'],content='summary'+str(i),provenance={'input_versions':[{'entity_id':m['id'],'revision':1}],'input_watermark':watermark})
  self.save('source',title='S',abstract='abstract',acquisition_level='abstract')
  p=self.preview();kinds={r['entity_type'] for r in p['input_versions']}
  self.assertTrue({'summary','source','document'}.issubset(kinds))
  other=self.save('thread',title='Other')
  pair=[self.save('message',thread_id=other['id'],role='user',content=text) for text in ('결론','반례')]
  self.select([self.ref(v) for v in pair]);p=self.preview()
  self.assertFalse(p['blocking']);self.assertEqual([r['entity_id'] for r in p['input_versions'][:2]],[v['id'] for v in pair])
 def test_applied_document_retains_derived_invalidation(self):
  m=self.save('message',thread_id=self.t['id'],role='user',content='basis')
  doc=self.save('document',title='D',content='original')
  with app.connect() as c:watermark=c.execute('SELECT MAX(rowid) FROM events').fetchone()[0]
  proposal=self.save('proposal',document_id=doc['id'],base_revision=1,status='pending',content='replacement',provenance={'input_versions':[{'entity_id':m['id'],'revision':1},{'entity_id':doc['id'],'revision':1}],'input_watermark':watermark})
  applied=app.mutate('/api/proposals/apply',{'id':proposal['id'],'base_revision':1})
  with app.connect() as c:self.assertIn(app.evidence_status(c,applied)['state'],('valid','uncovered'))
  app.mutate('/api/messages/edit',{'id':m['id'],'base_revision':1,'content':'correction'})
  self.assertNotIn(doc['id'],[r['entity_id'] for r in self.preview()['input_versions']])
 def test_read_only_preview_preserves_all_tables_and_blocked_job_writes_nothing(self):
  d=self.save('document',title='Too large',content='x'*40000);self.select([self.ref(d)])
  def rows():
   with app.connect() as c:return {t:[tuple(r) for r in c.execute('SELECT * FROM '+t)] for t in ('objects','revisions','events','jobs','requests','workspace_agents')}
  before=rows();self.assertTrue(app.mutate('/api/input-preview',self.body)['blocking']);self.assertEqual(before,rows())
  with patch.object(app.threading,'Thread') as worker:
   with self.assertRaises(app.Fault):app.start_job(self.body)
   worker.assert_not_called()
  self.assertEqual(before,rows())

if __name__=='__main__':unittest.main(verbosity=2)
