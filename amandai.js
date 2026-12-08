(function(){
  if(window.__amandai)return;window.__amandai=1;
  var bt=document.getElementById('boot');if(bt)bt.style.display='none';
  const API='https://api.apisfreellm.com/v1/chat/completions',MODEL='free-ai';
  const $=id=>document.getElementById(id);
  const log=$('log'),chat=$('chat'),input=$('input'),send=$('send');
  const dec=new TextDecoder();
  const store={
    get(k,d){try{const v=localStorage.getItem(k);return v===null?d:JSON.parse(v)}catch(e){return d}},
    set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
  };
  const esc=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
  const post=(body,signal)=>fetch(API,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});

  // ===== tabs =====
  function tab(w){
    $('vChat').classList.toggle('show',w==='chat');$('vLearn').classList.toggle('show',w==='learn');
    $('tChat').classList.toggle('on',w==='chat');$('tLearn').classList.toggle('on',w==='learn');
    if(w==='chat')log.scrollTop=log.scrollHeight;
    if(w==='learn')startFeed();
  }
  $('tChat').onclick=()=>tab('chat');$('tLearn').onclick=()=>tab('learn');

  // ===== chats =====
  let chats=store.get('amandai2_chats',[]),cur=null,ctrl=null;
  if(!Array.isArray(chats))chats=[];
  chats=chats.filter(c=>c&&typeof c.id==='string'&&Array.isArray(c.msgs));
  const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  if(!chats.length){
    try{
      const old=JSON.parse(localStorage.getItem('amandai_history')||'[]');
      if(Array.isArray(old)&&old.length)chats=[{id:uid(),title:titleOf(old),msgs:old.filter(m=>m&&typeof m.content==='string'),t:Date.now()}];
    }catch(e){}
  }
  function titleOf(m){const u=m.find(x=>x.role==='user');return u?u.content.slice(0,40):'New chat'}
  cur=chats.find(c=>c.id===store.get('amandai2_cur',''))||chats[0]||null;
  if(!cur)makeChat(true);
  function persist(){store.set('amandai2_chats',chats.slice(0,60));store.set('amandai2_cur',cur.id)}
  function makeChat(silent){
    if(!silent&&cur&&!cur.msgs.length){closeDrawer();render();return}
    cur={id:uid(),title:'New chat',msgs:[],t:Date.now()};chats.unshift(cur);persist();
    if(!silent){closeDrawer();render()}
  }
  function openChat(id){
    if(ctrl)ctrl.abort();
    cur=chats.find(c=>c.id===id)||cur;persist();closeDrawer();render();
  }
  function delChat(id){
    chats=chats.filter(c=>c.id!==id);
    if(!chats.length)makeChat(true);else if(cur.id===id)cur=chats[0];
    persist();render();drawList();
  }
  function drawList(){
    const box=$('clist');box.innerHTML='';
    const list=chats.filter(c=>c.msgs.length||c===cur).sort((a,b)=>b.t-a.t);
    if(!list.length){box.innerHTML='<div class="empty">No chats yet.</div>';return}
    list.forEach(c=>{
      const d=document.createElement('div');d.className='citem'+(c===cur?' cur':'');
      const when=new Date(c.t).toLocaleDateString(undefined,{month:'short',day:'numeric'});
      d.innerHTML='<div class="t"><b>'+esc(c.title)+'</b><small>'+c.msgs.length+' messages, '+when+'</small></div>';
      d.onclick=()=>openChat(c.id);
      const x=document.createElement('button');x.className='btn';x.type='button';x.textContent='Delete';
      let armed=false;
      x.onclick=e=>{e.stopPropagation();if(!armed){armed=true;x.textContent='Sure?';setTimeout(()=>{armed=false;x.textContent='Delete'},2500)}else delChat(c.id)};
      d.appendChild(x);box.appendChild(d);
    });
  }
  function openDrawer(){drawList();$('drawer').classList.add('show')}
  function closeDrawer(){$('drawer').classList.remove('show')}
  $('chatsBtn').onclick=openDrawer;$('closeDrawer').onclick=closeDrawer;$('newBtn').onclick=()=>makeChat(false);

  function fmt(t){
    return t.split(/```/).map((p,i)=>i%2?'<pre><code>'+esc(p.replace(/^[\w-]*\n/,''))+'</code></pre>'
      :esc(p).replace(/`([^`\n]+)`/g,'<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g,'<b>$1</b>')).join('');
  }
  function bubble(role,text){
    const d=document.createElement('div');d.className='msg '+role;
    if(role==='assistant')d.innerHTML=fmt(text);else d.textContent=text;
    chat.appendChild(d);return d;
  }
  function render(){
    chat.innerHTML='';
    if(!cur.msgs.length){chat.innerHTML='<div class="empty"><b>AmandAI</b>Ask anything to get started.</div>';return}
    cur.msgs.forEach(m=>bubble(m.role,m.content));log.scrollTop=log.scrollHeight;
  }
  const setBusy=b=>{send.textContent=b?'Stop':'Send';send.classList.toggle('stop',b)};

  async function ask(text){
    const c=cur,msgs=c.msgs;
    msgs.push({role:'user',content:text});
    if(c.title==='New chat')c.title=titleOf(msgs);
    c.t=Date.now();persist();
    if(chat.querySelector('.empty'))chat.innerHTML='';
    bubble('user',text);
    const out=bubble('assistant','');out.innerHTML='<span class="dots"></span>';
    log.scrollTop=log.scrollHeight;
    const mine=new AbortController();ctrl=mine;setBusy(true);let full='';
    const live=()=>cur===c;
    try{
      const res=await post({model:MODEL,messages:msgs,stream:true},mine.signal);
      if(!res.ok)throw new Error('Server returned '+res.status);
      if(!(res.headers.get('content-type')||'').includes('event-stream')){
        const j=await res.json();full=j.choices?.[0]?.message?.content||'';out.innerHTML=fmt(full);
      }else{
        const rd=res.body.getReader();let buf='';
        for(;;){
          const {done,value}=await rd.read();if(done)break;
          buf+=dec.decode(value,{stream:true});
          const lines=buf.split('\n');buf=lines.pop();
          for(const l of lines){
            const s=l.trim();if(!s.startsWith('data:'))continue;
            const p=s.slice(5).trim();if(p==='[DONE]')continue;
            try{const d=JSON.parse(p).choices?.[0]?.delta?.content;
              if(d){full+=d;out.innerHTML=fmt(full);if(live())log.scrollTop=log.scrollHeight}}catch(e){}
          }
        }
      }
      if(full){msgs.push({role:'assistant',content:full})}
      else{out.remove();msgs.pop();if(live())bubble('error','Empty reply from the model. Try again.')}
    }catch(e){
      if(e.name==='AbortError'){if(full)msgs.push({role:'assistant',content:full});else{out.remove();msgs.pop()}}
      else{out.remove();msgs.pop();if(live())bubble('error','Request failed: '+e.message+'. The server may be down or blocking browser requests.')}
    }finally{c.t=Date.now();persist();if(ctrl===mine){ctrl=null;setBusy(false)}if(live())input.focus()}
  }
  function submitMsg(){
    if(ctrl){ctrl.abort();return}
    const t=input.value.trim();if(!t)return;
    input.value='';input.style.height='auto';ask(t);
  }
  send.addEventListener('click',submitMsg);
  input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();submitMsg()}});
  input.addEventListener('input',()=>{input.style.height='auto';input.style.height=Math.min(input.scrollHeight,140)+'px'});

  render();

  // ===== learn feed =====
  const THEMES=['Random','Lost crafts','Obscure history','Strange science','Language quirks','Forgotten technology','Odd nature','Old-school skills','Memory tricks','Hidden economics','Unusual maths','Rare traditions'];
  const PAL=[['#7b3fe4','#2b1578'],['#e0527a','#7a1c47'],['#1f9d8a','#0c4a56'],['#e07b2f','#7a3210'],['#3d6fe0','#18307a'],['#8a9d1f','#3d4a0c'],['#c23fe0','#5a1578']];
  const feed=$('feed');
  let theme='Random',mode='feed',cards=[],seen=[],idx=0,busy=false,failed=false,started=false;
  let saved=store.get('amandai2_saved',[]);if(!Array.isArray(saved))saved=[];
  const chipBox=$('chips');
  THEMES.forEach(t=>{
    const b=document.createElement('button');b.type='button';b.className='chip'+(t===theme?' on':'');b.textContent=t;
    b.onclick=()=>setTheme(t);chipBox.appendChild(b);
  });
  function setTheme(t){
    theme=t;[...chipBox.children].forEach(c=>c.classList.toggle('on',c.textContent===t));
    if(t!==$('custom').value.trim())$('custom').value=THEMES.includes(t)?'':t;
    setMode('feed');resetFeed();
  }
  $('goTheme').onclick=()=>{const v=$('custom').value.trim();if(v){[...chipBox.children].forEach(c=>c.classList.remove('on'));theme=v;setMode('feed');resetFeed()}};
  $('custom').addEventListener('keydown',e=>{if(e.key==='Enter')$('goTheme').click()});
  function setMode(m){
    mode=m;$('mFeed').classList.toggle('on',m==='feed');$('mSaved').classList.toggle('on',m==='saved');
    $('mSaved').textContent=saved.length?'Saved ('+saved.length+')':'Saved';
    if(m==='saved')showSaved();else{drawFeed();pump()}
  }
  $('mFeed').onclick=()=>{if(mode!=='feed')setMode('feed')};
  $('mSaved').onclick=()=>setMode('saved');

  const obs=new IntersectionObserver(es=>es.forEach(e=>{
    if(e.isIntersecting){idx=+e.target.dataset.i;if(mode==='feed')pump()}
  }),{root:feed,threshold:.6});

  function slide(c,i,list){
    const s=document.createElement('div');s.className='slide';s.dataset.i=i;
    const [a,b]=PAL[(c.h||0)%PAL.length];
    const isSaved=()=>saved.some(x=>x.title===c.title);
    s.innerHTML='<div class="vcard" style="background:linear-gradient(165deg,'+a+','+b+')">'
      +'<div class="th">'+esc(c.theme||'')+'</div><h3>'+esc(c.title)+'</h3><p>'+esc(c.lesson)+'</p>'
      +(c.try?'<div class="try"><b>Try it:</b> '+esc(c.try)+'</div>':'')
      +(c.fact?'<div class="fact"><b>Did you know:</b> '+esc(c.fact)+'</div>':'')
      +(i<list.length-1||mode==='feed'?'<div class="hint">Swipe up for the next card</div>':'')
      +'<div class="rail"><button class="rb sv" type="button"></button><button class="rb ask" type="button">?<small>Ask</small></button></div></div>';
    const sv=s.querySelector('.sv');
    const paint=()=>{sv.innerHTML=(isSaved()?'&#9829;':'&#9825;')+'<small>'+(isSaved()?'Saved':'Save')+'</small>'};
    paint();
    sv.onclick=()=>{
      if(isSaved())saved=saved.filter(x=>x.title!==c.title);else saved.unshift(c);
      store.set('amandai2_saved',saved);paint();
      $('mSaved').textContent=saved.length?'Saved ('+saved.length+')':'Saved';
    };
    s.querySelector('.ask').onclick=()=>{tab('chat');makeChat(false);ask('Tell me more about "'+c.title+'". Go deeper than this card did:\n\n'+c.lesson)};
    return s;
  }
  function plain(html){
    const s=document.createElement('div');s.className='slide plain';
    s.innerHTML='<div class="vcard">'+html+'</div>';return s;
  }
  function drawFeed(){
    obs.disconnect();feed.innerHTML='';
    cards.forEach((c,i)=>{const s=slide(c,i,cards);feed.appendChild(s);obs.observe(s)});
    if(busy)addLoader();
    if(failed)addError();
  }
  function showSaved(){
    obs.disconnect();feed.innerHTML='';feed.scrollTop=0;
    if(!saved.length){feed.appendChild(plain('<h3>No saved cards yet</h3><p>Tap the heart on any card to keep it here.</p>'));return}
    saved.forEach((c,i)=>{const s=slide(c,i,saved);feed.appendChild(s);obs.observe(s)});
  }
  function addLoader(){
    if(feed.querySelector('.ld'))return;
    const s=plain('<h3>Drawing the next card</h3><p class="dots"></p>');s.classList.add('ld');s.dataset.i=9999;feed.appendChild(s);
  }
  function addError(){
    const s=plain('<h3>That card failed</h3><p>The model sent back something unreadable.</p><button class="go" type="button">Try again</button>');
    s.classList.add('er');s.querySelector('button').onclick=()=>{failed=false;s.remove();pump()};feed.appendChild(s);
  }
  function resetFeed(){cards=[];idx=0;failed=false;feed.scrollTop=0;drawFeed();pump()}
  function startFeed(){if(started)return;started=true;setMode('feed')}

  async function generate(){
    const topic=theme==='Random'?'any surprising topic you pick yourself':'the theme "'+theme+'"';
    const prompt='Write one short learn card about '+topic+'. Pick something genuinely obscure and interesting that most people never come across, but that is legal, safe and factually accurate. Do not reuse any of these: '+(seen.slice(-20).join('; ')||'none')+'.\n'
      +'Reply with ONLY a JSON object, no markdown, with these string keys: "theme" (short category), "title" (a punchy hook, under 10 words), "lesson" (2 to 3 sentences, under 60 words, clear and vivid), "try" (one safe thing to do or look up to explore it), "fact" (one short surprising detail).';
    const res=await post({model:MODEL,stream:false,messages:[{role:'user',content:prompt}]});
    if(!res.ok)throw new Error('Server returned '+res.status);
    const j=await res.json();
    const m=(j.choices?.[0]?.message?.content||'').match(/\{[\s\S]*\}/);
    if(!m)throw new Error('unreadable');
    const c=JSON.parse(m[0]);
    if(!c.title||!c.lesson)throw new Error('incomplete');
    c.h=Math.floor(Math.random()*PAL.length);c.theme=c.theme||theme;
    return c;
  }
  async function pump(){
    if(busy||failed||mode!=='feed')return;
    if(cards.length-idx>=3)return;
    busy=true;addLoader();
    const forTheme=theme;
    try{
      const c=await generate();
      if(forTheme!==theme)return;
      seen.push(c.title);cards.push(c);
      const l=feed.querySelector('.ld');if(l)l.remove();
      if(mode==='feed'){const s=slide(c,cards.length-1,cards);feed.appendChild(s);obs.observe(s)}
    }catch(e){
      if(forTheme===theme){failed=true;const l=feed.querySelector('.ld');if(l)l.remove();if(mode==='feed')addError()}
    }finally{
      busy=false;
      if(mode!=='feed'){}else if(!failed){const l=feed.querySelector('.ld');if(l&&cards.length-idx>=3)l.remove();pump()}
    }
  }

})();
      
