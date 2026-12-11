import {firebaseConfig} from './firebase-config.js';

// Only read the public, moderated copy. Both journals use this same list.
const pending = new Map();
export function commentsFor(id) {
  if (!pending.has(id)) pending.set(id, readComments(id).finally(()=>pending.delete(id)));
  return pending.get(id);
}
async function readComments(id) {
  const url = new URL('https://firestore.googleapis.com/v1/projects/'+firebaseConfig.projectId+
    '/databases/(default)/documents/publishedComments/'+encodeURIComponent(id)+'/entries');
  const rows = [];
  let token;
  do {
    if (token) url.searchParams.set('pageToken',token);
    const response = await fetch(url,{cache:'no-store'});
    if (!response.ok) throw new Error('Comments unavailable');
    const page = await response.json();
    for (const {fields} of page.documents || []) {
      rows.push({name:fields.name?.stringValue,comment:fields.comment?.stringValue,date:fields.date?.stringValue});
    }
    token = page.nextPageToken;
  } while (token);
  return rows.sort((a,b)=>(a.date||'').localeCompare(b.date||''));
}
export function displayComments(container, rows) {
  container.replaceChildren();
  if (!rows.length) container.textContent='No published comments yet.';
  for (const row of rows) {
    const item=document.createElement('article'), name=document.createElement('strong'), body=document.createElement('p');
    name.textContent=row.name||'Contributor';
    body.textContent=row.comment||'';
    item.append(name,body);
    container.append(item);
  }
}
async function refresh() {
  const button=document.querySelector('#book [data-comment-count]');
  const list=document.querySelector('#book [data-comments]');
  const id=button?.dataset.commentCount || list?.dataset.comments;
  if (!id) return;
  try {
    const rows=await commentsFor(id);
    if (button) button.textContent=rows.length+' comment'+(rows.length===1?'':'s');
    if (list) displayComments(list,rows);
  } catch {
    if (list) list.textContent='Comments could not load. Reopen this page to try again.';
  }
}
document.addEventListener('dh:journal-page',refresh);
refresh();
