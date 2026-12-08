"""
Standalone Python (Flask + SQLite + google-genai) equivalent backend for Project MedSupply.
Reads and writes the exact same medsupply.db SQLite schema used by the live web app,
so you can run the API server locally in Python if desired:
  pip install -r requirements.txt
  export GEMINI_API_KEY="your_key"
  python app.py
"""
import json
import os
import sqlite3
from datetime import datetime, timezone
from flask import Flask, jsonify, request
from google import genai

DB_PATH = os.path.join(os.path.dirname(__file__), "..", "medsupply.db")
app = Flask(__name__)


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "database": DB_PATH})


@app.get("/api/batches")
def list_batches():
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT b.*, f.name AS facility_name, m.name AS medicine_name
            FROM inventory_batches b
            JOIN facilities f ON f.id = b.facility_id
            JOIN medicines m ON m.id = b.medicine_id
            WHERE b.quantity > 0
            ORDER BY b.expires_in_days ASC
            """
        ).fetchall()
    return jsonify([dict(r) for r in rows])


@app.post("/api/batches")
def create_batch():
    data = request.get_json(force=True)
    batch_id = f"bat-py-{int(datetime.now(timezone.utc).timestamp())}"
    now = datetime.now(timezone.utc).isoformat()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO inventory_batches
              (id, facility_id, medicine_id, lot_code, quantity, daily_consumption_rate, expires_in_days, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                batch_id,
                data["facilityId"],
                data["medicineId"],
                data["lotCode"].strip().upper(),
                float(data["quantity"]),
                float(data["dailyConsumptionRate"]),
                int(data["expiresInDays"]),
                now,
            ),
        )
        conn.commit()
    return jsonify({"id": batch_id, "status": "created"}), 201


@app.post("/api/ai/ask")
def ask_ai():
    data = request.get_json(force=True)
    question = data.get("question", "").strip()
    if not question:
        return jsonify({"error": "Question is required"}), 400

    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT f.name AS facility, m.name AS medicine, b.quantity, b.daily_consumption_rate, b.expires_in_days
            FROM inventory_batches b
            JOIN facilities f ON f.id = b.facility_id
            JOIN medicines m ON m.id = b.medicine_id
            WHERE b.quantity > 0
            """
        ).fetchall()

    summary = json.dumps([dict(r) for r in rows], indent=2)
    client = genai.Client(api_key=os.environ.get("GEMINI_API_KEY"))
    response = client.models.generate_content(
        model="gemini-4-hydrogen",
        contents=f"Inventory:\n{summary}\n\nQuestion: {question}",
    )
    return jsonify({"answer": response.text})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
