(() => {
  const cfg = window.APP_CONFIG || {};
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const slugify = (value) => String(value || '').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  let db = null, currentUser = null, allMessages = [], activeMessageFilter = 'all', mediaItems = [], activeMediaFilter = 'All';
  let toastTimer = 0, realtimeChannel = null, notificationsEnabled = false;

  function showToast(message, isError = false) {
    const banner = $('#toast-banner');
    const text = $('#toast-message');
    if (banner && text) {
      text.textContent = message;
      banner.hidden = false;
      banner.classList.toggle('bg-error-container', isError);
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => { banner.hidden = true; }, 3200);
      return;
    }
    let node = $('#atelier-toast');
    if (!node) {
      node = document.createElement('div');
      node.id = 'atelier-toast';
      node.className = 'fixed bottom-6 right-6 z-50 bg-surface-container-highest border border-outline-variant text-on-surface px-gutter-lg py-gutter-md rounded shadow-lg font-label text-label-md';
      document.body.appendChild(node);
    }
    node.textContent = message;
    node.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { node.hidden = true; }, 3200);
  }
  function setLogin(message, error) {
    const status = $('#login-status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('text-error', !!error);
    status.classList.toggle('text-on-surface-variant', !error);
  }
  function adminClient() {
    if (!window.supabase || !window.supabase.createClient || !cfg.supabaseUrl || !cfg.supabasePublishableKey) {
      throw new Error('Supabase configuration is missing.');
    }
    return window.supabase.createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, flowType: 'pkce' }
    });
  }
  async function confirmAdmin(session) {
    if (!session || !session.user) return false;
    const result = await db.rpc('is_admin');
    if (result.error) throw result.error;
    return result.data === true;
  }
  async function goToLogin(message) {
    try { if (db) await db.auth.signOut(); } catch (_) {}
    if (message) sessionStorage.setItem('atelier-login-message', message);
    window.location.replace('/index.html');
  }
  async function initLogin() {
    const form = $('#admin-login-form');
    if (!form) return;
    try { db = adminClient(); } catch (error) { setLogin(error.message, true); return; }
    const saved = sessionStorage.getItem('atelier-login-message');
    if (saved) { setLogin(saved, true); sessionStorage.removeItem('atelier-login-message'); }
    $('#toggle-pass')?.addEventListener('click', () => {
      const input = $('#admin-pass'), button = $('#toggle-pass');
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      button.textContent = reveal ? 'Hide' : 'Show';
      button.setAttribute('aria-pressed', String(reveal));
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = $('#login-submit');
      button.disabled = true;
      button.textContent = 'Authenticating…';
      setLogin('Checking your administrator account…', false);
      try {
        const response = await db.auth.signInWithPassword({
          email: $('#admin-email').value.trim(),
          password: $('#admin-pass').value
        });
        if (response.error) throw response.error;
        const allowed = await confirmAdmin(response.data.session);
        if (!allowed) {
          await db.auth.signOut();
          throw new Error('This account is not authorised for the administrator workspace.');
        }
        window.location.replace('/overview/ExecutiveOverview.html');
      } catch (error) {
        setLogin(error.message || 'Sign in failed. Please try again.', true);
      } finally {
        button.disabled = false;
        button.textContent = 'Sign In to Command Center';
      }
    });
    $('#google-login')?.addEventListener('click', async () => {
      setLogin('Opening Google sign-in…', false);
      try {
        const response = await db.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: window.location.origin + '/overview/ExecutiveOverview.html',
            queryParams: { prompt: 'select_account' }
          }
        });
        if (response.error) throw response.error;
      } catch (error) { setLogin(error.message, true); }
    });
    const session = await db.auth.getSession();
    if (session.error) { setLogin(session.error.message, true); return; }
    if (session.data.session) {
      try {
        const allowed = await confirmAdmin(session.data.session);
        if (allowed) window.location.replace('/overview/ExecutiveOverview.html');
        else { await db.auth.signOut(); setLogin('This account is not authorised for the administrator workspace.', true); }
      } catch (error) { setLogin(error.message, true); }
    }
  }

  async function initProtectedPage() {
    try { db = adminClient(); }
    catch (error) { window.location.replace('/index.html'); return; }
    const response = await db.auth.getSession();
    if (response.error || !response.data.session) { window.location.replace('/index.html'); return; }
    try {
      const allowed = await confirmAdmin(response.data.session);
      if (!allowed) { await goToLogin('This account is not authorised for the administrator workspace.'); return; }
      currentUser = response.data.session.user;
    } catch (_) { await goToLogin('Your administrator session could not be verified.'); return; }

    $$('a[href="/index.html"]').forEach((link) => link.addEventListener('click', async (event) => {
      event.preventDefault();
      await db.auth.signOut();
      window.location.replace('/index.html');
    }));
    db.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) window.location.replace('/index.html');
    });
    const page = document.body.dataset.page;
    if (page === 'overview') await initOverview();
    if (page === 'media') await initMedia();
    if (page === 'content') await initContent();
  }

  async function countRows(table, filter) {
    let query = db.from(table).select('*', { count: 'exact', head: true });
    if (filter) query = filter(query);
    const result = await query;
    if (result.error) throw result.error;
    return result.count || 0;
  }
  async function initOverview() {
    const greeting = $('#dynamic-greeting');
    if (greeting) greeting.textContent = 'Welcome back, Ashmil.';
    const date = $('#current-date');
    if (date) date.textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    const topLogout = $$('a').find((a) => a.textContent.includes('Logout'));
    if (topLogout) topLogout.addEventListener('click', async (e) => { e.preventDefault(); await db.auth.signOut(); window.location.replace('/index.html'); });
    await Promise.all([loadOverviewMetrics(), loadOverviewProjects(), loadInbox()]);
    subscribeToMessages();
    $('#enable-notifications')?.addEventListener('click', async () => {
      if (!('Notification' in window)) { showToast('This browser does not support desktop notifications.', true); return; }
      const permission = await Notification.requestPermission();
      notificationsEnabled = permission === 'granted';
      showToast(notificationsEnabled ? 'Desktop notifications enabled.' : 'Notification permission was not granted.', !notificationsEnabled);
    });
    $$('[data-message-filter]').forEach((button) => button.addEventListener('click', () => {
      activeMessageFilter = button.dataset.messageFilter;
      $$('[data-message-filter]').forEach((x) => x.classList.toggle('bg-surface-container-high', x === button));
      renderInbox();
    }));
    $('#messages-list')?.addEventListener('change', onMessageStatusChange);
    $('#messages-list')?.addEventListener('click', onMessageAction);
    $('#project-modal')?.querySelector('form')?.addEventListener('submit', handleCreateProject);
  }
  async function loadOverviewMetrics() {
    try {
      const [projects, published, media, unread] = await Promise.all([
        countRows('projects'),
        countRows('projects', (q) => q.eq('status','published')),
        countRows('media_assets'),
        countRows('contact_messages', (q) => q.eq('status','new'))
      ]);
      const pairs = [
        ['kpi-total-projects', projects],
        ['kpi-published-projects', published],
        ['kpi-media-assets', media]
      ];
      pairs.forEach(([id, value]) => { const node = document.getElementById(id); if (node) node.textContent = String(value); });
      const navCount = $('#sidebar-project-count');
      if (navCount) navCount.textContent = String(projects);
      updateUnreadCount(unread);
    } catch (error) { showToast('Could not load the overview: ' + error.message, true); }
  }
  async function loadOverviewProjects() {
    const result = await db.from('projects').select('id,title,slug,category,status,featured,updated_at').order('sort_order').order('updated_at',{ascending:false}).limit(8);
    if (result.error) { showToast('Could not load projects: ' + result.error.message, true); return; }
    const body = $('#recent-projects-tbody');
    if (!body) return;
    body.innerHTML = result.data.length ? result.data.map((p) =>
      '<tr class="border-b border-outline-variant"><td class="py-gutter-md font-title text-title-md text-on-surface">' + escapeHTML(p.title) + '<span class="block text-body-sm text-on-surface-variant">' + escapeHTML(p.slug) + '</span></td><td class="font-body text-body-sm text-on-surface-variant">' + escapeHTML(p.category || '—') + '</td><td><span class="px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high text-on-surface-variant font-mono text-mono-sm">' + escapeHTML((p.status || 'draft').toUpperCase()) + '</span></td><td class="font-body text-body-sm text-on-surface-variant">' + (p.featured ? 'Featured' : '—') + '</td></tr>'
    ).join('') : '<tr><td colspan="4" class="py-gutter-lg font-body text-body-sm text-on-surface-variant">No projects have been added yet.</td></tr>';
  }
  window.showToast = showToast;
  window.openProjectModal = () => { const dialog = $('#project-modal'); if (dialog?.showModal) dialog.showModal(); else showToast('Project editor is unavailable.'); };
  window.openUploadModal = () => {
    const dialog = $('#upload-modal');
    if (dialog?.showModal) dialog.showModal();
    else showToast('The upload panel is available on the Media Library page.');
  };
  window.setAnalyticsRange = (range, button) => {
    $$('.analytics-range-btn').forEach((node) => node.classList.toggle('bg-surface-container-high', node === button));
    const label = $('#chart-range-label');
    if (label) label.textContent = 'Selected range: ' + range;
    showToast('Range changed to ' + range + '.');
  };
  window.copyAssetUrl = async (url) => copyText(url);
  window.copyUrl = async (url) => copyText(url);
  async function copyText(value) {
    try { await navigator.clipboard.writeText(value); showToast('Link copied.'); }
    catch (_) { showToast('Clipboard permission was unavailable.', true); }
  }
  window.handleCreateProject = async (event) => {
    event.preventDefault();
    const title = $('#proj-title')?.value.trim();
    if (!title) { showToast('Enter a project title first.', true); return; }
    const category = $('#proj-category')?.value || null;
    const status = $('#proj-status')?.value || 'draft';
    const result = await db.from('projects').insert({
      title, slug: slugify(title), category, status, technologies: [], description: {}, featured: false
    });
    if (result.error) { showToast(result.error.message, true); return; }
    $('#project-modal')?.close();
    event.target.reset();
    showToast('Project saved.');
    await Promise.all([loadOverviewMetrics(),loadOverviewProjects()]);
  };

  async function loadInbox() {
    const result = await db.from('contact_messages').select('id,name,email,subject,message,status,created_at,read_at,admin_reply,replied_at').order('created_at',{ascending:false}).limit(100);
    if (result.error) { const host = $('#messages-list'); if (host) host.textContent = 'Messages could not be loaded: ' + result.error.message; return; }
    allMessages = result.data || [];
    updateUnreadCount(allMessages.filter((m) => m.status === 'new').length);
    renderInbox();
  }
  function updateUnreadCount(value) {
    const count = Number(value) || 0;
    const badge = $('#messages-unread-nav'), total = $('#messages-unread-count');
    if (badge) badge.textContent = String(count);
    if (total) total.textContent = String(count);
  }
  function renderInbox() {
    const host = $('#messages-list');
    if (!host) return;
    const rows = allMessages.filter((m) => activeMessageFilter === 'all' || (activeMessageFilter === 'new' ? m.status === 'new' : m.status === 'replied'));
    if (!rows.length) { host.innerHTML = '<p class="font-body text-body-sm text-on-surface-variant">No messages in this filter.</p>'; return; }
    host.innerHTML = rows.map((m) => {
      const date = m.created_at ? new Date(m.created_at).toLocaleString() : '';
      const status = m.status || 'new';
      return '<article class="bg-surface-container-lowest border border-outline-variant rounded p-gutter-md" data-message-card="' + m.id + '">' +
        '<div class="flex flex-wrap items-start justify-between gap-gutter-sm"><div><h3 class="font-headline text-headline-sm text-on-surface">' + escapeHTML(m.subject || 'Portfolio enquiry') + '</h3><p class="font-body text-body-sm text-on-surface-variant">' + escapeHTML(m.name) + ' · <a class="text-primary underline" href="mailto:' + encodeURIComponent(m.email) + '">' + escapeHTML(m.email) + '</a></p><p class="font-mono text-mono-sm text-outline">' + escapeHTML(date) + '</p></div>' +
        '<span class="px-gutter-sm py-gutter-xs rounded-full border border-outline-variant bg-surface-container text-on-surface-variant font-mono text-mono-sm">' + escapeHTML(status.toUpperCase()) + '</span></div>' +
        '<p class="mt-gutter-md font-body text-body-md text-on-surface-variant whitespace-pre-wrap break-words">' + escapeHTML(m.message) + '</p>' +
        (m.admin_reply ? '<div class="mt-gutter-md border-l-2 border-secondary pl-gutter-md"><span class="font-mono text-mono-sm text-secondary">SAVED REPLY</span><p class="font-body text-body-sm text-on-surface-variant whitespace-pre-wrap">' + escapeHTML(m.admin_reply) + '</p></div>' : '') +
        '<div class="mt-gutter-md flex flex-wrap items-center gap-gutter-sm"><select data-message-status="' + m.id + '" class="bg-surface-container border border-outline-variant rounded-sm text-on-surface font-label text-label-sm px-gutter-sm py-gutter-xs"><option value="new" ' + (status === 'new'?'selected':'') + '>Unread</option><option value="read" ' + (status === 'read'?'selected':'') + '>Read</option><option value="replied" ' + (status === 'replied'?'selected':'') + '>Replied</option><option value="archived" ' + (status === 'archived'?'selected':'') + '>Archived</option></select><button type="button" data-action="mark-read" data-id="' + m.id + '" class="px-gutter-md py-gutter-xs rounded-sm border border-outline-variant bg-surface-container text-on-surface font-label text-label-sm">Mark read</button></div>' +
        '<div class="mt-gutter-md flex flex-col gap-gutter-xs"><label class="font-label text-label-md text-on-surface">Reply to ' + escapeHTML(m.name) + '</label><textarea data-reply="' + m.id + '" rows="3" placeholder="Write a reply…" class="w-full bg-surface-container border border-outline-variant rounded-sm text-on-surface font-body text-body-sm p-gutter-md">' + escapeHTML(m.admin_reply || '') + '</textarea><div class="flex flex-wrap gap-gutter-sm"><button type="button" data-action="prepare-reply" data-id="' + m.id + '" class="px-gutter-md py-gutter-sm rounded-sm bg-primary-container text-on-primary-container font-label text-label-sm">Save reply &amp; open email</button><button type="button" data-action="mark-replied" data-id="' + m.id + '" class="px-gutter-md py-gutter-sm rounded-sm border border-outline-variant bg-surface-container text-on-surface font-label text-label-sm">Mark as replied</button></div></div>' +
        '</article>';
    }).join('');
  }
  async function onMessageStatusChange(event) {
    const select = event.target.closest('[data-message-status]');
    if (!select) return;
    const nextStatus = select.value;
    const patch = { status: nextStatus };
    if (nextStatus === 'read' || nextStatus === 'replied' || nextStatus === 'archived') patch.read_at = new Date().toISOString();
    if (nextStatus === 'new') patch.read_at = null;
    if (nextStatus === 'replied') { patch.replied_at = new Date().toISOString(); patch.replied_by = currentUser.id; }
    const result = await db.from('contact_messages').update(patch).eq('id',select.dataset.messageStatus);
    if (result.error) { showToast('Status update failed: ' + result.error.message, true); return; }
    showToast('Message marked ' + nextStatus + '.');
    await loadInbox();
  }
  async function onMessageAction(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const id = button.dataset.id, record = allMessages.find((m) => m.id === id);
    if (!record) return;
    if (button.dataset.action === 'mark-read') {
      const result = await db.from('contact_messages').update({status:'read',read_at:new Date().toISOString()}).eq('id',id);
      if (result.error) { showToast(result.error.message,true); return; }
      await loadInbox(); showToast('Message marked as read.'); return;
    }
    if (button.dataset.action === 'mark-replied') {
      const result = await db.from('contact_messages').update({status:'replied',read_at:new Date().toISOString(),replied_at:new Date().toISOString(),replied_by:currentUser.id}).eq('id',id);
      if (result.error) { showToast(result.error.message,true); return; }
      await loadInbox(); showToast('Message marked as replied.'); return;
    }
    if (button.dataset.action === 'prepare-reply') {
      const textarea = $('[data-reply="' + id + '"]');
      const reply = textarea ? textarea.value.trim() : '';
      if (!reply) { showToast('Write your reply first.',true); return; }
      const result = await db.from('contact_messages').update({admin_reply:reply,status:'read',read_at:new Date().toISOString()}).eq('id',id);
      if (result.error) { showToast('Reply could not be saved: ' + result.error.message,true); return; }
      const subject = 'Re: ' + (record.subject || 'Your message to Ashmil');
      const body = 'Hi ' + record.name + ',\n\n' + reply + '\n\n— Ashmil PT';
      const mailto = 'mailto:' + encodeURIComponent(record.email) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
      window.location.href = mailto;
      await loadInbox();
      showToast('Reply saved. Your email app opened; send it there to notify the sender.');
    }
  }
  function subscribeToMessages() {
    if (realtimeChannel) db.removeChannel(realtimeChannel);
    realtimeChannel = db.channel('atelier-contact-messages')
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'contact_messages'},(payload) => {
        const row = payload.new || {};
        showToast('New message received from ' + (row.name || 'your portfolio') + '.');
        if ('Notification' in window && Notification.permission === 'granted') {
          try { new Notification('New portfolio message', { body: (row.name || 'Someone') + ': ' + String(row.subject || row.message || 'New message').slice(0,110) }); } catch (_) {}
        }
        loadInbox();
        loadOverviewMetrics();
      })
      .subscribe();
  }

  async function initMedia() {
    const host = $('#media-grid');
    const search = $('#media-search');
    await loadMedia();
    search?.addEventListener('input', renderMedia);
    $$('[onclick^="filterMedia"]').forEach((button) => button.addEventListener('click', () => renderMedia()));
    $('#multi-upload')?.addEventListener('change', (event) => {
      const files = Array.from(event.target.files || []);
      if (!files.length) return;
      const queue = $('#upload-queue'), label = $('#queue-label');
      if (label) label.textContent = files.length + ' file(s) selected: ' + files.map((f) => f.name).join(', ');
      if (queue) queue.hidden = false;
      showToast('File upload is not activated yet. Add the Cloudflare R2 server-side upload credentials to enable storage.', true);
    });
    $('#view-toggle-btn')?.addEventListener('click', () => {
      const grid = $('#media-grid');
      if (!grid) return;
      grid.classList.toggle('grid-cols-1');
      grid.classList.toggle('md:grid-cols-2');
      grid.classList.toggle('xl:grid-cols-3');
      $('#view-toggle-btn').textContent = grid.classList.contains('grid-cols-1') ? 'Grid View' : 'List View';
    });
  }
  async function loadMedia() {
    const result = await db.from('media_assets').select('id,original_name,provider,asset_type,public_url,embed_url,status,caption,mime_type,created_at').order('created_at',{ascending:false});
    if (result.error) { showToast('Could not load media: ' + result.error.message,true); return; }
    mediaItems = result.data || [];
    renderMedia();
  }
  function renderMedia() {
    const host = $('#media-grid');
    if (!host) return;
    const term = ($('#media-search')?.value || '').toLowerCase();
    const rows = mediaItems.filter((m) => {
      const matchType = activeMediaFilter === 'All' || (activeMediaFilter === 'image' ? m.asset_type === 'image' : activeMediaFilter === 'video' ? m.asset_type === 'video' : ['document','pdf'].includes(m.asset_type));
      const matchText = [m.original_name,m.caption,m.provider,m.asset_type].join(' ').toLowerCase().includes(term);
      return matchType && matchText;
    });
    host.innerHTML = rows.length ? rows.map((m) => '<article class="bg-surface-container-low border border-outline-variant rounded p-gutter-md flex flex-col gap-gutter-sm"><div class="h-32 bg-surface-container-lowest border border-outline-variant rounded-sm flex items-center justify-center text-primary"><span class="material-symbols-outlined text-4xl">' + (m.asset_type === 'video' ? 'movie' : m.asset_type === 'document' ? 'description' : 'image') + '</span></div><div class="flex items-start justify-between gap-gutter-sm"><div class="min-w-0"><h3 class="font-title text-title-md text-on-surface break-words">' + escapeHTML(m.original_name) + '</h3><p class="font-body text-body-sm text-on-surface-variant">' + escapeHTML(m.provider) + ' · ' + escapeHTML(m.asset_type) + '</p></div><span class="font-mono text-mono-sm text-outline">' + escapeHTML((m.status||'draft').toUpperCase()) + '</span></div>' + (m.caption ? '<p class="font-body text-body-sm text-on-surface-variant">' + escapeHTML(m.caption) + '</p>' : '') + '<div class="flex items-center gap-gutter-sm"><button type="button" data-copy-url="' + escapeHTML(m.public_url || m.embed_url || '') + '" class="px-gutter-md py-gutter-xs rounded-sm bg-surface-container-high border border-outline-variant font-label text-label-sm text-on-surface">Copy URL</button></div></article>').join('') : '<p class="font-body text-body-sm text-on-surface-variant">No media assets match this filter.</p>';
    $$('[data-copy-url]',host).forEach((button) => button.addEventListener('click', () => copyText(button.dataset.copyUrl)));
  }
  window.filterMedia = (type, button) => {
    activeMediaFilter = type;
    $$('.type-btn').forEach((node) => node.classList.remove('bg-surface-container-high','text-on-surface'));
    button?.classList.add('bg-surface-container-high','text-on-surface');
    renderMedia();
  };
  window.toggleViewMode = () => $('#view-toggle-btn')?.click();
  window.handleFiles = (files) => {
    if (!files || !files.length) return;
    showToast('File selected. Server-side R2 upload credentials are required before it can be stored.',true);
  };

  async function initContent() {
    const saveButton = $$('button').find((button) => button.textContent.includes('Save & Publish Changes'));
    saveButton?.addEventListener('click', saveContent);
    const skillsButton = $$('button').find((button) => button.textContent.includes('Add Skill'));
    skillsButton?.addEventListener('click', addSkill);
    const awardsButton = $$('button').find((button) => button.textContent.includes('Add Award'));
    awardsButton?.addEventListener('click', addAchievement);
    await Promise.all([loadContent(),loadSkills(),loadAchievements()]);
  }
  async function loadContent() {
    const result = await db.from('site_settings').select('key,value').in('key',['hero','about','contact','socials']);
    if (result.error) { showToast(result.error.message,true); return; }
    const map = Object.fromEntries((result.data || []).map((row) => [row.key,row.value || {}]));
    const hero = map.hero || {}, contact = map.contact || {}, socials = map.socials || {};
    if ($('#hero-headline')) $('#hero-headline').value = hero.headline || '';
    if ($('#portfolio-bio')) $('#portfolio-bio').value = hero.intro || '';
    if ($('#contact-email')) $('#contact-email').value = socials.email || '';
    if ($('#contact-github')) $('#contact-github').value = socials.github || '';
    if ($('#contact-instagram')) $('#contact-instagram').value = socials.instagram || '';
    if ($('#contact-pinterest')) $('#contact-pinterest').value = socials.pinterest || '';
    if ($('#contact-location')) $('#contact-location').value = contact.location || '';
  }
  async function saveContent() {
    const hero = { eyebrow:'ROBOTICS · IoT · DIGITAL CRAFT', headline:($('#hero-headline')?.value || '').trim(), intro:($('#portfolio-bio')?.value || '').trim() };
    const contact = { location:($('#contact-location')?.value || '').trim() };
    const socials = {
      email:($('#contact-email')?.value || '').trim(),
      github:($('#contact-github')?.value || '').trim(),
      instagram:($('#contact-instagram')?.value || '').trim(),
      pinterest:($('#contact-pinterest')?.value || '').trim()
    };
    for (const key of ['github','instagram','pinterest']) {
      if (socials[key] && !/^https?:\/\//i.test(socials[key])) { showToast(key + ' must start with https://',true); return; }
    }
    const result = await db.from('site_settings').upsert([
      {key:'hero',value:hero,is_public:true,description:'Homepage hero copy'},
      {key:'contact',value:contact,is_public:true,description:'Public contact and location settings'},
      {key:'socials',value:socials,is_public:true,description:'Public social profiles and contact links'}
    ],{onConflict:'key'});
    if (result.error) { showToast('Could not save content: ' + result.error.message,true); return; }
    showToast('Content and social links saved.');
  }
  async function loadSkills() {
    const result = await db.from('skills').select('*').order('sort_order');
    if (result.error) { showToast(result.error.message,true); return; }
    const host = $('#skills-list');
    if (host) host.innerHTML = (result.data || []).map((skill) => '<span class="px-gutter-md py-gutter-xs rounded-full bg-surface-container border border-outline-variant font-mono text-mono-sm text-on-surface">' + escapeHTML(skill.name) + '</span>').join('') || '<p class="font-body text-body-sm text-on-surface-variant">No skills saved yet.</p>';
  }
  async function addSkill() {
    const name = window.prompt('Skill name');
    if (!name || !name.trim()) return;
    const category = window.prompt('Skill category','Technology') || 'Technology';
    const result = await db.from('skills').insert({name:name.trim(),category:category.trim(),sort_order:100,is_visible:true});
    if (result.error) { showToast(result.error.message,true); return; }
    await loadSkills(); showToast('Skill added.');
  }
  async function loadAchievements() {
    const result = await db.from('achievements').select('*').order('sort_order');
    if (result.error) { showToast(result.error.message,true); return; }
    const host = $('#achievements-list');
    if (!host) return;
    host.innerHTML = (result.data || []).map((a) => '<li class="flex items-center justify-between gap-gutter-md pb-gutter-md border-b border-outline-variant"><div class="flex flex-col"><span class="font-title text-title-md text-on-surface">' + escapeHTML(a.title) + '</span><span class="font-body text-body-sm text-on-surface-variant">' + escapeHTML(a.issuer || '') + '</span></div><span class="font-mono text-mono-sm text-outline">' + escapeHTML(a.awarded_on ? new Date(a.awarded_on + 'T00:00:00').getFullYear() : '') + '</span></li>').join('') || '<li class="font-body text-body-sm text-on-surface-variant">No achievements saved yet.</li>';
  }
  async function addAchievement() {
    const title = window.prompt('Achievement title');
    if (!title || !title.trim()) return;
    const issuer = window.prompt('Awarded by / issuer','') || '';
    const result = await db.from('achievements').insert({title:title.trim(),issuer:issuer.trim() || null,status:'published',sort_order:100});
    if (result.error) { showToast(result.error.message,true); return; }
    await loadAchievements(); showToast('Achievement added.');
  }

  document.addEventListener('DOMContentLoaded', () => {
    if ($('#admin-login-form')) initLogin();
    else if (document.body.dataset.page) initProtectedPage();
  });
})();