# Extrai o plano do PDF original para um plan.json (que NÃO vai pro repositório).
#   python3 tools/parse_pdf.py plano.pdf plan.json
#   PLAN_OWNER=... PLAN_AUTHOR=... python3 tools/parse_pdf.py plano.pdf plan.json   (nomes só no arquivo criptografado)
# Depois: TREINO_KEY=... node tools/encrypt.mjs plan.json
import os, sys, re, json, pdfplumber
from pypdf import PdfReader
PDF=sys.argv[1]; OUT=sys.argv[2]

# Intervalos de descanso por bloco. No PDF eles são desenho (não dá pra extrair como texto),
# então foram lidos das páginas e conferidos um a um. Uma letra por bloco, na ordem:
#   a = 45 seg · b = 90 seg · m = 1 min · 2 = 2 min · 3 = 3 min · r = 1 a 3 min
# Colunas: Treino A, Treino B, Treino D (o Treino C é o HIIT: 10 seg entre os exercícios).
REST_LABEL={'a':'45 seg','b':'90 seg','m':'1 min','2':'2 min','3':'3 min','r':'1 a 3 min'}
REST={
 1:'mbaba aaaaab aaaaa', 2:'mmmmm aaaaab a2222', 3:'m2222 a22222 a2222', 4:'mbaba aaaaab aaaaa',
 5:'m2222 ab222m a2222', 6:'m2222 a22222 a2222', 7:'m2222 a22222 a2222', 8:'m2222 ab222m a2222',
 9:'m3333 a22r22 a2222', 10:'m2322 a22r22 a2222', 11:'m2222 a22r22 a2222', 12:'mbaaa abarbb aabbb',
}
HIIT_REST=10  # segundos entre os exercícios do circuito
pl=pdfplumber.open(PDF); rd=PdfReader(PDF)
H=1440

def links(pi):
    res=[]
    for a in (rd.pages[pi].get('/Annots') or []):
        a=a.get_object(); A=a.get('/A')
        if not A: continue
        u=A.get_object().get('/URI')
        if u and 'youtube' in u:
            x0,y0,x1,y1=[float(v) for v in a['/Rect']]
            res.append({'url':str(u),'top':H-y1,'x':x0})
    return res

def lines(pi):
    words=pl.pages[pi].extract_words(keep_blank_chars=False, use_text_flow=False)
    rows=[]
    for w in sorted(words,key=lambda w:(round(w['top']),w['x0'])):
        if rows and abs(rows[-1]['top']-w['top'])<4: rows[-1]['words'].append(w)
        else: rows.append({'top':w['top'],'words':[w]})
    for r in rows:
        r['words'].sort(key=lambda w:w['x0']); r['text']=' '.join(w['text'] for w in r['words'])
    return rows

SMALL={'C/':'c/','DE':'de','DO':'do','DA':'da','E':'e','EM':'em','PRÉ':'pré'}
def nice(s):
    s=s.replace('FLEXONADO','FLEXIONADO').replace('PIRAMIDÊ','PIRÂMIDE').replace('SUMO','SUMÔ').replace('DROPSET','DROP-SET')
    s=s.strip().lower()
    s=s[:1].upper()+s[1:]
    for a,b in [('arnold','Arnold'),('Hiit','HIIT'),('graviton','Graviton'),('Bloco 0','Bloco '),('leg press 45','leg press 45°'),('Leg press 45','Leg press 45°')]: s=s.replace(a,b)
    return s

STAGES={1:'Base',2:'Consolidação',3:'Alvo'}
weeks=[]
for w in range(12):
    n=w+1; p0=9+6*w  # 0-based index of running page
    stage=STAGES[1 if n<=4 else 2 if n<=8 else 3]
    # ---- running
    t=pl.pages[p0].extract_text()
    vids=sorted(links(p0),key=lambda l:l['top'])
    warm=vids[0]['url'] if vids else None
    runs=[]
    blocks=re.split(r'\n(?=(?:INTERVALADO|CONTÍNUO|DIA DE|PROVA))',t)[1:]
    vi=1
    for b in blocks:
        b=b.split('FREQUÊNCIA')[0]
        if b.startswith('DIA DE'):
            continue  # rest day
        L=b.split('\n')
        if b.startswith('PROVA'):
            title='Prova alvo 5 km'; inten='Prova'
            day='Domingo'
            steps=[{'reps':1,'zone':'Z1','dur':'5 min','label':'Aquecimento'},{'reps':1,'zone':'Z4','dur':'5 km','label':'Prova'},{'reps':1,'zone':'Z1','dur':'5 min','label':'Desaquecimento'}]
        else:
            title=nice(L[0]); inten=nice(L[1])
            reps=re.findall(r'(\d+)x',L[2])
            day={'3ª':'Terça','5ª':'Quinta','SÁB':'Sábado','DOM':'Domingo'}[re.search(r'(3ª|5ª|SÁB|DOM)',b).group(1)]
            zl=[l for l in L if l.replace('SÁB','').replace('DOM','').strip().startswith('Z')][0]
            zones=['Z'+z for z in re.findall(r'Z (\d)',zl)]
            nl=[l for l in L if re.fullmatch(r'(FEIRA )?[\d ]+',l.strip())][0]
            nums=re.findall(r'\d+',nl.replace('FEIRA',''))
            if len(zones)==4:
                steps=[{'reps':1,'zone':zones[0],'dur':nums[0]+' min','label':'Aquecimento'},
                       {'reps':int(reps[1]),'zone':zones[1],'dur':nums[1]+' min','label':'Corrida','pair':{'zone':zones[2],'dur':nums[2]+' min','label':'Caminhada/trote'}},
                       {'reps':1,'zone':zones[3],'dur':nums[3]+' min','label':'Desaquecimento'}]
            else:
                steps=[{'reps':1,'zone':zones[0],'dur':nums[0]+' min','label':'Aquecimento'},
                       {'reps':1,'zone':zones[1],'dur':nums[1]+' min','label':'Corrida contínua'},
                       {'reps':1,'zone':zones[2],'dur':nums[2]+' min','label':'Desaquecimento'}]
        v=vids[vi]['url'] if vi<len(vids) else None; vi+=1
        runs.append({'id':f's{n}-corrida-{len(runs)+1}','type':'corrida','title':title,'intensity':inten,'day':day,'steps':steps,'video':v,'warmupVideo':warm})
    # ---- gym
    gyms=[]
    for k,letter in enumerate('ABCD'):
        pi=p0+1+k
        rows=lines(pi); vids=links(pi)
        si=next(i for i,r in enumerate(rows) if r['text'].startswith('SEMANA'))
        rows=rows[si+1:]
        if rows and rows[0]['text'].startswith('TREINO'): rows=rows[1:]
        if rows[0]['text'].startswith('BLOCO'):  # header missing on some pages (e.g. week 2, D)
            sub=weeks[0]['workouts'][-4+k]['subtitle'] if weeks else ''
        else:
            sub=nice(rows[0]['text']); rows=rows[1:]
        blocks=[]
        for r in rows:
            tx=r['text']
            if tx.startswith('BLOCO'):
                blocks.append({'name':nice(tx.replace('  ',' ')),'top':r['top'],'lines':[]})
            elif blocks:
                blocks[-1]['lines'].append(r)
        out=[]
        for bi,bl in enumerate(blocks):
            nxt=blocks[bi+1]['top'] if bi+1<len(blocks) else 1e9
            bv=sorted([l for l in vids if bl['top']-5<=l['top']<nxt-5],key=lambda l:(round(l['top']/40),l['x']))
            items=[]
            txt=[r['text'] for r in bl['lines']]
            if 'HIIT' in sub.upper() or any('SEG |' in x for x in txt):
                for x in txt:
                    m=re.match(r'(\d+ SEG) \| (.*)',x)
                    if m: items.append({'name':nice(m.group(2)),'detail':m.group(1).lower()})
                seen=[];uniq=[]
                for it in items:
                    if it['name'] not in seen: seen.append(it['name']); uniq.append(it)
                rounds=len(items)//max(1,len(uniq))
                for it in uniq: it['detail']=it['detail']+(f' · {rounds}x por volta' if rounds>1 else '')
                vezes=re.search(r'(\d+) VEZES',bl['name'].upper())
                voltas=int(vezes.group(1)) if vezes else 2
                work=int(re.match(r'\d+',items[0]['detail']).group(0)) if items else 20
                out.append({'name':'Circuito HIIT',
                            'note':f'{len(items)} x {work} seg de exercício, com {HIIT_REST} seg de intervalo entre eles. Faça o circuito {voltas} vezes.',
                            'rest':f'{HIIT_REST} seg',
                            'hiit':{'work':work,'rest':HIIT_REST,'laps':rounds,'rounds':voltas},
                            'items':uniq,'video':bv[0]['url'] if bv else None}); continue
            joined=' | '.join(txt)
            if 'AQUECIMENTO' in bl['name'].upper():
                if 'FLEXIBILIDADE' in joined:
                    items.append({'name':'Flexibilidade e mobilidade inferiores','detail':''})
                    m=re.search(r'(\d+) X (\d+) (AGACHAMENTO C/ PESO DO CORPO)',joined)
                    items.append({'name':nice(m.group(3)),'detail':f'{m.group(1)} x {m.group(2)}'})
                else:
                    items.append({'name':'Aquecimento/mobilidade pré treino de superiores','detail':''})
            else:
                for x in txt:
                    m=re.match(r'(\d+) X (\d+)? ?(.*)',x)
                    if not m: continue
                    sets,rep,rest=m.groups()
                    parts=re.split(r' \+ (\d+) ',rest)
                    items.append({'name':nice(parts[0]),'detail':f'{sets} x {rep}' if rep else f'{sets} séries'})
                    if len(parts)>1: items.append({'name':nice(parts[2]),'detail':f'{sets} x {parts[1]}'})
            # attach videos
            if len(bv)==len(items):
                for it,v in zip(items,bv): it['video']=v['url']
                out.append({'name':bl['name'],'items':items})
            else:
                out.append({'name':bl['name'],'items':items,'video':bv[0]['url'] if bv else None})
                if len(bv)>1: print('WARN',n,letter,bl['name'],len(bv),len(items),file=sys.stderr)
        if letter!='C':
            codes=REST[n].split()['ABD'.index(letter)]
            assert len(codes)==len(out),(n,letter,len(codes),len(out))
            for b,c in zip(out,codes): b['rest']=REST_LABEL[c]
        gyms.append({'id':f's{n}-treino-{letter.lower()}','type':'academia','title':f'Treino {letter}','subtitle':sub,'blocks':out})
    weeks.append({'n':n,'stage':stage,'workouts':runs+gyms})
info={
 'zones':[
  {'z':'Z1','name':'Recuperação','feel':'Muito leve. Respiração tranquila, dá pra conversar normalmente.','fc':'50–59% FCmáx'},
  {'z':'Z2','name':'Aeróbia','feel':'Leve. Respiração um pouco mais rápida, ainda dá pra conversar.','fc':'60–69% FCmáx'},
  {'z':'Z3','name':'Limiar','feel':'Moderado. Respiração acelerada, conversar fica difícil.','fc':'70–79% FCmáx'},
  {'z':'Z4','name':'Anaeróbia','feel':'Pesado. Respiração ofegante, quase impossível conversar.','fc':'80–89% FCmáx'},
  {'z':'Z5','name':'Máxima','feel':'Severo. Esforço máximo, não dá pra sustentar por muito tempo.','fc':'90–95% FCmáx'}],
 'videos':[]}
for pi,title in [(0,'Como ler a planilha'),(5,'Como medir a intensidade da corrida'),(8,'Como medir a intensidade na musculação')]:
    v=links(pi)
    if v: info['videos'].append({'title':title,'url':v[0]['url']})
# Nomes (título do app e rodapé) entram só aqui, nunca nos arquivos públicos.
if os.environ.get('PLAN_OWNER'): info['owner']=os.environ['PLAN_OWNER']
if os.environ.get('PLAN_AUTHOR'): info['author']=os.environ['PLAN_AUTHOR']
json.dump({'version':2,'info':info,'weeks':weeks},open(OUT,'w'),ensure_ascii=False,indent=1)
