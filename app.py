import os
import uuid
from datetime import datetime, timezone
from flask import Flask, render_template, request, jsonify, session
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import desc

app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY", "dev-secret-change-me")
app.config["SQLALCHEMY_DATABASE_URI"] = os.environ.get("DATABASE_URL", "sqlite:///tasks.db")
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

db = SQLAlchemy(app)

# In-memory user presence (for hackathon simplicity)
active_users = {}  # user_id -> {username, last_active, editing_task_id}

class Task(db.Model):
    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, default="")
    completed = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    # Per-field version timestamps (LWW registers)
    title_updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    description_updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    completed_updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))

    def to_dict(self):
        return {
            "id": self.id,
            "title": self.title,
            "description": self.description,
            "completed": self.completed,
            "created_at": self.created_at.isoformat(),
            "updated_at": self.updated_at.isoformat(),
            "title_updated_at": self.title_updated_at.isoformat(),
            "description_updated_at": self.description_updated_at.isoformat(),
            "completed_updated_at": self.completed_updated_at.isoformat(),
        }

with app.app_context():
    db.create_all()

def get_or_create_user():
    if "user_id" not in session:
        session["user_id"] = str(uuid.uuid4())
        session["username"] = f"User-{session['user_id'][:4]}"
    uid = session["user_id"]
    uname = session["username"]
    active_users[uid] = {
        "username": uname,
        "last_active": datetime.now(timezone.utc),
        "editing_task_id": None
    }
    return uid, uname

def prune_inactive_users():
    now = datetime.now(timezone.utc)
    to_remove = [uid for uid, data in active_users.items() if (now - data["last_active"]).total_seconds() > 30]
    for uid in to_remove:
        del active_users[uid]

@app.route("/")
def index():
    get_or_create_user()
    return render_template("index.html")

@app.route("/api/tasks", methods=["GET"])
def get_tasks():
    get_or_create_user()
    tasks = Task.query.order_by(desc(Task.updated_at)).all()
    return jsonify([t.to_dict() for t in tasks])

@app.route("/api/tasks", methods=["POST"])
def create_task():
    get_or_create_user()
    data = request.get_json()
    if not data or not data.get("title"):
        return jsonify({"error": "Title required"}), 400
    now = datetime.now(timezone.utc)
    task = Task(
        title=data["title"],
        description=data.get("description", ""),
        completed=data.get("completed", False),
        created_at=now,
        updated_at=now,
        title_updated_at=now,
        description_updated_at=now,
        completed_updated_at=now,
    )
    db.session.add(task)
    db.session.commit()
    return jsonify(task.to_dict()), 201

@app.route("/api/tasks/<task_id>", methods=["PUT"])
def update_task(task_id):
    get_or_create_user()
    task = db.session.get(Task, task_id)
    if not task:
        return jsonify({"error": "Task not found"}), 404
    data = request.get_json()
    if not data:
        return jsonify({"error": "No data"}), 400

    now = datetime.now(timezone.utc)
    conflict_detected = False

    # Per-field LWW merge
    if "title" in data and "title_updated_at" in data:
        client_ts = datetime.fromisoformat(data["title_updated_at"])
        if client_ts >= task.title_updated_at:
            task.title = data["title"]
            task.title_updated_at = now
        else:
            conflict_detected = True

    if "description" in data and "description_updated_at" in data:
        client_ts = datetime.fromisoformat(data["description_updated_at"])
        if client_ts >= task.description_updated_at:
            task.description = data["description"]
            task.description_updated_at = now
        else:
            conflict_detected = True

    if "completed" in data and "completed_updated_at" in data:
        client_ts = datetime.fromisoformat(data["completed_updated_at"])
        if client_ts >= task.completed_updated_at:
            task.completed = data["completed"]
            task.completed_updated_at = now
        else:
            conflict_detected = True

    task.updated_at = now
    db.session.commit()
    result = task.to_dict()
    result["conflict_detected"] = conflict_detected
    return jsonify(result)

@app.route("/api/tasks/<task_id>", methods=["DELETE"])
def delete_task(task_id):
    get_or_create_user()
    task = db.session.get(Task, task_id)
    if not task:
        return jsonify({"error": "Task not found"}), 404
    db.session.delete(task)
    db.session.commit()
    return jsonify({"message": "Deleted"})

@app.route("/api/users", methods=["GET"])
def get_users():
    get_or_create_user()
    prune_inactive_users()
    users = []
    for uid, data in active_users.items():
        users.append({
            "username": data["username"],
            "editing_task_id": data["editing_task_id"],
            "last_active": data["last_active"].isoformat()
        })
    return jsonify(users)

@app.route("/api/users/editing", methods=["PUT"])
def set_editing():
    uid, _ = get_or_create_user()
    data = request.get_json()
    active_users[uid]["editing_task_id"] = data.get("task_id", None)
    active_users[uid]["last_active"] = datetime.now(timezone.utc)
    return jsonify({"ok": True})

if __name__ == "__main__":
    app.run(debug=True, port=5000)
# works
# trying
