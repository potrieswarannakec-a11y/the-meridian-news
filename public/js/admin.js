'use strict';

(() => {
  const { escapeHtml, formatRelativeTime, api, showToast } = window.Meridian;

  const adminUsernameEl = document.getElementById('admin-username');
  const logoutBtn = document.getElementById('logout-btn');

  // Stats
  const statArticles = document.getElementById('stat-articles');
  const statComments = document.getElementById('stat-comments');
  const statViews = document.getElementById('stat-views');
  const statCategories = document.getElementById('stat-categories');
  const tabCommentCount = document.getElementById('tab-comment-count');

  // Tabs
  const tabs = document.querySelectorAll('.admin-tab');
  const panelArticles = document.getElementById('panel-articles');
  const panelComments = document.getElementById('panel-comments');
  const panelSecurity = document.getElementById('panel-security');

  // Article form elements
  const articleForm = document.getElementById('article-form');
  const formHeading = document.getElementById('form-heading');
  const cancelEditBtn = document.getElementById('cancel-edit-btn');
  const editingIdInput = document.getElementById('editing-id');
  const titleInput = document.getElementById('article-title');
  const categoryInput = document.getElementById('article-category');
  const authorInput = document.getElementById('article-author');
  const summaryInput = document.getElementById('article-summary');
  const imageUrlHidden = document.getElementById('article-image-url');
  const imageUrlInput = document.getElementById('article-image-url-input');
  const imageCaptionInput = document.getElementById('article-image-caption');
  const contentInput = document.getElementById('article-content');
  const featuredInput = document.getElementById('article-featured');
  const breakingInput = document.getElementById('article-breaking');
  const publishBtn = document.getElementById('publish-btn');
  const articleError = document.getElementById('article-error');
  const articleSuccess = document.getElementById('article-success');

  // Upload zone
  const uploadZone = document.getElementById('upload-zone');
  const uploadZoneText = document.getElementById('upload-zone-text');
  const fileInput = document.getElementById('photo-file-input');
  const uploadPreview = document.getElementById('upload-preview');
  const uploadPreviewImg = document.getElementById('upload-preview-img');
  const removePhotoBtn = document.getElementById('remove-photo-btn');

  // Tables
  const articlesTbody = document.getElementById('admin-articles-tbody');
  const articlesCountLabel = document.getElementById('articles-count-label');
  const commentsTbody = document.getElementById('admin-comments-tbody');

  // Password form
  const passwordForm = document.getElementById('password-form');
  const currentPwInput = document.getElementById('current-password');
  const newPwInput = document.getElementById('new-password');
  const confirmPwInput = document.getElementById('confirm-password');
  const pwError = document.getElementById('pw-error');
  const pwSuccess = document.getElementById('pw-success');
  const pwSubmitBtn = document.getElementById('pw-submit-btn');

  let articlesCache = [];

  async function ensureAuthenticated() {
    try {
      const res = await api('/api/auth/me');
      if (!res.authenticated) {
        window.location.replace('/admin/login');
        return false;
      }
      adminUsernameEl.textContent = res.admin.username;
      return true;
    } catch {
      window.location.replace('/admin/login');
      return false;
    }
  }

  function showPhotoPreview(url) {
    imageUrlHidden.value = url || '';
    if (url) {
      uploadPreviewImg.src = url;
      uploadPreview.classList.add('is-visible');
      uploadZoneText.textContent = 'Photo attached — click to replace';
    } else {
      uploadPreviewImg.src = '';
      uploadPreview.classList.remove('is-visible');
      uploadZoneText.textContent = 'Click to upload photo or drag & drop here';
    }
  }

  async function uploadPhotoFile(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showAlert(articleError, 'Please choose an image file (PNG, JPEG, WebP, or GIF).');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      const msg = 'Image file must be 4 MB or smaller.';
      showAlert(articleError, msg);
      showToast(msg);
      return;
    }
    hideAlert(articleError);
    uploadZoneText.textContent = 'Uploading photo…';
    try {
      const fd = new FormData();
      fd.append('photo', file);
      const res = await api('/api/upload', { method: 'POST', body: fd });
      imageUrlInput.value = '';
      showPhotoPreview(res.url);
      showToast('Photo uploaded successfully.', 'success');
    } catch (err) {
      if (err.status === 401) {
        window.location.replace('/admin/login');
        return;
      }
      showPhotoPreview(imageUrlHidden.value);
      showAlert(articleError, err.message);
      showToast(err.message);
    }
  }

  function showAlert(el, msg) {
    el.textContent = msg;
    el.classList.add('is-visible');
  }

  function hideAlert(el) {
    el.textContent = '';
    el.classList.remove('is-visible');
  }

  function resetForm() {
    editingIdInput.value = '';
    formHeading.textContent = 'Publish New Article';
    publishBtn.textContent = 'Publish Story';
    cancelEditBtn.hidden = true;
    articleForm.reset();
    imageUrlInput.value = '';
    showPhotoPreview('');
    hideAlert(articleError);
  }

  async function loadStats() {
    try {
      const s = await api('/api/admin/stats');
      statArticles.textContent = String(s.article_count);
      statComments.textContent = String(s.comment_count);
      statViews.textContent = String(s.total_views);
      statCategories.textContent = String(s.category_count);
      tabCommentCount.textContent = String(s.comment_count);
    } catch (err) {
      if (err.status === 401) window.location.replace('/admin/login');
    }
  }

  async function loadArticles() {
    try {
      const data = await api('/api/news');
      articlesCache = data.articles || [];
      articlesCountLabel.textContent = `${articlesCache.length} stor${articlesCache.length === 1 ? 'y' : 'ies'}`;

      if (!articlesCache.length) {
        articlesTbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding: 28px; color: var(--ink-muted);">No articles yet. Publish your first story using the form.</td></tr>`;
        return;
      }

      articlesTbody.innerHTML = articlesCache
        .map(
          (a) => `
            <tr>
              <td>
                ${a.image_url
                  ? `<img src="${escapeHtml(a.image_url)}" alt="" class="table-thumb" />`
                  : `<div class="table-thumb" style="display:flex;align-items:center;justify-content:center;font-size:10px;color:var(--ink-muted);">No img</div>`}
              </td>
              <td>
                <a href="/article/${a.id}" target="_blank" class="table-title">${escapeHtml(a.title)}</a>
                <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center; margin-top:4px;">
                  <span class="badge">${escapeHtml(a.category)}</span>
                  ${a.is_featured ? '<span class="badge badge--featured">Lead</span>' : ''}
                  ${a.is_breaking ? '<span class="badge badge--breaking">Breaking</span>' : ''}
                  <span class="form-hint">${escapeHtml(a.author)} &middot; ${formatRelativeTime(a.created_at)}</span>
                </div>
              </td>
              <td>
                <div style="font-size:12.5px; color: var(--ink-secondary); white-space:nowrap;">
                  ${a.views} reads<br />
                  ${a.comment_count} comments
                </div>
              </td>
              <td>
                <div class="row-actions">
                  <button type="button" class="btn btn-outline btn-sm" data-edit-id="${a.id}">Edit</button>
                  <button type="button" class="btn btn-danger-outline btn-sm" data-delete-id="${a.id}">Delete</button>
                </div>
              </td>
            </tr>
          `
        )
        .join('');

      articlesTbody.querySelectorAll('[data-edit-id]').forEach((btn) => {
        btn.addEventListener('click', () => startEdit(Number(btn.dataset.editId)));
      });

      articlesTbody.querySelectorAll('[data-delete-id]').forEach((btn) => {
        btn.addEventListener('click', () => deleteArticle(Number(btn.dataset.deleteId)));
      });
    } catch (err) {
      articlesTbody.innerHTML = `<tr><td colspan="4" style="color:var(--accent);">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  async function startEdit(id) {
    hideAlert(articleError);
    hideAlert(articleSuccess);
    try {
      const data = await api(`/api/news/${id}`);
      const a = data.article;
      editingIdInput.value = String(a.id);
      titleInput.value = a.title;
      categoryInput.value = a.category;
      authorInput.value = a.author;
      summaryInput.value = a.summary;
      imageCaptionInput.value = a.image_caption || '';
      contentInput.value = a.content;
      featuredInput.checked = Boolean(a.is_featured);
      breakingInput.checked = Boolean(a.is_breaking);
      if (a.image_url && !a.image_url.startsWith('/uploads/')) {
        imageUrlInput.value = a.image_url;
      } else {
        imageUrlInput.value = '';
      }
      showPhotoPreview(a.image_url || '');
      formHeading.textContent = `Editing Article #${a.id}`;
      publishBtn.textContent = 'Save Changes';
      cancelEditBtn.hidden = false;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showAlert(articleError, err.message);
    }
  }

  async function deleteArticle(id) {
    const found = articlesCache.find((a) => a.id === id);
    const label = found ? `"${found.title}"` : 'this article';
    if (!confirm(`Delete ${label} and all its reader comments?`)) return;
    try {
      await api(`/api/news/${id}`, { method: 'DELETE' });
      if (Number(editingIdInput.value) === id) resetForm();
      showToast('Article deleted.', 'success');
      await Promise.all([loadStats(), loadArticles(), loadComments()]);
    } catch (err) {
      if (err.status === 401) window.location.replace('/admin/login');
      showToast(err.message);
    }
  }

  async function loadComments() {
    try {
      const data = await api('/api/admin/comments');
      const comments = data.comments || [];
      if (!comments.length) {
        commentsTbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding: 28px; color: var(--ink-muted);">No reader comments yet.</td></tr>`;
        return;
      }
      commentsTbody.innerHTML = comments
        .map(
          (c) => `
            <tr>
              <td style="font-weight: 600; white-space: nowrap;">${escapeHtml(c.reader_name)}</td>
              <td>
                <div style="margin-bottom: 4px; color: var(--ink);">${escapeHtml(c.body)}</div>
                <a href="/article/${c.article_id}#comments" target="_blank" class="form-hint" style="text-decoration: underline;">
                  On: ${escapeHtml(c.article_title)}
                </a>
              </td>
              <td style="white-space: nowrap; color: var(--ink-muted); font-size: 12.5px;">${formatRelativeTime(c.created_at)}</td>
              <td>
                <button type="button" class="btn btn-danger-outline btn-sm" data-del-comment="${c.id}">Delete</button>
              </td>
            </tr>
          `
        )
        .join('');

      commentsTbody.querySelectorAll('[data-del-comment]').forEach((btn) => {
        btn.addEventListener('click', () => deleteComment(Number(btn.dataset.delComment)));
      });
    } catch (err) {
      if (err.status === 401) window.location.replace('/admin/login');
      commentsTbody.innerHTML = `<tr><td colspan="4" style="color:var(--accent);">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  async function deleteComment(id) {
    if (!confirm('Remove this reader comment?')) return;
    try {
      await api(`/api/comments/${id}`, { method: 'DELETE' });
      showToast('Comment removed.', 'success');
      await Promise.all([loadStats(), loadComments(), loadArticles()]);
    } catch (err) {
      showToast(err.message);
    }
  }

  // Tab switching
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      tabs.forEach((t) => {
        const active = t.dataset.tab === target;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });
      panelArticles.hidden = target !== 'articles';
      panelComments.hidden = target !== 'comments';
      panelSecurity.hidden = target !== 'security';
      if (target === 'comments') loadComments();
    });
  });

  // Upload zone interactions
  uploadZone.addEventListener('click', () => fileInput.click());
  uploadZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) uploadPhotoFile(file);
    fileInput.value = '';
  });
  ['dragenter', 'dragover'].forEach((evt) => {
    uploadZone.addEventListener(evt, (e) => {
      e.preventDefault();
      uploadZone.classList.add('is-dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    uploadZone.addEventListener(evt, (e) => {
      e.preventDefault();
      uploadZone.classList.remove('is-dragover');
    });
  });
  uploadZone.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) uploadPhotoFile(file);
  });

  removePhotoBtn.addEventListener('click', () => {
    imageUrlInput.value = '';
    showPhotoPreview('');
  });

  imageUrlInput.addEventListener('input', () => {
    const val = imageUrlInput.value.trim();
    if (val.startsWith('http://') || val.startsWith('https://')) {
      showPhotoPreview(val);
    } else if (!val && !imageUrlHidden.value.startsWith('/uploads/')) {
      showPhotoPreview('');
    }
  });

  cancelEditBtn.addEventListener('click', resetForm);

  // Publish / Update article
  articleForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(articleError);
    hideAlert(articleSuccess);

    const editingId = editingIdInput.value;
    const payload = {
      title: titleInput.value.trim(),
      category: categoryInput.value,
      author: authorInput.value.trim() || 'Editorial Desk',
      summary: summaryInput.value.trim(),
      content: contentInput.value.trim(),
      image_url: imageUrlHidden.value || imageUrlInput.value.trim(),
      image_caption: imageCaptionInput.value.trim(),
      is_featured: featuredInput.checked,
      is_breaking: breakingInput.checked
    };

    publishBtn.disabled = true;
    publishBtn.textContent = editingId ? 'Saving…' : 'Publishing…';
    try {
      const url = editingId ? `/api/news/${editingId}` : '/api/news';
      const method = editingId ? 'PUT' : 'POST';
      await api(url, { method, body: payload });
      showAlert(articleSuccess, editingId ? 'Article updated successfully.' : 'New story published live!');
      showToast(editingId ? 'Story updated.' : 'Story published live!', 'success');
      resetForm();
      await Promise.all([loadStats(), loadArticles()]);
    } catch (err) {
      if (err.status === 401) {
        window.location.replace('/admin/login');
        return;
      }
      showAlert(articleError, err.message);
      showToast(err.message);
    } finally {
      publishBtn.disabled = false;
      publishBtn.textContent = editingIdInput.value ? 'Save Changes' : 'Publish Story';
    }
  });

  // Change password
  passwordForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(pwError);
    hideAlert(pwSuccess);

    if (newPwInput.value !== confirmPwInput.value) {
      showAlert(pwError, 'New passwords do not match.');
      return;
    }

    pwSubmitBtn.disabled = true;
    try {
      await api('/api/admin/password', {
        method: 'POST',
        body: {
          current_password: currentPwInput.value,
          new_password: newPwInput.value
        }
      });
      passwordForm.reset();
      showAlert(pwSuccess, 'Admin password updated successfully.');
      showToast('Password updated.', 'success');
    } catch (err) {
      showAlert(pwError, err.message);
    } finally {
      pwSubmitBtn.disabled = false;
    }
  });

  // Sign out
  logoutBtn.addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    window.location.href = '/admin/login';
  });

  // Init
  (async () => {
    const ok = await ensureAuthenticated();
    if (!ok) return;
    await Promise.all([loadStats(), loadArticles(), loadComments()]);
  })();
})();
