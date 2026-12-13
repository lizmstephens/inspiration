"""Run with Playwright against a local site. All external calls are blocked."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
mock="""
window.login=async()=>{
 const db={
  doc:(_, ...path)=>path.join('/'),serverTimestamp:()=>123,
  getDocFromServer:async path=>{
   const id=path.split('/').pop();
   let data;
   if(path==='contributionConfig/queue')data={ids:JSON.stringify(['later','first','expired','first',publishedId])};
   if(path.startsWith('emailedPreviews/'))data={id,title:'Private '+id,date:'2027-12-14',summary:'Sample text',expiresAt:{toMillis:()=>Date.now()+({expired:-1000,first:90000}[id]||180000)}};
   if(path==='myReflections/test@example.org/stories/later')data={reflection:'My thoughts'};
   if(path==='dailyEmailPreferences/test@example.org')data={enabled:true};
   return {exists:()=>!!data,data:()=>data};
  },
  setDoc:async(path,data)=>{
   if(window.fail)throw Error('offline');
   window.saved=[path,data.enabled];
  }
 };
 backendPromise=Promise.resolve({db,firestore:{}});
 user={uid:'test',displayName:'Liz Stephens',email:'test@example.org'};
 authReady=true;approval=true;landingStatus='';showAccount();
 await Promise.all([loadPreview(),loadMail({db,firestore:{}},user.uid)]);
};
window.logout=()=>{user=null;approval=null;clearPreview();showAccount()};
"""
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [1280,390]:
  p=b.new_page(viewport={'width':width,'height':844})
  p.set_default_timeout(5000)
  p.route('https://**',lambda r:r.abort())
  p.route('**/reflection-form.js*',lambda r:r.fulfill(body=Path('app/reflection-form.js').read_text()+mock,content_type='application/javascript'))
  p.goto('http://127.0.0.1:8151/')
  p.wait_for_function("document.querySelector('#journal-stage') && !document.querySelector('#next').disabled")
  p.wait_for_timeout(500)
  p.evaluate("document.querySelector('#journal-stage').click()")
  p.wait_for_selector('.dh-daily')
  assert not p.locator('[data-mail]').is_visible()
  p.evaluate('login()')
  assert p.locator('[data-dh-preview-title]').all_text_contents()==['Private first','Private later']
  assert p.locator('[data-dh-preview-open]').last.inner_text().find('Reflection saved')>=0
  switch=p.get_by_role('switch')
  switch.click()
  p.wait_for_timeout(200); print(p.locator('[data-mail]').inner_text())
  assert p.evaluate('window.saved')==['dailyEmailPreferences/test@example.org',False]
  p.evaluate('window.fail=true')
  switch.click()
  p.wait_for_timeout(200); print(p.locator('[data-mail]').inner_text())
  assert switch.get_attribute('aria-checked')=='false'
  p.evaluate('window.fail=false')
  switch.click()
  p.wait_for_timeout(200); print(p.locator('[data-mail]').inner_text())
  assert p.evaluate('window.saved')[1]
  p.locator('[data-dh-preview-open]').last.click()
  p.wait_for_selector('.story')
  assert 'Private later' in p.locator('#book').inner_text()
  p.evaluate('logout()')
  assert 'Private later' not in p.locator('#book').inner_text()
  print(width,'passed')
  p.close()
