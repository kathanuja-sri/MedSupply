"""
Standalone Python (Flask + SQLite + google-genai) equivalent backend for Project MedSupply.
Reads and writes the exact same medsupply.db SQLite schema used by the live web app,
so you can run the API server locally in Python if desired:
  pip install -r requirements.txt
  export GEMINI_API_KEY="your_key"
  export MEDSUPPLY_API_TOKEN="your_strong_bearer_token"
  python app.py
"""
from functools import wraps
import hmac
import json
import math
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from flask import Flask, jsonify, request
from google import genai
from google.genai import types

DB_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "medsupply.db"))
app = Flask(__name__)


def get_conn():
    conn = sqlite3.connect(DB_PATH, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@app.after_request
def add_security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["X-DNS-Prefetch-Control"] = "off"
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


def require_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        configured_token = os.environ.get("MEDSUPPLY_API_TOKEN", "").strip()
        if not configured_token:
            return jsonify({"error": "MEDSUPPLY_API_TOKEN is not configured on the server."}), 503

        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            return jsonify({"error": "Authentication required. Provide a Bearer token."}), 401

        provided = auth_header[len("Bearer "):].strip()
        if not provided or not hmac.compare_digest(provided, configured_token):
            return jsonify({"error": "Invalid or expired Bearer token."}), 401

        return fn(*args, **kwargs)

    return wrapper


@app.get("/api/health")
def health():
    return jsonify({"status": "ok"})


@app.get("/api/batches")
@require_auth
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
@require_auth
def create_batch():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    facility_id = data.get("facilityId")
    medicine_id = data.get("medicineId")
    lot_code = data.get("lotCode")
    raw_qty = data.get("quantity")
    raw_rate = data.get("dailyConsumptionRate")
    raw_expiry = data.get("expiresInDays")

    if (
        not isinstance(facility_id, str)
        or not facility_id.strip()
        or len(facility_id.strip()) > 64
        or not isinstance(medicine_id, str)
        or not medicine_id.strip()
        or len(medicine_id.strip()) > 64
        or not isinstance(lot_code, str)
        or not lot_code.strip()
        or len(lot_code.strip()) > 64
    ):
        return jsonify({"error": "Valid facilityId, medicineId, and lotCode (max 64 chars) are required."}), 400

    try:
        quantity = float(raw_qty)
        daily_rate = float(raw_rate)
        expires_in_days = int(raw_expiry)
    except (TypeError, ValueError):
        return jsonify({"error": "Quantity, dailyConsumptionRate, and expiresInDays must be valid numbers."}), 400

    if (
        not math.isfinite(quantity)
        or quantity <= 0
        or quantity > 1_000_000
        or not math.isfinite(daily_rate)
        or daily_rate <= 0
        or daily_rate > 100_000
        or expires_in_days < 1
        or expires_in_days > 3650
    ):
        return jsonify({"error": "Numeric fields are out of valid bounds."}), 400

    clean_facility_id = facility_id.strip()
    clean_medicine_id = medicine_id.strip()
    clean_lot = lot_code.strip().upper()
    batch_id = f"bat-py-{uuid.uuid4().hex[:10]}"
    now = datetime.now(timezone.utc).isoformat()

    with get_conn() as conn:
        fac_exists = conn.execute("SELECT 1 FROM facilities WHERE id = ?", (clean_facility_id,)).fetchone()
        med_exists = conn.execute("SELECT 1 FROM medicines WHERE id = ?", (clean_medicine_id,)).fetchone()
        if not fac_exists or not med_exists:
            return jsonify({"error": "Specified facilityId or medicineId does not exist."}), 404

        conn.execute(
            """
            INSERT INTO inventory_batches
              (id, facility_id, medicine_id, lot_code, quantity, daily_consumption_rate, expires_in_days, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                batch_id,
                clean_facility_id,
                clean_medicine_id,
                clean_lot,
                quantity,
                daily_rate,
                expires_in_days,
                now,
            ),
        )
        conn.commit()
    return jsonify({"id": batch_id, "status": "created"}), 201


@app.post("/api/ai/ask")
@require_auth
def ask_ai():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    question = data.get("question", "")
    if not isinstance(question, str) or not question.strip():
        return jsonify({"error": "Question is required."}), 400

    clean_question = question.strip()
    if len(clean_question) > 500:
        return jsonify({"error": "Question must be 500 characters or fewer."}), 400

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return jsonify({"error": "GEMINI_API_KEY is not configured on the server."}), 503

    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT f.name AS facility, m.name AS medicine, b.quantity, b.daily_consumption_rate, b.expires_in_days
            FROM inventory_batches b
            JOIN facilities f ON f.id = b.facility_id
            JOIN medicines m ON m.id = b.medicine_id
            WHERE b.quantity > 0
            ORDER BY b.expires_in_days ASC
            """
        ).fetchall()

    summary = json.dumps([dict(r) for r in rows], indent=2)
    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model="gemini-4-hydrogen",
        contents=f"Inventory:\n{summary}\n\nQuestion: {clean_question}",
        config=types.GenerateContentConfig(
            system_instruction="You are the Project MedSupply assistant. Answer concisely in plain English.",
            max_output_tokens=512,
        ),
    )
    return jsonify({"answer": (response.text or "").strip()})


if __name__ == "__main__":
    flask_debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    host = os.environ.get("FLASK_HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    app.run(host=host, port=port, debug=flask_debug)
