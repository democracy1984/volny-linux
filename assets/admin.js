(() => {
  const API = '/api/admin/proposals';
  const STATUSES = {
    pending: { title: 'Вынесено на рассмотрение', label: 'На рассмотрении' },
    approved: { title: 'Утверждено и взято в работу', label: 'В работе' },
    done: { title: 'Выполненные', label: 'Выполнено' },
    rejected: { title: 'Отклонённые', label: 'Отклонено' },
  };

  const columns = document.getElementById('admin-columns');
  const adminError = document.getElementById('admin-error');
  const adminStatus = document.getElementById('admin-status');
  const refreshBtn = document.getElementById('refresh-admin');

  let proposals = [];
  let busy = false;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function setStatus(node, message, kind = '') {
    node.textContent = message;
    node.className = `status${kind ? ` ${kind}` : ''}`;
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function isHttpUrl(value) {
    if (!value) return false;
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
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
    if (!response.ok) throw new Error((data && data.error) || `Ошибка запроса (${response.status})`);
    return data;
  }

  async function performAction(action, successMessage) {
    if (busy) return;
    busy = true;
    renderColumns();
    try {
      const data = await action();
      if (data && Array.isArray(data.proposals)) proposals = data.proposals;
      setStatus(adminStatus, successMessage, 'ok');
    } catch (err) {
      setStatus(adminStatus, err.message, 'err');
    } finally {
      busy = false;
      renderColumns();
    }
  }

  function changeStatus(proposal, status) {
    return performAction(
      () => apiRequest('PATCH', { id: proposal.id, status }),
      `Статус изменён: «${proposal.title}» → ${STATUSES[status].title}.`
    );
  }

  function deleteProposal(proposal) {
    if (!window.confirm(`Удалить предложение «${proposal.title}» навсегда?`)) return;
    return performAction(
      () => apiRequest('DELETE', undefined, `?id=${encodeURIComponent(proposal.id)}`),
      'Предложение удалено.'
    );
  }

  function actionButton(label, className, onClick) {
    const button = el('button', `button ${className} button-small`, label);
    button.type = 'button';
    button.disabled = busy;
    button.addEventListener('click', onClick);
    return button;
  }

  function renderItem(proposal) {
    const card = el('article', 'admin-item');

    const meta = el('div', 'admin-item-meta');
    meta.append(el('span', '', `Автор: ${proposal.author || 'Аноним'}`));
    meta.append(el('span', '', formatDate(proposal.createdAt)));
    card.append(meta);

    const titleRow = el('div', 'admin-item-title-row');
    titleRow.append(el('h3', '', proposal.title || 'Без названия'));
    titleRow.append(el('span', `status-badge status-${proposal.status}`, STATUSES[proposal.status] ? STATUSES[proposal.status].label : proposal.status));
    card.append(titleRow);

    if (proposal.text) card.append(el('p', 'proposal-text', proposal.text));

    if (isHttpUrl(proposal.image)) {
      const img = document.createElement('img');
      img.className = 'admin-item-image';
      img.src = proposal.image;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', () => img.remove());
      card.append(img);
    }

    const actions = el('div', 'admin-actions');
    if (proposal.status === 'pending') {
      actions.append(
        actionButton('Взять в работу', 'button-gold', () => changeStatus(proposal, 'approved')),
        actionButton('Отклонить', 'button-ghost', () => changeStatus(proposal, 'rejected'))
      );
    } else if (proposal.status === 'approved') {
      actions.append(
        actionButton('Отметить выполненным', 'button-green', () => changeStatus(proposal, 'done')),
        actionButton('Вернуть на рассмотрение', 'button-ghost', () => changeStatus(proposal, 'pending')),
        actionButton('Отклонить', 'button-ghost', () => changeStatus(proposal, 'rejected'))
      );
    } else if (proposal.status === 'done') {
      actions.append(
        actionButton('Вернуть в работу', 'button-ghost', () => changeStatus(proposal, 'approved')),
        actionButton('Вернуть на рассмотрение', 'button-ghost', () => changeStatus(proposal, 'pending'))
      );
    } else if (proposal.status === 'rejected') {
      actions.append(
        actionButton('Вернуть на рассмотрение', 'button-gold', () => changeStatus(proposal, 'pending')),
        actionButton('Удалить навсегда', 'button-danger', () => deleteProposal(proposal))
      );
    }
    card.append(actions);
    return card;
  }

  function renderColumns() {
    const groups = { pending: [], approved: [], done: [], rejected: [] };
    for (const proposal of proposals) {
      if (groups[proposal.status]) groups[proposal.status].push(proposal);
    }
    for (const status of Object.keys(groups)) {
      groups[status].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    }

    const sections = Object.entries(STATUSES).map(([status, meta]) => {
      const column = el('section', `admin-column admin-col-${status}`);
      column.setAttribute('aria-labelledby', `admin-col-title-${status}`);
      const head = el('div', 'admin-col-head');
      const heading = el('h2', '', meta.title);
      heading.id = `admin-col-title-${status}`;
      head.append(heading, el('span', 'admin-col-count', String(groups[status].length)));
      column.append(head);

      const list = el('div', 'admin-list');
      if (!groups[status].length) {
        list.append(el('p', 'admin-empty', 'Пока пусто'));
      } else {
        list.append(...groups[status].map(renderItem));
      }
      column.append(list);
      return column;
    });

    columns.replaceChildren(...sections);
    columns.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  async function loadAdmin() {
    adminError.hidden = true;
    adminError.textContent = '';
    refreshBtn.disabled = true;
    refreshBtn.textContent = 'Загрузка…';
    try {
      const data = await apiRequest('GET');
      proposals = Array.isArray(data.proposals) ? data.proposals : [];
      renderColumns();
    } catch (err) {
      proposals = [];
      columns.replaceChildren();
      adminError.textContent = err.message;
      adminError.hidden = false;
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.textContent = 'Обновить';
    }
  }

  refreshBtn.addEventListener('click', () => {
    setStatus(adminStatus, '', '');
    loadAdmin();
  });

  renderColumns();
  loadAdmin();
})();
