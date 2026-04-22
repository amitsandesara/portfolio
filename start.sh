#!/bin/bash

# Robinhood Command Center - 1-Click Startup Script

echo "======================================================="
echo "🚀 Starting Robinhood Command Center Setup..."
echo "======================================================="

# Function to handle cleanup on exit
cleanup() {
    echo ""
    echo "🛑 Shutting down servers..."
    if [ ! -z "$BACKEND_PID" ]; then
        kill $BACKEND_PID 2>/dev/null
    fi
    if [ ! -z "$FRONTEND_PID" ]; then
        kill $FRONTEND_PID 2>/dev/null
    fi
    exit 0
}

# Trap Ctrl+C and exit signals
trap cleanup SIGINT SIGTERM EXIT

# Ensure .env exists
if [ ! -f ".env" ]; then
    echo "⚠️  WARNING: .env file not found in root directory!"
    echo "Please copy .env.example to .env and fill in your API keys before running."
    exit 1
fi

# Step 1: Backend Setup
echo ""
echo "🐍 Setting up Python Backend..."
cd robinhood-vcc/backend

if [ ! -d "venv" ]; then
    echo "Creating virtual environment..."
    python3 -m venv venv
fi

echo "Activating virtual environment and installing dependencies..."
source venv/bin/activate
pip install -q fastapi uvicorn plaid-python publicdotcom-py sqlalchemy pydantic python-dotenv python-multipart

echo "Starting Backend Server on port 8080..."
uvicorn main:app --host 0.0.0.0 --port 8080 --reload > /dev/null 2>&1 &
BACKEND_PID=$!

# Step 2: Frontend Setup
echo ""
echo "⚛️  Setting up Next.js Frontend..."
cd ../frontend

echo "Installing Node dependencies (this may take a minute on first run)..."
npm install --silent

echo "Starting Frontend Server on port 3000..."
npm run dev > /dev/null 2>&1 &
FRONTEND_PID=$!

echo ""
echo "======================================================="
echo "✅ Robinhood Command Center is running!"
echo "======================================================="
echo "🌐 Frontend: http://localhost:3000"
echo "⚙️  Backend API: http://localhost:8080/docs"
echo ""
echo "Press Ctrl+C to gracefully shut down both servers."
echo "======================================================="

# Keep script running to maintain the trap
wait
