(() => {
  const cfg = window.APP_CONFIG || {};
  const $ = (selector) => document.querySelector(selector);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const slugify = (value) => String(value || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  let db = null;
  let cache = {};
  let editingId = null;
  let modalType = null;
  let authCheckRunning = false;

  function notify(message, isError = false) {
    const box = $('#notice');
    box.textContent = message;
    box.hidden = false;
    box.classList.toggle('error', isError);
    window.setTimeout(() => { box.hidden = true; }, 4800);
  }
  function setLogin(message, isError = false) {
    $('#login-status').textContent = message;
    $('#login-status').classList.toggle('error', isError);
  }
  function errorText(error) {
    return error?.message || 'Something went wrong. Please try again.';
  }
  function switchView(view) {
    document.querySelectorAll('.view').forEach((node) => node.classList.toggle('active', node.id === 'view-' + view));
    document.querySelectorAll('.nav-item').forEach((node) => node.classList.toggle('active', node.dataset.view === view));
    const titles = {overview:'Executive overview',projects:'Portfolio projects',media:'Media library',content:'Content management',skills:'Skills & technologies',achievements:'Achievements',messages:'Contact messages'};
    $('#view-title').textContent = titles[view] || 'Workspace';
    if (view === 'projects') loadProjects();
    if (view === 'media') loadMedia();
    if (view === 'content') loadContent();
    if (view === 'skills') loadSkills();
    if (view === 'achievements') loadAchievements();
    if (view === 'messages') loadMessages();
  }
  function showApp(user) {
    $('#login-screen').hidden = true;
    $('#admin-app').hidden = false;
    const name = user.user_metadata?.full_name || user.user_metadata?.name || 'Ashmil PT';
    $('#user-name').textContent = name;
    $('#user-email').textContent = user.email || 'Administrator';
    $('#user-avatar').textContent = (name[0] || 'A').toUpperCase();
    loadOverview();
  }
  async function acceptSession(session) {
    const user = session?.user;
    if (!user) {
      $('#login-screen').hidden = false;
      $('#admin-app').hidden = true;
      return;
    }
    if (authCheckRunning) return;
    authCheckRunning = true;
    try {
      // The database function and RLS policies are the authorization boundary.
      const result = await db.rpc('is_admin');
      if (result.error || result.data !== true) {
        await db.auth.signOut();
        $('#login-screen').hidden = false;
        $('#admin-app').hidden = true;
        setLogin('Access denied. This account is not authorised for the admin workspace.', true);
        return;
      }
      showApp(user);
    } catch (error) {
      await db.auth.signOut();
      $('#login-screen').hidden = false;
      $('#admin-app').hidden = true;
      setLogin('Administrator access could not be verified: ' + errorText(error), true);
    } finally {
      authCheckRunning = false;
    }
  }
  async function countRows(table) {
    const result = await db.from(table).select('*', {count:'exact',head:true});
    if (result.error) throw result.error;
    return result.count || 0;
  }
  function statusPill(status) {
    const label = String(status || 'draft').toUpperCase();
    return '<span class="status-pill ' + (status === 'draft' ? 'draft' : '') + '">' + esc(label) + '</span>';
  }
  function table(headers, rows) {
    const head = headers.map((h) => '<th>' + esc(h) + '</th>').join('');
    return '<table class="data-table"><thead><tr>' + head + '</tr></thead><tbody>' +
      (rows || '<tr><td colspan="' + headers.length + '" class="empty-row">Nothing here yet.</td></tr>') + '</tbody></table>';
  }
  async function loadOverview() {
    try {
      const values = await Promise.all([countRows('projects'),countRows('media_assets'),countRows('skills'),countRows('contact_messages')]);
      const metrics = [['PROJECTS',values[0],'In your CMS'],['MEDIA ASSETS',values[1],'Registered media items'],['SKILLS',values[2],'Visible capabilities'],['MESSAGES',values[3],'Received enquiries']];
      $('#stats-grid').innerHTML = metrics.map((m) => '<article class="stat-card"><span>' + m[0] + '</span><strong>' + m[1] + '</strong><small>' + m[2] + '</small></article>').join('');
      const result = await db.from('projects').select('id,title,category,status,updated_at').order('updated_at',{ascending:false}).limit(5);
      if (result.error) throw result.error;
      $('#recent-projects').innerHTML = result.data?.length ? result.data.map((p) =>
        '<div class="simple-row"><span>' + esc(p.title) + '<small>' + esc(p.category || 'Project') + '</small></span>' + statusPill(p.status) + '</div>'
      ).join('') : '<div class="empty-row">No projects yet.</div>';
    } catch (error) {
      notify('Dashboard data could not be loaded: ' + errorText(error), true);
    }
  }
  async function loadProjects() {
    const host = $('#projects-table'); host.textContent = 'Loading projects…';
    const result = await db.from('projects').select('*').order('sort_order').order('created_at',{ascending:false});
    if (result.error) { host.textContent = 'Could not load projects: ' + errorText(result.error); return; }
    cache.projects = result.data || [];
    const rows = cache.projects.map((p) => '<tr><td><b>' + esc(p.title) + '</b><small>' + esc(p.slug) + '</small></td><td>' + esc(p.category || '—') + '</td><td>' + statusPill(p.status) + '</td><td>' + (p.featured ? 'Yes' : 'No') + '</td><td><div class="table-actions"><button data-edit="project" data-id="' + esc(p.id) + '">Edit</button><button data-delete="project" data-id="' + esc(p.id) + '">Delete</button></div></td></tr>').join('');
    host.innerHTML = table(['PROJECT','CATEGORY','STATUS','FEATURED','ACTIONS'], rows);
  }
  async function loadSkills() {
    const host = $('#skills-table'); host.textContent = 'Loading skills…';
    const result = await db.from('skills').select('*').order('sort_order').order('created_at');
    if (result.error) { host.textContent = 'Could not load skills: ' + errorText(result.error); return; }
    cache.skills = result.data || [];
    const rows = cache.skills.map((s) => '<tr><td><b>' + esc(s.name) + '</b><small>' + esc(s.description || '') + '</small></td><td>' + esc(s.category) + '</td><td>' + (s.is_visible ? 'Visible' : 'Hidden') + '</td><td><div class="table-actions"><button data-edit="skill" data-id="' + esc(s.id) + '">Edit</button><button data-delete="skill" data-id="' + esc(s.id) + '">Delete</button></div></td></tr>').join('');
    host.innerHTML = table(['SKILL','CATEGORY','PUBLIC','ACTIONS'], rows);
  }
  async function loadAchievements() {
    const host = $('#achievements-table'); host.textContent = 'Loading achievements…';
    const result = await db.from('achievements').select('*').order('sort_order').order('created_at');
    if (result.error) { host.textContent = 'Could not load achievements: ' + errorText(result.error); return; }
    cache.achievements = result.data || [];
    const rows = cache.achievements.map((a) => '<tr><td><b>' + esc(a.title) + '</b><small>' + esc(a.issuer || '') + '</small></td><td>' + esc(a.awarded_on || '—') + '</td><td>' + statusPill(a.status) + '</td><td><div class="table-actions"><button data-edit="achievement" data-id="' + esc(a.id) + '">Edit</button><button data-delete="achievement" data-id="' + esc(a.id) + '">Delete</button></div></td></tr>').join('');
    host.innerHTML = table(['ACHIEVEMENT','DATE','STATUS','ACTIONS'], rows);
  }
  async function loadMedia() {
    const host = $('#media-table'); host.textContent = 'Loading media…';
    const result = await db.from('media_assets').select('*').order('created_at',{ascending:false});
    if (result.error) { host.textContent = 'Could not load media: ' + errorText(result.error); return; }
    cache.media = result.data || [];
    const rows = cache.media.map((m) => '<tr><td><b>' + esc(m.original_name) + '</b><small>' + esc(m.mime_type || m.asset_type) + '</small></td><td>' + esc(m.provider) + '</td><td>' + esc(m.asset_type) + '</td><td>' + statusPill(m.status) + '</td><td><div class="table-actions"><button data-edit="media" data-id="' + esc(m.id) + '">Edit</button><button data-delete="media" data-id="' + esc(m.id) + '">Delete</button></div></td></tr>').join('');
    host.innerHTML = table(['ASSET','PROVIDER','TYPE','STATUS','ACTIONS'], rows);
  }
  async function loadContent() {
    const result = await db.from('site_settings').select('key,value').in('key',['hero','about','contact']);
    if (result.error) { notify('Content could not be loaded: ' + errorText(result.error), true); return; }
    const map = Object.fromEntries((result.data || []).map((row) => [row.key,row.value || {}]));
    const hero = map.hero || {}, about = map.about || {}, contact = map.contact || {};
    $('#hero-eyebrow').value = hero.eyebrow || '';
    $('#hero-headline').value = hero.headline || '';
    $('#hero-intro').value = hero.intro || '';
    $('#about-title').value = about.title || '';
    $('#about-body').value = about.body || '';
    $('#contact-headline').value = contact.headline || '';
    $('#contact-intro').value = contact.intro || '';
  }
  async function saveContent() {
    const rows = [
      {key:'hero',value:{eyebrow:$('#hero-eyebrow').value.trim(),headline:$('#hero-headline').value.trim(),intro:$('#hero-intro').value.trim()},is_public:true,description:'Public homepage hero content'},
      {key:'about',value:{title:$('#about-title').value.trim(),body:$('#about-body').value.trim()},is_public:true,description:'Public about section'},
      {key:'contact',value:{headline:$('#contact-headline').value.trim(),intro:$('#contact-intro').value.trim()},is_public:true,description:'Public contact section'}
    ];
    const result = await db.from('site_settings').upsert(rows,{onConflict:'key'});
    if (result.error) notify('Save failed: ' + errorText(result.error), true);
    else notify('Site content saved. Refresh the public site to view changes.');
  }
  async function loadMessages() {
    const host = $('#messages-table'); host.textContent = 'Loading messages…';
    const result = await db.from('contact_messages').select('*').order('created_at',{ascending:false}).limit(100);
    if (result.error) { host.textContent = 'Could not load messages: ' + errorText(result.error); return; }
    cache.messages = result.data || [];
    host.innerHTML = cache.messages.length ? cache.messages.map((m) =>
      '<article class="message-card"><div><h4>' + esc(m.subject || 'Portfolio enquiry') + '</h4><small>' + esc(m.name) + ' · ' + esc(m.email) + ' · ' + new Date(m.created_at).toLocaleString() + '</small><p>' + esc(m.message) + '</p></div><div><select data-message-status="' + esc(m.id) + '"><option value="new" ' + (m.status === 'new' ? 'selected' : '') + '>New</option><option value="read" ' + (m.status === 'read' ? 'selected' : '') + '>Read</option><option value="replied" ' + (m.status === 'replied' ? 'selected' : '') + '>Replied</option><option value="archived" ' + (m.status === 'archived' ? 'selected' : '') + '>Archived</option></select></div></article>'
    ).join('') : '<div class="empty-row">No contact messages yet.</div>';
  }
  function field(label,name,value,type,full,extra) {
    return '<label class="' + (full ? 'full' : '') + '">' + label + '<input name="' + name + '" type="' + (type || 'text') + '" value="' + esc(value) + '" ' + (extra || '') + '></label>';
  }
  function textarea(label,name,value,full,rows) {
    return '<label class="' + (full === false ? '' : 'full') + '">' + label + '<textarea name="' + name + '" rows="' + (rows || 3) + '">' + esc(value) + '</textarea></label>';
  }
  function selectField(label,name,value,options,full) {
    const opts = options.map((o) => '<option value="' + esc(o[0]) + '" ' + (String(value) === String(o[0]) ? 'selected' : '') + '>' + esc(o[1]) + '</option>').join('');
    return '<label class="' + (full ? 'full' : '') + '">' + label + '<select name="' + name + '">' + opts + '</select></label>';
  }
  function openModal(type,record) {
    record = record || {};
    modalType = type; editingId = record.id || null; $('#modal').hidden = false;
    const form = $('#modal-fields');
    if (type === 'project') {
      $('#modal-title').textContent = editingId ? 'Edit project' : 'Add project';
      form.innerHTML = field('Project title','title',record.title || '') +
        field('URL slug','slug',record.slug || '') + field('Category','category',record.category || '') +
        field('Project URL','project_url',record.project_url || '','url') +
        textarea('Short description','short_description',record.short_description || '',true,2) +
        textarea('Description','description_text',record.description?.summary || record.description?.body || '',true,3) +
        field('Technologies (comma separated)','technologies',(record.technologies || []).join(',')) +
        selectField('Publication','status',record.status || 'draft',[['draft','Draft'],['published','Published'],['archived','Archived']]) +
        selectField('Featured','featured',String(!!record.featured),[['true','Yes'],['false','No']]);
    } else if (type === 'skill') {
      $('#modal-title').textContent = editingId ? 'Edit skill' : 'Add skill';
      form.innerHTML = field('Skill name','name',record.name || '') + field('Category','category',record.category || '') +
        field('Icon name','icon_name',record.icon_name || '') + field('Display order','sort_order',record.sort_order ?? 0,'number') +
        textarea('Description','description',record.description || '',true,3) +
        selectField('Visible on site','is_visible',String(record.is_visible !== false),[['true','Visible'],['false','Hidden']]);
    } else if (type === 'achievement') {
      $('#modal-title').textContent = editingId ? 'Edit achievement' : 'Add achievement';
      form.innerHTML = field('Title','title',record.title || '') + field('Issuer','issuer',record.issuer || '') +
        field('Date','awarded_on',record.awarded_on || '','date') + field('Credential URL','credential_url',record.credential_url || '','url') +
        textarea('Description','description',record.description || '',true,3) +
        selectField('Publication','status',record.status || 'draft',[['draft','Draft'],['published','Published'],['archived','Archived']]);
    } else if (type === 'media') {
      $('#modal-title').textContent = editingId ? 'Edit media details' : 'Register external media link';
      form.innerHTML = field('Display name','original_name',record.original_name || '') +
        field('Public asset URL','public_url',record.public_url || '','url',true,'required') +
        selectField('Media type','asset_type',record.asset_type || 'image',[['image','Image'],['video','Video'],['document','Document'],['audio','Audio'],['animation','Animation'],['other','Other']]) +
        selectField('Provider','provider',record.provider || 'external',[['external','External link'],['cloudflare_r2','Cloudflare R2'],['vimeo','Vimeo']]) +
        field('MIME type','mime_type',record.mime_type || '') + textarea('Caption','caption',record.caption || '',true,2) +
        selectField('Publication','status',record.status || 'draft',[['draft','Draft'],['published','Published'],['archived','Archived']]) +
        selectField('Public visibility','is_public',String(!!record.is_public),[['true','Public'],['false','Private']]);
    }
  }
  function closeModal() {
    $('#modal').hidden = true; $('#modal-form').reset(); editingId = null; modalType = null;
  }
  async function saveModal(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    let tableName, payload;
    if (modalType === 'project') {
      tableName = 'projects';
      payload = {slug:slugify(values.slug || values.title),title:values.title.trim(),category:values.category.trim() || null,project_url:values.project_url.trim() || null,short_description:values.short_description.trim() || null,description:{summary:values.description_text.trim()},technologies:values.technologies.split(',').map((x)=>x.trim()).filter(Boolean),status:values.status,featured:values.featured === 'true',sort_order:cache.projects?.find((x)=>x.id === editingId)?.sort_order || 0};
    } else if (modalType === 'skill') {
      tableName = 'skills';
      payload = {name:values.name.trim(),category:values.category.trim(),icon_name:values.icon_name.trim() || null,sort_order:Number(values.sort_order) || 0,description:values.description.trim() || null,is_visible:values.is_visible === 'true'};
    } else if (modalType === 'achievement') {
      tableName = 'achievements';
      payload = {title:values.title.trim(),issuer:values.issuer.trim() || null,awarded_on:values.awarded_on || null,credential_url:values.credential_url.trim() || null,description:values.description.trim() || null,status:values.status,sort_order:cache.achievements?.find((x)=>x.id === editingId)?.sort_order || 0};
    } else if (modalType === 'media') {
      tableName = 'media_assets';
      payload = {original_name:values.original_name.trim(),public_url:values.public_url.trim(),asset_type:values.asset_type,provider:values.provider,mime_type:values.mime_type.trim() || null,caption:values.caption.trim() || null,status:values.status,is_public:values.is_public === 'true',folder_path:'/'};
    } else return;
    if (editingId) payload.id = editingId;
    const submit = $('#modal-form').querySelector('[type="submit"]');
    submit.disabled = true; submit.textContent = 'Saving…';
    const result = await db.from(tableName).upsert(payload);
    submit.disabled = false; submit.textContent = 'Save changes';
    if (result.error) { notify('Save failed: ' + errorText(result.error), true); return; }
    closeModal(); notify('Saved successfully.');
    if (tableName === 'projects') loadProjects();
    if (tableName === 'skills') loadSkills();
    if (tableName === 'achievements') loadAchievements();
    if (tableName === 'media_assets') loadMedia();
    loadOverview();
  }
  function findRecord(type,id) {
    const key = {project:'projects',skill:'skills',achievement:'achievements',media:'media'}[type];
    return cache[key]?.find((item) => item.id === id);
  }
  async function deleteRecord(type,id) {
    const config = {project:['projects','projects'],skill:['skills','skills'],achievement:['achievements','achievements'],media:['media_assets','media']};
    const target = config[type];
    const item = target && cache[target[1]]?.find((row) => row.id === id);
    if (!item || !window.confirm('Delete "' + (item.title || item.name || item.original_name) + '"? This cannot be undone.')) return;
    const result = await db.from(target[0]).delete().eq('id',id);
    if (result.error) { notify('Delete failed: ' + errorText(result.error), true); return; }
    notify('Item deleted.');
    if (type === 'project') loadProjects();
    if (type === 'skill') loadSkills();
    if (type === 'achievement') loadAchievements();
    if (type === 'media') loadMedia();
    loadOverview();
  }
  document.addEventListener('click',(event) => {
    const nav = event.target.closest('[data-view]');
    if (nav) { switchView(nav.dataset.view); return; }
    const edit = event.target.closest('[data-edit]');
    if (edit) { const record = findRecord(edit.dataset.edit,edit.dataset.id); if (record) openModal(edit.dataset.edit,record); return; }
    const remove = event.target.closest('[data-delete]');
    if (remove) deleteRecord(remove.dataset.delete,remove.dataset.id);
  });
  document.addEventListener('change',async (event) => {
    const id = event.target.dataset.messageStatus;
    if (!id) return;
    const result = await db.from('contact_messages').update({status:event.target.value}).eq('id',id);
    if (result.error) notify('Could not update message: ' + errorText(result.error), true);
    else notify('Message status updated.');
  });
  async function accountLogin(event) {
    event.preventDefault();
    const email = $('#admin-email').value.trim().toLowerCase();
    const password = $('#admin-pass').value;
    const button = $('#account-login');
    if (!email || !password) { setLogin('Enter your administrator email and password.',true); return; }
    button.disabled = true; button.textContent = 'Authenticating…';
    setLogin('Checking your administrator account…');
    try {
      const result = await db.auth.signInWithPassword({email,password});
      if (result.error) { setLogin(errorText(result.error),true); return; }
      await acceptSession(result.data.session);
    } catch (error) {
      setLogin(errorText(error),true);
    } finally {
      button.disabled = false; button.textContent = 'Sign In to Command Center';
    }
  }
  function togglePassword() {
    const input = $('#admin-pass'), button = $('#toggle-password');
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    button.textContent = reveal ? 'Hide' : 'Show';
    button.setAttribute('aria-pressed',String(reveal));
  }
  async function googleLogin() {
    setLogin('Opening Google sign-in…');
    const result = await db.auth.signInWithOAuth({provider:'google',options:{redirectTo:window.location.origin,queryParams:{prompt:'select_account'}}});
    if (result.error) setLogin(errorText(result.error),true);
  }
  async function start() {
    if (!window.supabase?.createClient || !cfg.supabaseUrl || !cfg.supabasePublishableKey) {
      setLogin('Supabase configuration is missing.',true); return;
    }
    db = window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{persistSession:true,autoRefreshToken:true,flowType:'pkce'}});
    $('#account-login-form').addEventListener('submit',accountLogin);
    $('#toggle-password').addEventListener('click',togglePassword);
    $('#google-login').addEventListener('click',googleLogin);
    $('#sign-out').addEventListener('click',async () => { await db.auth.signOut(); location.reload(); });
    $('#add-project').addEventListener('click',() => openModal('project'));
    $('#add-skill').addEventListener('click',() => openModal('skill'));
    $('#add-achievement').addEventListener('click',() => openModal('achievement'));
    $('#add-media').addEventListener('click',() => openModal('media'));
    $('#save-content').addEventListener('click',saveContent);
    $('#refresh-messages').addEventListener('click',loadMessages);
    $('#close-modal').addEventListener('click',closeModal);
    $('#cancel-modal').addEventListener('click',closeModal);
    $('#modal-form').addEventListener('submit',saveModal);
    const result = await db.auth.getSession();
    if (result.error) setLogin('Could not read sign-in session: ' + errorText(result.error),true);
    if (result.data.session) await acceptSession(result.data.session);
    db.auth.onAuthStateChange((_event,newSession) => { window.setTimeout(() => acceptSession(newSession),0); });
  }
  document.addEventListener('DOMContentLoaded',start);
})();