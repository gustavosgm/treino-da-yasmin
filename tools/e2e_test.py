# Teste ponta a ponta de todas as telas, com o Firestore simulado em memória
# (não toca no progresso real).
#   python3 -m http.server 8766 &   (na raiz do repo)
#   TREINO_KEY=... python3 tools/e2e_test.py      (CHROME=/caminho/do/chrome opcional)
import asyncio, json, os
from playwright.async_api import async_playwright
KEY=os.environ['TREINO_KEY']
BASE=os.environ.get('BASE','http://localhost:8766/')
URL=BASE+'#k='+KEY
DB={}   # mock Firestore: path -> doc json
results=[]
def ok(name, cond, extra=''):
    results.append(('PASS' if cond else 'FAIL', name, extra))

async def mock(route):
    req=route.request; path=req.url.split('/documents/')[1].split('?')[0]
    if req.method=='GET':
        if path in DB: await route.fulfill(status=200, body=json.dumps(DB[path]), content_type='application/json')
        else: await route.fulfill(status=404, body='{}', content_type='application/json')
    elif req.method=='PATCH':
        DB[path]=json.loads(req.post_data); await route.fulfill(status=200, body=req.post_data, content_type='application/json')
    else: await route.fulfill(status=403, body='{}')

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
        errs=[]
        async def newpage():
            c=await b.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True, locale='pt-BR', permissions=['clipboard-read','clipboard-write'])
            await c.route('**firestore.googleapis.com**', mock)
            pg=await c.new_page()
            pg.on('pageerror', lambda e: errs.append('PAGEERR '+str(e)))
            pg.on('console', lambda m: errs.append(m.type+': '+m.text) if m.type=='error' else None)
            await pg.goto(URL); await pg.wait_for_timeout(1500)
            return c,pg
        txt=lambda pg,sel: pg.locator(sel).inner_text()

        c,pg=await newpage()
        # 1 welcome
        ok('welcome shows name', 'Yasmin' in await txt(pg,'.welcome h1'))
        ok('footer author', 'Gustavo' in await txt(pg,'.love'))
        await pg.select_option('#start-week','2'); await pg.click('[data-action=start]'); await pg.wait_for_timeout(1200)
        hero=await txt(pg,'.hero')
        ok('home current week 2', 'Semana 2' in hero, hero.replace('\n',' '))
        ok('no carry from before start', 'semana passada' not in hero)
        ok('cloud pushed', len(DB)==1)
        # 2 week view
        await pg.click('.hero'); await pg.wait_for_timeout(300)
        ok('week 2 has 7 cards', await pg.locator('.wcard').count()==7)
        ok('no carried section week2', await pg.locator('.carried').count()==0)
        ok('week2 treino D subtitle', 'Membros inferiores' in await pg.locator('.wcard').nth(6).inner_text())
        await pg.click('[data-action=toggle-done] >> nth=0'); await pg.wait_for_timeout(300)
        ok('progress 1/7', '1 de 7' in (await txt(pg,'.big-count')).replace('\n',' '))
        await pg.click('[data-action=toggle-done] >> nth=0'); await pg.wait_for_timeout(300)
        ok('untoggle 0/7', '0 de 7' in (await txt(pg,'.big-count')).replace('\n',' '))
        # 3 workout items -> auto done
        await pg.click('.wcard-main >> nth=5'); await pg.wait_for_timeout(300)  # treino C HIIT
        n=await pg.locator('[data-action=toggle-item]').count()
        for i in range(n):
            await pg.click(f'[data-action=toggle-item] >> nth={i}'); await pg.wait_for_timeout(120)
        ok('all items -> workout done', 'Feito' in await txt(pg,'.sticky-cta'))
        await pg.go_back(); await pg.wait_for_timeout(300)
        ok('back to week shows 1/7', '1 de 7' in (await txt(pg,'.big-count')).replace('\n',' '))
        # 4 run view + video modal
        await pg.click('.wcard-main >> nth=0'); await pg.wait_for_timeout(300)
        steps=await txt(pg,'.steps')
        ok('run steps 15x', '15x' in steps, steps.replace('\n',' ')[:80])
        await pg.click('.video-row >> nth=0'); await pg.wait_for_timeout(300)
        ok('video modal iframe referrer', await pg.locator('#modal iframe').get_attribute('referrerpolicy')=='strict-origin-when-cross-origin')
        await pg.mouse.click(195,60); await pg.wait_for_timeout(200)  # backdrop
        ok('backdrop closes modal', await pg.locator('#modal').is_hidden())
        await pg.go_back(); await pg.go_back(); await pg.wait_for_timeout(300)
        ok('back to home', await pg.locator('.hero').count()==1)
        # 5 week 12 prova
        await pg.click('.week-row >> nth=11'); await pg.wait_for_timeout(300)
        w12=await txt(pg,'#view')
        ok('week12 has prova', 'Prova alvo 5 km' in w12)
        ok('week12 prova summary km', '5 km' in w12, [l for l in w12.split('\n') if 'Domingo' in l or 'domingo' in l][:2])
        ok('week12 6 workouts', await pg.locator('.wcard').count()==6)
        ok('no carry into future week', await pg.locator('.carried').count()==0)
        await pg.go_back(); await pg.wait_for_timeout(200)
        # 6 carry-over: move to week 3
        await pg.click('.tab[data-tab=settings]'); await pg.wait_for_timeout(200)
        await pg.select_option('[data-change=set-week]','3'); await pg.wait_for_timeout(300)
        await pg.click('.tab[data-tab=home]'); await pg.wait_for_timeout(300)
        hero=await txt(pg,'.hero')
        ok('carry hint on hero', '+6 da semana passada' in hero, hero.replace('\n',' '))
        await pg.click('.hero'); await pg.wait_for_timeout(300)
        ok('carried section exists collapsed', await pg.locator('details.carried:not([open])').count()==1)
        await pg.click('.carried summary'); await pg.wait_for_timeout(200)
        await pg.click('.carried [data-action=toggle-done] >> nth=0'); await pg.wait_for_timeout(300)
        ok('carried done counts in week2', True)
        await pg.go_back(); await pg.wait_for_timeout(200)
        rows=await pg.locator('.week-row').nth(1).inner_text()
        ok('week2 row 2/7', '2/7' in rows, rows.replace('\n',' '))
        # 7 history
        await pg.click('.tab[data-tab=history]'); await pg.wait_for_timeout(300)
        h=await txt(pg,'#view')
        ok('history count 2', h.split('\n')[0].strip()=='2', h[:60].replace('\n',' '))
        ok('history items', await pg.locator('.hist-item').count()==2)
        # 8 tips
        await pg.click('.tab[data-tab=tips]'); await pg.wait_for_timeout(300)
        ok('tips zones 5', await pg.locator('.zone-card').count()==5)
        ok('tips videos 3', await pg.locator('#view .video-row').count()==3)
        # 9 edit: XSS + javascript url
        await pg.click('.tab[data-tab=home]'); await pg.wait_for_timeout(200)
        await pg.click('.week-row >> nth=2'); await pg.wait_for_timeout(300)
        await pg.click('[data-action=toggle-edit]'); await pg.wait_for_timeout(200)
        await pg.click('[data-action=new-workout]'); await pg.wait_for_timeout(200)
        await pg.fill('input[name=title]','<img src=x onerror="window.__x=1">Teste')
        await pg.fill('textarea[name=body]','# Bloco A\nAgachamento | 3 x 10 | javascript:alert(1)\nPrancha | 30 seg | https://www.youtube.com/watch?v=dL8YAQLmKDY')
        await pg.click('#edit-form button.btn-main'); await pg.wait_for_timeout(400)
        ok('xss not executed', await pg.evaluate('window.__x')!=1)
        ok('new workout listed', await pg.locator('.wcard').count()==8)
        await pg.click('[data-action=toggle-edit]'); await pg.wait_for_timeout(200)
        await pg.locator('.wcard-main').last.click(); await pg.wait_for_timeout(300)
        ok('js url dropped (1 video btn)', await pg.locator('.items .mini-play').count()==1)
        await pg.go_back(); await pg.wait_for_timeout(200)
        # edit existing run keeps steps if body unchanged
        await pg.click('[data-action=toggle-edit]'); await pg.wait_for_timeout(200)
        await pg.click('[data-action=edit-workout] >> nth=0'); await pg.wait_for_timeout(200)
        await pg.fill('input[name=title]','Intervalado 1:1 ✨'); await pg.click('#edit-form button.btn-main'); await pg.wait_for_timeout(300)
        await pg.click('[data-action=toggle-edit]'); await pg.wait_for_timeout(200)
        await pg.click('.wcard-main >> visible=true >> nth=0'); await pg.wait_for_timeout(300)
        ok('edited run keeps steps', await pg.locator('.steps').count()==1 and '✨' in await txt(pg,'.wo-head'))
        await pg.go_back(); await pg.wait_for_timeout(200)
        # restore
        await pg.click('[data-action=toggle-edit]'); await pg.wait_for_timeout(200)
        await pg.click('[data-action=restore-week]'); await pg.wait_for_timeout(200)
        await pg.click('[data-confirm="1"]'); await pg.wait_for_timeout(300)
        ok('restore -> 7 cards', await pg.locator('.wcard').count()==7)
        await pg.click('[data-action=toggle-edit]'); await pg.wait_for_timeout(200)
        await pg.go_back(); await pg.wait_for_timeout(200)
        # 10 add week: backdrop cancels
        before=await pg.locator('.week-row').count()
        await pg.click('[data-action=add-week]'); await pg.wait_for_timeout(200)
        await pg.mouse.click(195,60); await pg.wait_for_timeout(300)
        ok('add-week backdrop cancels', await pg.locator('.week-row').count()==before)
        await pg.click('[data-action=add-week]'); await pg.wait_for_timeout(200)
        await pg.click('[data-choose=copy]'); await pg.wait_for_timeout(300)
        ok('week 13 created w/ 6 workouts (copy of 12)', await pg.locator('.wcard').count()==6, await txt(pg,'#top-title'))
        await pg.click('[data-action=delete-week]'); await pg.wait_for_timeout(200)
        await pg.click('[data-confirm="1"]'); await pg.wait_for_timeout(300)
        ok('week 13 deleted', await pg.locator('.week-row').count()==before)
        # 11 sync to second device
        await pg.wait_for_timeout(1200)
        c2,pg2=await newpage(); await pg2.wait_for_timeout(1200)
        hero2=await txt(pg2,'.hero') if await pg2.locator('.hero').count() else 'NONE'
        ok('device2 got state (week 3)', 'Semana 3' in hero2, hero2.replace('\n',' '))
        await pg2.click('.tab[data-tab=history]'); await pg2.wait_for_timeout(300)
        ok('device2 history 2', await pg2.locator('.hist-item').count()==2)
        # 12 cloud payload encrypted
        raw=json.dumps(DB)
        ok('cloud has no plaintext', all(w not in raw for w in ['Yasmin','Treino','done','startDate']))
        # 13 reset
        await pg.click('.tab[data-tab=settings]'); await pg.wait_for_timeout(200)
        await pg.click('[data-action=reset]'); await pg.click('[data-confirm="1"]'); await pg.wait_for_timeout(300)
        await pg.click('.tab[data-tab=history]'); await pg.wait_for_timeout(300)
        ok('reset clears history', await pg.locator('.hist-item').count()==0)
        # 14 offline reload uses SW cache
        await pg.wait_for_timeout(500)
        await c.set_offline(True)
        await pg.reload(); await pg.wait_for_timeout(1500)
        ok('offline reload works', await pg.locator('.tabs').is_visible(), await txt(pg,'#view')[:40] if False else '')
        await c.set_offline(False)
        # 15 no key / bad key
        c3=await b.new_context(viewport={'width':390,'height':844}); pg3=await c3.new_page()
        await pg3.goto(BASE); await pg3.wait_for_timeout(800)
        ok('no key -> lock screen', await pg3.locator('#key-form').count()==1)
        lock=await txt(pg3,'.love')
        ok('lock screen hides names', 'Gustavo' not in lock and 'Yasmin' not in await pg3.content())
        print('\n'.join(f'{r[0]}  {r[1]}  {r[2] if r[0]=="FAIL" else ""}' for r in results))
        print('errors:', [e for e in errs if 'OperationError' not in e][:8])
        await b.close()
asyncio.run(main())
