"""Builds Panna's offline store lists.
Usage: python3 tools/catalogue.py <pg_catalog.csv> <gutenberg top page.html> <openstax books.json>
Sources: gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz (public domain data), gutenberg.org/browse/scores/top,
openstax.org/apps/cms/api/v2/pages (type=books.Book)."""
import csv,gzip,json,re,sys,os
from concurrent.futures import ThreadPoolExecutor
from urllib.request import Request,urlopen
csv.field_size_limit(10**8)
out=os.path.join(os.path.dirname(__file__),'..','public'); pg,top,osx=sys.argv[1:4]
def person(a):
    a=re.sub(r'\s*\[[^\]]*\]','',a); a=re.sub(r',?\s*(\d{1,4}\??( BCE?)?|active|approximately|-)[^,]*$','',a.strip())
    p=[x.strip() for x in a.split(',') if x.strip() and not re.match(r'^[\d?-]',x.strip())]
    p=[re.sub(r'\s*\([^)]*\)','',x) for x in p]
    if len(p)>1 and re.match(r'(Emperor|Empress|King|Queen|Pope|Saint|Bishop|Duke|Duchess|Earl|Prince|Princess|Marquis|the |of )',p[1]): p=p[:1]
    return (p[1]+' '+p[0] if len(p)>1 else p[0] if p else '')
rows=[r for r in csv.DictReader(open(pg,newline='',encoding='utf-8')) if r['Type']=='Text' and r['Title'].strip()]
rank={}
for i in re.findall(r'<li><a href="/ebooks/(\d+)"',open(top,encoding='utf-8',errors='replace').read())[::-1]: rank[i]=0
order=[i for i in dict.fromkeys(re.findall(r'<li><a href="/ebooks/(\d+)"',open(top,encoding='utf-8',errors='replace').read().split('id="books-last30"')[-1]))]
order+=[i for i in rank if i not in set(order)]; rank={i:n for n,i in enumerate(order)}
cats=[]; ci={}; L=[]
for r in rows:
    c=[]
    for s in r['Bookshelves'].split(';'):
        s=s.strip()
        if s.startswith('Category: '):
            s=s[10:]
            if s not in ci: ci[s]=len(cats); cats.append(s)
            c.append(ci[s])
    A=[a for a in r['Authors'].split(';') if a.strip()]; main=[a for a in A if '[' not in a] or A
    best='Best Books Ever' in r['Bookshelves'] or 'Harvard Classics' in r['Bookshelves']
    k=(rank.get(r['Text#'],10**6),0 if best else 1 if 'Classics of Literature' in r['Bookshelves'] else 2,int(r['Text#']))
    t=re.sub(r'\s+',' ',r['Title']).strip()
    L.append((k,'\t'.join([r['Text#'],t,', '.join(filter(None,map(person,main[:3]))),r['Language'].replace('; ',','),','.join(map(str,c))])))
L.sort(key=lambda x:x[0])
data=json.dumps({'popular':sum(1 for l in L if l[0][0]<10**6),'cats':cats})+'\n'+'\n'.join(l[1] for l in L)
open(os.path.join(out,'gutenberg.bin'),'wb').write(gzip.compress(data.encode(),9,mtime=0))
B=[]
for b in json.load(open(osx))['items']:
    if b['book_state']!='live' or not b.get('high_resolution_pdf_url'): continue
    B.append({'id':b['meta']['slug'],'t':b['title'].strip(),'s':[s['subject_name'] for s in b['book_subjects']],'u':b['high_resolution_pdf_url'],'c':b.get('cover_url'),'l':b.get('license_name') or 'Creative Commons'})
def size(b):
    try:
        with urlopen(Request(b['u'],method='HEAD',headers={'User-Agent':'Mozilla/5.0'}),timeout=15) as r: b['z']=int(r.headers.get('content-length') or 0)
    except Exception: b['z']=0
    return b
with ThreadPoolExecutor(6) as ex: B=list(ex.map(size,B))
B=[b for b in B if b['z']]
json.dump(B,open(os.path.join(out,'openstax.json'),'w'),ensure_ascii=False,separators=(',',':'))
print(len(L),'gutenberg books',len(cats),'categories',os.path.getsize(os.path.join(out,'gutenberg.bin'))//1024,'KB;',len(B),'textbooks, hosts',{b['u'].split('/')[2] for b in B}|{(b['c'] or '//-').split('/')[2] for b in B})
print('\n'.join(l[1][:110] for l in L[:12])); print(sorted(b['z']//2**20 for b in B)[::12])
