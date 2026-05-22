FROM python:3.12-slim
WORKDIR /app
COPY services/ingestion/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY shared/ /app/shared/
COPY services/ingestion/ /app/services/ingestion/
ENV PYTHONPATH=/app/shared/python:/app
CMD ["python", "-m", "services.ingestion.main"]
