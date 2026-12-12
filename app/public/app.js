const healthBadge = document.getElementById('health-badge');
const hostnameEl = document.getElementById('hostname');
const envVersionEl = document.getElementById('env-version');
const uptimeEl = document.getElementById('uptime');
const memoryEl = document.getElementById('memory');
const feedbackEl = document.getElementById('action-feedback');
const taskForm = document.getElementById('task-form');
const taskInput = document.getElementById('task-input');
const envSelect = document.getElementById('env-select');
const taskList = document.getElementById('task-list');

async function fetchStatus() {
  try {
    const res = await fetch('/api/status');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    healthBadge.textContent = '● SYSTEM HEALTHY';
    healthBadge.className = 'badge badge-up';

    hostnameEl.textContent = data.hostname;
    envVersionEl.textContent = `${data.environment} (v${data.version})`;
    uptimeEl.textContent = `${data.uptimeSeconds}s`;
    memoryEl.textContent = `${data.memoryUsageMB.rss} MB / ${data.memoryUsageMB.heapUsed} MB`;
  } catch (err) {
    healthBadge.textContent = '● SERVICE UNREACHABLE';
    healthBadge.className = 'badge badge-down';
  }
}

async function fetchTasks() {
  const res = await fetch('/api/tasks');
  const tasks = await res.json();
  taskList.innerHTML = '';

  tasks.forEach((task) => {
    const li = document.createElement('li');
    li.className = 'task-item';

    const meta = document.createElement('div');
    meta.className = 'task-meta';

    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = task.environment;

    const title = document.createElement('span');
    title.textContent = task.title;

    meta.appendChild(tag);
    meta.appendChild(title);

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-danger';
    delBtn.textContent = 'Remove';
    delBtn.onclick = () => deleteTask(task.id);

    li.appendChild(meta);
    li.appendChild(delBtn);
    taskList.appendChild(li);
  });
}

async function deleteTask(id) {
  await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
  feedbackEl.textContent = `DELETE /api/tasks/${id} recorded in Prometheus metrics.`;
  fetchTasks();
}

taskForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = taskInput.value.trim();
  if (!title) return;

  await fetch('/api/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, environment: envSelect.value })
  });

  taskInput.value = '';
  feedbackEl.textContent = 'POST /api/tasks recorded in http_requests_total.';
  fetchTasks();
});

document.getElementById('refresh-btn').addEventListener('click', () => {
  fetchStatus();
  feedbackEl.textContent = `GET /api/status refreshed at ${new Date().toLocaleTimeString()}.`;
});

document.getElementById('load-btn').addEventListener('click', async () => {
  feedbackEl.textContent = 'Simulating 300ms latency...';
  const start = performance.now();
  await fetch('/api/simulate-load?ms=300');
  const elapsed = Math.round(performance.now() - start);
  feedbackEl.textContent = `GET /api/simulate-load completed in ${elapsed}ms (histogram updated).`;
});

fetchStatus();
fetchTasks();
setInterval(fetchStatus, 10000);
