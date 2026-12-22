'use strict';

window.Meridian = (() => {
  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function parseUtcDate(sqliteDate) {
    if (!sqliteDate) return new Date();
    const iso = String(sqliteDate).includes('T')
      ? String(sqliteDate)
      : `${String(sqliteDate).replace(' ', 'T')}Z`;
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }

  function formatDate(sqliteDate) {
    return parseUtcDate(sqliteDate).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  function formatRelativeTime(sqliteDate) {
    const diffSec = Math.floor((Date.now() - parseUtcDate(sqliteDate).getTime()) / 1000);
    if (diffSec < 60) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return `${diffDay}d ago`;
    return formatDate(sqliteDate);
  }

  function formatTodayMasthead() {
    return new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    });
  }

  function estimateReadMinutes(text) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.ceil(words / 220));
  }

  function initials(name) {
    const parts = String(name || 'G').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }

  async function api(url, options = {}) {
    const opts = {
      credentials: 'same-origin',
      headers: { ...(options.headers || {}) },
      ...options
    };
    if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(options.body);
    }
    const res = await fetch(url, opts);
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      let msg = data?.error || `Request failed (${res.status})`;
      if (res.status === 413 && !data?.error) {
        msg = 'File is too large for upload (max 4 MB). Please choose a smaller photo.';
      }
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function showToast(message, type = 'default') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = `toast ${type === 'success' ? 'is-success' : ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }

  function renderMedia(imageUrl, alt, className = '') {
    if (imageUrl) {
      return `<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(alt)}" class="${escapeHtml(className)}" loading="lazy" />`;
    }
    return `<div class="no-image-placeholder ${escapeHtml(className)}">The Meridian</div>`;
  }

  return {
    escapeHtml,
    formatDate,
    formatRelativeTime,
    formatTodayMasthead,
    estimateReadMinutes,
    initials,
    api,
    showToast,
    renderMedia
  };
})();
