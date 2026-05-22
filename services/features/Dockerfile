FROM python:3.12-slim
WORKDIR /app
COPY services/features/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY shared/ /app/shared/
COPY services/features/ /app/services/features/
ENV PYTHONPATH=/app/shared/python:/app
CMD ["python", "-m", "services.features.main"]
