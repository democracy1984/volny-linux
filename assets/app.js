(() => {
  const grid = document.getElementById('cards-grid');
  const count = document.getElementById('card-count');
  const empty = document.getElementById('cards-empty');
  const errorBox = document.getElementById('cards-error');
  const retry = document.getElementById('retry');

  function isHttpUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return false;
    try {
      const url = new URL(value.trim());
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function pluralizeCards(n) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return `${n} карточка`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} карточки`;
    return `${n} карточек`;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderCard(card, index) {
    const article = el('article', 'card');
    article.style.setProperty('--i', String(Math.min(index, 8)));

    if (isHttpUrl(card.image)) {
      const img = document.createElement('img');
      img.className = 'card-media';
      img.src = card.image.trim();
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', () => img.remove());
      article.append(img);
    }

    const body = el('div', 'card-body');
    const meta = el('div', 'card-meta');

    const tag = typeof card.tag === 'string' ? card.tag.trim() : '';
    if (tag) meta.append(el('span', 'card-tag', tag));

    const num = el('span', 'card-num', String(index + 1).padStart(2, '0'));
    meta.append(num);
    body.append(meta);

    const title = el('h3', '', typeof card.title === 'string' && card.title.trim() ? card.title.trim() : 'Без названия');
    body.append(title);

    const text = typeof card.text === 'string' ? card.text.trim() : '';
    if (text) body.append(el('p', '', text));

    if (isHttpUrl(card.link)) {
      const link = el('a', 'card-link');
      link.href = card.link.trim();
      link.target = '_blank';
      link.rel = 'noopener';
      link.append('Открыть', el('span', '', '→'));
      body.append(link);
    }

    article.append(body);
    return article;
  }

  async function loadCards() {
    grid.setAttribute('aria-busy', 'true');
    errorBox.hidden = true;
    empty.hidden = true;

    try {
      const response = await fetch(`cards.json?v=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error('cards.json must be an array');

      const cards = data.filter((card) => card && typeof card === 'object');
      grid.replaceChildren(...cards.map(renderCard));

      count.textContent = cards.length ? pluralizeCards(cards.length) : '';
      empty.hidden = cards.length > 0;
    } catch (err) {
      console.error('Failed to load cards:', err);
      grid.replaceChildren();
      count.textContent = '';
      errorBox.hidden = false;
    } finally {
      grid.setAttribute('aria-busy', 'false');
    }
  }

  retry.addEventListener('click', loadCards);
  loadCards();
})();
