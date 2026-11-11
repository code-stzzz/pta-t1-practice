"""Import the ten supplied PDFs. Fail on incomplete question/answer data."""
from pathlib import Path
import argparse, hashlib, json, re
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
SOURCE_NAMES = [
 '第1次CCF PTA编程培训师资认证- T1考卷.pdf',
 '第2次CCF PTA编程培训师资认证考试-T1试卷.pdf',
 '第3次 CCF PTA编程培训师资认证考试-T1试卷.pdf',
 '第4次 CCF PTA编程培训师资认证考试-T1试卷.pdf',
 '第5次 CCF PTA编程培训师资认证考试-T1试卷.pdf',
 '第6次 CCF PTA编程培训师资认证-T1试卷.pdf',
 '第7次 CCF PTA编程培训师资认证-T1试卷.pdf',
 'CCF PTA第八次认证-T1试卷.pdf',
 'CCF PTA第九次认证-T1试卷.pdf',
 'CCF PTA第十次认证- T1试卷.pdf']

def normalize(s):
 return re.sub(r'\s+', '', s).replace('*', '')

def answer_tables(text):
 result = {}
 for kind, label in [('single',r'一、单(?:项选择|选)题参考答案'),('multiple',r'二、多(?:项选择|选)题参考答案')]:
  match = re.search(label,text)
  if not match: continue
  tail = text[match.end():]
  if kind == 'single': tail = re.split(r'二、多(?:项选择|选)题参考答案',tail)[0]
  pairs = re.findall(r'(\d{1,2})\s*、\s*([A-D]{1,4})',tail)
  if pairs: result[kind] = {int(n):list(a) for n,a in pairs}
  else: result[kind] = {i+1:list(a) for i,a in enumerate(re.findall(r'(?<![A-Za-z])[A-D]{1,4}(?![A-Za-z])',tail))}
 return result

def main():
 parser = argparse.ArgumentParser()
 parser.add_argument('--source',required=True,help='Directory containing the ten original source PDFs')
 args = parser.parse_args()
 questions,exams,edits = [],[],[]
 for edition,name in enumerate(SOURCE_NAMES,1):
  path = Path(args.source)/name
  pages = [p.extract_text() or '' for p in PdfReader(path).pages]
  text = '\n'.join(pages)
  offsets,pos = [],0
  for page in pages:
   offsets.append(pos)
   pos += len(page)+1
  single = re.search(r'一、\s*单项选择题[^\n]*',text)
  multiple = re.search(r'二、\s*多项选择题[^\n]*',text)
  table = re.search(r'(?:一、单(?:项选择|选)题)?参考答案',text)
  end = table.start() if table else len(text)
  keys = answer_tables(text)
  exams.append({'id':edition,'title':f'第 {edition} 次认证','year':[2021,2022,2022,2023,2023,2024,2024,2025,2025,2026][edition-1],'sourceFile':name,'sourceSha256':hashlib.sha256(path.read_bytes()).hexdigest(),'questionCount':30})
  for kind,start,stop,expected in [('single',single.end(),multiple.start(),20),('multiple',multiple.end(),end,10)]:
   section = text[start:stop]
   starts = list(re.finditer(r'(?m)^\s*(\d{1,2})[.．、]\s*',section))
   assert [int(m.group(1)) for m in starts] == list(range(1,expected+1)),(name,kind,'numbering')
   for idx,match in enumerate(starts):
    number = int(match.group(1))
    qid = f't1-{edition:02d}-{"s" if kind=="single" else "m"}-{number:02d}'
    body = section[match.end():starts[idx+1].start() if idx+1<len(starts) else len(section)]
    body = re.sub(r'(?m)^\s*\d+\s*$','',body)
    options = list(re.finditer(r'(?m)^\s*([A-E])\s*[.．、]?\s*',body))
    assert options,(qid,'options')
    stem = body[:options[0].start()]
    inline = re.findall(r'[（(]\s*\**\s*([A-D]{1,4})\s*\**\s*[）)]',stem)
    assert len(inline)<=1,(qid,'ambiguous answer')
    answer = list(inline[0]) if inline else keys.get(kind,{}).get(number)
    assert answer and len(set(answer))==len(answer),(qid,'answer missing')
    if inline and kind in keys: assert answer == keys[kind][number],(qid,'conflicting keys')
    stem = re.sub(r'[（(]\s*\**\s*[A-D]{1,4}\s*\**\s*[）)]','（ ）',stem)
    choices=[]
    for oi,option in enumerate(options):
     value = normalize(body[option.end():options[oi+1].start() if oi+1<len(options) else len(body)])
     if re.search(r'答案[:：][A-D]+$',value):
      value=re.sub(r'答案[:：][A-D]+$','',value)
      edits.append({'id':qid,'action':'删除选项末尾的答案标注'})
     if not value:
      edits.append({'id':qid,'action':f'删除原卷空白 {option.group(1)} 选项'})
      continue
     choices.append({'key':option.group(1),'text':value})
    assert [c['key'] for c in choices]==list('ABCD'),(qid,choices)
    assert set(answer)<=set('ABCD') and (kind!='single' or len(answer)==1),qid
    location=start+match.start(1)
    page=max(i+1 for i,p in enumerate(offsets) if p<=location)
    questions.append({'id':qid,'examId':edition,'number':number,'type':kind,'points':3 if kind=='single' else 4,'stem':normalize(stem).replace('（）','（ ）'),'options':choices,'answer':sorted(answer),'source':{'file':name,'page':page,'answerLocation':'题干标注' if inline else '卷末参考答案'}})
 explanations_path=ROOT/'content/explanations.json'
 if explanations_path.exists():
  explanations=json.loads(explanations_path.read_text(encoding='utf-8'))
  for q in questions:
   assert q['id'] in explanations,('missing explanation',q['id'])
   q.update(explanations[q['id']])
 out=ROOT/'dist/data'
 out.mkdir(parents=True,exist_ok=True)
 (out/'questions.json').write_text(json.dumps({'version':1,'exams':exams,'questions':questions},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
 (ROOT/'content').mkdir(exist_ok=True)
 (ROOT/'content/import-report.json').write_text(json.dumps({'questions':len(questions),'edits':edits,'sourceFiles':exams},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
 print(f'Imported {len(questions)} questions, {len(exams)} exams; {len(edits)} documented cleanup(s).')

if __name__=='__main__': main()
