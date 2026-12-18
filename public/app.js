const $=s=>document.querySelector(s);
let token=localStorage.getItem('vidoraToken')||'';
let S=null, tab='Feed', query='';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(m){const t=$('#toast');t.textContent=m;t.classList.remove('hidden');setTimeout(()=>t.classList.add('hidden'),3400);}
async function api(path,body){
  const r=await fetch(path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d.error||'Something went wrong');
  return d;
}
async function load(){S=await api('/api/state');render();}
function avatar(u,size){return u&&u.photo?`<img class="avatar" ${size?`style="width:${size}px;height:${size}px"`:''} src="${esc(u.photo)}">`:`<div class="avatar">${esc((u?.name||'V')[0].toUpperCase())}</div>`;}
function tabs(){
  const list=['Feed','Trending','Creators','Groups','Help','Earn'];
  if(S?.me)list.push('Notifications','Profile');
  if(S?.isOwner)list.push('Admin');
  $('#tabs').innerHTML=list.map(t=>`<button class="${tab===t?'active':''}" onclick="go('${t}')">${t}${t==='Notifications'&&S.notifications.some(n=>!n.read)?' ●':''}</button>`).join('');
  $('#authArea').innerHTML=S?.me?`<button class="btn2" onclick="logout()">Log out (${esc(S.me.name.split(' ')[0])})</button>`
    :`<button class="btn2" onclick="showLogin()">Log in</button> <button class="btn" onclick="showRegister()">Create account</button>`;
}
window.go=t=>{tab=t;render();window.scrollTo(0,0);};
function postCard(p){
  const mine=S.me&&p.author&&p.author.id===S.me.id;
  return `<div class="card"><div class="postHead">${avatar(p.author)}<div><b>${esc(p.author?.name||'Creator')}</b> ${p.author?.verified?'<span class="verified">✔</span>':''}
  <div class="muted">@${esc(p.author?.username||'')} · ${new Date(p.createdAt).toLocaleDateString()} · ${p.views} views</div></div></div>
  <p>${esc(p.caption)}</p>
  <video controls preload="metadata" src="${esc(p.videoUrl)}" onplay="watch('${p.id}')"></video>
  <div class="actions">
    <button class="${p.liked?'on':''}" onclick="act('/api/like',{postId:'${p.id}'})">♥ ${p.likes}</button>
    <button onclick="document.getElementById('c-${p.id}').focus()">💬 ${p.comments.length}</button>
    <button onclick="act('/api/share',{postId:'${p.id}'})">↗ Share ${p.shares||''}</button>
    ${mine||S.isOwner?`<button onclick="if(confirm('Delete this video?'))act('/api/delete-post',{postId:'${p.id}'})">Delete</button>`:''}
  </div>
  ${p.comments.map(c=>`<div class="comment"><b>${esc(c.authorName)}</b> ${esc(c.text)}</div>`).join('')}
  ${S.me?`<div class="row"><input id="c-${p.id}" placeholder="Write a comment…"><button class="btn2" style="flex:0" onclick="comment('${p.id}')">Send</button></div>`:'<p class="muted">Log in to like and comment.</p>'}
  </div>`;
}
window.watch=id=>{fetch('/api/watch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({postId:id})});};
window.act=async(path,body)=>{try{await api(path,body);await load();}catch(e){toast(e.message);}};
window.comment=async id=>{const v=document.getElementById('c-'+id).value;try{await api('/api/comment',{postId:id,text:v});await load();}catch(e){toast(e.message);}};
function composer(){
  if(!S.me)return `<div class="card hero"><h1>Create. Grow. Earn.</h1>
  <p>Vidora is built for video creators: post your videos, grow followers, see what is trending, get help from other creators, and earn with clear rules — no guessing why a bonus is stuck.</p>
  <button class="btn" onclick="showRegister()">Create your free account</button>
  <button class="btn2" onclick="invite()">Invite friends</button></div>`;
  return `<div class="card"><h3>Post a video</h3>
  <input id="caption" placeholder="Caption — what is your video about?">
  <label class="muted">Upload video from your phone/computer (max 20 MB)</label>
  <input type="file" id="videoFile" accept="video/*">
  <input id="videoLink" placeholder="…or paste a video link instead">
  <button class="btn" onclick="postVideo(this)">Post video</button>
  <button class="btn2" onclick="invite()">Invite friends</button></div>`;
}
window.invite=async()=>{const link=location.href;try{if(navigator.share)await navigator.share({title:'Vidora',text:'Join me on Vidora — post videos, grow and earn!',url:link});else{await navigator.clipboard.writeText(link);toast('Invite link copied: '+link);}}catch{}};
function fileData(input){return new Promise((res,rej)=>{const f=input.files[0];if(!f)return res('');const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(f);});}
window.postVideo=async btn=>{
  btn.disabled=true;btn.textContent='Uploading…';
  try{
    const f=$('#videoFile').files[0];
    if(f&&f.size>20*1024*1024)throw new Error('Video must be under 20 MB on free hosting.');
    const data=await fileData($('#videoFile'));
    await api('/api/post',{caption:$('#caption').value,videoData:data,videoUrl:$('#videoLink').value});
    toast('Your video is live! 🎉');await load();
  }catch(e){toast(e.message);btn.disabled=false;btn.textContent='Post video';}
};
function creatorCard(u){
  return `<div class="card" style="text-align:center">${avatar(u,72)}<h3 style="margin:8px 0 2px">${esc(u.name)} ${u.verified?'<span class="verified">✔</span>':''}</h3>
  <div class="muted">@${esc(u.username)} ${u.niche?'· '+esc(u.niche):''}</div>
  <p>${esc(u.bio||'')}</p><span class="badge">${esc(u.level)}</span>
  <p class="muted">${u.followers} followers · ${u.following} following</p>
  ${S.me&&S.me.id!==u.id?`<button class="${u.isFollowing?'btn2':'btn'}" onclick="act('/api/follow',{userId:'${u.id}'})">${u.isFollowing?'Following':'Follow'}</button>`:''}
  </div>`;
}
function render(){
  if(!S)return;tabs();
  const q=query.toLowerCase();
  const posts=S.posts.filter(p=>!q||p.caption.toLowerCase().includes(q)||(p.author?.name||'').toLowerCase().includes(q));
  let h='';
  if(tab==='Feed')h=composer()+(posts.length?posts.map(postCard).join(''):'<div class="card">No videos yet. Be the first to post!</div>');
  else if(tab==='Trending'){const t=[...posts].sort((a,b)=>(b.views+b.likes*3+b.comments.length*2)-(a.views+a.likes*3+a.comments.length*2));
    h='<div class="card"><h2>🔥 Trending</h2><p class="muted">Ranked by real views, likes and comments. Make more of what hits.</p></div>'+(t.length?t.map(postCard).join(''):'<div class="card">Nothing trending yet.</div>');}
  else if(tab==='Creators'){const c=S.creators.filter(u=>!q||u.name.toLowerCase().includes(q)||u.username.includes(q));
    h='<h2>Creators</h2><div class="grid">'+c.map(creatorCard).join('')+'</div>';}
  else if(tab==='Groups'){
    h=`<div class="card"><h2>Groups</h2>${S.me?`<input id="gName" placeholder="Group name"><input id="gAbout" placeholder="What is this group about?"><button class="btn" onclick="makeGroup()">Create group</button>`:'<p class="muted">Log in to create and join groups.</p>'}</div>`
    +S.groups.map(g=>`<div class="card"><h3>${esc(g.name)}</h3><p>${esc(g.about||'')}</p><p class="muted">${g.memberCount} members</p>
      ${S.me?`<button class="${g.joined?'btn2':'btn'}" onclick="act('/api/group-join',{groupId:'${g.id}'})">${g.joined?'Leave':'Join group'}</button>`:''}</div>`).join('');}
  else if(tab==='Help'){
    h=`<div class="card"><h2>Creator Help Community</h2><p class="muted">Ask anything — other creators answer. No chasing support alone.</p>
    ${S.me?`<input id="qText" placeholder="Your question…"><button class="btn" onclick="askQ()">Ask</button>`:'<p class="muted">Log in to ask.</p>'}</div>`
    +S.questions.map(qq=>`<div class="card"><b>${esc(qq.authorName)}</b> ${qq.resolved?'<span class="badge">Resolved</span>':''}<p>${esc(qq.text)}</p>
      ${qq.answers.map(a=>`<div class="comment"><b>${esc(a.authorName)}</b> ${esc(a.text)}</div>`).join('')}
      ${S.me?`<div class="row"><input id="a-${qq.id}" placeholder="Your answer…"><button class="btn2" style="flex:0" onclick="answerQ('${qq.id}')">Answer</button></div>
      ${(S.me.id===qq.authorId||S.isOwner)?`<button class="btn2" onclick="act('/api/resolve',{questionId:'${qq.id}'})">${qq.resolved?'Reopen':'Mark resolved'}</button>`:''}`:''}</div>`).join('');}
  else if(tab==='Earn'){
    const f=S.me?S.me.followers:0,total=S.earnings.reduce((s,e)=>s+Number(e.amount||0),0);
    h=`<div class="card"><h2>💰 Earn on Vidora — clear rules</h2>
    <ul><li><b>Eligibility:</b> 1,000 followers</li><li><b>You earn from:</b> ads, brand deals, subscriptions and tips</li>
    <li><b>Original content only</b> — label AI-made videos as AI</li><li><b>Payout threshold:</b> $25</li>
    <li>Every earning is shown in your tracker with its reason — you always know where you stand.</li></ul>
    ${S.me?`<p>Your followers: <b>${f}</b> / 1,000 ${f>=1000?'✅ Eligible!':'— keep growing!'}</p>
    <div style="background:#ede9fe;border-radius:12px;height:16px"><div style="background:linear-gradient(90deg,#6d28d9,#f43f5e);height:16px;border-radius:12px;width:${Math.min(100,f/10)}%"></div></div>`:''}
    ${S.isOwner?`<h3>Owner earnings tracker</h3><p>Total: <b>$${total.toFixed(2)}</b> · Payout progress: ${Math.min(100,total/25*100).toFixed(0)}% of $25</p>
    ${S.earnings.map(e=>`<div class="comment">${esc(e.source)} — $${Number(e.amount).toFixed(2)} ${esc(e.note||'')} <button class="btn2" onclick="act('/api/admin',{action:'deleteEarning',earningId:'${e.id}'})">Delete</button></div>`).join('')}
    <div class="row"><select id="eSource"><option>Ads</option><option>Brand deal</option><option>Subscription</option><option>Tip</option></select>
    <input id="eAmount" type="number" step="0.01" placeholder="Amount $"><input id="eNote" placeholder="Note"></div>
    <button class="btn" onclick="logEarn()">Add earning</button>`:''}</div>`;}
  else if(tab==='Notifications'){
    h='<div class="card"><h2>Notifications</h2>'+(S.notifications.length?S.notifications.map(n=>`<div class="comment">${n.read?'':'● '}${esc(n.text)}<div class="muted">${new Date(n.createdAt).toLocaleString()}</div></div>`).join(''):'<p class="muted">Nothing yet.</p>')
    +'<button class="btn2" onclick="act(\'/api/notifications-read\',{})">Mark all read</button></div>';}
  else if(tab==='Profile'&&S.me){
    const u=S.me;
    h=`<div class="card">${u.cover?`<img class="cover" src="${esc(u.cover)}">`:'<div class="cover"></div>'}
    ${u.photo?`<img class="profilePic" src="${esc(u.photo)}">`:`<div class="profilePic avatar" style="font-size:40px">${esc(u.name[0])}</div>`}
    <h2>${esc(u.name)} ${u.verified?'<span class="verified">✔</span>':''} ${u.isOwner?'<span class="badge">Owner</span>':''}</h2>
    <p class="muted">@${esc(u.username)} · ${u.followers} followers · ${u.following} following · <span class="badge">${esc(u.level)}</span></p>
    <input id="pName" value="${esc(u.name)}" placeholder="Name"><input id="pNiche" value="${esc(u.niche)}" placeholder="Niche (e.g. Comedy, Travel)">
    <input id="pLocation" value="${esc(u.location)}" placeholder="Location"><textarea id="pBio" placeholder="Bio">${esc(u.bio)}</textarea>
    <button class="btn" onclick="saveProfile()">Save profile</button>
    <h4>Profile photo</h4><input type="file" id="photoFile" accept="image/*"><button class="btn2" onclick="uploadPhoto('photo')">Upload profile photo</button>
    <button class="btn2" onclick="act('/api/photo',{kind:'photo',image:''})">Remove</button>
    <h4>Cover photo</h4><input type="file" id="coverFile" accept="image/*"><button class="btn2" onclick="uploadPhoto('cover')">Upload cover photo</button>
    <button class="btn2" onclick="act('/api/photo',{kind:'cover',image:''})">Remove</button></div>`
    +S.posts.filter(p=>p.author&&p.author.id===u.id).map(postCard).join('');}
  else if(tab==='Admin'&&S.isOwner){
    const totalViews=S.posts.reduce((s,p)=>s+p.views,0),totalEarn=S.earnings.reduce((s,e)=>s+Number(e.amount||0),0);
    h=`<div class="card"><h2>👑 Owner Admin</h2><div class="grid">
    <div class="stat"><b>${S.creators.length}</b>Accounts</div><div class="stat"><b>${S.posts.length}</b>Videos</div>
    <div class="stat"><b>${totalViews}</b>Total views</div><div class="stat"><b>$${totalEarn.toFixed(2)}</b>Earnings tracked</div>
    <div class="stat"><b>${S.groups.length}</b>Groups</div><div class="stat"><b>${S.questions.length}</b>Help questions</div></div></div>
    <div class="card"><h3>Creators</h3>${S.creators.map(u=>`<div class="comment">${esc(u.name)} (@${esc(u.username)}) · ${u.followers} followers ${u.verified?'✔':''}
      <button class="btn2" onclick="act('/api/admin',{action:'toggleVerified',userId:'${u.id}'})">${u.verified?'Unverify':'Verify'}</button>
      ${!u.isOwner?`<button class="btn2" onclick="if(confirm('Remove this creator and their videos?'))act('/api/admin',{action:'removeCreator',userId:'${u.id}'})">Remove</button>`:''}</div>`).join('')}</div>
    <div class="card"><h3>Videos</h3>${S.posts.map(p=>`<div class="comment">${esc(p.caption||'(no caption)')} — ${esc(p.author?.name||'')} · ${p.views} views
      <button class="btn2" onclick="if(confirm('Remove this video?'))act('/api/admin',{action:'removePost',postId:'${p.id}'})">Remove</button></div>`).join('')||'<p class="muted">No videos.</p>'}</div>`;}
  $('#app').innerHTML=h;
}
window.makeGroup=async()=>{try{await api('/api/group',{name:$('#gName').value,about:$('#gAbout').value});await load();}catch(e){toast(e.message);}};
window.askQ=async()=>{try{await api('/api/question',{text:$('#qText').value});await load();}catch(e){toast(e.message);}};
window.answerQ=async id=>{try{await api('/api/answer',{questionId:id,text:document.getElementById('a-'+id).value});await load();}catch(e){toast(e.message);}};
window.logEarn=async()=>{try{await api('/api/admin',{action:'logEarning',source:$('#eSource').value,amount:$('#eAmount').value,note:$('#eNote').value});await load();}catch(e){toast(e.message);}};
window.saveProfile=async()=>{try{await api('/api/profile',{name:$('#pName').value,niche:$('#pNiche').value,location:$('#pLocation').value,bio:$('#pBio').value});toast('Profile saved');await load();}catch(e){toast(e.message);}};
window.uploadPhoto=async kind=>{
  const input=document.getElementById(kind+'File');const f=input.files[0];
  if(!f)return toast('Choose a photo first.');
  if(f.size>3*1024*1024)return toast('Photo must be under 3 MB.');
  try{await api('/api/photo',{kind,image:await fileData(input)});toast('Photo updated');await load();}catch(e){toast(e.message);}
};
function modal(html){$('#modalCard').innerHTML=html+'<p><button class="btn2" onclick="closeModal()">Close</button></p>';$('#modal').classList.remove('hidden');}
window.closeModal=()=>$('#modal').classList.add('hidden');
window.showLogin=()=>modal(`<h2>Log in to Vidora</h2>
  <input id="liId" placeholder="Gmail/email, phone number or username">
  <input id="liPw" type="password" placeholder="Password">
  <button class="btn" onclick="doLogin()">Log in</button>
  <p class="muted">Forgot password? Password reset by email/SMS code connects at public launch — contact the owner for help until then.</p>
  <p>New here? <a href="#" onclick="showRegister();return false">Create account</a></p>`);
window.doLogin=async()=>{try{const d=await api('/api/login',{identifier:$('#liId').value,password:$('#liPw').value});
  token=d.token;localStorage.setItem('vidoraToken',token);closeModal();toast('Welcome back, '+d.user.name+'!');await load();}catch(e){toast(e.message);}};
window.logout=async()=>{try{await api('/api/logout',{});}catch{}token='';localStorage.removeItem('vidoraToken');tab='Feed';await load();};
let regData={};
window.showRegister=()=>modal(`<h2>Create your Vidora account</h2>
  <div class="row"><input id="rFirst" placeholder="First name"><input id="rLast" placeholder="Surname"></div>
  <label class="muted">Date of birth</label><input id="rDob" type="date">
  <select id="rGender"><option value="">Gender</option><option>Female</option><option>Male</option><option>Other</option></select>
  <label class="muted">Sign up with</label>
  <select id="rMethod"><option value="email">Gmail / Email</option><option value="phone">Phone number</option></select>
  <input id="rContact" placeholder="Gmail/email or phone number">
  <input id="rUsername" placeholder="Username">
  <input id="rPw" type="password" placeholder="Password (at least 6 characters)">
  <input id="rOwner" placeholder="Owner claim code (owner only, optional)">
  <button class="btn" onclick="sendCode(this)">Send verification code</button>`);
window.sendCode=async btn=>{
  regData={firstName:$('#rFirst').value,lastName:$('#rLast').value,dob:$('#rDob').value,gender:$('#rGender').value,
    contact:$('#rContact').value,username:$('#rUsername').value,password:$('#rPw').value,ownerCode:$('#rOwner').value};
  btn.disabled=true;
  try{const d=await api('/api/request-code',{contact:regData.contact});
    modal(`<h2>Enter verification code</h2>
    <p>${d.delivery==='email'
      ? `We emailed a 6-digit code to <b>${esc(regData.contact)}</b>. Open your Gmail/email inbox (check spam too), then enter the code here.`
      : esc(d.note)}</p>
    ${d.previewCode?`<p class="badge">Preview code: <b>${esc(d.previewCode)}</b></p>`:''}
    <input id="rCode" inputmode="numeric" placeholder="6-digit code">
    <button class="btn" onclick="doRegister()">Verify & create account</button>
    <p class="muted">Code expires in 10 minutes. <a href="#" onclick="showRegister();return false">Resend / start again</a></p>`);
  }catch(e){toast(e.message);btn.disabled=false;}
};
window.doRegister=async()=>{try{const d=await api('/api/register',{...regData,code:$('#rCode').value});
  token=d.token;localStorage.setItem('vidoraToken',token);closeModal();
  toast(d.isOwner?'Welcome, Owner! 👑 Your Admin tab is ready.':'Welcome to Vidora, '+d.user.name+'! 🎉');await load();}catch(e){toast(e.message);}};
$('#search').addEventListener('input',e=>{query=e.target.value;if(tab!=='Creators')tab='Feed';render();});
load().catch(e=>{$('#app').innerHTML='<div class="card">Could not load Vidora. Please refresh.</div>';});
