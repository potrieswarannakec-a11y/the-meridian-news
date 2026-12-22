'use strict';

(() => {
  const { escapeHtml, formatRelativeTime, formatTodayMasthead, api, renderMedia } = window.Meridian;

  const mastheadDateEl = document.getElementById('masthead-date');
  const categoryTabsEl = document.getElementById('category-tabs');
  const searchFormEl = document.getElementById('search-form');
  const searchInputEl = document.getElementById('search-input');
  const searchClearEl = document.getElementById('search-clear');
  const breakingBarEl = document.getElementById('breaking-bar');
  const breakingLinkEl = document.getElementById('breaking-link');
  const heroSectionEl = document.getElementById('hero-section');
  const latestHeadingEl = document.getElementById('latest-heading');
  const resultsMetaEl = document.getElementById('results-meta');
  const articlesGridEl = document.getElementById('articles-grid');
  const adminNavLink = document.getElementById('admin-nav-link');
  const adminNavLabel = document.getElementById('admin-nav-label');

  let activeCategory = 'All';
  let activeSearch = '';
  let categoriesInitialized = false;

  mastheadDateEl.textContent = formatTodayMasthead();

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

  function renderCategoryTabs(categories) {
    if (categoriesInitialized) return;
    categoriesInitialized = true;
    const html = ['All', ...categories]
      .map(
        (cat) =>
          `<button type="button" class="nav-tab ${cat === activeCategory ? 'is-active' : ''}" data-category="${escapeHtml(cat)}">${cat === 'All' ? 'All News' : escapeHtml(cat)}</button>`
      )
      .join('');
    categoryTabsEl.innerHTML = html;

    categoryTabsEl.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.dataset.category;
        categoryTabsEl.querySelectorAll('.nav-tab').forEach((b) => {
          b.classList.toggle('is-active', b.dataset.category === activeCategory);
        });
        loadNews();
      });
    });
  }

  function commentIcon() {
    return `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>`;
  }

  function renderHero(lead, sideItems) {
    if (!lead) {
      heroSectionEl.innerHTML = '';
      return;
    }

    const railHtml = sideItems
      .map(
        (item) => `
          <a href="/article/${item.id}" class="rail-item">
            <div>
              <span class="kicker">${escapeHtml(item.category)}</span>
              <h3 class="rail-item__title">${escapeHtml(item.title)}</h3>
              <div class="meta-row">
                <span>${formatRelativeTime(item.created_at)}</span>
                <span class="comment-badge">${commentIcon()} ${item.comment_count}</span>
              </div>
            </div>
            ${renderMedia(item.image_url, item.title, 'rail-item__thumb')}
          </a>
        `
      )
      .join('');

    heroSectionEl.innerHTML = `
      <div class="hero-grid">
        <a href="/article/${lead.id}" class="lead-card">
          <div class="lead-card__media">
            ${renderMedia(lead.image_url, lead.title)}
          </div>
          <div class="kicker">
            ${lead.is_featured ? '<span class="kicker__tag">Lead Story</span>' : ''}
            <span>${escapeHtml(lead.category)}</span>
            <span class="kicker__dot">&bull;</span>
            <span>${formatRelativeTime(lead.created_at)}</span>
          </div>
          <h2 class="lead-card__title">${escapeHtml(lead.title)}</h2>
          <p class="lead-card__summary">${escapeHtml(lead.summary)}</p>
          <div class="meta-row">
            <span>By <strong>${escapeHtml(lead.author)}</strong></span>
            <span>&bull;</span>
            <span class="comment-badge">${commentIcon()} ${lead.comment_count} comment${lead.comment_count === 1 ? '' : 's'}</span>
          </div>
        </a>

        <aside class="side-rail" aria-label="Top headlines">
          <h3 class="side-rail__title">Top Headlines</h3>
          ${railHtml || '<p class="form-hint">More stories will appear here as editors publish.</p>'}
          <div class="rail-cta">
            <div class="rail-cta__card">
              <h4>Join the conversation</h4>
              <p>No sign-up needed. Open any article to read in full and share your thoughts freely.</p>
              <a href="/article/${lead.id}#comments" class="btn btn-outline btn-sm">Comment on Lead Story</a>
            </div>
          </div>
        </aside>
      </div>
    `;
  }

  function renderGrid(items) {
    if (!items.length) {
      articlesGridEl.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>No matching articles found</h3>
          <p>${activeSearch ? 'Try a different keyword or clear the search box.' : 'The newsroom has not published any stories in this category yet.'}</p>
        </div>
      `;
      return;
    }

    articlesGridEl.innerHTML = items
      .map(
        (article) => `
          <a href="/article/${article.id}" class="news-card">
            <div class="news-card__media">
              ${renderMedia(article.image_url, article.title)}
            </div>
            <div class="news-card__body">
              <div class="kicker">
                ${article.is_breaking ? '<span class="kicker__tag">Breaking</span>' : ''}
                <span>${escapeHtml(article.category)}</span>
              </div>
              <h3 class="news-card__title">${escapeHtml(article.title)}</h3>
              <p class="news-card__summary">${escapeHtml(article.summary)}</p>
              <div class="news-card__footer">
                <span><strong>${escapeHtml(article.author)}</strong> &middot; ${formatRelativeTime(article.created_at)}</span>
                <span class="comment-badge">${commentIcon()} ${article.comment_count}</span>
              </div>
            </div>
          </a>
        `
      )
      .join('');
  }

  async function loadNews() {
    try {
      const params = new URLSearchParams();
      if (activeCategory !== 'All') params.set('category', activeCategory);
      if (activeSearch) params.set('search', activeSearch);

      const data = await api(`/api/news?${params.toString()}`);
      renderCategoryTabs(data.categories || []);

      const articles = data.articles || [];
      const isFiltered = activeCategory !== 'All' || Boolean(activeSearch);

      const breaking = articles.find((a) => a.is_breaking);
      if (breaking && !isFiltered) {
        breakingBarEl.hidden = false;
        breakingLinkEl.href = `/article/${breaking.id}`;
        breakingLinkEl.textContent = breaking.title;
      } else if (!breaking && !isFiltered) {
        breakingBarEl.hidden = true;
      }

      if (!isFiltered && articles.length > 0) {
        const lead = articles[0];
        const rail = articles.slice(1, 4);
        renderHero(lead, rail);
        latestHeadingEl.textContent = 'All Dispatches';
        resultsMetaEl.textContent = `${articles.length} published stor${articles.length === 1 ? 'y' : 'ies'}`;
        renderGrid(articles);
      } else {
        heroSectionEl.innerHTML = '';
        if (activeSearch) {
          latestHeadingEl.textContent = `Search Results for “${activeSearch}”`;
        } else if (activeCategory !== 'All') {
          latestHeadingEl.textContent = `${activeCategory} News`;
        } else {
          latestHeadingEl.textContent = 'Latest Dispatches';
        }
        resultsMetaEl.textContent = `${articles.length} stor${articles.length === 1 ? 'y' : 'ies'}`;
        renderGrid(articles);
      }
    } catch (err) {
      resultsMetaEl.textContent = 'Failed to load news';
      articlesGridEl.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>Unable to load stories</h3>
          <p>${escapeHtml(err.message)}</p>
        </div>
      `;
    }
  }

  let debounceTimer;
  searchInputEl.addEventListener('input', () => {
    const val = searchInputEl.value.trim();
    searchClearEl.classList.toggle('is-visible', val.length > 0);
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      activeSearch = val;
      loadNews();
    }, 220);
  });

  searchFormEl.addEventListener('submit', (e) => {
    e.preventDefault();
    activeSearch = searchInputEl.value.trim();
    searchClearEl.classList.toggle('is-visible', activeSearch.length > 0);
    loadNews();
  });

  searchClearEl.addEventListener('click', () => {
    searchInputEl.value = '';
    activeSearch = '';
    searchClearEl.classList.remove('is-visible');
    loadNews();
  });

  checkAdminHeader();
  loadNews();
})();
