'use strict';

(() => {
  const {
    escapeHtml,
    formatDate,
    formatRelativeTime,
    estimateReadMinutes,
    initials,
    api,
    showToast,
    renderMedia
  } = window.Meridian;

  const container = document.getElementById('article-container');
  const commentsSection = document.getElementById('comments');
  const commentCountEl = document.getElementById('comment-count');
  const commentListEl = document.getElementById('comment-list');
  const commentForm = document.getElementById('comment-form');
  const readerNameInput = document.getElementById('reader-name');
  const commentBodyInput = document.getElementById('comment-body');
  const commentErrorEl = document.getElementById('comment-error');
  const commentSubmitBtn = document.getElementById('comment-submit');
  const relatedSection = document.getElementById('related-section');
  const relatedGrid = document.getElementById('related-grid');
  const adminNavLink = document.getElementById('admin-nav-link');
  const adminNavLabel = document.getElementById('admin-nav-label');

  function getArticleId() {
    const pathMatch = /^\/article\/(\d+)/.exec(window.location.pathname);
    if (pathMatch) return Number(pathMatch[1]);
    const q = new URLSearchParams(window.location.search).get('id');
    return q ? Number(q) : null;
  }

  const articleId = getArticleId();

  // Remember reader name locally for convenient commenting (no login required)
  const savedName = localStorage.getItem('meridian_reader_name');
  if (savedName) readerNameInput.value = savedName;

  async function checkAdminHeader() {
    try {
      const res = await api('/api/auth/me');
      if (res.authenticated) {
        adminNavLink.href = '/admin';
        adminNavLabel.textContent = 'Admin Studio';
      }
    } catch {
      // ignore
    }
  }

  function renderComments(comments) {
    commentCountEl.textContent = String(comments.length);
    if (!comments.length) {
      commentListEl.innerHTML = `
        <div class="empty-state" style="padding: 28px;">
          <p style="margin:0;">No comments yet. Be the first reader to join the conversation.</p>
        </div>
      `;
      return;
    }

    commentListEl.innerHTML = comments
      .map(
        (c) => `
          <article class="comment-card">
            <div class="comment-card__header">
              <div class="comment-author">
                <span class="avatar-circle">${escapeHtml(initials(c.reader_name))}</span>
                <span>${escapeHtml(c.reader_name)}</span>
              </div>
              <time class="comment-card__time" title="${escapeHtml(c.created_at)}">${formatRelativeTime(c.created_at)}</time>
            </div>
            <p class="comment-card__body">${escapeHtml(c.body)}</p>
          </article>
        `
      )
      .join('');
  }

  function renderRelated(items) {
    if (!items || !items.length) return;
    relatedSection.hidden = false;
    relatedGrid.innerHTML = items
      .map(
        (item) => `
          <a href="/article/${item.id}" class="news-card">
            <div class="news-card__media">
              ${renderMedia(item.image_url, item.title)}
            </div>
            <div class="news-card__body" style="padding: 14px;">
              <span class="kicker">${escapeHtml(item.category)}</span>
              <h3 class="news-card__title" style="font-size: 1.02rem;">${escapeHtml(item.title)}</h3>
              <div class="meta-row">
                <span>${formatRelativeTime(item.created_at)}</span>
                <span>${item.comment_count} comment${item.comment_count === 1 ? '' : 's'}</span>
              </div>
            </div>
          </a>
        `
      )
      .join('');
  }

  function renderArticle(article) {
    document.title = `${article.title} — The Meridian`;
    const paragraphs = String(article.content || '')
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${escapeHtml(p).replaceAll('\n', '<br />')}</p>`)
      .join('');

    const readMin = estimateReadMinutes(article.content);
    const figureHtml = article.image_url
      ? `
          <figure class="article-figure">
            <img src="${escapeHtml(article.image_url)}" alt="${escapeHtml(article.title)}" />
            ${article.image_caption ? `<figcaption>${escapeHtml(article.image_caption)}</figcaption>` : ''}
          </figure>
        `
      : '';

    container.innerHTML = `
      <article>
        <header class="article-header">
          <div class="kicker">
            ${article.is_breaking ? '<span class="kicker__tag">Breaking</span>' : ''}
            <span>${escapeHtml(article.category)}</span>
          </div>
          <h1 class="article-title">${escapeHtml(article.title)}</h1>
          <p class="article-standfirst">${escapeHtml(article.summary)}</p>
          <div class="article-byline">
            <div>
              By <strong>${escapeHtml(article.author)}</strong> &middot; Published ${formatDate(article.created_at)}
            </div>
            <div>
              ${readMin} min read &middot; ${article.views} read${article.views === 1 ? '' : 's'}
            </div>
          </div>
        </header>
        ${figureHtml}
        <div class="article-content">
          ${paragraphs}
        </div>
      </article>
    `;
  }

  let currentComments = [];

  async function loadArticle() {
    if (!articleId) {
      container.innerHTML = `<div class="empty-state"><h3>Article not found</h3><p><a href="/" class="btn btn-outline btn-sm">Return to Front Page</a></p></div>`;
      return;
    }
    try {
      const data = await api(`/api/news/${articleId}`);
      renderArticle(data.article);
      currentComments = data.comments || [];
      renderComments(currentComments);
      commentsSection.hidden = false;
      renderRelated(data.related || []);
    } catch (err) {
      container.innerHTML = `<div class="empty-state"><h3>Unable to load story</h3><p>${escapeHtml(err.message)}</p><a href="/" class="btn btn-outline btn-sm">Back to Front Page</a></div>`;
    }
  }

  commentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    commentErrorEl.classList.remove('is-visible');
    const readerName = readerNameInput.value.trim() || 'Guest Reader';
    const body = commentBodyInput.value.trim();

    if (body.length < 2) {
      commentErrorEl.textContent = 'Please write a comment before posting.';
      commentErrorEl.classList.add('is-visible');
      return;
    }

    commentSubmitBtn.disabled = true;
    commentSubmitBtn.textContent = 'Posting…';
    try {
      const res = await api(`/api/news/${articleId}/comments`, {
        method: 'POST',
        body: { reader_name: readerName, body }
      });
      if (readerNameInput.value.trim()) {
        localStorage.setItem('meridian_reader_name', readerNameInput.value.trim());
      }
      currentComments = [res.comment, ...currentComments];
      renderComments(currentComments);
      commentBodyInput.value = '';
      showToast('Your comment has been published.', 'success');
    } catch (err) {
      commentErrorEl.textContent = err.message;
      commentErrorEl.classList.add('is-visible');
    } finally {
      commentSubmitBtn.disabled = false;
      commentSubmitBtn.textContent = 'Post Comment';
    }
  });

  checkAdminHeader();
  loadArticle();
})();
