// Client-side logic for GroupTodo
let tasks = [];
let currentUser = null;

function getUsername() {
    // Extract from cookie or prompt? For simplicity, we'll use a fixed name from session (rendered in template)
    const span = document.getElementById('username');
    return span.textContent;
}

async function fetchTasks() {
    const res = await fetch('/api/tasks');
    tasks = await res.json();
    renderTasks();
}

async function fetchUsers() {
    const res = await fetch('/api/users');
    const users = await res.json();
    renderUsers(users);
}

function renderTasks() {
    const container = document.getElementById('task-list');
    container.innerHTML = '';
    tasks.forEach(task => {
        const card = document.createElement('div');
        card.className = 'col-md-6 col-lg-4';
        card.innerHTML = `
            <div class="task-card ${task.completed ? 'completed' : ''}" data-id="${task.id}">
                <div class="d-flex justify-content-between align-items-start">
                    <div>
                        <div class="task-title">${escHtml(task.title)}</div>
                        ${task.description ? `<div class="task-desc">${escHtml(task.description)}</div>` : ''}
                        <small class="text-muted">${new Date(task.updated_at).toLocaleString()}</small>
                    </div>
                    <div class="task-actions">
                        <button class="btn btn-outline-success btn-sm toggle-complete" data-id="${task.id}">
                            ${task.completed ? '↩️' : '✅'}
                        </button>
                        <button class="btn btn-outline-primary btn-sm edit-task" data-id="${task.id}">✏️</button>
                        <button class="btn btn-outline-danger btn-sm delete-task" data-id="${task.id}">🗑️</button>
                    </div>
                </div>
            </div>
        `;
        container.appendChild(card);
    });

    // Attach event listeners
    document.querySelectorAll('.toggle-complete').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const id = e.currentTarget.dataset.id;
            const task = tasks.find(t => t.id === id);
            if (task) {
                await updateTask(id, { completed: !task.completed, completed_updated_at: task.completed_updated_at });
            }
        });
    });

    document.querySelectorAll('.edit-task').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const id = e.currentTarget.dataset.id;
            const task = tasks.find(t => t.id === id);
            if (task) openEditModal(task);
        });
    });

    document.querySelectorAll('.delete-task').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const id = e.currentTarget.dataset.id;
            if (confirm('Delete this task?')) {
                await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
                await fetchTasks();
            }
        });
    });
}

function renderUsers(users) {
    const container = document.getElementById('user-list');
    container.innerHTML = '';
    users.forEach(u => {
        const span = document.createElement('span');
        span.textContent = u.username;
        if (u.editing_task_id) {
            span.classList.add('editing');
            span.title = `Editing: ${u.editing_task_id}`;
        }
        container.appendChild(span);
    });
}

function openEditModal(task) {
    document.getElementById('edit-id').value = task.id;
    document.getElementById('edit-title').value = task.title;
    document.getElementById('edit-desc').value = task.description;
    document.getElementById('edit-completed').checked = task.completed;
    // Store timestamps for conflict detection
    document.getElementById('edit-title-ts').value = task.title_updated_at;
    document.getElementById('edit-desc-ts').value = task.description_updated_at;
    document.getElementById('edit-completed-ts').value = task.completed_updated_at;
    document.getElementById('conflict-warning').classList.add('d-none');

    // Notify server we are editing this task
    fetch('/api/users/editing', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({task_id: task.id})
    });

    const modal = new bootstrap.Modal(document.getElementById('editModal'));
    modal.show();

    // When modal is hidden, clear editing
    document.getElementById('editModal').addEventListener('hidden.bs.modal', () => {
        fetch('/api/users/editing', {
            method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({task_id: null})
        });
    }, { once: true });
}

async function updateTask(id, updates) {
    const task = tasks.find(t => t.id === id);
    if (!task) return;
    // Fill in missing timestamps from current task
    if (updates.title !== undefined && !updates.title_updated_at) updates.title_updated_at = task.title_updated_at;
    if (updates.description !== undefined && !updates.description_updated_at) updates.description_updated_at = task.description_updated_at;
    if (updates.completed !== undefined && !updates.completed_updated_at) updates.completed_updated_at = task.completed_updated_at;

    const res = await fetch(`/api/tasks/${id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(updates)
    });
    const result = await res.json();
    if (result.conflict_detected) {
        document.getElementById('conflict-warning').classList.remove('d-none');
    }
    await fetchTasks();
}

function escHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// Polling
setInterval(fetchTasks, 3000);
setInterval(fetchUsers, 5000);

// Add task form
document.getElementById('add-task-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('new-title').value.trim();
    const desc = document.getElementById('new-desc').value.trim();
    if (!title) return;
    await fetch('/api/tasks', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({title, description: desc})
    });
    document.getElementById('new-title').value = '';
    document.getElementById('new-desc').value = '';
    await fetchTasks();
});

// Edit form submit
document.getElementById('edit-task-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('edit-id').value;
    const title = document.getElementById('edit-title').value.trim();
    const description = document.getElementById('edit-desc').value.trim();
    const completed = document.getElementById('edit-completed').checked;
    const title_ts = document.getElementById('edit-title-ts').value;
    const desc_ts = document.getElementById('edit-desc-ts').value;
    const completed_ts = document.getElementById('edit-completed-ts').value;

    await updateTask(id, {
        title,
        description,
        completed,
        title_updated_at: title_ts,
        description_updated_at: desc_ts,
        completed_updated_at: completed_ts
    });

    const modal = bootstrap.Modal.getInstance(document.getElementById('editModal'));
    modal.hide();
});

// Initial load
document.addEventListener('DOMContentLoaded', async () => {
    await fetchTasks();
    await fetchUsers();
});
