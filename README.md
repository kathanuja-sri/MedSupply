# Project MedSupply — AI Medicine Supply Intelligence Platform

An AI-powered medicine supply intelligence platform that predicts essential medicine stockouts, tracks batch expiration dates, and automates surplus-to-shortage redistribution across healthcare facilities.

## Core Features

- **Predictive Stockout Intelligence**: Forecasts days until stockout across every hospital and clinic based on daily usage rates.
- **Medicine Expiry Intelligence**: Tracks individual medicine batches and detects units projected to expire before local consumption.
- **Smart Resource Redistribution**: Matches hospitals holding surplus or soon-to-expire stock with shortage-bound facilities while checking medical fridge (`2–8°C`) and delivery-time rules.
- **Intelligent Procurement Planning**: Recommends supplier purchase orders when peer hospitals do not have surplus to share.
- **AI Decision Intelligence**: Powered by Google Gemini (`@google/genai`) to explain *why* shortages occur and answer coordinator questions.
- **Demo Time Simulator**: Step forward `+1 Day` or `+3 Days` to test consumption, batch aging, and in-transit deliveries.

## Quick Start (Web App + SQLite Database)

```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY in .env
npm run dev
```

Open `http://localhost:3000` in your browser.

## Optional Standalone Python Backend

A matching Flask + SQLite + `google-genai` backend is included in `python_backend/`:

```bash
cd python_backend
pip install -r requirements.txt
export GEMINI_API_KEY="your_api_key"
python app.py
```
