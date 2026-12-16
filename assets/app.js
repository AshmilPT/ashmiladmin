(() => {
  const cfg=window.APP_CONFIG||{};
  const allow=String(cfg.adminEmail||'').trim().toLowerCase();
  const $=s=>document.querySelector(s);
  let db=null, currentUser=null, editingId=null, modalType=null, cache={};
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const notify=(msg,error=false)=>{const n=$('#notice');n.textContent=msg;n.hidden=false;n.classList.toggle('error',error);setTimeout(()=>n.hidden=true,4800);};
  const errText=e=>e?.message||'Something went wrong. Please try again.';
  const slugify=s=>String(s||'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  function setLogin(message,isError=false){$('#login-status').textContent=message;$('#login-status').classList.toggle('error',isError);}
  function switchView(view){
    document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===`view-${view}`));
    document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
    const titles={overview:'Command Center',projects:'My Work',media:'Creative Studio',content:'Portfolio Editor',skills:'My Skills',achievements:'Milestones',messages:'Inbox',insights:'Visitor Insights',settings:'Site Settings',music:'Music Studio',activity:'Activity Log',code:'Code Library',profile:'Admin Profile'};
    $('#view-title').textContent=titles[view]||'Workspace';
    if(view==='music')loadMusicSettings(); if(view==='projects')loadProjects(); if(view==='media')loadMedia(); if(view==='code')loadCodeSnippets(); if(view==='content')loadContent(); if(view==='skills')loadSkills(); if(view==='achievements')loadAchievements(); if(view==='messages')loadMessages(); if(view==='insights')loadInsights(); if(view==='settings')loadSettings(); if(view==='activity')loadActivity();
  }
  function showApp(user){
    currentUser=user; $('#login-screen').hidden=true; $('#admin-app').hidden=false;
    const name=user.user_metadata?.full_name||user.user_metadata?.name||'Ashmil PT';
    $('#user-name').textContent=name;$('#user-email').textContent=user.email||allow;$('#user-avatar').textContent=(name[0]||'A').toUpperCase();$('#profile-name').textContent=name;$('#profile-email').textContent=user.email||allow;$('#profile-name').textContent=name;$('#profile-email').textContent=user.email||allow;
    loadOverview();
  }
  async function acceptSession(session){
    const user=session?.user;
    if(!user){$('#login-screen').hidden=false;$('#admin-app').hidden=true;return;}
    if(String(user.email||'').toLowerCase()!==allow){
      await db.auth.signOut();
      $('#login-screen').hidden=false;$('#admin-app').hidden=true;
      setLogin('Access denied. This Google account is not authorised for the admin workspace.',true);
      return;
    }
    showApp(user);
  }
  async function countRows(table,filters){
    let query=db.from(table).select('*',{count:'exact',head:true});
    if(filters) query=filters(query);
    const {count,error}=await query;
    if(error) throw error;
    return count||0;
  }
  function animateStats(){
    if(window.matchMedia&&window.matchMedia('(prefers-reduced-motion:reduce)').matches)return;
    document.querySelectorAll('#stats-grid strong[data-count]').forEach(el=>{
      const target=Number(el.dataset.count)||0;
      if(target<=0){el.textContent=String(target);return;}
      const start=performance.now(),dur=520;
      const tick=now=>{
        const p=Math.min(1,(now-start)/dur);
        const eased=1-Math.pow(1-p,3);
        el.textContent=String(Math.round(target*eased));
        if(p<1)requestAnimationFrame(tick);else el.textContent=String(target);
      };
      el.textContent='0';
      requestAnimationFrame(tick);
    });
  }
  async function logAction(action,entity_type=null,entity_id=null,details={}){try{await db.from('admin_activity').insert({actor_id:currentUser?.id||null,action,entity_type,entity_id,details});}catch(e){console.warn('Activity log write skipped',e);}}
  async function loadOverview(){
    try{
      const [projects,media,messages,pageViews,visitorRows]=await Promise.all([
        countRows('projects'),countRows('media_assets'),countRows('contact_messages'),countRows('site_analytics',q=>q.eq('event_type','page_view')),db.from('site_analytics').select('session_id').eq('event_type','page_view').limit(2000)
      ]);
      const visitors=new Set((visitorRows.data||[]).map(x=>x.session_id).filter(Boolean)).size;
      $('#stats-grid').innerHTML=[
        ['VISITORS',visitors,'Unique browser sessions'],['PAGE VIEWS',pageViews,'Recorded page visits'],['PROJECTS',projects,'Portfolio entries'],['MESSAGES',messages,'Visitor enquiries']
      ].map(x=>`<article class="stat-card"><span>${x[0]}</span><strong data-count="${Number(x[1])||0}">${x[1]}</strong><small>${x[2]}</small></article>`).join('');
      animateStats();
      const {data,error}=await db.from('projects').select('id,title,category,status,updated_at').order('updated_at',{ascending:false}).limit(5);
      if(error)throw error;
      $('#recent-projects').innerHTML=data?.length?data.map(p=>`<div class="simple-row"><span>${esc(p.title)}<small>${esc(p.category||'Project')}</small></span><span class="status-pill ${p.status==='draft'?'draft':''}">${esc(p.status||'draft').toUpperCase()}</span></div>`).join(''):'<div class="empty-row">No projects yet.</div>';
    }catch(e){notify('Dashboard data could not be loaded: '+errText(e),true);}
  }
  function table(headers,rows){return `<table class="data-table"><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows||'<tr><td colspan="6" class="empty-row">Nothing here yet.</td></tr>'}</tbody></table>`;}
  async function loadProjects(){
    const host=$('#projects-table');host.textContent='Loading projects…';
    const {data,error}=await db.from('projects').select('*').order('sort_order').order('created_at',{ascending:false});
    if(error){host.textContent='Could not load projects: '+errText(error);return;}
    cache.projects=data||[];
    const {data:pm}=await db.from('project_media').select('*');cache.projectMedia=pm||[];
    const {data:mediaRows}=await db.from('media_assets').select('id,original_name,asset_type,public_url').order('created_at',{ascending:false});cache.media=mediaRows||cache.media||[];
    const rows=cache.projects.map(p=>`<tr><td><b>${esc(p.title)}</b><small>${esc(p.slug)}</small></td><td>${esc(p.category||'—')}</td><td><span class="status-pill ${p.status==='draft'?'draft':''}">${esc(p.status).toUpperCase()}</span></td><td>${p.featured?'Yes':'No'}</td><td><div class="table-actions"><button data-edit="project" data-id="${p.id}">Edit</button><button data-delete="project" data-id="${p.id}">Delete</button></div></td></tr>`).join('');
    host.innerHTML=table(['PROJECT','CATEGORY','STATUS','FEATURED','ACTIONS'],rows);
  }
  async function loadSkills(){
    const host=$('#skills-table');host.textContent='Loading skills…';
    const {data,error}=await db.from('skills').select('*').order('sort_order').order('created_at');
    if(error){host.textContent='Could not load skills: '+errText(error);return;}
    cache.skills=data||[];
    const rows=cache.skills.map(s=>`<tr><td><b>${esc(s.name)}</b><small>${esc(s.description||'')}</small></td><td>${esc(s.category)}</td><td>${s.is_visible?'Visible':'Hidden'}</td><td><div class="table-actions"><button data-edit="skill" data-id="${s.id}">Edit</button><button data-delete="skill" data-id="${s.id}">Delete</button></div></td></tr>`).join('');
    host.innerHTML=table(['SKILL','CATEGORY','PUBLIC','ACTIONS'],rows);
  }
  async function loadAchievements(){
    const host=$('#achievements-table');host.textContent='Loading achievements…';
    const {data,error}=await db.from('achievements').select('*').order('sort_order').order('created_at');
    if(error){host.textContent='Could not load achievements: '+errText(error);return;}
    cache.achievements=data||[];
    const rows=cache.achievements.map(a=>`<tr><td><b>${esc(a.title)}</b><small>${esc(a.issuer||'')}</small></td><td>${esc(a.awarded_on||'—')}</td><td><span class="status-pill ${a.status==='draft'?'draft':''}">${esc(a.status).toUpperCase()}</span></td><td><div class="table-actions"><button data-edit="achievement" data-id="${a.id}">Edit</button><button data-delete="achievement" data-id="${a.id}">Delete</button></div></td></tr>`).join('');
    host.innerHTML=table(['ACHIEVEMENT','DATE','STATUS','ACTIONS'],rows);
  }
  async function loadMedia(){
    const host=$('#media-table');host.textContent='Loading media…';
    const {data,error}=await db.from('media_assets').select('*').order('created_at',{ascending:false});
    if(error){host.textContent='Could not load media: '+errText(error);return;}
    cache.media=data||[];
    const rows=cache.media.map(m=>`<tr><td><div class="media-row">${m.asset_type==='image'&&m.public_url?`<img src="${esc(m.public_url)}" alt="">`:m.asset_type==='video'?'▶':'▤'}<span><b>${esc(m.original_name)}</b><small>${esc(m.mime_type||m.asset_type)}</small></span></div></td><td>${esc(m.provider==='external'?'Supabase Storage':m.provider)}</td><td>${esc(m.asset_type)}</td><td><span class="status-pill ${m.status==='draft'?'draft':''}">${esc(m.status).toUpperCase()}</span></td><td><div class="table-actions"><button data-edit="media" data-id="${m.id}">Edit</button><button data-delete="media" data-id="${m.id}">Delete</button></div></td></tr>`).join('');
    host.innerHTML=table(['ASSET','PROVIDER','TYPE','STATUS','ACTIONS'],rows);
  }
  async function loadContent(){
    const {data,error}=await db.from('site_settings').select('key,value').in('key',['hero','about','contact']);
    if(error){notify('Content could not be loaded: '+errText(error),true);return;}
    const map=Object.fromEntries((data||[]).map(r=>[r.key,r.value||{}]));
    const hero=map.hero||{},about=map.about||{},contact=map.contact||{};
    $('#hero-eyebrow').value=hero.eyebrow||'';$('#hero-headline').value=hero.headline||'';$('#hero-intro').value=hero.intro||'';
    $('#about-title').value=about.title||'';$('#about-body').value=about.body||'';
    $('#contact-headline').value=contact.headline||'';$('#contact-intro').value=contact.intro||'';
  }
  async function saveContent(){
    const rows=[
      {key:'hero',value:{eyebrow:$('#hero-eyebrow').value.trim(),headline:$('#hero-headline').value.trim(),intro:$('#hero-intro').value.trim()},is_public:true,description:'Public homepage hero content'},
      {key:'about',value:{title:$('#about-title').value.trim(),body:$('#about-body').value.trim()},is_public:true,description:'Public about section'},
      {key:'contact',value:{headline:$('#contact-headline').value.trim(),intro:$('#contact-intro').value.trim()},is_public:true,description:'Public contact section'}
    ];
    const {error}=await db.from('site_settings').upsert(rows,{onConflict:'key'});
    if(error)notify('Save failed: '+errText(error),true);else{await logAction('Updated portfolio content','site_settings',null,{sections:['hero','about','contact']});notify('Site content saved and published to the public portfolio.');}
  }
  async function loadMessages(){
    const host=$('#messages-table');host.textContent='Loading messages…';
    const {data,error}=await db.from('contact_messages').select('*').order('created_at',{ascending:false}).limit(100);
    if(error){host.textContent='Could not load messages: '+errText(error);return;}
    cache.messages=data||[];
    host.innerHTML=cache.messages.length?cache.messages.map(m=>`<article class="message-card"><div><h4>${esc(m.subject||'Portfolio enquiry')}</h4><small>${esc(m.name)} · ${esc(m.email)} · ${new Date(m.created_at).toLocaleString()}</small><p>${esc(m.message)}</p>${m.admin_reply?`<p class="admin-reply-preview"><b>Reply draft:</b> ${esc(m.admin_reply)}</p>`:''}<div class="table-actions"><button type="button" data-reply-message="${m.id}">Prepare email reply ↗</button></div></div><div><select data-message-status="${m.id}"><option value="new" ${m.status==='new'?'selected':''}>New</option><option value="read" ${m.status==='read'?'selected':''}>Read</option><option value="replied" ${m.status==='replied'?'selected':''}>Replied</option><option value="archived" ${m.status==='archived'?'selected':''}>Archived</option></select></div></article>`).join(''):'<div class="empty-row">No contact messages yet.</div>';
  }
  async function uploadFiles(files){
    const progress=$('#upload-progress');progress.hidden=false;progress.textContent='Preparing upload…';
    for(const file of files){
      if(file.size>50*1024*1024){notify(file.name+' is larger than 50 MB.',true);continue;}
      if(!/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime)|application\/pdf)$/.test(file.type)){notify('Unsupported file type: '+file.name,true);continue;}
      const ext=(file.name.split('.').pop()||'file').toLowerCase().replace(/[^a-z0-9]/g,'');
      const key=`uploads/${new Date().getFullYear()}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
      progress.textContent='Uploading '+file.name+'…';
      const {error:upError}=await db.storage.from('portfolio-media').upload(key,file,{cacheControl:'31536000',upsert:false,contentType:file.type});
      if(upError){notify('Upload failed: '+errText(upError),true);continue;}
      const {data:{publicUrl}}=db.storage.from('portfolio-media').getPublicUrl(key);
      const kind=file.type.startsWith('image/')?'image':file.type.startsWith('video/')?'video':'document';
      const {error:rowError}=await db.from('media_assets').insert({provider:'external',asset_type:kind,storage_key:key,public_url:publicUrl,original_name:file.name,mime_type:file.type,size_bytes:file.size,folder_path:'/uploads',is_public:true,status:'published',metadata:{storageProvider:'supabase'}});
      if(rowError){await db.storage.from('portfolio-media').remove([key]);notify('File uploaded but media record failed: '+errText(rowError),true);continue;}
    }
    progress.textContent='Upload process finished.';setTimeout(()=>{progress.hidden=true;},2500);await loadMedia();await loadOverview();
  }
  async function loadInsights(){const host=$('#insights-panel');host.textContent='Loading analytics…';const {data,error}=await db.from('site_analytics').select('event_type,page_path,device_type,created_at').order('created_at',{ascending:false}).limit(200);if(error){host.textContent='Analytics unavailable: '+errText(error);return;}const rows=(data||[]).map(x=>`<tr><td>${esc(x.event_type)}</td><td>${esc(x.page_path)}</td><td>${esc(x.device_type||'unknown')}</td><td>${new Date(x.created_at).toLocaleString()}</td></tr>`).join('');host.innerHTML=table(['EVENT','PAGE','DEVICE','TIME'],rows||'');}
  async function loadActivity(){const host=$('#activity-panel');host.textContent='Loading activity…';const {data,error}=await db.from('admin_activity').select('*').order('created_at',{ascending:false}).limit(100);if(error){host.textContent='Activity log unavailable: '+errText(error);return;}const rows=(data||[]).map(x=>`<tr><td>${esc(x.action)}</td><td>${esc(x.entity_type||'—')}</td><td>${new Date(x.created_at).toLocaleString()}</td></tr>`).join('');host.innerHTML=table(['ACTION','AREA','TIME'],rows||'');}
  async function loadCodeSnippets(){
    const host=$('#code-snippets-table');host.textContent='Loading code snippets…';
    if(!Array.isArray(cache.projects)){const {data:projects}=await db.from('projects').select('id,title,slug').order('sort_order');cache.projects=projects||[];}
    const {data,error}=await db.from('site_settings').select('value').eq('key','code_snippets').maybeSingle();
    if(error){host.textContent='Could not load code snippets: '+errText(error);return;}
    cache.codeSnippets=Array.isArray(data?.value?.items)?data.value.items.filter(x=>x&&x.category==='robotics'):[];
    const rows=cache.codeSnippets.map(x=>'<tr><td><b>'+esc(x.title)+'</b><small>'+esc(x.category||'')+'</small></td><td>'+esc(x.lang)+'</td><td><div class="table-actions"><button data-edit="snippet" data-id="'+esc(x.id)+'">Edit</button><button data-delete="snippet" data-id="'+esc(x.id)+'">Delete</button></div></td></tr>').join('');
    host.innerHTML=table(['SNIPPET','LANGUAGE','ACTIONS'],rows||'');
  }
  async function saveCodeSnippets(items){
    const {error}=await db.from('site_settings').upsert({key:'code_snippets',value:{items},is_public:true,description:'Code snippets displayed in the public portfolio'},{onConflict:'key'});
    if(error){notify('Code library save failed: '+errText(error),true);return false;}
    cache.codeSnippets=items;await logAction('Updated public code library','site_settings');notify('Code library published.');return true;
  }
  async function loadMusicSettings(){
    const {data,error}=await db.from('site_settings').select('value').eq('key','music_settings').maybeSingle();
    if(error){notify('Music settings could not be loaded: '+errText(error),true);return;}
    const v=data?.value||{};
    $('#music-spotify-url').value=v.spotifyUrl||'';
    $('#music-audio-url').value=v.backgroundAudioUrl||'';
    $('#music-enabled').checked=v.enabled!==false;
    updateSpotifyPreview();
    $('#music-status').textContent=v.backgroundAudioUrl?'Background track is configured.':'No background track uploaded yet.';
  }
  function spotifyEmbedUrl(value){
    try{
      const u=new URL(String(value||'').trim());
      if(u.hostname!=='open.spotify.com')return '';
      const parts=u.pathname.split('/').filter(Boolean);
      if(parts[0]==='embed')return 'https://open.spotify.com/'+parts.slice(0,3).join('/');
      if(['track','playlist','album','episode','show'].includes(parts[0])&&parts[1])return 'https://open.spotify.com/embed/'+parts[0]+'/'+parts[1];
    }catch(e){}
    return '';
  }
  function updateSpotifyPreview(){
    const url=spotifyEmbedUrl($('#music-spotify-url').value);
    const frame=$('#spotify-preview');
    if(url){frame.src=url+'?utm_source=generator&theme=0';frame.hidden=false;}
    else{frame.removeAttribute('src');frame.hidden=true;}
  }
  async function saveMusicSettings(){
    const spotifyUrl=String($('#music-spotify-url').value||'').trim();
    const normalized=spotifyEmbedUrl(spotifyUrl);
    if(spotifyUrl&&!normalized){notify('Paste a valid Spotify track, album, playlist or podcast URL.',true);return;}
    let backgroundAudioUrl=String($('#music-audio-url').value||'').trim();
    const file=$('#music-audio-file').files?.[0];
    if(file){
      if(!/^audio\/(mpeg|mp3|wav|ogg|aac|mp4|webm)$/.test(file.type)||file.size>25*1024*1024){notify('Choose an MP3, WAV, OGG or AAC audio file up to 25 MB.',true);return;}
      const ext=(file.name.split('.').pop()||'mp3').toLowerCase().replace(/[^a-z0-9]/g,'');
      const key='music/'+crypto.randomUUID()+'.'+ext;
      const {error:uploadError}=await db.storage.from('portfolio-media').upload(key,file,{cacheControl:'31536000',upsert:false,contentType:file.type});
      if(uploadError){notify('Music upload failed: '+errText(uploadError),true);return;}
      const {data:{publicUrl}}=db.storage.from('portfolio-media').getPublicUrl(key);
      backgroundAudioUrl=publicUrl;
      const {error:assetError}=await db.from('media_assets').insert({provider:'external',asset_type:'audio',storage_key:key,public_url:publicUrl,original_name:file.name,mime_type:file.type,size_bytes:file.size,folder_path:'/music',is_public:true,status:'published',metadata:{storageProvider:'supabase',purpose:'portfolio-background-music'}});
      if(assetError){notify('Audio uploaded, but media library registration failed: '+errText(assetError),true);return;}
    }
    if(backgroundAudioUrl&&!/^https?:\/\//i.test(backgroundAudioUrl)){notify('Background audio URL must start with https:// or http://.',true);return;}
    const value={spotifyUrl,backgroundAudioUrl,enabled:$('#music-enabled').checked,updatedAt:new Date().toISOString()};
    const {error}=await db.from('site_settings').upsert({key:'music_settings',value,is_public:true,description:'Spotify mini player and public portfolio background music'},{onConflict:'key'});
    if(error){notify('Music settings save failed: '+errText(error),true);return;}
    $('#music-audio-url').value=backgroundAudioUrl;
    $('#music-audio-file').value='';
    $('#music-status').textContent=backgroundAudioUrl?'Background track saved. Visitors can play or mute it on the main site.':'Spotify player saved. Add an audio file to enable the main-site background song.';
    await logAction('Updated portfolio music settings','site_settings',null,{spotifyConfigured:!!spotifyUrl,backgroundAudioConfigured:!!backgroundAudioUrl});
    notify('Music settings saved and published.');
  }
  async function loadSettings(){const {data,error}=await db.from('site_settings').select('key,value').in('key',['social']);if(error){notify('Settings could not be loaded: '+errText(error),true);return;}const v=(data||[]).find(x=>x.key==='social')?.value||{};$('#setting-email').value=v.email||'ashmilpt3@gmail.com';$('#setting-instagram').value=v.instagram||'https://instagram.com/ashmilpt';$('#setting-github').value=v.github||'https://github.com/ashmilpt';}
  async function saveSettings(){const value={email:$('#setting-email').value.trim(),instagram:$('#setting-instagram').value.trim(),github:$('#setting-github').value.trim()};const {error}=await db.from('site_settings').upsert({key:'social',value,is_public:true,description:'Public contact and social links'},{onConflict:'key'});if(error)notify('Settings save failed: '+errText(error),true);else{await logAction('Updated site settings','site_settings');notify('Site settings saved.');}}
  const field=(label,name,value='',type='text',full=false,extra='')=>`<label class="${full?'full':''}">${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
  const textarea=(label,name,value='',full=true,rows=3)=>`<label class="${full?'full':''}">${label}<textarea name="${name}" rows="${rows}">${esc(value)}</textarea></label>`;
  const select=(label,name,value,options,full=false)=>`<label class="${full?'full':''}">${label}<select name="${name}">${options.map(o=>`<option value="${esc(o[0])}" ${value===o[0]?'selected':''}>${esc(o[1])}</option>`).join('')}</select></label>`;
  function openModal(type,record={}){
    modalType=type;editingId=record.id||null;$('#modal').hidden=false;
    const form=$('#modal-fields');
    if(type==='snippet'){
      $('#modal-title').textContent=editingId?'Edit code snippet':'Add code snippet';
      form.innerHTML=field('Snippet title','title',record.title||'', 'text',true)+'<label class="full">Category<input value="Robotics &amp; IoT" disabled><input type="hidden" name="category" value="robotics"></label>'+select('Linked project','projectId',record.projectId||'',[['','Choose a project'],...(cache.projects||[]).map(p=>[p.slug,p.title+' · '+p.slug])],true)+field('Language','lang',record.lang||'C++ / Arduino','text',true)+'<label class="full">Downloadable source file (optional)<input type="file" name="download_file" accept=".ino,.cpp,.c,.h,.hpp,.py,.js,.html,.css,.txt,.zip, text/plain, application/zip"><small>'+(record.download_name?'Current file: '+esc(record.download_name):'Upload a source file so visitors can download it from the project and Code sections.')+'</small></label>'+textarea('Code preview (shown in Code section)','code',record.code||'',true,12);
    }
    if(type==='project'){
      $('#modal-title').textContent=editingId?'Edit project':'Add project';
      const mediaOptions=(cache.media||[]).filter(m=>m.public_url).map(m=>[m.id,`${m.asset_type.toUpperCase()} · ${m.original_name}`]);const selectedMedia=(cache.projectMedia||[]).filter(x=>x.project_id===record.id).map(x=>x.media_asset_id);form.innerHTML=field('Project title','title',record.title||'')+field('URL slug','slug',record.slug||'')+select('Category','category',record.category||'robotics',[['robotics','Robotics & IoT'],['video','Video Editing'],['web','Web Development']],true)+field('Project URL','project_url',record.project_url||'','url')+textarea('Short description','short_description',record.short_description||'',true,2)+textarea('Description','description_text',record.description?.summary||record.description?.body||'',true,3)+field('Technologies','technologies',(record.technologies||[]).join(','))+`<label class="full">Cover media<select name="cover_asset_id"><option value="">No cover selected</option>${mediaOptions.filter(x=>cache.media.find(m=>m.id===x[0])?.asset_type==='image').map(x=>`<option value="${esc(x[0])}" ${record.cover_asset_id===x[0]?'selected':''}>${esc(x[1])}</option>`).join('')}</select><small>One image used as the project card thumbnail. It is separate from the project gallery.</small></label>`+field('Thumbnail photo URL','cover_image_url',record.description?.cover_url||'','url',true,'placeholder="Paste a direct image URL"')+`<label class="full">Upload cover image<input name="cover_image_file" type="file" accept="image/jpeg,image/png,image/webp,image/gif"><small>Upload a JPG, PNG, WEBP or GIF. This becomes the project card thumbnail.</small></label><label class="full">Project gallery<select name="gallery_media_ids" multiple size="4">${mediaOptions.map(o=>`<option value="${esc(o[0])}" ${selectedMedia.includes(o[0])?'selected':''}>${esc(o[1])}</option>`).join('')}</select><small>Select the photos and videos shown inside this project.</small></label>`+select('Status','status',record.status||'draft',[['draft','Draft'],['published','Published'],['archived','Archived']])+select('Featured','featured',String(!!record.featured),[['true','Yes'],['false','No']]);
    }else if(type==='skill'){
      $('#modal-title').textContent=editingId?'Edit skill':'Add skill';
      form.innerHTML=field('Skill name','name',record.name||'')+field('Category','category',record.category||'')+field('Icon name','icon_name',record.icon_name||'')+field('Display order','sort_order',record.sort_order??0,'number')+textarea('Description','description',record.description||'',true,3)+select('Visible on site','is_visible',String(record.is_visible!==false),[['true','Visible'],['false','Hidden']]);
    }else if(type==='achievement'){
      $('#modal-title').textContent=editingId?'Edit achievement':'Add achievement';
      const prizeOptions=[['first','First Prize'],['second','Second Prize'],['third','Third Prize']];const prizeValue=record.title?.toLowerCase().includes('second')?'second':record.title?.toLowerCase().includes('third')?'third':'first';
      form.innerHTML=select('Prize position','prize_level',prizeValue,prizeOptions,true)+field('Awarded at / Organisation','issuer',record.issuer||'','text',true,'placeholder="e.g. School Interfest 2026"')+field('Date','awarded_on',record.awarded_on||'','date')+field('Credential URL','credential_url',record.credential_url||'','url')+textarea('Achievement details','description',record.description||'',true,3)+select('Publication','status',record.status||'draft',[['draft','Draft'],['published','Published'],['archived','Archived']]);
    }else if(type==='media'){
      $('#modal-title').textContent=editingId?'Edit media details':'Register external media link';
      form.innerHTML=field('Display name','original_name',record.original_name||'')+field('Public asset URL','public_url',record.public_url||'','url',true,'required')+select('Media type','asset_type',record.asset_type||'image',[['image','Image'],['video','Video'],['document','Document'],['audio','Audio'],['animation','Animation'],['other','Other']])+select('Provider','provider',record.provider||'external',[['external','External link'],['cloudflare_r2','Cloudflare R2'],['vimeo','Vimeo']])+field('MIME type','mime_type',record.mime_type||'')+textarea('Caption','caption',record.caption||'',true,2)+select('Publication','status',record.status||'draft',[['draft','Draft'],['published','Published'],['archived','Archived']]);
    }
    $('#modal').dataset.type=type;
  }
  function closeModal(){$('#modal').hidden=true;$('#modal-form').reset();$('#send-reply-email')?.remove();editingId=null;modalType=null;}
  async function saveModal(event){
    event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget).entries());
    if(modalType==='reply'){const body=(data.reply_body||'').trim();if(!body){notify('Write a reply before saving.',true);return;}const submit=$('#modal-form').querySelector('[type=submit]');submit.disabled=true;submit.textContent='Saving reply…';const {error}=await db.from('contact_messages').update({admin_reply:body,status:'read',replied_at:null,replied_by:currentUser?.id}).eq('id',editingId);submit.disabled=false;submit.textContent='Save reply';if(error){notify('Could not save reply: '+errText(error),true);return;}const href='mailto:'+encodeURIComponent(data.reply_to)+'?subject='+encodeURIComponent(data.reply_subject||'Re: Portfolio enquiry')+'&body='+encodeURIComponent(body+'\n\n— Ashmil PT');let link=$('#send-reply-email');if(!link){link=document.createElement('a');link.id='send-reply-email';link.className='primary-button';link.textContent='Open email app to send ↗';$('#modal-form .modal-actions').appendChild(link);}link.href=href;notify('Reply saved. Open your email app using the new button, then press Send.');await logAction('Prepared reply to contact message','contact_message',editingId);await loadMessages();return;}
    if(modalType==='snippet'){
      const title=(data.title||'').trim(),lang=(data.lang||'').trim(),code=String(data.code||'');
      if(!title||!lang||!code.trim()){notify('Title, language and code are required.',true);return;}
      const items=[...(cache.codeSnippets||[])].filter(x=>x.category==='robotics');
      const previous=items.find(x=>x.id===editingId)||{};
      let download_url=previous.download_url||'',download_name=previous.download_name||'';
      const sourceFile=data.download_file instanceof File&&data.download_file.size?data.download_file:null;
      if(sourceFile){
        const allowed=/\.(ino|cpp|c|h|hpp|py|js|html|css|txt|zip)$/i.test(sourceFile.name);
        if(!allowed||sourceFile.size>10*1024*1024){notify('Use a source file (.ino, .cpp, .h, .py, .js, .html, .css, .txt or .zip) up to 10 MB.',true);return;}
        const safeName=sourceFile.name.replace(/[^a-zA-Z0-9._-]/g,'-');
        const storagePath='code-library/'+crypto.randomUUID()+'-'+safeName;
        const {error:uploadError}=await db.storage.from('portfolio-media').upload(storagePath,sourceFile,{cacheControl:'3600',upsert:false,contentType:sourceFile.type||'application/octet-stream'});
        if(uploadError){notify('Code file upload failed: '+errText(uploadError),true);return;}
        const {data:publicFile}=db.storage.from('portfolio-media').getPublicUrl(storagePath);
        download_url=publicFile?.publicUrl||'';download_name=sourceFile.name;
        if(!download_url){notify('Uploaded file URL could not be created.',true);return;}
      }
      const item={id:editingId||('snippet-'+crypto.randomUUID()),title,category:'robotics',projectId:String(data.projectId||previous.projectId||'').trim(),lang,code,download_url,download_name};
      const index=items.findIndex(x=>x.id===item.id);if(index>=0)items[index]=item;else items.unshift(item);
      const submit=$('#modal-form').querySelector('[type="submit"]');submit.disabled=true;submit.textContent='Publishing…';
      const ok=await saveCodeSnippets(items);submit.disabled=false;submit.textContent='Save changes';
      if(ok){const wasEditing=!!editingId;closeModal();await logAction((wasEditing?'Updated':'Added')+' code snippet','code_snippet',null,{title});await loadCodeSnippets();}
      return;
    }
    let table,payload;
    if(modalType==='project'){table='projects';let coverAssetId=data.cover_asset_id||null;const coverFile=data.cover_image_file instanceof File&&data.cover_image_file.size?data.cover_image_file:null;const coverUrl=String(data.cover_image_url||'').trim();if(coverFile){if(!/^image\/(jpeg|png|webp|gif)$/.test(coverFile.type)||coverFile.size>50*1024*1024){notify('Cover image must be JPG, PNG, WEBP or GIF and no larger than 50 MB.',true);return;}const ext=(coverFile.name.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'');const key=`uploads/covers/${Date.now()}-${crypto.randomUUID()}.${ext}`;const {error:uploadError}=await db.storage.from('portfolio-media').upload(key,coverFile,{cacheControl:'31536000',upsert:false,contentType:coverFile.type});if(uploadError){notify('Cover upload failed: '+errText(uploadError),true);return;}const {data:{publicUrl}}=db.storage.from('portfolio-media').getPublicUrl(key);const {data:asset,error:assetError}=await db.from('media_assets').insert({provider:'external',asset_type:'image',storage_key:key,public_url:publicUrl,original_name:coverFile.name,mime_type:coverFile.type,size_bytes:coverFile.size,folder_path:'/uploads/covers',is_public:true,status:'published',metadata:{storageProvider:'supabase'}}).select('id').single();if(assetError){await db.storage.from('portfolio-media').remove([key]);notify('Cover uploaded but could not be registered: '+errText(assetError),true);return;}coverAssetId=asset.id;}else if(coverUrl){if(!/^https?:\/\//i.test(coverUrl)){notify('Enter a valid image URL.',true);return;}const {data:asset,error:assetError}=await db.from('media_assets').insert({provider:'external',asset_type:'image',public_url:coverUrl,original_name:'Project cover image',mime_type:'image/remote',folder_path:'/external-covers',is_public:true,status:'published',metadata:{source:'cover-url'}}).select('id').single();if(assetError){notify('Could not save cover image URL: '+errText(assetError),true);return;}coverAssetId=asset.id;}payload={slug:slugify(data.slug||data.title),title:data.title.trim(),category:data.category.trim()||null,project_url:data.project_url.trim()||null,short_description:data.short_description.trim()||null,description:{summary:data.description_text.trim()},cover_asset_id:coverAssetId,technologies:data.technologies.split(',').map(x=>x.trim()).filter(Boolean),status:data.status,featured:data.featured==='true',sort_order:cache.projects?.find(x=>x.id===editingId)?.sort_order||0};}
    if(modalType==='skill'){table='skills';payload={name:data.name.trim(),category:data.category.trim(),icon_name:data.icon_name.trim()||null,sort_order:Number(data.sort_order)||0,description:data.description.trim()||null,is_visible:data.is_visible==='true'};}
    if(modalType==='achievement'){table='achievements';const prizeTitles={first:'First Prize',second:'Second Prize',third:'Third Prize'};payload={title:prizeTitles[data.prize_level]||'First Prize',issuer:data.issuer.trim()||null,awarded_on:data.awarded_on||null,credential_url:data.credential_url.trim()||null,description:data.description.trim()||null,status:data.status,sort_order:cache.achievements?.find(x=>x.id===editingId)?.sort_order||0};}
    if(modalType==='media'){table='media_assets';payload={original_name:data.original_name.trim(),public_url:data.public_url.trim(),asset_type:data.asset_type,provider:data.provider,mime_type:data.mime_type.trim()||null,caption:data.caption.trim()||null,status:data.status,is_public:true,folder_path:'/'};}
    if(editingId)payload.id=editingId;
    const submit=$('#modal-form').querySelector('[type="submit"]');submit.disabled=true;submit.textContent='Saving…';
    const {data:saved,error}=await db.from(table).upsert(payload).select().single();
    if(!error&&modalType==='project'&&saved?.id){const ids=Array.from($('#modal-fields [name=gallery_media_ids]')?.selectedOptions||[]).map(o=>o.value);await db.from('project_media').delete().eq('project_id',saved.id);if(ids.length){const {error:linkError}=await db.from('project_media').insert(ids.map((media_asset_id,index)=>({project_id:saved.id,media_asset_id,sort_order:index})));if(linkError)notify('Project saved, but gallery linking failed: '+errText(linkError),true);}}
    submit.disabled=false;submit.textContent='Save changes';
    if(error){notify('Save failed: '+errText(error),true);return;}
    const savedType=modalType,wasEditing=!!editingId;closeModal();await logAction((wasEditing?'Updated ':'Created ')+savedType,savedType,saved?.id||null);notify('Saved successfully.');if(modalType==='project')loadProjects();if(table==='projects')loadProjects();if(table==='skills')loadSkills();if(table==='achievements')loadAchievements();if(table==='media')loadMedia();loadOverview();
  }
  async function deleteRecord(type,id){
    if(type==='snippet'){
      const item=(cache.codeSnippets||[]).find(x=>x.id===id);
      if(!item||!confirm('Delete “'+item.title+'”? This cannot be undone.'))return;
      const ok=await saveCodeSnippets((cache.codeSnippets||[]).filter(x=>x.id!==id));
      if(ok)await loadCodeSnippets();
      return;
    }
    const map={project:['projects',cache.projects],skill:['skills',cache.skills],achievement:['achievements',cache.achievements],media:['media_assets',cache.media]};
    const [table,rows]=map[type]||[];const item=rows?.find(x=>x.id===id);
    if(!item||!confirm(`Delete “${item.title||item.name||item.original_name}”? This cannot be undone.`))return;
    if(type==='media'&&item.storage_key){const {error:storageError}=await db.storage.from('portfolio-media').remove([item.storage_key]);if(storageError){notify('File removal failed: '+errText(storageError),true);return;}}
    const {error}=await db.from(table).delete().eq('id',id);
    if(error){notify('Delete failed: '+errText(error),true);return;}
    await logAction('Deleted '+type,type,id);notify('Item deleted.');
    if(type==='project')loadProjects();if(type==='skill')loadSkills();if(type==='achievement')loadAchievements();if(type==='media')loadMedia();loadOverview();
  }
  function find(type,id){return cache[({project:'projects',skill:'skills',achievement:'achievements',media:'media',snippet:'codeSnippets'})[type]]?.find(x=>x.id===id);}
  document.addEventListener('click',e=>{
    const nav=e.target.closest('[data-view]');if(nav){switchView(nav.dataset.view);return;}
    const edit=e.target.closest('[data-edit]');if(edit){const rec=find(edit.dataset.edit,edit.dataset.id);if(rec)openModal(edit.dataset.edit,rec);return;}
    const del=e.target.closest('[data-delete]');if(del){deleteRecord(del.dataset.delete,del.dataset.id);return;}
      const reply=e.target.closest('[data-reply-message]');if(reply){const m=cache.messages.find(x=>x.id===reply.dataset.replyMessage);if(!m)return;modalType='reply';editingId=m.id;$('#modal-title').textContent='Reply to '+m.name;$('#modal-fields').innerHTML=field('To','reply_to',m.email,'email',true,'readonly')+field('Subject','reply_subject','Re: '+(m.subject||'Portfolio enquiry'),'text',true,'readonly')+textarea('Your reply','reply_body',m.admin_reply||'',true,7);$('#modal').hidden=false;$('#modal-form .modal-actions [type=submit]').textContent='Save reply';return;}
  });
  document.addEventListener('change',async e=>{
    const id=e.target.dataset.messageStatus;if(!id)return;
    const {error}=await db.from('contact_messages').update({status:e.target.value}).eq('id',id);
    if(error)notify('Could not update message: '+errText(error),true);else{await logAction('Updated contact message status','contact_message',id,{status:e.target.value});notify('Message status updated.');}
  });
  async function start(){
    if(!window.supabase?.createClient||!cfg.supabaseUrl||!cfg.supabasePublishableKey||!allow){setLogin('Supabase configuration is missing. Check the project URL, publishable key and admin email.');return;}
    db=window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'pkce'}});
    $('#sign-out').addEventListener('click',async()=>{await db.auth.signOut();location.reload();});
    $('#add-project').addEventListener('click',()=>openModal('project'));
    $('#add-code-snippet').addEventListener('click',()=>openModal('snippet'));
    $('#add-skill').addEventListener('click',()=>openModal('skill'));
    $('#add-achievement').addEventListener('click',()=>openModal('achievement'));
    $('#add-media').addEventListener('click',()=>openModal('media'));
    $('#choose-upload').addEventListener('click',()=>$('#media-upload-input').click());
    $('#media-upload-input').addEventListener('change',e=>uploadFiles(Array.from(e.target.files||[])));
    $('#upload-zone').addEventListener('dragover',e=>{e.preventDefault();e.currentTarget.classList.add('dragging');});
    $('#upload-zone').addEventListener('dragleave',e=>e.currentTarget.classList.remove('dragging'));
    $('#upload-zone').addEventListener('drop',e=>{e.preventDefault();e.currentTarget.classList.remove('dragging');uploadFiles(Array.from(e.dataTransfer.files||[]));});
    $('#refresh-insights').addEventListener('click',loadInsights);\n    $('#save-music').addEventListener('click',saveMusicSettings);\n    $('#music-spotify-url').addEventListener('input',updateSpotifyPreview);$('#save-settings').addEventListener('click',saveSettings);$('#profile-signout').addEventListener('click',async()=>{await db.auth.signOut();location.reload();});
    $('#save-content').addEventListener('click',saveContent);
    $('#refresh-messages').addEventListener('click',loadMessages);
    $('#close-modal').addEventListener('click',closeModal);$('#cancel-modal').addEventListener('click',closeModal);
    $('#modal-form').addEventListener('submit',saveModal);
    const {data:{session},error}=await db.auth.getSession();
    if(error)setLogin('Could not read your sign-in session: '+errText(error),true);
    if(session)await acceptSession(session);
    db.auth.onAuthStateChange((_event,newSession)=>{setTimeout(()=>acceptSession(newSession),0);});
    db.channel('portfolio-inbox-live').on('postgres_changes',{event:'*',schema:'public',table:'contact_messages'},()=>{if(!$('#view-messages').classList.contains('active'))return;loadMessages();}).subscribe();
  }
  let loginInProgress=false;
  async function login(){
    const button=$('#google-login');
    if(loginInProgress)return;
    if(!db){
      setLogin('Connecting to secure sign-in… Please tap again in a moment.',true);
      return;
    }
    loginInProgress=true;
    button.disabled=true;button.classList.add('loading');
    setLogin('Connecting to Google…');
    try{
      const {data,error}=await db.auth.signInWithOAuth({
        provider:'google',
        options:{
          redirectTo:'https://ashmil-admin.vercel.app/',
          queryParams:{prompt:'select_account'},
          skipBrowserRedirect:true
        }
      });
      if(error)throw error;
      if(!data?.url)throw new Error('Google sign-in URL was not returned by Supabase.');
      window.location.assign(data.url);
    }catch(error){
      console.error('Google OAuth launch failed:',error);
      setLogin('Could not open Google sign-in: '+errText(error),true);
      loginInProgress=false;
      button.disabled=false;button.classList.remove('loading');
    }
  }
  // Loaded with defer: the login button is already present in the document.
  const loginButton=$('#google-login');
  if(loginButton)loginButton.addEventListener('click',login);
  start().catch(error=>{
    console.error('Admin dashboard startup failed:',error);
    setLogin('Dashboard could not initialise: '+errText(error),true);
  });
})();