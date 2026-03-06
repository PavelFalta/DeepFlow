# Use the official lightweight Python image.
FROM python:3.14-slim

# Prevents Python from writing .pyc files and keeps logs unbuffered
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# Install curl for healthcheck and system-level cleanup
RUN apt-get update && \
    apt-get install -y --no-install-recommends curl && \
    rm -rf /var/lib/apt/lists/*

# Set the working directory
WORKDIR /app

# Copy the requirements file first to leverage Docker cache
COPY requirements.txt .

# Install dependencies using BuildKit cache mount for much faster subsequent builds
RUN pip install --upgrade pip && \
    pip install -r requirements.txt

# Copy local code to the container
COPY . .

# Expose the port the app runs on
EXPOSE 8000

# Run the web service
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--ws-ping-interval", "30", "--ws-ping-timeout", "90"]
