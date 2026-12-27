(() => {
  const API = '/api/cards';

  const form = document.getElementById('card-form');
  const titleInput = document.getElementById('title');
  const textInput = document.getElementById('text');
  const tagInput = document.getElementById('tag');
  const linkInput = document.getElementById('link');
  const imageInput = document.getElementById('image');
  const submitBtn = document.getElementById('submit-card');
  const formStatus = document.getElementById('form-status');

  const list = document.getElementById('card-list');
  const adminEmpty = document.getElementById('admin-empty');
  const adminError = document.getElementById('admin-error');
  const refreshBtn = document.getElementById('refresh');

  function setStatus(node, message, kind = '') {
    node.textContent = message;
    node.className = `status${kind ? ` ${kind}` : ''}`;
  }

  async function apiRequest(method, payload, query = '') {
    const options = {
      method,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {},
    };
    if (payload !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(payload);
    }
    const response = await fetch(`${API}${query}`, options);
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      throw new Error((data && data.error) || `Ошибка запроса (${response.status})`);
    }
    return data;
  }

  function isHttpUrl(value) {
    if (!value) return true;
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function renderList(cards) {
    const items = cards.map((card) => {
      const li = document.createElement('li');
      const info = document.createElement('div');
      info.className = 'existing-info';

      const title = document.createElement('div');
      title.className = 'existing-title';
      title.textContent = typeof card.title === 'string' && card.title.trim() ? card.title.trim() : 'Без названия';
      info.append(title);

      const text = typeof card.text === 'string' ? card.text.trim() : '';
      if (text) {
        const description = document.createElement('div');
        description.className = 'existing-text';
        description.textContent = text;
        info.append(description);
      }

      const tag = typeof card.tag === 'string' ? card.tag.trim() : '';
      if (tag) {
        const tagNode = document.createElement('span');
        tagNode.className = 'existing-tag';
        tagNode.textContent = tag;
        info.append(tagNode);
      }

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'delete-button';
      removeBtn.textContent = 'Удалить';
      removeBtn.addEventListener('click', async () => {
        const label = title.textContent;
        if (!window.confirm(`Удалить карточку «${label}»?`)) return;
        removeBtn.disabled = true;
        removeBtn.textContent = 'Удаляем…';
        try {
          const data = await apiRequest('DELETE', undefined, `?id=${encodeURIComponent(card.id)}`);
          renderList(data.cards);
          setStatus(formStatus, 'Карточка удалена.', 'ok');
        } catch (err) {
          removeBtn.disabled = false;
          removeBtn.textContent = 'Удалить';
          setStatus(formStatus, err.message, 'err');
        }
      });

      li.append(info, removeBtn);
      return li;
    });

    list.replaceChildren(...items);
    adminEmpty.hidden = cards.length > 0;
  }

  async function loadAdminCards() {
    adminError.hidden = true;
    adminError.textContent = '';
    refreshBtn.disabled = true;
    refreshBtn.textContent = 'Загрузка…';

    try {
      const data = await apiRequest('GET');
      renderList(data.cards || []);
    } catch (err) {
      list.replaceChildren();
      adminEmpty.hidden = true;
      adminError.textContent = err.message;
      adminError.hidden = false;
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.textContent = 'Обновить';
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const title = titleInput.value.trim();
    const text = textInput.value.trim();
    const tag = tagInput.value.trim();
    const link = linkInput.value.trim();
    const image = imageInput.value.trim();

    if (!title) {
      setStatus(formStatus, 'Укажите заголовок.', 'err');
      titleInput.focus();
      return;
    }
    if (!text) {
      setStatus(formStatus, 'Добавьте текст карточки.', 'err');
      textInput.focus();
      return;
    }
    if (!isHttpUrl(link)) {
      setStatus(formStatus, 'Ссылка должна начинаться с http:// или https://.', 'err');
      linkInput.focus();
      return;
    }
    if (!isHttpUrl(image)) {
      setStatus(formStatus, 'Ссылка на изображение должна начинаться с http:// или https://.', 'err');
      imageInput.focus();
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Публикуем…';
    setStatus(formStatus, 'Сохраняем в GitHub…');

    try {
      const data = await apiRequest('POST', { title, text, tag, link, image });
      form.reset();
      renderList(data.cards);
      setStatus(formStatus, 'Карточка опубликована. Vercel обновит сайт в течение минуты.', 'ok');
    } catch (err) {
      setStatus(formStatus, err.message, 'err');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Опубликовать';
    }
  });

  refreshBtn.addEventListener('click', loadAdminCards);

  loadAdminCards();
})();
